#!/usr/bin/env bash
# Apply the migrations in supabase/migrations that the database has not seen yet.
#
# Connection comes from the standard PG* variables (PGHOST, PGPORT, PGUSER,
# PGPASSWORD, PGDATABASE, PGSSLMODE). Each migration runs in one transaction
# and is recorded in supabase_migrations.schema_migrations, the table the
# Supabase CLI uses, so `supabase db push` stays compatible later.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${PGHOST:?Set the PG* connection variables first (see docs/install/)}"

psql -X -q -v ON_ERROR_STOP=1 <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
    version text primary key,
    statements text[],
    name text
);
SQL

applied=$(psql -X -A -t -c "select version from supabase_migrations.schema_migrations")

for file in supabase/migrations/*.sql; do
    base=$(basename "$file" .sql)
    version=${base%%_*}
    name=${base#*_}
    if grep -qx "$version" <<<"$applied"; then
        continue
    fi
    echo "applying $base"
    psql -X -q -v ON_ERROR_STOP=1 --single-transaction \
        -f "$file" \
        -c "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$name')"
done

echo "migrations up to date"
