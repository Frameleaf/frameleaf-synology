#!/bin/sh
# Original DSM integration: only a signed-in DSM administrator may claim Manager.
# DSM's nginx refuses the claim path, so this helper is the only way to reach it.
set -eu
umask 077
fail() {
  printf 'Status: %s\r\nContent-Type: application/json\r\nCache-Control: no-store\r\n\r\n{"code":"%s"}\n' "$1" "$2"
  exit 0
}
[ "${REQUEST_METHOD:-}" = POST ] || fail '405 Method Not Allowed' invalid_method
[ "${REQUEST_SCHEME:-}" = https ] || fail '403 Forbidden' dsm_https_required
case "${CONTENT_TYPE:-}" in
  application/json|application/json\;*) ;;
  *) fail '415 Unsupported Media Type' invalid_content_type ;;
esac
case "${CONTENT_LENGTH:-}" in ''|*[!0-9]*) fail '400 Bad Request' invalid_body ;; esac
[ "$CONTENT_LENGTH" -le 4096 ] || fail '413 Content Too Large' invalid_body
package=$(CDPATH= cd -P -- "$(dirname -- "$0")/.." && pwd -P)
origin=$(sed -n 's/^MANAGER_ORIGIN=//p' "$package/project/.env" 2>/dev/null) || fail '503 Service Unavailable' manager_unavailable
allowed_origins=$(sed -n 's/^ALLOWED_ORIGINS=//p' "$package/project/.env" 2>/dev/null) || fail '503 Service Unavailable' manager_unavailable
[ -n "$origin" ] && [ -n "${HTTP_ORIGIN:-}" ] || fail '403 Forbidden' invalid_origin
case "$HTTP_ORIGIN" in *,*) fail '403 Forbidden' invalid_origin ;; esac
if [ "$HTTP_ORIGIN" != "$origin" ]; then
  case ",$allowed_origins," in
    *",$HTTP_ORIGIN,"*) ;;
    *) fail '403 Forbidden' invalid_origin ;;
  esac
fi
username=$(/usr/syno/synoman/webman/modules/authenticate.cgi 2>/dev/null) || fail '403 Forbidden' dsm_administrator_required
[ -n "$username" ] || fail '403 Forbidden' dsm_administrator_required
groups=$(id -nG -- "$username" 2>/dev/null) || fail '403 Forbidden' dsm_administrator_required
case " $groups " in *' administrators '*) ;; *) fail '403 Forbidden' dsm_administrator_required ;; esac
body=$(head -c "$CONTENT_LENGTH" | jq -sec '
  if length == 1 and (.[0] | type) == "object" and (.[0] | keys | sort) == ["name", "password"]
  then .[0] else error("invalid_body") end' 2>/dev/null) || fail '400 Bad Request' invalid_body
host=$(sed -n 's/^HOSTNAME=//p' "$package/project/.env" 2>/dev/null) || fail '503 Service Unavailable' manager_unavailable
port=$(sed -n 's/^MANAGER_PORT=//p' "$package/project/.env" 2>/dev/null) || fail '503 Service Unavailable' manager_unavailable
[ -n "$host" ] && [ -n "$port" ] || fail '503 Service Unavailable' manager_unavailable
# Manager creates its administrator only for a home-network address; pass DSM's view of the browser.
case "${REMOTE_ADDR:-}" in ''|*[!0-9A-Fa-f.:]*) fail '403 Forbidden' dsm_client_address_required ;; esac
client=$REMOTE_ADDR
temp=$(mktemp -d) || fail '503 Service Unavailable' manager_unavailable
trap 'rm -rf "$temp"' EXIT HUP INT TERM
status=$(printf '%s' "$body" | curl --silent --max-time 20 --noproxy '*' \
  --cacert "$package/project/ca.crt" --connect-to "$host:$port:127.0.0.1:$port" \
  --header "Host: ${origin#https://}" --header "Origin: $origin" --header "X-Forwarded-For: $client" --header 'Content-Type: application/json' \
  --data-binary @- --dump-header "$temp/headers" --output "$temp/body" --write-out '%{http_code}' \
  "https://$host:$port/manager-api/claim" 2>/dev/null) || fail '503 Service Unavailable' manager_unavailable
case "$status" in [1-5][0-9][0-9]) ;; *) fail '503 Service Unavailable' manager_unavailable ;; esac
printf 'Status: %s Manager response\r\nContent-Type: application/json\r\nCache-Control: no-store\r\n' "$status"
awk 'tolower($1) == "set-cookie:" {sub(/\r$/, ""); printf "%s\r\n", $0}' "$temp/headers"
printf '\r\n'
cat "$temp/body"
