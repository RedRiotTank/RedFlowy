# Building RedFlowy (Linux desktop)

RedFlowy currently targets **Linux desktop** (Flutter + Rust). The pinned
toolchain versions match the upstream snapshots:

- Flutter **3.27.4** (Dart 3.6.x bundled)
- Rust **1.85.0** with `rustfmt` and `clippy`
- `protoc-gen-dart` 21.1.2 (`dart pub global activate protoc_plugin 21.1.2`)
- Debian 12 / Ubuntu 22.04+ build dependencies

## Option A — reproducible Docker build (recommended)

The repository ships the builder image definition in
`tools/docker/Dockerfile.build` and a driver script:

```bash
# debug build (fastest, good for iterating)
tools/build_linux_docker.sh debug

# release build
tools/build_linux_docker.sh release
```

The driver mounts the repository at `/work` and stores Cargo's target directory
inside the container (`CARGO_TARGET_DIR=/home/builder/target`), so the host
checkout stays small. Output bundle:

```
frontend/appflowy_flutter/build/linux/x64/debug/bundle/RedFlowy
frontend/appflowy_flutter/build/linux/x64/release/bundle/RedFlowy
```

## Option B — native Linux build

Install the system dependencies (Debian/Ubuntu):

```bash
sudo apt-get update
sudo apt-get install -y \
  build-essential clang cmake ninja-build pkg-config \
  libgtk-3-dev libsqlite3-dev libssl-dev libcurl4-openssl-dev \
  libkeybinder-3.0-dev libnotify-dev libmpv-dev libzstd-dev librocksdb-dev \
  libclang-dev llvm-dev liblzma-dev libstdc++-12-dev protobuf-compiler \
  xdg-user-dirs rsync python3
```

Install Flutter 3.27.4 (<https://docs.flutter.dev/release/archive>), Rust via
rustup (`rustup toolchain install 1.85.0 --component rustfmt clippy`), then:

```bash
export PATH="$HOME/.pub-cache/bin:$PATH"
dart pub global activate protoc_plugin 21.1.2
flutter config --enable-linux-desktop

# Flutter dependencies + generated sources
cd frontend/appflowy_flutter
cp dev.env .env
flutter pub get
cd ..
./scripts/code_generation/generate.sh

# Rust backend (cdylib for Linux)
cd rust-lib
cp dart-ffi/Cargo.toml /tmp/dart-ffi-Cargo.toml.bak
restore_cargo_toml() { cp /tmp/dart-ffi-Cargo.toml.bak "$1/dart-ffi/Cargo.toml"; }
RUST_LIB_DIR="$PWD"
trap 'restore_cargo_toml "$RUST_LIB_DIR"' EXIT
sed -i 's/crate-type = \["staticlib"\]/crate-type = ["cdylib"]/' dart-ffi/Cargo.toml
CARGO_MAKE_WORKING_DIRECTORY="$PWD/.." \
FLUTTER_FLOWY_SDK_PATH=appflowy_flutter/packages/appflowy_backend \
RUSTFLAGS="--cfg tokio_unstable" cargo build \
  --package=dart-ffi --target x86_64-unknown-linux-gnu --features dart
cp target/x86_64-unknown-linux-gnu/debug/libdart_ffi.so \
  ../appflowy_flutter/linux/flutter/dart_ffi/libdart_ffi.so
restore_cargo_toml "$RUST_LIB_DIR"
trap - EXIT

# Flutter desktop bundle
cd ../appflowy_flutter
flutter build linux --debug
# or: flutter build linux --release (use cargo build --release above)
```

The bundled executable is
`frontend/appflowy_flutter/build/linux/x64/<debug|release>/bundle/RedFlowy`.

## What the build fetches from the network

- Dart packages from pub.dev and the third-party Git repositories pinned in
  `frontend/appflowy_flutter/pubspec.lock`.
- Rust crates from crates.io and the third-party Git repositories pinned in
  `frontend/rust-lib/Cargo.lock` (e.g. `langchain-rust`, `rocksdb`).

All AppFlowy-origin dependencies required to build (`appflowy-editor`,
`appflowy-board`, `appflowy-plugins`, `appflowy-collab` and the AGPL client
libraries from `appflowy-cloud`) are vendored under `third_party/` and resolved
through local paths.
