#!/usr/bin/env bash
# A throwaway Supabase (database, Auth, Storage) in Docker, to apply every
# migration and run the SQL checks of supabase/tests on a database that holds
# nothing real: the way for anyone to check the platform's access rules
# without touching their own data.
#
#     ./scripts/test-stack.sh              start it, apply the migrations, run the checks, remove it
#     ./scripts/test-stack.sh --keep       the same, but leave it running afterwards (to look around)
#     ./scripts/test-stack.sh up           start it and wait until it is ready
#     ./scripts/test-stack.sh apply        apply the migrations it has not seen yet
#     ./scripts/test-stack.sh test         run the checks
#     ./scripts/test-stack.sh psql         a psql session on it
#     ./scripts/test-stack.sh down         remove it and its data
#
# Needs Docker with Compose and psql (PostgreSQL's command-line client).
# It listens on 127.0.0.1:55432; TEST_DB_PORT=55600 ./scripts/test-stack.sh picks another port.
# The connection settings are its own, whatever PG* variables are set in the
# shell: it can never reach another database. See selfhost/test-stack/.
set -euo pipefail
cd "$(dirname "$0")/.."

for tool in docker psql; do
    command -v "$tool" > /dev/null || { echo "test-stack: $tool is not installed (see docs/install/)" >&2; exit 1; }
done

compose=(docker compose -f selfhost/test-stack/docker-compose.yml)
export TEST_DB_PORT="${TEST_DB_PORT:-55432}"

# The throwaway database's own settings. Anything the shell holds for another
# database (PGSERVICE, PGPASSFILE…) is dropped first.
unset PGSERVICE PGSERVICEFILE PGPASSFILE PGOPTIONS PGSSLROOTCERT PGSSLCERT PGSSLKEY
export PGHOST=127.0.0.1 PGPORT="$TEST_DB_PORT" PGUSER=postgres PGPASSWORD=test-only-password PGDATABASE=postgres PGSSLMODE=disable

up() {
    "${compose[@]}" up -d
    echo -n "waiting for the database, Auth and Storage to be ready"
    for _ in $(seq 1 90); do
        # Auth and Storage create their schemas (auth.*, storage.*) the first time they start.
        if "${compose[@]}" exec -T auth wget -q -O /dev/null http://localhost:9999/health 2> /dev/null &&
            "${compose[@]}" exec -T storage wget -q -O /dev/null http://storage:5000/status 2> /dev/null; then
            echo " ready"
            return 0
        fi
        echo -n "."
        sleep 2
    done
    echo
    echo "test-stack: not ready after 3 minutes. See: ${compose[*]} logs" >&2
    return 1
}

down() { "${compose[@]}" down --volumes --remove-orphans; }

mode=${1:-all}
case "$mode" in
    up) up ;;
    apply) ./scripts/db-apply.sh ;;
    test) ./scripts/db-test.sh ;;
    psql) exec psql ;;
    down) down ;;
    all | --keep)
        [ "$mode" = --keep ] || trap down EXIT
        up
        ./scripts/db-apply.sh
        ./scripts/db-test.sh
        ;;
    *)
        sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
        exit 1
        ;;
esac
