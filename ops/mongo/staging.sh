#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
env_file="${1:?usage: ops/mongo/staging.sh <the staging .env>}"
[ -f "$env_file" ] || { echo "No file $env_file" >&2; exit 1; }
[ -f "$here/.env" ] || { echo "Run this from the checkout that ran ops/mongo/setup.sh" >&2; exit 1; }
. "$here/.env"
secrets="${MONGO_SECRETS_DIR:?}"
[ "$(readlink -f "$env_file")" != "$(readlink -f "$here/../../.env")" ] ||
    { echo "That is this checkout's own .env. Give the one staging runs with" >&2; exit 1; }

umask 077
for name in staging-password staging-migrate-password; do
    [ -s "$secrets/$name" ] || openssl rand -hex 32 > "$secrets/$name"
done

docker compose -f "$here/compose.yml" exec -T mongo mongosh --quiet --file /ops/staging.js < /dev/null

address() {
    printf '%s=mongodb://%s:%s@127.0.0.1:27017/sekai_staging?replicaSet=rs0&authSource=sekai_staging\n' \
        "$1" "$2" "$(cat "$secrets/$3")"
}
next="$(mktemp)"
trap 'rm -f "$next"' EXIT
grep -vE '^(LOCAL_|MIGRATE_)?MONGO_URI=' "$env_file" > "$next" || true
[ -z "$(tail -c 1 "$next")" ] || echo >> "$next"
address MONGO_URI miku-staging staging-password >> "$next"
address MIGRATE_MONGO_URI miku-staging-migrate staging-migrate-password >> "$next"
cat "$next" > "$env_file"
echo "MONGO_URI and MIGRATE_MONGO_URI in $env_file now open sekai_staging"
