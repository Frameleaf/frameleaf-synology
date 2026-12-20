#!/bin/sh
set -eu
export LC_ALL=C

_TAB=$(printf '\t')
_CR=$(printf '\r')
_NL='
'
IFS=" ${_TAB}${_NL}"

json_escape() {
  _je_str=$1
  _je_out=''
  while [ -n "$_je_str" ]; do
    _je_rest=${_je_str#?}
    _je_ch=${_je_str%"$_je_rest"}
    case "$_je_ch" in
      \\) _je_out="${_je_out}\\\\" ;;
      \") _je_out="${_je_out}\\\"" ;;
      "$_TAB") _je_out="${_je_out}\\t" ;;
      "$_CR") _je_out="${_je_out}\\r" ;;
      "$_NL") _je_out="${_je_out}\\n" ;;
      *) _je_out="${_je_out}${_je_ch}" ;;
    esac
    _je_str=$_je_rest
  done
  printf '%s' "$_je_out"
}

read_synoinfo_key() {
  _rs_key=$1
  _rs_file=$2
  _rs_found=''
  [ -f "$_rs_file" ] && [ -r "$_rs_file" ] || return 1
  while IFS= read -r _rs_line || [ -n "$_rs_line" ]; do
    case "$_rs_line" in
      "$_rs_key="*)
        _rs_val=${_rs_line#"$_rs_key="}
        _rs_val=$(printf '%s' "$_rs_val" | tr -d '\r')
        case "$_rs_val" in
          \"*\") _rs_val=${_rs_val#\"}; _rs_val=${_rs_val%\"} ;;
          \'*\') _rs_val=${_rs_val#\'}; _rs_val=${_rs_val%\'} ;;
        esac
        _rs_found=$_rs_val
        ;;
    esac
  done < "$_rs_file"
  [ -n "$_rs_found" ] || return 1
  printf '%s' "$_rs_found"
}

is_valid_port() {
  case "$1" in ''|*[!0-9]*|0*) return 1 ;; esac
  [ "$1" -ge 1 ] && [ "$1" -le 65535 ]
}

# Detect all real non-symlink /volumeN directories (supports FRAMELEAF_VOLUME_ROOT for tests),
# sorted numerically with /volume1 fallback when none exist.
vol_root=${FRAMELEAF_VOLUME_ROOT:-}
while [ "${vol_root%/}" != "$vol_root" ]; do
  vol_root=${vol_root%/}
done
vol_nums=''
for entry in "$vol_root"/volume[0-9]*; do
  [ -d "$entry" ] && [ ! -L "$entry" ] || continue
  vol_name=${entry##*/}
  vol_num=${vol_name#volume}
  case "$vol_num" in ''|0[0-9]*|*[!0-9]*) continue ;; esac
  inserted=0
  new_nums=''
  for existing in $vol_nums; do
    if [ "$inserted" -eq 0 ] && [ "$vol_num" -eq "$existing" ]; then
      inserted=1
    elif [ "$inserted" -eq 0 ] && [ "$vol_num" -lt "$existing" ]; then
      new_nums="${new_nums:+$new_nums }$vol_num"
      inserted=1
    fi
    new_nums="${new_nums:+$new_nums }$existing"
  done
  if [ "$inserted" -eq 0 ]; then
    new_nums="${new_nums:+$new_nums }$vol_num"
  fi
  vol_nums=$new_nums
done
[ -n "$vol_nums" ] || vol_nums='1'

default_vol=''
detected_vols_list=''
volume_store_data=''
for vnum in $vol_nums; do
  vol="/volume$vnum"
  [ -n "$default_vol" ] || default_vol=$vol
  if [ -n "$detected_vols_list" ]; then
    detected_vols_list="${detected_vols_list}, ${vol}"
  else
    detected_vols_list=$vol
  fi
  esc_item=$(json_escape "$vol")
  if [ -n "$volume_store_data" ]; then
    volume_store_data="${volume_store_data}, [\"${esc_item}\", \"${esc_item}\"]"
  else
    volume_store_data="[\"${esc_item}\", \"${esc_item}\"]"
  fi
done
detected_vols_label="Detected volumes: ${detected_vols_list}."

# Detect NAS hostname from synoinfo.conf (or system hostname), lowercased and validated.
synoinfo_file=${FRAMELEAF_SYNOINFO_FILE:-/etc/synoinfo.conf}
raw_host=''
if raw_host=$(read_synoinfo_key server_name "$synoinfo_file"); then
  :
elif raw_host=$(read_synoinfo_key hostname "$synoinfo_file"); then
  :
else
  raw_host=$(hostname -s 2>/dev/null || hostname 2>/dev/null || true)
fi
raw_host=$(printf '%s' "$raw_host" | LC_ALL=C tr '[:upper:]' '[:lower:]')
detected_host=''
case "$raw_host" in
  ''|localhost|*[!a-z0-9.-]*|.*|*.|-*|*-)
    detected_host='' ;;
  *)
    if [ "${#raw_host}" -le 253 ]; then
      detected_host=$raw_host
    fi
    ;;
esac

# Detect DSM HTTPS port from synoinfo.conf, defaulting to 5001.
detected_dsm_port='5001'
if raw_port=$(read_synoinfo_key admin_port_https "$synoinfo_file") && is_valid_port "$raw_port"; then
  detected_dsm_port=$raw_port
elif raw_port=$(read_synoinfo_key https_port "$synoinfo_file") && is_valid_port "$raw_port"; then
  detected_dsm_port=$raw_port
fi

esc_vol=$(json_escape "$default_vol")
esc_vols_label=$(json_escape "$detected_vols_label")
esc_host=$(json_escape "$detected_host")
esc_dsm_port=$(json_escape "$detected_dsm_port")

emit_wizard() {
  printf '%s\n' '['
  printf '%s\n' '  {'
  printf '%s\n' '    "step_title": "Storage folders",'
  printf '%s\n' '    "items": ['
  printf '%s\n' '      {'
  printf '%s\n' '        "type": "combobox",'
  printf '%s\n' '        "desc": "Detected storage volumes on this NAS (folder paths below may span multiple volumes)",'
  printf '%s\n' '        "subitems": ['
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_primary_volume",'
  printf '%s\n' '            "desc": "Detected volumes",'
  printf '            "defaultValue": "%s",\n' "$esc_vol"
  printf '%s\n' '            "editable": false,'
  printf '%s\n' '            "mode": "local",'
  printf '%s\n' '            "valueField": "value",'
  printf '%s\n' '            "displayField": "text",'
  printf '%s\n' '            "store": {'
  printf '%s\n' '              "xtype": "arraystore",'
  printf '%s\n' '              "fields": ["value", "text"],'
  printf '              "data": [%s]\n' "$volume_store_data"
  printf '%s\n' '            }'
  printf '%s\n' '          }'
  printf '%s\n' '        ]'
  printf '%s\n' '      },'
  printf '%s\n' '      {'
  printf '%s\n' '        "type": "textfield",'
  printf '        "desc": "Create four separate folders on persistent volume(s) first (databases and thumbnails can be placed on an SSD/NVMe volume). %s Frameleaf Manager keeps original media in place and has Docker socket access to manage library services.",\n' "$esc_vols_label"
  printf '%s\n' '        "subitems": ['
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_state",'
  printf '%s\n' '            "desc": "Manager state folder (configuration and local TLS state)",'
  printf '            "defaultValue": "%s/frameleaf/manager",\n' "$esc_vol"
  printf '%s\n' '            "validator": {'
  printf '%s\n' '              "allowBlank": false,'
  printf '%s\n' '              "regex": {'
  printf '%s\n' '                "expr": "/^\\/volume[0-9]+\\/[A-Za-z0-9_.\\/-]+$/",'
  printf '%s\n' '                "errorText": "Enter a /volumeN/... folder path without spaces."'
  printf '%s\n' '              }'
  printf '%s\n' '            }'
  printf '%s\n' '          },'
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_media",'
  printf '%s\n' '            "desc": "Media folder",'
  printf '            "defaultValue": "%s/frameleaf/media",\n' "$esc_vol"
  printf '%s\n' '            "validator": {'
  printf '%s\n' '              "allowBlank": false,'
  printf '%s\n' '              "regex": {'
  printf '%s\n' '                "expr": "/^\\/volume[0-9]+\\/[A-Za-z0-9_.\\/-]+$/",'
  printf '%s\n' '                "errorText": "Enter a /volumeN/... folder path without spaces."'
  printf '%s\n' '              }'
  printf '%s\n' '            }'
  printf '%s\n' '          },'
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_databases",'
  printf '%s\n' '            "desc": "Database parent folder",'
  printf '            "defaultValue": "%s/frameleaf/databases",\n' "$esc_vol"
  printf '%s\n' '            "validator": {'
  printf '%s\n' '              "allowBlank": false,'
  printf '%s\n' '              "regex": {'
  printf '%s\n' '                "expr": "/^\\/volume[0-9]+\\/[A-Za-z0-9_.\\/-]+$/",'
  printf '%s\n' '                "errorText": "Enter a /volumeN/... folder path without spaces."'
  printf '%s\n' '              }'
  printf '%s\n' '            }'
  printf '%s\n' '          },'
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_backups",'
  printf '%s\n' '            "desc": "Encrypted database backup folder",'
  printf '            "defaultValue": "%s/frameleaf/backups",\n' "$esc_vol"
  printf '%s\n' '            "validator": {'
  printf '%s\n' '              "allowBlank": false,'
  printf '%s\n' '              "regex": {'
  printf '%s\n' '                "expr": "/^\\/volume[0-9]+\\/[A-Za-z0-9_.\\/-]+$/",'
  printf '%s\n' '                "errorText": "Enter a /volumeN/... folder path without spaces."'
  printf '%s\n' '              }'
  printf '%s\n' '            }'
  printf '%s\n' '          }'
  printf '%s\n' '        ]'
  printf '%s\n' '      }'
  printf '%s\n' '    ]'
  printf '%s\n' '  },'
  printf '%s\n' '  {'
  printf '%s\n' '    "step_title": "DSM connection",'
  printf '%s\n' '    "items": ['
  printf '%s\n' '      {'
  printf '%s\n' '        "type": "textfield",'
  printf '%s\n' '        "desc": "Enter the NAS HTTPS hostname and ports used to connect Frameleaf Manager with DSM.",'
  printf '%s\n' '        "subitems": ['
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_hostname",'
  printf '%s\n' '            "desc": "NAS HTTPS hostname or IPv4 address (same host used to open DSM)",'
  printf '            "defaultValue": "%s",\n' "$esc_host"
  printf '%s\n' '            "validator": {'
  printf '%s\n' '              "allowBlank": false,'
  printf '%s\n' '              "regex": {'
  printf '%s\n' '                "expr": "/^[A-Za-z0-9.-]{1,253}$/",'
  printf '%s\n' '                "errorText": "Enter a DNS hostname or IPv4 address without scheme or port."'
  printf '%s\n' '              }'
  printf '%s\n' '            }'
  printf '%s\n' '          },'
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_additional_hosts",'
  printf '%s\n' '            "desc": "Additional NAS HTTPS hostnames or IPv4 addresses (optional, comma-separated; e.g. DDNS, .local, Tailscale)",'
  printf '%s\n' '            "defaultValue": "",'
  printf '%s\n' '            "validator": {'
  printf '%s\n' '              "allowBlank": true,'
  printf '%s\n' '              "regex": {'
  printf '%s\n' '                "expr": "/^$|^[A-Za-z0-9., -]{1,512}$/",'
  printf '%s\n' '                "errorText": "Use comma-separated hostnames or IPv4 addresses."'
  printf '%s\n' '              }'
  printf '%s\n' '            }'
  printf '%s\n' '          },'
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_dsm_port",'
  printf '%s\n' '            "desc": "DSM HTTPS port",'
  printf '            "defaultValue": "%s",\n' "$esc_dsm_port"
  printf '%s\n' '            "validator": {'
  printf '%s\n' '              "allowBlank": false,'
  printf '%s\n' '              "regex": {'
  printf '%s\n' '                "expr": "/^[1-9][0-9]{0,4}$/",'
  printf '%s\n' '                "errorText": "Enter a TCP port between 1 and 65535."'
  printf '%s\n' '              }'
  printf '%s\n' '            }'
  printf '%s\n' '          },'
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_manager_port",'
  printf '%s\n' '            "desc": "Manager connection port (local to the NAS)",'
  printf '%s\n' '            "defaultValue": "9443",'
  printf '%s\n' '            "validator": {'
  printf '%s\n' '              "allowBlank": false,'
  printf '%s\n' '              "regex": {'
  printf '%s\n' '                "expr": "/^[1-9][0-9]{3,4}$/",'
  printf '%s\n' '                "errorText": "Enter a local TCP port between 1024 and 65535."'
  printf '%s\n' '              }'
  printf '%s\n' '            }'
  printf '%s\n' '          },'
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_library_port",'
  printf '%s\n' '            "desc": "Photo library web port (LAN access and DSM Firewall rule)",'
  printf '%s\n' '            "defaultValue": "2283",'
  printf '%s\n' '            "validator": {'
  printf '%s\n' '              "allowBlank": false,'
  printf '%s\n' '              "regex": {'
  printf '%s\n' '                "expr": "/^[1-9][0-9]{3,4}$/",'
  printf '%s\n' '                "errorText": "Enter a TCP port between 1024 and 65535."'
  printf '%s\n' '              }'
  printf '%s\n' '            }'
  printf '%s\n' '          }'
  printf '%s\n' '        ]'
  printf '%s\n' '      }'
  printf '%s\n' '    ]'
  printf '%s\n' '  }'
  printf '%s\n' ']'
}

if [ -n "${SYNOPKG_TEMP_LOGFILE:-}" ]; then
  emit_wizard > "$SYNOPKG_TEMP_LOGFILE"
else
  emit_wizard
fi
