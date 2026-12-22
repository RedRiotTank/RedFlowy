# RedFlowy

**RedFlowy** is an independent, community-maintained fork of the open-source
[AppFlowy](https://github.com/AppFlowy-IO/AppFlowy) collaborative workspace,
consolidated into a single repository so the project can be built and evolved in
one place.

> RedFlowy is **not affiliated with, sponsored by, or endorsed by AppFlowy Pte. Ltd.**
> "AppFlowy" and the AppFlowy logo are trademarks of their respective owner and
> are referenced here only to credit the original project. RedFlowy does not use
> AppFlowy branding or logos in its product identity.

## Origin, credits and license

- Upstream project: <https://github.com/AppFlowy-IO/AppFlowy> (AGPL-3.0), with
  additional upstream packages cited in [UPSTREAM.md](UPSTREAM.md).
- Original code, documentation and assets remain © AppFlowy Pte. Ltd. and the
  AppFlowy contributors, under their original licenses. All original copyright
  notices and `LICENSE` files are preserved.
- RedFlowy modifications and original RedFlowy branding:
  © 2026 Alberto Plaza (RedRiotTank) and RedFlowy contributors.
- RedFlowy is distributed under the **GNU Affero General Public License v3.0**
  ([LICENSE](LICENSE)). Vendored editor, board and plugin packages are
  dual-licensed AGPL-3.0 / MPL-2.0 and are used here under AGPL-3.0; their own
  license files are kept next to their sources.
- Only open-source, AGPL-3.0/MPL-2.0 upstream code is included. No proprietary,
  commercial, enterprise or closed-source AppFlowy code is part of this
  repository (see [UPSTREAM.md](UPSTREAM.md) and [NOTICE.md](NOTICE.md)).

## Repository layout

```
frontend/                  Desktop app: Flutter + Rust backend (from AppFlowy)
apps/web/                  RedFlowy Web client (TypeScript, based on AppFlowy-Web)
services/server/           RedFlowy Server (Rust, based on legacy AppFlowy-Cloud)
deploy/                    Self-hosting Docker Compose stack and build scripts
third_party/
  appflowy-editor/         AppFlowy Editor (AGPL-3.0 / MPL-2.0)
  appflowy-board/          AppFlowy Board (AGPL-3.0 / MPL-2.0)
  appflowy-plugins/        AppFlowy Editor Plugins (AGPL-3.0 / MPL-2.0)
  appflowy-collab/         AppFlowy Collab crates (AGPL-3.0)
  appflowy-cloud/          Client-side libs only (AGPL-3.0, from legacy AppFlowy-Cloud)
LICENSE                    AGPL-3.0
NOTICE.md                  Attribution, copyright and trademark notice
UPSTREAM.md                Exact upstream revisions, licenses and changes
BUILD.md                   Build instructions for Linux desktop
```

## Branches and deployments

- `main` — stable maintenance branch. Pushes publish versioned container images
  to the GitHub Container Registry (`ghcr.io/redriottank/redflowy-server`,
  `ghcr.io/redriottank/redflowy-web`, `ghcr.io/redriottank/redflowy-gotrue`).
- `stage` — pre-release/testing branch. Pushes deploy automatically to the
  maintainer's staging/demo environment.
- `develop` — active development branch.

## Self-hosting

The quickest way to run your own RedFlowy instance is with the published
container images:

```bash
cd deploy/compose
cp .env.example .env
# edit .env with your public URL and passwords/secrets
docker compose --env-file .env pull
docker compose --env-file .env up -d
```

See [deploy/README.md](deploy/README.md) for the full self-hosting stack
(server + import worker + web + GoTrue + Postgres + Redis + MinIO), source builds, and
[BUILD.md](BUILD.md) for the Linux desktop build.

## Building

See [BUILD.md](BUILD.md). The current milestone is a reproducible Linux desktop
build (Flutter + Rust) from this single repository.

## Trademarks and brand assets

The AppFlowy name and logo belong to AppFlowy Pte. Ltd. and are not licensed for
use as RedFlowy branding. RedFlowy ships its own name, icon, splash screen and
wordmark. Source-level identifiers that still contain `appflowy`/`flowy` (Dart
package names, Rust crate names, URLs to upstream services, etc.) are kept for
build compatibility during the initial import and are being renamed gradually;
they do not indicate affiliation.
