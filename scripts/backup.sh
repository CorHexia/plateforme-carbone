#!/usr/bin/env bash
# Back up a self-hosted installation: the database, the files in Storage and the
# settings (.env, which holds the keys), into a new folder named by date and time.
#
#     SUPABASE_DIR=/opt/carbone/supabase ./scripts/backup.sh [folder for the backups]
#
# The folder defaults to ./backups. The newest KEEP backups (14 by default) are
# kept, older ones are deleted. It runs while the platform is in use: the database
# dump is one consistent picture of the moment it starts, the files are copied just
# after it. Run it at night, so nobody uploads a file between the two.
#
# What is in a backup folder:
#     database.dump       the whole database (pg_dump, custom format): the platform's data, the accounts
#                         and their authenticators, the files' list, the history
#     storage-files.tar.gz  the files (documents, pictures) of Storage (volumes/storage)
#     env                 Supabase's .env: the passwords and keys. Without them the
#                         accounts still sign in but nobody holds the old sessions; keep it as secret as a password
# Restore with scripts/restore.sh. Copy the backups off this server (another site, another provider).
set -euo pipefail

: "${SUPABASE_DIR:?Set SUPABASE_DIR to the Supabase project folder (the one with docker-compose.yml and .env)}"
[ -f "$SUPABASE_DIR/docker-compose.yml" ] && [ -f "$SUPABASE_DIR/.env" ] || { echo "backup: $SUPABASE_DIR is not a Supabase project folder" >&2; exit 1; }
SUPABASE_DIR=$(cd "$SUPABASE_DIR" && pwd)
keep=${KEEP:-14}

mkdir -p "${1:-backups}"
root=$(cd "${1:-backups}" && pwd)
umask 077
dest="$root/$(date +%Y%m%d-%H%M%S)"
mkdir "$dest"

cd "$SUPABASE_DIR"
echo "database -> $dest/database.dump"
# supabase_admin: the owner of Supabase's own schemas (auth, storage…). The password is in the container's environment.
docker compose exec -T db pg_dump -U supabase_admin -h localhost -d postgres --format=custom > "$dest/database.dump"

echo "files -> $dest/storage-files.tar.gz"
# Read by the Storage container itself: whatever the files' owner is on the server, it can read them.
docker compose exec -T storage tar -C /var/lib/storage -czf - . > "$dest/storage-files.tar.gz"

echo "settings -> $dest/env"
cp .env "$dest/env"

# Keep the newest $keep (only folders named like a backup are ever deleted).
count=0
for old in $(ls -1d "$root"/[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9] 2> /dev/null | sort -r); do
    count=$((count + 1))
    if [ "$count" -gt "$keep" ]; then
        rm -r "$old"
        echo "removed the old backup $(basename "$old")"
    fi
done
echo "backup done: $dest ($(du -sh "$dest" | cut -f1))"
