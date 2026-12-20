#!/bin/sh
set -eu
umask 077

script_dir=$(CDPATH= cd -P -- "$(dirname -- "$0")" && pwd -P)
pkg_dest=${SYNOPKG_PKGDEST:-/var/packages/FrameleafManager/target}
pkg_var=${SYNOPKG_PKGVAR:-/var/packages/FrameleafManager/var}

cooldown=${FRAMELEAF_NOTIFY_COOLDOWN_SEC:-3600}
case "$cooldown" in
  ''|*[!0-9]*) cooldown=3600 ;;
esac

now=${FRAMELEAF_NOW_EPOCH:-$(date +%s)}
case "$now" in
  ''|*[!0-9]*) now=$(date +%s) ;;
esac

state_file="$pkg_var/notify-state.env"

state_dir_ok() {
  [ -n "$pkg_var" ] && [ -d "$pkg_var" ] && [ ! -L "$pkg_var" ]
}

state_file_readable() {
  state_dir_ok && [ -f "$state_file" ] && [ ! -L "$state_file" ]
}

state_file_writable() {
  state_dir_ok && [ ! -L "$state_file" ] && [ ! -d "$state_file" ] && [ ! -L "${state_file}.tmp" ] && [ ! -d "${state_file}.tmp" ]
}

event_state_key() {
  case "$1" in
    service_issue) printf '%s\n' 'LAST_SERVICE_ISSUE' ;;
    backup_failed) printf '%s\n' 'LAST_BACKUP_FAILED' ;;
    update_available) printf '%s\n' 'LAST_UPDATE_AVAILABLE' ;;
    *) return 1 ;;
  esac
}

get_last_notify() {
  key=$(event_state_key "$1") || { printf '0\n'; return 0; }
  val=0
  if state_file_readable; then
    while IFS= read -r line || [ -n "$line" ]; do
      case "$line" in
        "${key}="*)
          raw=${line#*=}
          case "$raw" in
            ''|*[!0-9]*) ;;
            *) val=$raw ;;
          esac
          ;;
      esac
    done < "$state_file"
  fi
  printf '%s\n' "$val"
}

has_last_notify() {
  key=$(event_state_key "$1") || return 1
  state_file_readable || return 1
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      "${key}="*) return 0 ;;
    esac
  done < "$state_file"
  return 1
}

should_notify() {
  last=$(get_last_notify "$1")
  if [ "$last" -eq 0 ]; then
    return 0
  fi
  if [ $((now - last)) -ge "$cooldown" ]; then
    return 0
  fi
  return 1
}

record_notify() {
  key=$(event_state_key "$1") || return 0
  state_file_writable || return 0
  tmp_file="${state_file}.tmp"
  {
    if [ -f "$state_file" ]; then
      while IFS= read -r line || [ -n "$line" ]; do
        case "$line" in
          ''|"${key}="*) ;;
          *) printf '%s\n' "$line" ;;
        esac
      done < "$state_file"
    fi
    printf '%s=%s\n' "$key" "$now"
  } > "$tmp_file" 2>/dev/null && mv -f -- "$tmp_file" "$state_file" 2>/dev/null || rm -f -- "$tmp_file" 2>/dev/null || true
}

clear_notify() {
  key=$(event_state_key "$1") || return 0
  has_last_notify "$1" || return 0
  state_file_writable || return 0
  tmp_file="${state_file}.tmp"
  {
    while IFS= read -r line || [ -n "$line" ]; do
      case "$line" in
        ''|"${key}="*) ;;
        *) printf '%s\n' "$line" ;;
      esac
    done < "$state_file"
  } > "$tmp_file" 2>/dev/null && mv -f -- "$tmp_file" "$state_file" 2>/dev/null || rm -f -- "$tmp_file" 2>/dev/null || true
}

emit_notify() {
  ev=$1
  if should_notify "$ev"; then
    if [ -x "$script_dir/notify.sh" ]; then
      "$script_dir/notify.sh" "$ev" || true
    fi
    record_notify "$ev"
  fi
}

read_marker_flag() {
  marker_path=$1
  field=$2
  jq -er "if type == \"object\" then (if .${field} == true then \"true\" elif .${field} == false then \"false\" else \"unset\" end) else \"invalid\" end" "$marker_path" 2>/dev/null || printf 'invalid\n'
}

file_byte_size() {
  raw_size=$(wc -c < "$1" 2>/dev/null) || { printf '999999\n'; return 0; }
  set -- $raw_size
  size=${1:-999999}
  case "$size" in
    ''|*[!0-9]*) printf '999999\n' ;;
    *) printf '%s\n' "$size" ;;
  esac
}

service_issue_active=0
loopback_healthy=0
marker_service_clear=0

# Check 1 — Manager loopback health (service_issue)
env_file="$pkg_dest/project/.env"
ca_file="$pkg_dest/project/ca.crt"
if [ -f "$env_file" ] && [ ! -L "$env_file" ] &&
  [ -f "$ca_file" ] && [ ! -L "$ca_file" ] &&
  command -v curl >/dev/null 2>&1; then
  host=''
  port=''
  while IFS= read -r assignment || [ -n "$assignment" ]; do
    key=${assignment%%=*}
    value=${assignment#*=}
    case "$key" in
      HOSTNAME) host=$value ;;
      MANAGER_PORT) port=$value ;;
    esac
  done < "$env_file"
  case "$port" in
    ''|*[!0-9]*) port='' ;;
  esac
  if [ -n "$host" ] && [ -n "$port" ]; then
    if curl --silent --fail --max-time 5 --noproxy '*' \
      --cacert "$ca_file" \
      --connect-to "$host:$port:127.0.0.1:$port" \
      "https://$host:$port/manager-api/status" >/dev/null 2>&1; then
      loopback_healthy=1
    else
      service_issue_active=1
    fi
  fi
fi

# Check 2 — Runtime event marker ($pkg_var/runtime-events.json)
marker_file="$pkg_var/runtime-events.json"
if state_dir_ok && [ -f "$marker_file" ] && [ ! -L "$marker_file" ] &&
  command -v jq >/dev/null 2>&1; then
  marker_size=$(file_byte_size "$marker_file")
  if [ "$marker_size" -le 16384 ]; then
    case "$(read_marker_flag "$marker_file" backup_failed)" in
      true) emit_notify backup_failed ;;
      false) clear_notify backup_failed ;;
    esac
    case "$(read_marker_flag "$marker_file" update_available)" in
      true) emit_notify update_available ;;
      false) clear_notify update_available ;;
    esac
    case "$(read_marker_flag "$marker_file" service_issue)" in
      true) service_issue_active=1 ;;
      false) marker_service_clear=1 ;;
    esac
  fi
fi

if [ "$service_issue_active" -eq 1 ]; then
  emit_notify service_issue
elif [ "$loopback_healthy" -eq 1 ] || [ "$marker_service_clear" -eq 1 ]; then
  clear_notify service_issue
fi

exit 0
