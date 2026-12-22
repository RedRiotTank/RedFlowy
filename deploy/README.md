# Self-hosting RedFlowy

This directory contains the open-source self-hosting stack for RedFlowy:

- `apps/web` — RedFlowy Web (AGPL-3.0, based on the pinned AppFlowy-Web source)
- `services/server` — RedFlowy Server (AGPL-3.0, based on the legacy open-source AppFlowy-Cloud source) + GoTrue (AppFlowy-IO/auth, MIT)
- `deploy/compose` — Docker Compose stack for server + web + GoTrue + Postgres + Redis + MinIO + internal nginx

## Build images

```bash
deploy/build-images.sh
```

This builds `redflowy-gotrue:local`, `redflowy-server:local` and `redflowy-web:local` from source. The server and web builds can take a while on first run.

## Configure

```bash
cd deploy/compose
cp .env.example .env
$EDITOR .env
```

Set `APPFLOWY_BASE_URL` and `APPFLOWY_WS_BASE_URL` to the public URL where RedFlowy will be served (web, API, GoTrue and WebSocket all live under the same origin), plus strong passwords/secrets for Postgres, GoTrue and MinIO.

## Run

```bash
docker compose --env-file .env up -d
```

Startup order:

1. `postgres` becomes healthy.
2. `gotrue` runs its auth migrations and creates the admin user.
3. `migrate` applies RedFlowy Server SQL migrations once each (tracked in `_redflowy_schema_migrations`).
4. `server` starts on the internal network (`server:8000`).
5. `web` serves the RedFlowy Web SPA (`web:80`).
6. `nginx` exposes everything on port 80 inside the compose network (`redflowy-nginx`):
   - `/` → web
   - `/api` → server
   - `/ws` → server WebSocket
   - `/gotrue/` → GoTrue
   - `/minio-api/` → MinIO presigned URLs

Put your TLS reverse proxy in front of `redflowy-nginx:80` (Caddy, Traefik, Nginx Proxy Manager, etc.) and point your domain at it. For Nginx Proxy Manager, create a proxy host with WebSocket upgrade enabled and caching disabled.

## Connect the desktop app

The RedFlowy desktop app can connect to the same origin. In self-hosted cloud mode configure the backend URL (`https://your-domain`) / GoTrue URL (`https://your-domain/gotrue`) / WebSocket URL (`wss://your-domain/ws/v2`). Desktop local mode works without any server.

## Data and backups

Named volumes:

- `redflowy_demo_postgres_data` (or `REDFLOWY_PG_VOLUME`) — Postgres data
- `redflowy_demo_minio_data` (or `REDFLOWY_MINIO_VOLUME`) — uploaded files/attachments

Back up both; configuration lives in `.env` and `nginx.conf`.
