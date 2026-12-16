#!/usr/bin/env bash
# Run the SQL tests in supabase/tests against the database named by PG*.
# Each test file wraps itself in a transaction and rolls back, so nothing stays.
# Every file is run, even after one fails; the failures are listed at the end
# and make the exit status 1. Each "ok" a test prints is one check.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${PGHOST:?Set the PG* connection variables first (see docs/install/)}"

failed=()
checks=0
files=0
for file in supabase/tests/*.sql; do
    echo "== $(basename "$file")"
    files=$((files + 1))
    status=0
    output=$(psql -X -q -v ON_ERROR_STOP=1 -f "$file" 2>&1) || status=$?
    [ -z "$output" ] || printf '%s\n' "$output"
    checks=$((checks + $(grep -c 'NOTICE:  ok' <<<"$output" || true)))
    [ "$status" -eq 0 ] || failed+=("$(basename "$file")")
done

if [ "${#failed[@]}" -gt 0 ]; then
    echo "FAILED: ${failed[*]} ($checks checks passed in the other files)" >&2
    exit 1
fi
echo "all tests passed: $checks checks in $files files"
