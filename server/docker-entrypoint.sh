#!/bin/sh
set -e

if [ -n "$DATABASE_URL" ] && [ "${AUTO_MIGRATE:-true}" = "true" ]; then
  echo "[photobooth] Synchronizing Prisma schema..."
  cd /app/server && bunx prisma db push --skip-generate || echo "[photobooth] Warning: prisma db push failed, continuing..."
  cd /app
fi

exec "$@"
