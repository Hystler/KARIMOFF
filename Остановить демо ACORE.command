#!/bin/zsh
set -eu
export PATH="/opt/homebrew/opt/postgresql@17/bin:/opt/homebrew/bin:$PATH"
state="$HOME/Library/Application Support/ACORE"
if [[ -s "$state/demo/web.pid" ]]; then
  pid=$(cat "$state/demo/web.pid")
  if [[ "$pid" == <1-> ]] && kill -0 "$pid" 2>/dev/null; then
    if ! lsof -a -p "$pid" -d cwd -Fn | grep -Fxq "n${state:A}/demo/web"; then
      echo "Не удалось подтвердить, что процесс принадлежит демоверсии." >&2
      exit 1
    fi
    kill -TERM "$pid"
    for attempt in {1..50}; do
      if ! kill -0 "$pid" 2>/dev/null; then break; fi
      sleep 0.2
    done
    if kill -0 "$pid" 2>/dev/null; then
      echo "Сервер пока не завершил работу. Повторите остановку позже." >&2
      exit 1
    fi
  fi
  rm "$state/demo/web.pid"
fi
if ! lsof -nP -iTCP:3000 -sTCP:LISTEN -t >/dev/null && pg_ctl -D "$state/pg17" status >/dev/null; then
  pg_ctl -D "$state/pg17" -m smart -w stop
fi
echo "Демо ACORE остановлено. Данные сохранены."
