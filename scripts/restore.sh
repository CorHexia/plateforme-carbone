#!/usr/bin/env bash
# Restore a backup made by scripts/backup.sh into a self-hosted installation:
# the database and the files in Storage are REPLACED by the backup's.
#
#     SUPABASE_DIR=/opt/carbone/supabase ./scripts/restore.sh backups/20261213-020000
#
# For a new server: install Supabase and the platform as the guide says (up to and
# including "docker compose up -d", with the .env from the backup's "env" file so that
# the keys are the same), do NOT apply the migrations, then run this. For an existing
# installation it puts it back to the state of the backup (what was done since is lost).
# The migrations the platform has had since the backup are applied afterwards with
# scripts/db-apply.sh.
set -euo pipefail

: "${SUPABASE_DIR:?Set SUPABASE_DIR to the Supabase project folder (the one with docker-compose.yml and .env)}"
backup=${1:?Give the backup folder, e.g. backups/20261213-020000}
[ -f "$backup/database.dump" ] && [ -f "$backup/storage-files.tar.gz" ] || { echo "restore: $backup is not a backup folder (database.dump, storage-files.tar.gz)" >&2; exit 1; }
[ -f "$SUPABASE_DIR/docker-compose.yml" ] && [ -f "$SUPABASE_DIR/.env" ] || { echo "restore: $SUPABASE_DIR is not a Supabase project folder" >&2; exit 1; }
backup=$(cd "$backup" && pwd)
SUPABASE_DIR=$(cd "$SUPABASE_DIR" && pwd)

echo "This replaces the database and the files of the installation in $SUPABASE_DIR by the backup $backup."
if [ "${YES:-}" != 1 ]; then
    read -r -p "Type yes to go on: " answer
    [ "$answer" = yes ] || { echo "nothing done"; exit 1; }
fi

cd "$SUPABASE_DIR"
# Nothing may write while the database is replaced. The database stays up; its own services and the web container stop.
services=$(docker compose ps --services --status running | grep -vx db || true)
# shellcheck disable=SC2086 # one word per service
[ -z "$services" ] || docker compose stop $services

echo "database <- $backup/database.dump"
# --clean --if-exists: every object of the dump replaces the one of the same name (the schemas of Auth and Storage
# too: their tables come back with the accounts and the files' list). The grants come back with them.
# pg_restore reports what Supabase's own extensions and roles already have; the full report is kept in restore.log.
log="$backup/restore.log"
docker compose exec -T db pg_restore -U supabase_admin -h localhost -d postgres --clean --if-exists < "$backup/database.dump" > "$log" 2>&1 || true
echo "  $(grep -c 'error:' "$log" || true) messages in $log: the ones about extensions, roles or objects that already exist are normal"

echo "files <- $backup/storage-files.tar.gz"
# A one-off container of the Storage image (the service itself is stopped), on the same files.
docker compose run --rm --no-deps -T --entrypoint sh storage -c 'find /var/lib/storage -mindepth 1 -delete && tar -C /var/lib/storage -xzf -' < "$backup/storage-files.tar.gz"

docker compose up -d --wait
echo "restore done. Check: sign in, open a document."
