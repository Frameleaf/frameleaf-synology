#!/bin/sh
set -eu
export LC_ALL=C

_TAB=$(printf '\t')
_CR=$(printf '\r')
_NL='
'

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

cur_state='/volume1/frameleaf/manager'
cur_media='/volume1/frameleaf/media'
cur_databases='/volume1/frameleaf/databases'
cur_backups='/volume1/frameleaf/backups'
cur_hostname=''
cur_additional_hosts=''
cur_dsm_port='5001'
cur_manager_port='9443'
cur_library_port='2283'

env_file="${SYNOPKG_PKGVAR:-${SYNOPKG_PKGDEST_VOL:-/volume1}/@appdata/FrameleafManager}/manager.env"
if [ -f "$env_file" ] && [ ! -L "$env_file" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    key=${line%%=*}
    val=${line#*=}
    [ "$key" != "$line" ] || continue
    val=$(printf '%s' "$val" | tr -d '\r')
    case "$key" in
      STATE) cur_state=$val ;;
      MEDIA) cur_media=$val ;;
      DATABASES) cur_databases=$val ;;
      BACKUPS) cur_backups=$val ;;
      HOSTNAME) cur_hostname=$val ;;
      ADDITIONAL_HOSTS) cur_additional_hosts=$val ;;
      DSM_PORT) cur_dsm_port=$val ;;
      MANAGER_PORT) cur_manager_port=$val ;;
      LIBRARY_PORT) cur_library_port=${val:-2283} ;;
    esac
  done < "$env_file"
fi

esc_state=$(json_escape "$cur_state")
esc_media=$(json_escape "$cur_media")
esc_databases=$(json_escape "$cur_databases")
esc_backups=$(json_escape "$cur_backups")
esc_hostname=$(json_escape "$cur_hostname")
esc_additional_hosts=$(json_escape "$cur_additional_hosts")
esc_dsm_port=$(json_escape "$cur_dsm_port")
esc_manager_port=$(json_escape "$cur_manager_port")
esc_library_port=$(json_escape "$cur_library_port")

emit_wizard() {
  printf '%s\n' '['
  printf '%s\n' '  {'
  printf '%s\n' '    "step_title": "Upgrade Frameleaf Manager",'
  printf '%s\n' '    "items": ['
  printf '%s\n' '      {'
  printf '%s\n' '        "type": "multiselect",'
  printf '%s\n' '        "desc": "Your existing Frameleaf Manager configuration is preserved automatically during upgrades.",'
  printf '%s\n' '        "subitems": ['
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_reconfigure",'
  printf '%s\n' '            "desc": "Update connection or storage settings during this upgrade (leave unchecked to keep current settings)",'
  printf '%s\n' '            "defaultValue": false'
  printf '%s\n' '          }'
  printf '%s\n' '        ]'
  printf '%s\n' '      },'
  printf '%s\n' '      {'
  printf '%s\n' '        "type": "textfield",'
  printf '%s\n' '        "desc": "Current storage folders and DSM connection settings (changes only apply if the option above is checked).",'
  printf '%s\n' '        "subitems": ['
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_state",'
  printf '%s\n' '            "desc": "Manager state folder (configuration and local TLS state)",'
  printf '            "defaultValue": "%s",\n' "$esc_state"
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
  printf '            "defaultValue": "%s",\n' "$esc_media"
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
  printf '            "defaultValue": "%s",\n' "$esc_databases"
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
  printf '            "defaultValue": "%s",\n' "$esc_backups"
  printf '%s\n' '            "validator": {'
  printf '%s\n' '              "allowBlank": false,'
  printf '%s\n' '              "regex": {'
  printf '%s\n' '                "expr": "/^\\/volume[0-9]+\\/[A-Za-z0-9_.\\/-]+$/",'
  printf '%s\n' '                "errorText": "Enter a /volumeN/... folder path without spaces."'
  printf '%s\n' '              }'
  printf '%s\n' '            }'
  printf '%s\n' '          },'
  printf '%s\n' '          {'
  printf '%s\n' '            "key": "wizard_hostname",'
  printf '%s\n' '            "desc": "NAS HTTPS hostname or IPv4 address (same host used to open DSM)",'
  printf '            "defaultValue": "%s",\n' "$esc_hostname"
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
  printf '            "defaultValue": "%s",\n' "$esc_additional_hosts"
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
  printf '            "defaultValue": "%s",\n' "$esc_manager_port"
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
  printf '            "defaultValue": "%s",\n' "$esc_library_port"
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
