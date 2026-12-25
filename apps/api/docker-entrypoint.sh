#!/bin/sh
# Applies pending migrations (idempotent, guarded by Prisma's advisory lock), then starts the API.
# Set RUN_MIGRATIONS=false when a separate job runs them (e.g. the `migrate` service in compose).
set -e
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  node /app/node_modules/prisma/build/index.js migrate deploy
fi
exec node dist/main.js
