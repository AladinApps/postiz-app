#!/usr/bin/env bash

if [[ -z "${FRONTEND_URL:-}" ]]; then
  if [[ "${VERCEL_ENV:-}" == preview ]]; then
    public_host="${VERCEL_URL:-}"
  else
    public_host="${VERCEL_PROJECT_PRODUCTION_URL:-${VERCEL_URL:-}}"
  fi
  : "${public_host:?Configure FRONTEND_URL or a Vercel deployment domain}"
  FRONTEND_URL="https://$public_host"
fi

export FRONTEND_URL
export MAIN_URL="${MAIN_URL:-$FRONTEND_URL}"
export NEXT_PUBLIC_BACKEND_URL="${NEXT_PUBLIC_BACKEND_URL:-${FRONTEND_URL%/}/api}"
export BACKEND_INTERNAL_URL="${BACKEND_INTERNAL_URL:-http://127.0.0.1:3000}"
export UPLOAD_DIRECTORY="${UPLOAD_DIRECTORY:-/uploads}"
export NEXT_PUBLIC_UPLOAD_DIRECTORY="${NEXT_PUBLIC_UPLOAD_DIRECTORY:-/uploads}"
export POSTIZ_AUTH_PROVIDER=supabase
export STORAGE_PROVIDER=supabase
export IS_GENERAL=true
export DISABLE_REGISTRATION=true

: "${DATABASE_URL:?Configure the Postiz database}"
: "${JWT_SECRET:?Configure the Postiz signing key}"
: "${REDIS_URL:?Configure a Redis connection}"
: "${TEMPORAL_ADDRESS:?Configure a Temporal server}"
