#!/usr/bin/env bash
# Daily backup: pg_dump + secure-files tar -> timestamped dir -> $BACKUP_REMOTE (rclone remote:path, or plain local path).
# Env: ENV_FILE (default deploy/.env), COMPOSE_PROJECT_NAME, BACKUP_LOCAL_DIR (default /var/backups/erp), KEEP_REMOTE_DAYS (30), KEEP_LOCAL (2)
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-$HERE/.env}"
cd "$HERE"; dc() { docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" "$@"; }

if [ -z "${BACKUP_REMOTE:-}" ]; then
  BACKUP_REMOTE="$(grep -E '^BACKUP_REMOTE=' "$ENV_FILE" | tail -1 | cut -d= -f2-)"
fi
[ -n "$BACKUP_REMOTE" ] || { echo "BACKUP_REMOTE not set" >&2; exit 1; }
LOCAL_DIR="${BACKUP_LOCAL_DIR:-/var/backups/erp}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$LOCAL_DIR/$TS"
mkdir -p "$OUT"

echo "[$TS] pg_dump"
dc exec -T db sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$OUT/db.dump"
echo "[$TS] secure-files"
dc exec -T api tar czf - -C /data/secure-files . > "$OUT/secure-files.tar.gz"
# fail on empty/corrupt artifacts before shipping them
[ -s "$OUT/db.dump" ] || { echo "empty db.dump" >&2; exit 1; }
gzip -t < "$OUT/secure-files.tar.gz"

echo "[$TS] upload -> $BACKUP_REMOTE/$TS"
if [[ "$BACKUP_REMOTE" == *:* && ! "$BACKUP_REMOTE" =~ ^[A-Za-z]:[\\/] ]]; then
  rclone copy "$OUT" "$BACKUP_REMOTE/$TS"
  rclone delete --min-age "${KEEP_REMOTE_DAYS:-30}d" "$BACKUP_REMOTE"
  rclone rmdirs --leave-root "$BACKUP_REMOTE"
else # plain local path fallback (no rclone)
  mkdir -p "$BACKUP_REMOTE/$TS"
  cp "$OUT"/* "$BACKUP_REMOTE/$TS/"
  find "$BACKUP_REMOTE" -mindepth 1 -maxdepth 1 -type d -mtime "+${KEEP_REMOTE_DAYS:-30}" -exec rm -rf {} +
fi

# keep only the last N local copies (timestamp names sort chronologically)
ls -1d "$LOCAL_DIR"/*/ | sort | head -n -"${KEEP_LOCAL:-2}" | xargs -r rm -rf
echo "[$TS] backup OK"
