#!/usr/bin/env sh
# Nightly backup: a compressed custom-format pg_dump plus the private uploads volume (local storage driver).
# With STORAGE_DRIVER=s3, enable bucket versioning/replication at the provider instead of the tar step.
# Usage (on the host):  BACKUP_DIR=/srv/backups/alocamio infra/backup/backup.sh
# Keep copies OFF the server too (encrypted). Retention: KEEP_DAYS (default 14).
set -eu
COMPOSE="docker compose -f $(dirname "$0")/../docker-compose.prod.yml"
BACKUP_DIR="${BACKUP_DIR:?set BACKUP_DIR}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
umask 077

$COMPOSE exec -T postgres pg_dump -U alocamio -d alocamio -Fc --no-owner > "$BACKUP_DIR/db-$STAMP.dump"
$COMPOSE exec -T api tar -C /data -czf - uploads > "$BACKUP_DIR/uploads-$STAMP.tar.gz"
( cd "$BACKUP_DIR" && sha256sum "db-$STAMP.dump" "uploads-$STAMP.tar.gz" > "SHA256SUMS-$STAMP" )

find "$BACKUP_DIR" -type f -mtime +"$KEEP_DAYS" \( -name 'db-*.dump' -o -name 'uploads-*.tar.gz' -o -name 'SHA256SUMS-*' \) -delete
echo "backup ok: $BACKUP_DIR/*-$STAMP"
