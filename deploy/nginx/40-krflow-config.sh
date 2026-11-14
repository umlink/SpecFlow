#!/bin/sh
set -eu

# Render only these placeholders; nginx variables such as $uri stay literal.
export REQUIREMENT_PREVIEW_ORIGIN="${REQUIREMENT_PREVIEW_ORIGIN:-}"
# Same-origin preview reuses the main virtual host; a second server_name would shadow it.
if [ -n "$REQUIREMENT_PREVIEW_ORIGIN" ] && [ "$REQUIREMENT_PREVIEW_ORIGIN" != "${APP_ORIGIN:-}" ]; then
  if ! printf '%s' "$REQUIREMENT_PREVIEW_ORIGIN" | grep -Eq '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$'; then
    echo 'REQUIREMENT_PREVIEW_ORIGIN must be an exact HTTPS origin without a path' >&2
    exit 1
  fi
  REQUIREMENT_PREVIEW_HOST="${REQUIREMENT_PREVIEW_ORIGIN#https://}"
  export REQUIREMENT_PREVIEW_HOST="${REQUIREMENT_PREVIEW_HOST%%:*}"
  envsubst '${REQUIREMENT_PREVIEW_HOST}' < /etc/krflow/requirement-preview.conf.template > /var/run/requirement-preview.conf
else
  : > /var/run/requirement-preview.conf
fi
envsubst '${REQUIREMENT_PREVIEW_ORIGIN}' < /etc/krflow/nginx.conf.template > /var/run/nginx.conf
