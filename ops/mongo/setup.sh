#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
secrets="${MONGO_SECRETS_DIR:-$HOME/miku-mongo}"

umask 077
mkdir -p "$secrets"
chmod 700 "$secrets"
[ -s "$secrets/keyfile" ] || openssl rand -base64 756 > "$secrets/keyfile"
[ -s "$secrets/admin-password" ] || openssl rand -hex 32 > "$secrets/admin-password"
[ -s "$secrets/miku-password" ] || openssl rand -hex 32 > "$secrets/miku-password"
[ -s "$secrets/migrate-password" ] || openssl rand -hex 32 > "$secrets/migrate-password"
chmod 600 "$secrets/keyfile" "$secrets/admin-password" "$secrets/miku-password" "$secrets/migrate-password"

printf 'MONGO_SECRETS_DIR=%s\n' "$secrets" > "$here/.env"

docker compose -f "$here/compose.yml" up -d --wait
docker compose -f "$here/compose.yml" exec -T mongo mongosh --quiet --file /ops/init.js

if [ -f "$repo/.env" ] && grep -q '^LOCAL_MONGO_URI=' "$repo/.env"; then
    echo "LOCAL_MONGO_URI already in .env, left as it is"
else
    printf '\nLOCAL_MONGO_URI=mongodb://miku:%s@127.0.0.1:27017/sekai?replicaSet=rs0&authSource=sekai\n' \
        "$(cat "$secrets/miku-password")" >> "$repo/.env"
    echo "LOCAL_MONGO_URI added to .env"
fi

if [ -f "$repo/.env" ] && grep -q '^MIGRATE_MONGO_URI=' "$repo/.env"; then
    echo "MIGRATE_MONGO_URI already in .env, left as it is"
else
    printf '\nMIGRATE_MONGO_URI=mongodb://miku-migrate:%s@127.0.0.1:27017/sekai?replicaSet=rs0&authSource=sekai\n' \
        "$(cat "$secrets/migrate-password")" >> "$repo/.env"
    echo "MIGRATE_MONGO_URI added to .env"
fi
