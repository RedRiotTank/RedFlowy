#!/bin/sh
set -eu

OUT="/usr/share/nginx/html/runtime-config.js"

json_escape() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

BASE_URL="$(json_escape "${APPFLOWY_BASE_URL:-}")"
GOTRUE_URL="$(json_escape "${APPFLOWY_GOTRUE_BASE_URL:-}")"
WS_URL="$(json_escape "${APPFLOWY_WS_BASE_URL:-}")"

cat > "$OUT" <<CONFIG
window.__REDFLOWY_CONFIG__ = {
  baseUrl: "${BASE_URL}",
  gotrueUrl: "${GOTRUE_URL}",
  wsUrl: "",
  wsV2Url: "${WS_URL}"
};
CONFIG
