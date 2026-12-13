#!/usr/bin/env bash
set -euo pipefail

source /app/var/vercel/environment.sh
mkdir -p "$UPLOAD_DIRECTORY"

cd /app/apps/orchestrator
exec node --experimental-require-module ./dist/apps/orchestrator/src/main.js
