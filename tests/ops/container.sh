#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
repository="${1:?usage: tests/ops/container.sh <image repository>}"
new="$(git rev-parse HEAD)"
old="$(git rev-parse HEAD^)"
work="$(mktemp -d)"
mongo_port=27117
redis_port=6399
api_port=2099
registry_port=5999
stalled_port=5998

cleanup() {
    for service in api bot; do
        MIKU_IMAGE="$repository:$new" docker compose -f ops/miku/compose.yml logs --tail 5 "$service" 2> /dev/null || true
    done
    MIKU_IMAGE="$repository:$new" docker compose -f ops/miku/compose.yml down --volumes --timeout 5 > /dev/null 2>&1 || true
    docker rm --force --volumes miku-test-mongo miku-test-redis miku-test-load miku-test-registry miku-test-stalled > /dev/null 2>&1 || true
    rm -rf "$work" ops/miku/.env ops/miku/.releases ops/miku/.lock ops/miku/.approvals ops/miku/.passed
}
[ ! -e ops/miku/.env ] || { echo "ops/miku/.env exists: run this in a clean checkout" >&2; exit 1; }
trap cleanup EXIT

step() { printf '\n== %s\n' "$*"; }
expect() { [ "$2" = "$3" ] || { echo "FAILED $1: expected '$3', got '$2'" >&2; exit 1; }; echo "ok  $1"; }
get() { curl --silent --output /dev/null --write-out '%{http_code}' "http://127.0.0.1:$api_port$1"; }
image_of() { docker inspect --format '{{.Config.Image}}' "$(docker ps --quiet --filter "name=miku-test-$1-")"; }

step "Databases"
docker run --detach --name miku-test-mongo --network host \
    mongo:8.0.38@sha256:9441accde1ef1963cd2c03f8b375d0e68fd0eec1ee087fb5735a4a688023e4f4 \
    mongod --replSet rs0 --bind_ip 127.0.0.1 --port "$mongo_port" > /dev/null
docker run --detach --name miku-test-redis --network host \
    redis:8.4-alpine@sha256:c64b96d6536e15e0ab770ad32fd52e8022ba87cd2c3bcc97c031e50a75176ad3 \
    redis-server --bind 127.0.0.1 --port "$redis_port" > /dev/null
for _ in $(seq 60); do
    docker exec miku-test-mongo mongosh --quiet --port "$mongo_port" --eval \
        "try { rs.status() } catch { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:$mongo_port' }] }) }; quit(db.hello().isWritablePrimary ? 0 : 1)" \
        > /dev/null 2>&1 && break
    sleep 1
done

mkdir "$work/backups" "$work/copies"
sed -e "s|^MONGO_URI=.*|MONGO_URI=mongodb://127.0.0.1:$mongo_port/sekai_staging?replicaSet=rs0|" \
    -e "s|^PORT=.*|PORT=$api_port|" -e 's|^API_WORKERS=.*|API_WORKERS=2|' \
    -e "s|^REDIS_URL=.*|REDIS_URL=redis://127.0.0.1:$redis_port|" \
    -e 's|^BOT_TOKEN=.*|BOT_TOKEN=a-token-that-discord-refuses|' -e 's|^GUILD_ID=.*|GUILD_ID=100000000000000001|' \
    -e 's|^BOT_HEALTH_PORT=.*|BOT_HEALTH_PORT=2098|' \
    -e "s|^BACKUP_DIR=.*|BACKUP_DIR=$work/backups|" -e "s|^BACKUP_COPY_DIR=.*|BACKUP_COPY_DIR=$work/copies|" \
    .env.example > "$work/app.env"
chmod 600 "$work/app.env"
cat > ops/miku/.env <<TEXT
MIKU_REPOSITORY=$repository
MIKU_STACK=miku-test
MIKU_ENV_FILE=$work/app.env
MIKU_USER=$(id -u):$(id -g)
MIKU_TIMEZONE=Asia/Kolkata
MIKU_BACKUP_DIR=$work/backups
MIKU_BACKUP_COPY_DIR=$work/copies
TEXT

step "Image"
in_image() { docker run --rm --entrypoint sh "$repository:$new" -c "$1"; }
expect "runs without root" "$(in_image 'id -u')" 1000
expect "holds no .env" "$(in_image 'find /app -path /app/node_modules -prune -o -name ".env*" -print')" ''
expect "uses jemalloc" "$(in_image 'grep -q libjemalloc /proc/self/maps && echo yes')" yes
expect "has the docs" "$(in_image 'test -s docs/.vitepress/dist/index.html && echo yes')" yes

step "Pulling from a registry on this machine"
near="127.0.0.1:$registry_port/miku"
docker run --detach --name miku-test-registry --network host --env "REGISTRY_HTTP_ADDR=127.0.0.1:$registry_port" \
    registry:3.1.4@sha256:41d26afe8fcc6a4207477775043700b6a3af939268b9d5b44b8af9bd6aeef2c0 > /dev/null
docker run --detach --name miku-test-stalled --network host "$repository:$new" -e \
    "require('node:net').createServer(() => {}).listen($stalled_port, '127.0.0.1')" > /dev/null
for _ in $(seq 30); do
    curl --silent --output /dev/null "http://127.0.0.1:$registry_port/v2/" && break
    sleep 1
done
docker tag "$repository:$old" "$near:$old"
docker push --quiet "$near:$old" > /dev/null
docker image rm "$repository:$old" "$near:$old" > /dev/null
stalled="$(MIKU_PULL_FROM="127.0.0.1:$stalled_port/miku" MIKU_PULL_SECONDS=5 ops/miku/miku rehearse "$old" 2>&1)" &&
    { echo "FAILED: ran an image it could not pull" >&2; exit 1; }
expect "a stalled pull stops" "$(grep -c "^Stopped pulling 127.0.0.1:$stalled_port/miku:$old after 5 seconds" <<< "$stalled")" 1
expect "then the main registry is tried" "$(grep -c "trying $repository" <<< "$stalled")" 1
MIKU_PULL_FROM="$near" ops/miku/miku rehearse "$old" > /dev/null 2>&1 || true
expect "the image has the name a deploy uses" "$(docker image inspect --format found "$repository:$old")" found
expect "and no other" "$(docker image ls --quiet "$near")" ''

step "A release with pending migrations"
if ops/miku/miku deploy "$old" --only api; then echo "FAILED: deployed over pending migrations" >&2; exit 1; fi
MIKU_IMAGE="$repository:$old" ops/miku/miku migrate up
expect "the backup is on the host" "$(find "$work/backups" -name manifest.json | wc -l)" 1

step "First API"
ops/miku/miku deploy "$old" --only api
expect "API is ready" "$(get /health/ready)" 200
expect "docs are served" "$(get /api/v1/docs/)" 200
api="$(docker ps --quiet --filter name=miku-test-api-)"
expect "local time" "$(docker exec "$api" date +%z)" +0530
expect "root filesystem is read-only" "$(docker exec "$api" sh -c 'touch /app/x 2> /dev/null || echo refused')" refused

step "Swaps under load"
docker run --detach --name miku-test-load --network host "$repository:$new" -e "
    const http = require('node:http');
    const agent = new http.Agent({ keepAlive: true, maxSockets: 20 });
    const seen = { ok: 0, failed: 0 };
    let running = true;
    const one = () => new Promise((done) => {
        http.get({ agent, host: '127.0.0.1', port: $api_port, path: '/health/ready' }, (res) => {
            res.resume().on('end', () => { seen[res.statusCode === 200 ? 'ok' : 'failed'] += 1; setTimeout(done, 5); });
        }).on('error', () => { seen.failed += 1; done(); });
    });
    const all = Promise.all(Array.from({ length: 20 }, async () => { while (running) await one(); }));
    process.on('SIGTERM', async () => { running = false; await all; console.log(seen.ok, seen.failed); process.exit(0); });
" > /dev/null
sleep 2
ops/miku/miku deploy "$new" --only api
expect "the new image serves" "$(image_of api)" "$repository:$new"
ops/miku/miku deploy "$old" --only api
docker stop miku-test-load > /dev/null
read -r ok failed <<< "$(docker logs miku-test-load)"
echo "$ok answered, $failed failed across two swaps"
[ "$ok" -gt 1000 ] && [ $((failed * 1000)) -le "$ok" ] || { echo "FAILED: more than 0.1% of requests failed" >&2; exit 1; }

step "A bot that cannot start"
if ops/miku/miku deploy "$new"; then echo "FAILED: deployed a broken bot" >&2; exit 1; fi
expect "the API went back" "$(image_of api)" "$repository:$old"
expect "API is still ready" "$(get /health/ready)" 200

step "Rollback"
ops/miku/miku rollback --only api
expect "the release before serves" "$(image_of api)" "$repository:$new"
expect "API is ready after it" "$(get /health/ready)" 200

mongo() { docker exec miku-test-mongo mongosh --quiet --port "$mongo_port" sekai_staging --eval "$1" > /dev/null; }
mongo 'db.migrations.insertOne({ _id: "9999-newer", appliedAt: new Date(), ms: 1, backup: "none" })'
if ops/miku/miku rollback --only api; then echo "FAILED: rolled back past a migration" >&2; exit 1; fi
mongo 'db.migrations.deleteOne({ _id: "9999-newer" })'

step "Images kept for going back"
another="$repository:$(printf '%040d' 1)"
docker tag "$repository:$old" "$another"
docker tag "$repository:$old" "miku-other:$old"
unused="$repository:$(printf '%040d' 2)"
docker build --quiet --label unused=yes --tag "$unused" - <<< "FROM $repository:$old" > /dev/null
printf '%s\n' "$repository:$old" "$unused" "$another" "$repository:$new" "$another" "$repository:$new" "$another" "$repository:$new" \
    > ops/miku/.releases
ops/miku/miku deploy "$new" --only api
expect "another stack's release is kept" "$(docker image inspect --format found "$repository:$old")" found
expect "an unused release is removed" "$(docker image ls --quiet "$unused")" ''
docker image rm "$another" "miku-other:$old" "miku-test:$(printf '%040d' 1)" > /dev/null

step "Approval"
mkdir -p "$work/staging/ops/miku"
export MIKU_STAGING="$work/staging"
refused() {
    local output
    output="$(ops/miku/miku "${@:2}" 2>&1)" && { echo "FAILED: accepted $*" >&2; exit 1; }
    grep -qF "$1" <<< "$output" || { echo "FAILED: expected '$1', got: $output" >&2; exit 1; }
    echo "ok  $1"
}
commit_on_new() { git -c user.name=test -c user.email=test@example.com commit-tree "$1" -p "$new" -m "$2"; }
export GIT_INDEX_FILE="$work/index"
git read-tree "$new"
git update-index --cacheinfo "100644,$(git show "$new:package.json" |
    sed 's/^  "version": .*/  "version": "999.0.0",/' | git hash-object -w --stdin),package.json"
release="$(commit_on_new "$(git write-tree)" "a release")"
unset GIT_INDEX_FILE
ordinary="$(commit_on_new "$new^{tree}" "an ordinary merge")"
docker tag "$repository:$new" "$repository:$release"
refused "is not approved" deploy "$release" --only api
refused "has not passed on staging" approve "$release"
printf '%s\n' "$release" "$ordinary" > "$work/staging/ops/miku/.passed"
refused "Staging has moved on since" approve "$release"
refused "is not a release" approve "$ordinary"
refused "takes a name without spaces" approve "$release" --by "a b"
printf '%s\n' "$release" >> "$work/staging/ops/miku/.passed"
ops/miku/miku approve "$release" --by someone
refused "is not approved" deploy "$old" --only api
ops/miku/miku deploy "$release" --only api
refused "takes a reason" deploy "$old" --without-approval --only api
ops/miku/miku deploy "$old" --only api --without-approval "staging is down"
expect "both are on record" "$(cut -d' ' -f2- ops/miku/.approvals)" "$release approved by someone
$old without approval, by $(id -un): staging is down"
expect "what a release needs" "$(ops/miku/miku changes "$release" | head -n 1 | cut -d' ' -f1)" Checks:
ops/miku/miku rollback --only api
expect "going back needs no approval" "$(image_of api)" "$repository:$release"
unset MIKU_STAGING

step "Commands"
ops/miku/miku backup > /dev/null
expect "backups and copies" "$(find "$work/backups" -name manifest.json | wc -l) $(find "$work/copies" -name manifest.json | wc -l)" "2 1"
expect "backups belong to this user" "$(find "$work/backups" ! -user "$(id -u)" | wc -l)" 0
ops/miku/miku staging reset > /dev/null
expect "sample members" "$(docker exec miku-test-mongo mongosh --quiet --port "$mongo_port" sekai_staging --eval 'db.users.countDocuments()')" 8
expect "a rehearsal" "$(ops/miku/miku rehearse | tail -n 1 | tr -d '\r')" 'This release has no new migrations'
if ops/miku/miku smoke; then echo "FAILED: smoke passed without a bot" >&2; exit 1; fi
if ops/miku/miku check; then echo "FAILED: check passed without a bot" >&2; exit 1; fi
expect "a failed check is not a pass" "$(cat ops/miku/.passed 2> /dev/null || true)" ''
ops/miku/miku restart-check > /dev/null 2>&1 && { echo "FAILED: an unknown command passed" >&2; exit 1; }
ops/miku/miku stop
expect "a clean stop" "$(docker ps --all --filter name=miku-test-api- --format '{{.Status}}' | cut -d' ' -f1-2)" 'Exited (0)'
printf '\nAll container checks passed\n'
