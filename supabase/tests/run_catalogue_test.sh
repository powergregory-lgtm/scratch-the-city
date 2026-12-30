#!/usr/bin/env bash
# Disposable catalogue DB regression test. Never connects to Supabase.
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FIXTURE="$ROOT/supabase/tests/catalogue_fixture.sql"
REWARDS="$ROOT/supabase/migrations/202612280006_rewards_and_achievements.sql"
UNDO="$ROOT/supabase/migrations/202612280008_undo_completion.sql"
RETURN="$ROOT/supabase/migrations/202612280008_return_memory_to_list.sql"
MIGRATION="$ROOT/supabase/migrations/202612300010_catalogue_and_personal_lists_foundation.sql"
TESTS="$ROOT/supabase/tests/catalogue_regression.sql"
DB="stc_catalogue_fixture"

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "A running Docker engine is needed for this isolated test."
  echo "Do not substitute your main Supabase database."
  exit 1
fi
for file in "$FIXTURE" "$REWARDS" "$UNDO" "$RETURN" "$MIGRATION" "$TESTS"; do
  if [[ ! -f "$file" ]]; then
    echo "Missing test input: $file"
    exit 1
  fi
done

# A unique ephemeral password, isolated network, no host ports, no project env
# variables, no host database mounts. The container is removed on exit.
PASSWORD="$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"
CID=""
cleanup() {
  if [[ -n "$CID" ]]; then
    docker rm -f "$CID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT
echo "Starting isolated PostgreSQL 17 container (may download the image)..."
CID="$(docker run --rm -d --network none \
  --name "stc-catalogue-fixture-$$-$RANDOM" \
  -e POSTGRES_DB="$DB" -e POSTGRES_PASSWORD="$PASSWORD" \
  postgres:17-alpine)"
unset PASSWORD

READY=0
for ((attempt=1; attempt<=60; attempt++)); do
  # The TCP probe only checks loopback inside this container, not the host.
  if docker exec "$CID" pg_isready -h 127.0.0.1 -U postgres -d "$DB" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done
if [[ "$READY" != 1 ]]; then
  echo "Disposable database did not initialize."
  docker logs "$CID" --tail 30 >&2 || true
  exit 1
fi

run_sql() {
  docker exec -i "$CID" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$DB" < "$1"
}
echo "Creating synthetic legacy schema..."
run_sql "$FIXTURE"
echo "Applying original rewards and memory-return SQL from the repository..."
run_sql "$REWARDS"
run_sql "$UNDO"
run_sql "$RETURN"
echo "Applying the actual catalogue migration in the disposable database..."
run_sql "$MIGRATION"
echo "Running permission and historical-data regression assertions..."
run_sql "$TESTS"
echo "PASS: disposable catalogue migration test completed."
echo "No main database connection was made."
