# Upstream provenance

RedFlowy was assembled on 2026-12-22 by Alberto Plaza (RedRiotTank) from the
following pinned upstream revisions. Every source file imported from upstream
keeps its original contents unless listed under "Changes made by RedFlowy".

| Component | Upstream repository | Pinned revision | License | Location in RedFlowy |
|---|---|---|---|---|
| AppFlowy (Flutter app + Rust backend) | <https://github.com/AppFlowy-IO/AppFlowy> | `8fcee27d9bd93aad4ee0191d5d8d915d6a9a4e93` (main, 2026-10-28) | AGPL-3.0 | `frontend/`, `README.md` (replaced), root files |
| AppFlowy Editor | <https://github.com/AppFlowy-IO/appflowy-editor> | `470c4e77c71b63f693ce0923a927afcd667d6f3b` | AGPL-3.0 / MPL-2.0 (dual) | `third_party/appflowy-editor/` |
| AppFlowy Board | <https://github.com/AppFlowy-IO/appflowy-board> | `e8317c0d1af8d23dc5707b02ea43864536b6de91` | AGPL-3.0 / MPL-2.0 (dual) | `third_party/appflowy-board/` |
| AppFlowy Editor Plugins | <https://github.com/AppFlowy-IO/AppFlowy-plugins> | `4efcff720ed01dd4d0f5f88a9f1ff6f79f423caa` | AGPL-3.0 / MPL-2.0 (dual) | `third_party/appflowy-plugins/` |
| AppFlowy Collab | <https://github.com/AppFlowy-IO/AppFlowy-Collab> | `4dfccefb9e4fd35240107b93fb4b5966295b452e` | AGPL-3.0 | `third_party/appflowy-collab/` |
| AppFlowy Cloud (client libraries subset) | <https://github.com/AppFlowy-IO/AppFlowy-Cloud> | `592f644a24beb159d45f25a4cabc34621ef7382c` | AGPL-3.0 | `third_party/appflowy-cloud/` |

The AppFlowy Cloud revision is the legacy open-source repository that AppFlowy
itself states is governed by its original AGPL-3.0 license. Only the following
client-side libraries were copied (the dependency closure of `client-api`,
`client-api-entity` and `workspace-template` used by the desktop Rust backend):

- `libs/client-api`
- `libs/client-api-entity`
- `libs/workspace-template`
- `libs/app-error`
- `libs/appflowy-ai-client`
- `libs/client-websocket`
- `libs/collab-rt-entity`
- `libs/collab-rt-protocol`
- `libs/database-entity`
- `libs/gotrue`
- `libs/gotrue-entity`
- `libs/infra`
- `libs/shared-entity`

Excluded from AppFlowy Cloud: all server services (`services/`), `admin_frontend`,
`migrations/`, `src/` server binary, Docker/NGINX/deployment files, `xtask`,
`email_template`, and any code from the closed-source commercial repositories
(`AppFlowy-SelfHost-Commercial` and the proprietary cloud server). A trimmed
`third_party/appflowy-cloud/Cargo.toml` workspace manifest was written to
declare only these vendored libraries and the workspace dependency versions they
use, copied from the same upstream revision.

Third-party dependencies are not vendored; they are fetched at build time from
pub.dev, crates.io and their own public git repositories under the versions
pinned by `frontend/appflowy_flutter/pubspec.lock` and
`frontend/rust-lib/Cargo.lock`. This includes user forks referenced by upstream
such as `LucasXu0/*`, `Xazin/flutter_calendar_view`,
`jamesblasco/modal_bottom_sheet`, `leanflutter/window_manager`,
`appflowy/langchain-rust` (MIT), and `rust-rocksdb/rust-rocksdb`.

## Changes made by RedFlowy

Date: 2026-12-22. Author: Alberto Plaza (RedRiotTank).

1. **Single-repository consolidation (no GitHub forks of upstream repos).**
   Imported the pinned snapshots above into this one repository. Removed
   upstream `.git` metadata; upstream history remains available at the URLs and
   commit hashes above.

2. **Local dependency paths instead of upstream Git URLs.**
   - `frontend/appflowy_flutter/pubspec.yaml`:
     `appflowy_board`, `appflowy_editor` and `appflowy_editor_plugins` now use
     `path:` entries pointing to `third_party/`.
   - `frontend/rust-lib/Cargo.toml`:
     `client-api`, `client-api-entity` and `workspace-template` point to
     `third_party/appflowy-cloud/libs/...`; the `collab*` crates in
     `[patch.crates-io]` point to `third_party/appflowy-collab/...`.
   - Lockfiles were regenerated to match the local paths.

3. **Rebranding (brand and logos).**
   - Replaced AppFlowy logo/icon/splash assets with original RedFlowy artwork:
     flowy icon set (`app_logo*.svg`), `assets/images/flowy_logo*.svg`,
     `redflowy_launch_splash.jpg` (renamed from `appflowy_launch_splash.jpg`),
     Linux packaging logo, web favicons/icons, Android launchers, iOS/macOS app
     icons and launch images, and the Windows `.ico`.
   - Changed visible product metadata: `PRODUCT_NAME=RedFlowy` in
     `frontend/Makefile.toml`; Linux `BINARY_NAME=RedFlowy`,
     `APPLICATION_ID=io.redflowy.redflowy`, GTK window title, DEB/RPM metadata
     and maintainer/URL; `description` in the Flutter `pubspec.yaml`; and the
     `appName` translation string in every locale file.
   - Renamed the splash image reference
     `frontend/appflowy_flutter/lib/user/presentation/screens/splash_screen.dart`.
   - Internal identifiers (`name: appflowy` Dart package, Rust crate/package
     names, `io.appflowy.*` platform identifiers outside Linux, `appflowy-flutter`
     URI scheme, upstream service URLs, some UI strings and docs) are retained
     for the initial compile milestone and are pending a follow-up rename. They
     are identifiers only and do not assert official affiliation.

4. **Attribution and license compliance.**
   - Kept the upstream AGPL-3.0 `LICENSE` unchanged.
   - Kept every vendored component's original `LICENSE` and `README`.
   - Added `NOTICE.md` and this `UPSTREAM.md` documenting origin, copyright,
     licenses, exact commits and modifications.
   - Replaced the root `README.md` with RedFlowy information and explicit
     non-affiliation/trademark statements; the original upstream README is
     preserved verbatim for attribution at `doc/UPSTREAM_README.md`.

5. **Self-contained local demo and CI (2026-12-22).**
   - `frontend/appflowy_flutter/dev.env` sets `AUTHENTICATOR_TYPE=0` so the
     default build runs in local/offline mode instead of pointing at the
     upstream AppFlowy Cloud beta.
   - Added `.github/workflows/demo.yml` to rebuild the Linux bundle and
     redeploy the public demo on every push to `main` (self-hosted runner).
   - The inherited upstream workflows are disabled in GitHub repository
     settings (their files are left unchanged for provenance).

6. **Build reproducibility fix (2026-12-22).** Force-added upstream-tracked
   files that upstream's own `.gitignore` patterns would otherwise hide on a
   fresh import (`frontend/rust-lib/.cargo/config.toml`,
   `frontend/rust-lib/flowy-sqlite/.env`, the tracked `mr-IN.json` translation
   asset) and the generated Rust protobuf/event sources under
   `frontend/rust-lib/*/src/protobuf`, `frontend/rust-lib/*/resources/proto`,
   `third_party/appflowy-collab/collab-entity/src/proto/collab.rs` and
   `third_party/appflowy-cloud/libs/collab-rt-entity/src/realtime_proto.rs`, so
   clean checkouts and cached CI builds compile deterministically.

No proprietary or commercial AppFlowy code was copied. No upstream source file
outside the paths listed above was removed, except AppFlowy-branded logo assets
that were replaced in place (or renamed as noted) and the unused upstream logo
images under `doc/imgs/` (`appflowy-logo-*.svg`, `appflowy_title_and_logo.png`,
`howtostar.gif`), removed to avoid using upstream trademarks.
