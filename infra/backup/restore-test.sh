#!/bin/bash
# Proves a backup can be restored: decrypts it into a throwaway Postgres container
# and checks the tables. Never touches the live database.
#   infra/backup/restore-test.sh <backup.dump.age> <age-private-key-file>
set -euo pipefail

file=${1:?usage: restore-test.sh <backup.dump.age> <age-private-key-file>}
key=${2:?usage: restore-test.sh <backup.dump.age> <age-private-key-file>}
name=pwa-audio-restore-test-$$
trap 'docker rm -fv "$name" >/dev/null 2>&1 || true' EXIT

docker run -d --name "$name" -e POSTGRES_PASSWORD=test postgres:16-alpine >/dev/null
# The image starts a temporary server first; only the final one listens on TCP.
for _ in $(seq 60); do
	docker exec "$name" pg_isready -q -h 127.0.0.1 -U postgres && break
	sleep 1
done

age -d -i "$key" "$file" |
	docker exec -i "$name" pg_restore -U postgres -d postgres --no-owner --exit-on-error

sql() { docker exec "$name" psql -U postgres -Atc "$1"; }
for table in users entitlements payment_events; do
	echo "$table: $(sql "select count(*) from $table") rows"
done
[[ $(sql 'select count(*) from drizzle.__drizzle_migrations') -gt 0 ]]
echo 'restore test passed'
