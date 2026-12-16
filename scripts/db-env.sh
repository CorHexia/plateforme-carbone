# Source this file (do not run it) to point psql and the db:* scripts at the
# database of a self-hosted installation, from the .env of its Supabase folder:
#
#     ( export SUPABASE_DIR=/opt/carbone/supabase; . scripts/db-env.sh && ./scripts/db-apply.sh )
#
# The database listens on 127.0.0.1 only (DB_HOST_PORT, 5432 by default), so this
# works on the server itself, or through an SSH tunnel:  ssh -L 5432:127.0.0.1:5432 server
# The password is read from the .env and held in the shell's environment only: it
# is not written anywhere and not shown. For Supabase Cloud, set the PG* variables
# yourself instead (see docs/install/).

: "${SUPABASE_DIR:?Set SUPABASE_DIR to the Supabase project folder (the one with docker-compose.yml and .env)}"

# One setting of the .env, without sourcing the file (it is not shell syntax: values may hold spaces).
_pc_env() {
    local line
    line=$(grep -m1 "^$1=" "$SUPABASE_DIR/.env" 2> /dev/null) || return 0
    line=${line#*=}
    line=${line%\"}
    line=${line#\"}
    printf '%s' "$line"
}

_pc_password=$(_pc_env POSTGRES_PASSWORD)
if [ -z "$_pc_password" ]; then
    echo "db-env: POSTGRES_PASSWORD not found in $SUPABASE_DIR/.env" >&2
    unset _pc_password
    return 1 2> /dev/null || exit 1
fi

unset PGSERVICE PGSERVICEFILE PGPASSFILE PGOPTIONS
export PGHOST=127.0.0.1
export PGPORT="$(_pc_env DB_HOST_PORT)"
export PGPORT="${PGPORT:-5432}"
export PGUSER=postgres
export PGDATABASE=postgres
export PGPASSWORD="$_pc_password"
export PGSSLMODE=disable
unset _pc_password
unset -f _pc_env
