#!/usr/bin/env bash
# Usage: restore.sh <timestamp|latest|/local/folder> [--yes]
# DESTRUCTIVE: replaces the database and /data/secure-files.
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-$HERE/.env}"
cd "$HERE"; dc() { docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" "$@"; }
SRC="${1:?usage: restore.sh <timestamp|latest|folder> [--yes]}"; YES="${2:-}"

if [ -d "$SRC" ] && [ -f "$SRC/db.dump" ]; then
  DIR="$SRC"
else
  if [ -z "${BACKUP_REMOTE:-}" ]; then
    BACKUP_REMOTE="$(grep -E '^BACKUP_REMOTE=' "$ENV_FILE" | tail -1 | cut -d= -f2-)"
  fi
  [ -n "$BACKUP_REMOTE" ] || { echo "BACKUP_REMOTE not set" >&2; exit 1; }
  RCLONE=0; [[ "$BACKUP_REMOTE" == *:* && ! "$BACKUP_REMOTE" =~ ^[A-Za-z]:[\\/] ]] && RCLONE=1
  if [ "$SRC" = latest ]; then
    if [ $RCLONE = 1 ]; then SRC="$(rclone lsf --dirs-only "$BACKUP_REMOTE" | tr -d / | sort | tail -1)"
    else SRC="$(ls -1 "$BACKUP_REMOTE" | sort | tail -1)"; fi
    [ -n "$SRC" ] || { echo "no backups found" >&2; exit 1; }
  fi
  DIR="$(mktemp -d)"; trap 'rm -rf "$DIR"' EXIT
  if [ $RCLONE = 1 ]; then rclone copy "$BACKUP_REMOTE/$SRC" "$DIR"; else cp "$BACKUP_REMOTE/$SRC"/* "$DIR/"; fi
fi
[ -s "$DIR/db.dump" ] && [ -s "$DIR/secure-files.tar.gz" ] || { echo "backup incomplete in $DIR" >&2; exit 1; }

echo "Will OVERWRITE database and secure-files with backup '$SRC'."
if [ "$YES" != "--yes" ]; then read -r -p "Type 'yes' to continue: " A; [ "$A" = yes ] || { echo aborted; exit 1; }; fi

dc stop api
dc up -d db
until dc exec -T db sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"' >/dev/null 2>&1; do sleep 1; done
dc exec -T db sh -c 'pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < "$DIR/db.dump"
dc run --rm --no-deps -T -u root --entrypoint sh api -c \
  'find /data/secure-files -mindepth 1 -delete && tar xzf - -C /data/secure-files && chown -R 1000:1000 /data/secure-files' < "$DIR/secure-files.tar.gz"
dc up -d api
echo "restore OK"
