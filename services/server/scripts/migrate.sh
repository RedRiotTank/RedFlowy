#!/usr/bin/env bash
# Apply RedFlowy Server SQL migrations once each, tracking applied versions.
set -euo pipefail

: "${APPFLOWY_DATABASE_URL:?APPFLOWY_DATABASE_URL is required}"
MIGRATIONS_DIR="${REDFLOWY_MIGRATIONS_DIR:-/app/migrations}"

psql "$APPFLOWY_DATABASE_URL" -v ON_ERROR_STOP=1 -c \
  "CREATE TABLE IF NOT EXISTS _redflowy_schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());"

shopt -s nullglob
for file in "$MIGRATIONS_DIR"/*.sql; do
  version="$(basename "$file")"
  applied="$(psql "$APPFLOWY_DATABASE_URL" -tAc "SELECT 1 FROM _redflowy_schema_migrations WHERE version = '$version'")"
  if [ "$applied" != "1" ]; then
    echo "Applying migration $version"
    if grep -qE 'CONCURRENTLY' "$file"; then
      psql "$APPFLOWY_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$file"
    else
      psql "$APPFLOWY_DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction -f "$file"
    fi
    psql "$APPFLOWY_DATABASE_URL" -v ON_ERROR_STOP=1 -c \
      "INSERT INTO _redflowy_schema_migrations(version) VALUES ('$version');"
  fi
done
echo "Migrations complete."
