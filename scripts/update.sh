#!/usr/bin/env bash
# Update a self-hosted installation from GitHub: back up, get the new version,
# apply its migrations, rebuild the web container and restart what changed.
#
#     SUPABASE_DIR=/opt/carbone/supabase ./scripts/update.sh [--no-pull] [--no-backup]
#
# Run it from the platform's folder (the clone of the repository). --no-pull when the
# new version is already in the folder (copied by hand), --no-backup to skip the backup
# (do not, unless you made one a minute ago). The order matters: the migrations come
# before the new pages, so the pages never find a database older than they expect, and
# a migration that fails stops everything before anything else changes.
# It does not update Supabase itself: that is Supabase's own update.sh (docs/install/).
set -euo pipefail
cd "$(dirname "$0")/.."

: "${SUPABASE_DIR:?Set SUPABASE_DIR to the Supabase project folder (the one with docker-compose.yml and .env)}"
pull=1
backup=1
for arg in "$@"; do
    case "$arg" in
        --no-pull) pull=0 ;;
        --no-backup) backup=0 ;;
        *) echo "update: unknown option $arg" >&2; exit 1 ;;
    esac
done

if [ "$backup" = 1 ]; then
    echo "== backup"
    ./scripts/backup.sh "${BACKUP_DIR:-backups}"
fi

if [ "$pull" = 1 ]; then
    echo "== new version from GitHub"
    git pull --ff-only
fi

echo "== migrations"
# shellcheck disable=SC1091
( . scripts/db-env.sh && ./scripts/db-apply.sh )

echo "== web container"
cd "$SUPABASE_DIR"
docker compose build web
# Recreates only what changed (the web container, and Auth when the e-mail templates did).
docker compose up -d --wait
echo "update done. Open the platform and check that it loads and that you can sign in."
