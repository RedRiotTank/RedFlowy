# Self-hosting RedFlowy

RedFlowy can be self-hosted as a small Docker Compose stack:

- `apps/web` — RedFlowy Web (AGPL-3.0, based on pinned AppFlowy-Web source)
- `services/server` — RedFlowy Server (AGPL-3.0, based on legacy open-source
  AppFlowy-Cloud) + GoTrue (AppFlowy-IO/auth, MIT)
- `deploy/compose` — server + import worker + web + GoTrue + Postgres + Redis +
  MinIO + internal nginx

## Branches

- `main` — stable maintenance branch. Pushes publish prebuilt images to GitHub
  Container Registry:
  - `ghcr.io/redriottank/redflowy-server:latest`
  - `ghcr.io/redriottank/redflowy-web:latest`
  - `ghcr.io/redriottank/redflowy-gotrue:latest`
  Version tags pushed as `vX.Y.Z` also publish `X.Y.Z`, `X.Y`, `latest` and the
  commit SHA tag.
- `stage` — pre-release/testing branch; pushes deploy automatically to the
  maintainer's staging/demo environment.
- `develop` — active development branch.

## Quick start with prebuilt images (recommended)

You do **not** need to build anything. The Compose file references the public
GHCR images and configures the web client at container startup from the values
in `.env`.

### What runs

RedFlowy is made of two RedFlowy application images plus the supporting
services already wired in `deploy/compose/docker-compose.yml`:

| Service | Image | Purpose |
| --- | --- | --- |
| `server` | `ghcr.io/redriottank/redflowy-server:latest` | RedFlowy API + WebSocket collaboration server |
| `web` | `ghcr.io/redriottank/redflowy-web:latest` | RedFlowy Web client (runtime-configured, works on any domain) |
| `worker` | `ghcr.io/redriottank/redflowy-server:latest` (runs `appflowy_worker`) | Background import worker that processes Notion Markdown+CSV ZIP imports |
| `gotrue` | `ghcr.io/redriottank/redflowy-gotrue:latest` | Authentication service |
| `postgres`, `redis`, `minio`, `nginx` | standard open-source images | Database, streams, file storage, internal reverse proxy |

### Copy-paste install (no repo clone needed)

```bash
mkdir -p redflowy && cd redflowy
curl -fsSLO https://raw.githubusercontent.com/RedRiotTank/RedFlowy/main/deploy/compose/docker-compose.yml
curl -fsSLO https://raw.githubusercontent.com/RedRiotTank/RedFlowy/main/deploy/compose/nginx.conf
curl -fsSLO https://raw.githubusercontent.com/RedRiotTank/RedFlowy/main/deploy/compose/.env.example
mv .env.example .env
# Edit .env: set APPFLOWY_BASE_URL / APPFLOWY_WS_BASE_URL and strong passwords/secrets.
$EDITOR .env
# The nginx service joins this external reverse-proxy network; create it once if needed.
docker network inspect proxy_net >/dev/null 2>&1 || docker network create proxy_net
docker compose --env-file .env pull
docker compose --env-file .env up -d
```

Then point your TLS reverse proxy (Caddy, Traefik, Nginx Proxy Manager, etc.) at
`redflowy-nginx:80` with WebSocket upgrade enabled and caching disabled.

Or, if you already cloned the repository:

```bash
cd deploy/compose
cp .env.example .env
$EDITOR .env
docker network inspect proxy_net >/dev/null 2>&1 || docker network create proxy_net
docker compose --env-file .env pull
docker compose --env-file .env up -d
```

To pin a stable release, set the image tags explicitly in `.env` (for example
`REDFLOWY_SERVER_IMAGE=ghcr.io/redriottank/redflowy-server:v0.1.0`,
`REDFLOWY_WEB_IMAGE=ghcr.io/redriottank/redflowy-web:v0.1.0`,
`REDFLOWY_GOTRUE_IMAGE=ghcr.io/redriottank/redflowy-gotrue:v0.1.0`) or use
the moving `:latest` tag.

### Using the images in your own Compose stack

If you already run Postgres, Redis, MinIO and GoTrue, add the two RedFlowy
application services to your own Compose file and copy the environment blocks
for `server` and `web` from `deploy/compose/docker-compose.yml` (the full file is
the reference configuration):

```yaml
services:
  server:
    image: ghcr.io/redriottank/redflowy-server:latest
    restart: unless-stopped
    environment:
      # Copy the complete `server` environment block from deploy/compose/docker-compose.yml
      # (database URL, Redis URI, GoTrue/JWT, S3/MinIO, APPFLOWY_BASE_URL, etc.)
      APPFLOWY_BASE_URL: https://redflowy.example.com
      # ...

  web:
    image: ghcr.io/redriottank/redflowy-web:latest
    restart: unless-stopped
    environment:
      APPFLOWY_BASE_URL: https://redflowy.example.com
      APPFLOWY_GOTRUE_BASE_URL: https://redflowy.example.com/gotrue
      APPFLOWY_WS_BASE_URL: wss://redflowy.example.com/ws/v2
    # Put your reverse proxy in front of web:80, and route:
    # /        -> web:80
    # /api     -> server:8000
    # /ws      -> server:8000 (WebSocket upgrade)
    # /gotrue/ -> gotrue:9999
```

The web image does not bake the domain into the build: it reads
`APPFLOWY_BASE_URL`, `APPFLOWY_GOTRUE_BASE_URL` and `APPFLOWY_WS_BASE_URL` from
its environment at startup, so the same image works on every server/domain.

Set `APPFLOWY_BASE_URL` and `APPFLOWY_WS_BASE_URL` to the public URL where
RedFlowy will be served (web, API, GoTrue and WebSocket all live under the same
origin), plus strong passwords/secrets for Postgres, GoTrue and MinIO. The web
image reads these values at container startup, so the same published image can
be used on any domain without rebuilding.

Put your TLS reverse proxy in front of `redflowy-nginx:80` (Caddy, Traefik,
Nginx Proxy Manager, etc.) and point your domain at it. For Nginx Proxy Manager,
create a proxy host with WebSocket upgrade enabled and caching disabled.

## Build images from source

```bash
deploy/build-images.sh
```

This builds `redflowy-gotrue:local`, `redflowy-server:local` and
`redflowy-web:local` from source. The server and web builds can take a while on
first run. Then set the image overrides in `deploy/compose/.env`:

```env
REDFLOWY_GOTRUE_IMAGE=redflowy-gotrue:local
REDFLOWY_SERVER_IMAGE=redflowy-server:local
REDFLOWY_WEB_IMAGE=redflowy-web:local
```

and start the stack:

```bash
docker compose --env-file .env up -d
```

`build-images.sh` bakes the URL settings into the web build when the
`APPFLOWY_BASE_URL` / `APPFLOWY_WS_BASE_URL` environment variables are set; the
runtime configuration generated by the container still takes precedence.

Startup order:

1. `postgres` becomes healthy.
2. `gotrue` runs its auth migrations and creates the admin user.
3. `server` applies RedFlowy Server SQL migrations and starts on the internal
   network (`server:8000`).
4. `web` serves the RedFlowy Web SPA (`web:80`).
5. `nginx` exposes everything on port 80 inside the compose network
   (`redflowy-nginx`):
   - `/` → web
   - `/api` → server
   - `/ws` → server WebSocket
   - `/gotrue/` → GoTrue
   - `/minio-api/` → MinIO presigned URLs

## Connect the desktop app

The RedFlowy desktop app can connect to the same origin. In self-hosted cloud
mode configure the backend URL (`https://your-domain`) / GoTrue URL
(`https://your-domain/gotrue`) / WebSocket URL (`wss://your-domain/ws/v2`).
Desktop local mode works without any server.

## Data and backups

Named volumes:

- `redflowy_postgres_data` (or `REDFLOWY_PG_VOLUME`) — Postgres data
- `redflowy_minio_data` (or `REDFLOWY_MINIO_VOLUME`) — uploaded files/attachments

Back up both; configuration lives in `.env` and `nginx.conf`.
