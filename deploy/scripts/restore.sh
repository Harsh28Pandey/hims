#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <path-to-backup.sql.gz>" >&2
  exit 1
fi

BACKUP_FILE="$1"
if [ ! -f "$BACKUP_FILE" ]; then
  echo "Backup file not found: $BACKUP_FILE" >&2
  exit 1
fi

if [ -f .env ]; then
  set -a
  source .env
  set +a
fi

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
PG_SERVICE="${PG_SERVICE:-postgres}"
PG_USER="${POSTGRES_USER:-hims_user}"
PG_DB="${POSTGRES_DB:-hims_db}"

docker compose -f "$COMPOSE_FILE" exec -T "$PG_SERVICE" \
  psql -U "$PG_USER" -d "$PG_DB" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"

gunzip -c "$BACKUP_FILE" | docker compose -f "$COMPOSE_FILE" exec -T "$PG_SERVICE" \
  psql -U "$PG_USER" -d "$PG_DB" --set ON_ERROR_STOP=on

echo "Database restored from $BACKUP_FILE"
