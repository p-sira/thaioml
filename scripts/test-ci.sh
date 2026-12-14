#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
export CI=1 DATABASE_URL=''

run_backend() (
  # Match CI's PostgreSQL service without using a developer's database.
  container=$(docker run --rm -d -p 127.0.0.1::5432 \
    -e POSTGRES_USER=thaioml_test -e POSTGRES_PASSWORD=thaioml_test \
    -e POSTGRES_DB=snomed_ingestion_test postgres:17)
  trap 'docker stop "$container" >/dev/null' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  attempts=0
  until docker exec "$container" pg_isready -h 127.0.0.1 -U thaioml_test -d snomed_ingestion_test >/dev/null; do
    attempts=$((attempts + 1))
    if [ "$attempts" -ge 60 ]; then
      echo 'Disposable PostgreSQL did not become ready.' >&2
      exit 1
    fi
    sleep 1
  done
  address=$(docker port "$container" 5432/tcp)
  export SNOMED_TEST_DATABASE_URL="postgresql+psycopg://thaioml_test:thaioml_test@$address/snomed_ingestion_test"
  cd backend
  uv run pytest
)

# With no arguments, run the complete local CI suite.
[ "$#" -gt 0 ] || set -- backend webapp e2e
for suite do
  case "$suite" in
    backend) run_backend ;;
    webapp) (cd webapp && npm run test -- --maxWorkers=4) ;;
    e2e) npm run test:e2e -- --project=chromium --reporter=line --retries=0 ;;
    *) echo "Unknown test suite: $suite" >&2; exit 2 ;;
  esac
done
