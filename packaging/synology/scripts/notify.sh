#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
  printf '%s\n' "Usage: notify.sh <install_complete|upgrade_complete|service_issue|backup_failed|update_available>" >&2
  exit 2
fi

event="$1"
case "$event" in
  install_complete|upgrade_complete|service_issue|backup_failed|update_available)
    title_key="FrameleafManager:notify:${event}_title"
    msg_key="FrameleafManager:notify:${event}_msg"
    ;;
  *)
    printf '%s\n' "notify.sh: unknown event: $event" >&2
    exit 2
    ;;
esac

if command -v logger >/dev/null 2>&1; then
  logger -t FrameleafManager "event=$event" >/dev/null 2>&1 || true
fi

notify_bin=""
if [ -n "${SYNODSMNOTIFY_BIN:-}" ]; then
  if [ -x "$SYNODSMNOTIFY_BIN" ]; then
    notify_bin="$SYNODSMNOTIFY_BIN"
  fi
elif command -v synodsmnotify >/dev/null 2>&1; then
  notify_bin=$(command -v synodsmnotify)
elif [ -x /usr/syno/bin/synodsmnotify ]; then
  notify_bin="/usr/syno/bin/synodsmnotify"
fi

if [ -n "$notify_bin" ]; then
  "$notify_bin" -c SYNO.SDS.App.FrameleafManager.Instance @administrators "$title_key" "$msg_key" >/dev/null 2>&1 || true
fi

exit 0
