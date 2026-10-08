#!/bin/sh
# Original DSM integration: verify the native session; keep bootstrap proof server-side.
set -eu
umask 077
fail() {
  printf 'Status: %s\r\nContent-Type: application/json\r\nCache-Control: no-store\r\n\r\n{"code":"%s"}\n' "$1" "$2"
  exit 0
}
[ "${REQUEST_METHOD:-}" = POST ] || fail '405 Method Not Allowed' invalid_method
[ "${REQUEST_SCHEME:-}" = https ] || fail '403 Forbidden' dsm_https_required
[ "${CONTENT_TYPE:-}" = application/json ] || fail '415 Unsupported Media Type' invalid_content_type
case "${CONTENT_LENGTH:-}" in ''|*[!0-9]*) fail '400 Bad Request' invalid_body ;; esac
[ "$CONTENT_LENGTH" -le 4096 ] || fail '413 Content Too Large' invalid_body
package=$(CDPATH= cd -P -- "$(dirname -- "$0")/.." && pwd -P)
origin=$(sed -n 's/^MANAGER_ORIGIN=//p' "$package/project/.env")
[ -n "$origin" ] && [ "${HTTP_ORIGIN:-}" = "$origin" ] || fail '403 Forbidden' invalid_origin
username=$(/usr/syno/synoman/webman/modules/authenticate.cgi 2>/dev/null) || fail '403 Forbidden' dsm_administrator_required
[ -n "$username" ] || fail '403 Forbidden' dsm_administrator_required
groups=$(id -nG -- "$username" 2>/dev/null) || fail '403 Forbidden' dsm_administrator_required
case " $groups " in *' administrators '*) ;; *) fail '403 Forbidden' dsm_administrator_required ;; esac
[ -f "$package/project/setup-proof" ] && [ ! -L "$package/project/setup-proof" ] || fail '503 Service Unavailable' manager_unavailable
[ "$(wc -c < "$package/project/setup-proof")" -eq 64 ] || fail '503 Service Unavailable' manager_unavailable
body=$({ cat "$package/project/setup-proof"; printf '\n'; head -c "$CONTENT_LENGTH"; } | jq -Rsec '
  split("\n") | .[0] as $proof | .[1:] | join("\n") | fromjson |
  if type == "object" and (keys | sort) == ["name", "password"] and ($proof | test("^[0-9a-f]{64}$"))
  then . + {proof: $proof} else error("invalid_body") end' 2>/dev/null) || fail '400 Bad Request' invalid_body
host=$(sed -n 's/^HOSTNAME=//p' "$package/project/.env")
port=$(sed -n 's/^MANAGER_PORT=//p' "$package/project/.env")
temp=$(mktemp -d) || fail '503 Service Unavailable' manager_unavailable
trap 'rm -rf "$temp"' EXIT HUP INT TERM
status=$(printf '%s' "$body" | curl --silent --max-time 20 --noproxy '*' \
  --cacert "$package/project/ca.crt" --connect-to "$host:$port:127.0.0.1:$port" \
  --header "Host: ${origin#https://}" --header "Origin: $origin" --header 'Content-Type: application/json' \
  --data-binary @- --dump-header "$temp/headers" --output "$temp/body" --write-out '%{http_code}' \
  "https://$host:$port/manager-api/claim" 2>/dev/null) || fail '503 Service Unavailable' manager_unavailable
printf 'Status: %s Manager response\r\nContent-Type: application/json\r\nCache-Control: no-store\r\n' "$status"
awk 'tolower($1) == "set-cookie:" {sub(/\r$/, ""); printf "%s\r\n", $0}' "$temp/headers"
printf '\r\n'
cat "$temp/body"
