#!/bin/sh
# Applies pending migrations (idempotent, guarded by Prisma's advisory lock), then starts the API.
# Set RUN_MIGRATIONS=false when a separate job runs them (e.g. the `migrate` service in compose).
set -e
if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL is not set in this container. In Coolify: Environment Variables, add DATABASE_URL and make it available at runtime, then redeploy." >&2
  exit 1
fi
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  node /app/node_modules/prisma/build/index.js migrate deploy
fi
exec node dist/main.js
