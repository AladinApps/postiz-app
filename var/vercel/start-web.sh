#!/usr/bin/env bash
set -euo pipefail

source /app/var/vercel/environment.sh

http_port="${PORT:-80}"
if [[ ! "$http_port" =~ ^[0-9]{1,5}$ ]] || (( 10#$http_port < 1 || 10#$http_port > 65535 )); then
  echo "PORT must be a valid HTTP port" >&2
  exit 1
fi

http_port=$((10#$http_port))
if (( http_port == 3000 || http_port == 4200 )); then
  echo "PORT conflicts with an internal Postiz service" >&2
  exit 1
fi

sed -e "s/listen 5000;/listen ${http_port};/" \
  -e 's/X-Forwarded-Proto \$scheme;/X-Forwarded-Proto https;/' \
  /app/var/docker/nginx.conf > /etc/nginx/nginx.conf
mkdir -p "$UPLOAD_DIRECTORY"
unset RUN_CRON NOT_SECURED

children=()
cleanup() {
  if (( ${#children[@]} > 0 )); then
    kill -TERM "${children[@]}" 2>/dev/null || true
    wait "${children[@]}" 2>/dev/null || true
  fi
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

(cd /app/apps/backend && PORT=3000 exec node --experimental-require-module ./dist/apps/backend/src/main.js) &
children+=("$!")
(cd /app/apps/frontend && exec node /app/node_modules/next/dist/bin/next start -p 4200) &
children+=("$!")

for ((attempt=0; attempt<60; attempt++)); do
  for child in "${children[@]}"; do
    if ! kill -0 "$child" 2>/dev/null; then
      wait "$child" || true
      echo "A Postiz service exited before it became ready" >&2
      exit 1
    fi
  done
  if (</dev/tcp/127.0.0.1/3000) 2>/dev/null && (</dev/tcp/127.0.0.1/4200) 2>/dev/null; then
    nginx -g 'daemon off;' &
    children+=("$!")
    wait -n "${children[@]}"
    exit 0
  fi
  sleep 1
done

echo "Postiz HTTP services did not become ready" >&2
exit 1
