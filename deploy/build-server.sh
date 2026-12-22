#!/usr/bin/env bash
# Build the RedFlowy Server image with a persistent Cargo cache container.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVER_DIR="$REPO_ROOT/services/server"
BUILDER="redflowy-server-build"
IMAGE="${REDFLOWY_SERVER_IMAGE:-redflowy-server:local}"

SERVER_DIR="$(readlink -f "$SERVER_DIR")"
# Always recreate the helper container so it never keeps a stale bind mount
# after the GitHub Actions workspace is recreated by actions/checkout.
docker rm -f "$BUILDER" >/dev/null 2>&1 || true
docker volume create redflowy-server-target >/dev/null
docker volume create redflowy-server-cargo >/dev/null
# Ensure the nested mount point exists owned by the runner user; otherwise
# Docker creates it as root on the bind mount and checkout cleanup fails.
mkdir -p "$SERVER_DIR/target"
docker run -d --name "$BUILDER" \
  -v "$SERVER_DIR:/src" \
  -v redflowy-server-target:/src/target \
  -v redflowy-server-cargo:/usr/local/cargo \
  -w /src \
  rust:1.86-bookworm sleep infinity >/dev/null
docker exec "$BUILDER" bash -c '
  set -e
  apt-get update >/dev/null
  apt-get install -y --no-install-recommends \
    build-essential protobuf-compiler libprotobuf-dev lld clang pkg-config \
    libssl-dev git ca-certificates >/dev/null
'

docker exec "$BUILDER" bash -c '
  set -e
  cd /src
  SQLX_OFFLINE=true PROTOC_INCLUDE=/usr/include CARGO_BUILD_JOBS=3 \
  CARGO_NET_GIT_FETCH_WITH_CLI=true CARGO_REGISTRIES_CRATES_IO_PROTOCOL=sparse \
  cargo build --release --bin appflowy_cloud
  SQLX_OFFLINE=true PROTOC_INCLUDE=/usr/include CARGO_BUILD_JOBS=3 \
  CARGO_NET_GIT_FETCH_WITH_CLI=true CARGO_REGISTRIES_CRATES_IO_PROTOCOL=sparse \
  cargo build --release -p appflowy-worker --bin appflowy_worker
'

CTX="$(mktemp -d)"
trap 'rm -rf "$CTX"' EXIT
docker cp "$BUILDER:/src/target/release/appflowy_cloud" "$CTX/appflowy_cloud"
docker cp "$BUILDER:/src/target/release/appflowy_worker" "$CTX/appflowy_worker"
cp -a "$SERVER_DIR/migrations" "$CTX/migrations"
cp "$SERVER_DIR/Dockerfile.runtime" "$CTX/Dockerfile"
docker build -t "$IMAGE" "$CTX"

echo "Built RedFlowy Server image: $IMAGE"
