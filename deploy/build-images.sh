#!/usr/bin/env bash
# Build RedFlowy self-host images from this monorepo.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

docker build -f "$REPO_ROOT/services/server/docker/gotrue/Dockerfile" \
  -t "${REDFLOWY_GOTRUE_IMAGE:-redflowy-gotrue:local}" \
  "$REPO_ROOT/services/server/docker/gotrue"

"$REPO_ROOT/deploy/build-server.sh"

: "${APPFLOWY_BASE_URL:?APPFLOWY_BASE_URL is required to build the web client}"
: "${APPFLOWY_WS_BASE_URL:?APPFLOWY_WS_BASE_URL is required to build the web client}"
WS_BASE="${APPFLOWY_WS_BASE_URL%/v2}"

docker build -f "$REPO_ROOT/apps/web/Dockerfile.redflowy" \
  --build-arg VERSION="${APPFLOWY_WEB_VERSION:-redflowy-local}" \
  --build-arg AF_BASE_URL="$APPFLOWY_BASE_URL" \
  --build-arg AF_GOTRUE_URL="$APPFLOWY_BASE_URL/gotrue" \
  --build-arg AF_WS_URL="$WS_BASE/v1" \
  --build-arg AF_WS_V2_URL="$APPFLOWY_WS_BASE_URL" \
  -t "${REDFLOWY_WEB_IMAGE:-redflowy-web:local}" \
  "$REPO_ROOT/apps/web"

echo "Built RedFlowy images:"
echo "  ${REDFLOWY_GOTRUE_IMAGE:-redflowy-gotrue:local}"
echo "  ${REDFLOWY_SERVER_IMAGE:-redflowy-server:local}"
echo "  ${REDFLOWY_WEB_IMAGE:-redflowy-web:local}"
