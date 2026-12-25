#!/usr/bin/env sh
# Restore a backup made by backup.sh. DESTRUCTIVE for the target database: it drops and recreates objects.
# Rehearse it on a staging stack first (see docs/OPERATIONS.md, "Restore drill").
# Usage: infra/backup/restore.sh /srv/backups/alocamio 20261225T020000Z
set -eu
COMPOSE="docker compose -f $(dirname "$0")/../docker-compose.prod.yml"
DIR="${1:?backup directory}"
STAMP="${2:?backup stamp, e.g. 20261225T020000Z}"
( cd "$DIR" && sha256sum -c "SHA256SUMS-$STAMP" )

printf 'Restore %s into the running stack? Type RESTORE to continue: ' "$STAMP"
read -r answer
[ "$answer" = "RESTORE" ] || { echo "aborted"; exit 1; }

$COMPOSE stop api web
$COMPOSE exec -T postgres pg_restore -U alocamio -d alocamio --clean --if-exists --no-owner < "$DIR/db-$STAMP.dump"
$COMPOSE run --rm --no-deps -T --entrypoint sh api -c 'rm -rf /data/uploads/* && tar -C /data -xzf -' < "$DIR/uploads-$STAMP.tar.gz"
$COMPOSE up -d migrate api web
echo "restore ok: $STAMP"
