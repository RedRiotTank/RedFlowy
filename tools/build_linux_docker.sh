#!/usr/bin/env bash
# Build RedFlowy for Linux desktop inside a reproducible Debian 12 container.
# Usage: tools/build_linux_docker.sh [debug|release]
set -euo pipefail

MODE="${1:-debug}"
case "$MODE" in
  debug|release) ;;
  *) echo "Usage: $0 [debug|release]" >&2; exit 2 ;;
esac

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE="redflowy-builder:local"

docker build -t "$IMAGE" -f "$REPO_ROOT/tools/docker/Dockerfile.build" "$REPO_ROOT/tools/docker"

docker run --rm \
  -v "$REPO_ROOT:/work" \
  -v redflowy-builder-home:/home/builder \
  -w /work \
  -e CARGO_TARGET_DIR=/home/builder/target \
  -e CARGO_BUILD_JOBS=2 \
  -e TERM=xterm \
  "$IMAGE" bash -c '
set -euo pipefail
MODE="'"$MODE"'"
cd /work/frontend/appflowy_flutter
[ -f .env ] || cp dev.env .env
flutter pub get

cd /work/frontend
./scripts/code_generation/generate.sh

cd /work/frontend/rust-lib
cp dart-ffi/Cargo.toml /tmp/dart-ffi-Cargo.toml.bak
restore_cargo_toml() {
  cp /tmp/dart-ffi-Cargo.toml.bak /work/frontend/rust-lib/dart-ffi/Cargo.toml
}
trap restore_cargo_toml EXIT
sed -i "s/crate-type = \[\"staticlib\"\]/crate-type = [\"cdylib\"]/" dart-ffi/Cargo.toml

if [ "$MODE" = "release" ]; then
  CARGO_FLAGS="--release"
  TARGET_PROFILE="release"
  FLUTTER_FLAGS="--release"
else
  CARGO_FLAGS=""
  TARGET_PROFILE="debug"
  FLUTTER_FLAGS="--debug"
fi

CARGO_MAKE_WORKING_DIRECTORY=/work/frontend \
FLUTTER_FLOWY_SDK_PATH=appflowy_flutter/packages/appflowy_backend \
RUSTFLAGS="--cfg tokio_unstable" cargo build $CARGO_FLAGS \
  --package=dart-ffi --target x86_64-unknown-linux-gnu --features dart

cp "${CARGO_TARGET_DIR:-target}/x86_64-unknown-linux-gnu/${TARGET_PROFILE}/libdart_ffi.so" \
  /work/frontend/appflowy_flutter/linux/flutter/dart_ffi/libdart_ffi.so
restore_cargo_toml
trap - EXIT

cd /work/frontend/appflowy_flutter
flutter build linux $FLUTTER_FLAGS

echo "Build finished: frontend/appflowy_flutter/build/linux/x64/${TARGET_PROFILE}/bundle"
'
