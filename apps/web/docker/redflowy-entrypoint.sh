#!/bin/sh
set -eu
/usr/local/bin/redflowy-runtime-config.sh
exec /docker-entrypoint.sh "$@"
