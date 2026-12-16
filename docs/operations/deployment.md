# Deployment

Miku runs as two long-lived Docker containers, the bot and the API, from one image. CI builds the image for every commit
on `main`, tests it and pushes it to the registry. `ops/miku/miku` on the server deploys it.

## Set up once

1. Install Docker 25 or newer with Compose, and log in to the registry: `docker login <registry>`.
2. Check out the repository and fill in its `.env` (see [Configuration](./configuration.md)).
3. Create `ops/miku/.env` from `ops/miku/.env.example`:

   | Setting                                   | Is                                                                                                                                                                                    |
   | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `MIKU_REPOSITORY`                         | Where the images are, without a tag                                                                                                                                                   |
   | `MIKU_PULL_FROM`                          | Optional: the same registry's address on this host, such as `localhost:5000/miku`. Tried first, so a release does not travel over the internet and back. Needs its own `docker login` |
   | `MIKU_STACK`                              | Names the containers. A second copy on the same host needs its own                                                                                                                    |
   | `MIKU_STAGING`                            | Optional, live only: the staging checkout. `deploy` then needs an approval (see [Release pipeline](./release-pipeline.md))                                                            |
   | `MIKU_ENV_FILE`                           | Full path of the `.env` to run with. Mounted read-only, never copied                                                                                                                  |
   | `MIKU_USER`                               | The user and group ids that own `.env` and the backup folders: `id -u` and `id -g`                                                                                                    |
   | `MIKU_TIMEZONE`, `MIKU_LOCALE`            | How the bot writes times in the log channel and dates in `/history`, such as `Europe/Paris`                                                                                           |
   | `MIKU_BACKUP_DIR`, `MIKU_BACKUP_COPY_DIR` | The same full paths as `BACKUP_DIR` and `BACKUP_COPY_DIR` in `.env`. Both must exist                                                                                                  |

## Deploying a release

With the [release pipeline](./release-pipeline.md) set up, a merge does all of this and waits for your approval. By hand:

Wait for the Image workflow to pass on `main` and try the release on [staging](./staging.md). Then:

```bash
git pull && ops/miku/miku deploy
```

It runs the image of the checked-out commit, and stops at the first step that fails:

1. Downloads the image, then runs `check:config` and `migrate status` in it.
2. Starts the new API beside the old one on the same port, waits until it is healthy, and stops the old one.
3. Stops the old bot and starts the new one. Two bots on one token would both answer every command, so this has a gap of
   a few seconds.
4. Records the release and removes images older than the last five, unless another stack on the host may go back to them.

A pull that takes longer than 15 minutes is stopped, and nothing is deployed. `MIKU_PULL_SECONDS` changes the limit.

If the new API does not become healthy it is removed, and the old one never stopped. If the new bot does not, both go
back to the release before. `--only api` or `--only bot` deploys one of them.

**With a migration**, the deploy refuses and lists what is pending. Run
`ops/miku/miku rehearse` first, which tries it on a copy of the newest backup (see
[Migrations](./migrations.md#rehearsing)), then `ops/miku/miku deploy --migrate`. That stops both, takes a backup,
migrates and starts both.

Check it:

```bash
ops/miku/miku status
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:<PORT>/health/ready
```

Expect both `healthy`, and `200`. Then read the last minutes of logs for `level` `error` or `fatal` (see
[Observability](./observability.md)).

## Commands

Every npm script the server needs runs in the image, so the server needs no Node and no `npm ci`:

| Instead of                    | Run                              |
| ----------------------------- | -------------------------------- |
| `npm run backup`              | `ops/miku/miku backup`           |
| `npm run migrate -- status`   | `ops/miku/miku migrate status`   |
| `npm run keys -- list`        | `ops/miku/miku keys list`        |
| `npm run check:config`        | `ops/miku/miku check:config`     |
| `npm run restore -- <backup>` | `ops/miku/miku restore <backup>` |

After changing `.env`, run `ops/miku/miku restart`. `stop` and `start` stop and start both.

## How the processes run

- **The bot** is one process: one Discord connection and one scheduler.
- **The API** is a primary that starts `API_WORKERS` workers with Node's `cluster` module. Set it to the core count
  minus one, so the bot and MongoDB keep a core.
  - Workers start one at a time, each with 90 seconds to listen. The primary replaces a worker that dies (waiting 1 s,
    doubling to 30 s while it keeps failing), and exits 1 if a worker cannot start at all.
  - Workers share logins and bulk-assign pickers through MongoDB and rate-limit counts through Redis. Member, role and
    card caches are per worker.
  - Each process opens at most 20 MongoDB connections.
- **Network.** Both use the host's network, because MongoDB and Redis listen on `127.0.0.1` only.
- **Shutdown.** On `SIGTERM` a process stops taking work, waits up to 10 seconds for what is in flight, closes Discord,
  its health server and MongoDB, then exits 0. Docker waits 15 seconds for the bot and 20 for the API before killing.
- **Restarts.** Docker restarts a process that exits, waiting longer each time, and starts both after a reboot unless
  they were stopped by hand.
- **Filesystem.** Read-only, apart from `/tmp` and the `cache` volume, which keeps Node's compile cache and the font
  cache between deploys.
- **Memory.** The image uses jemalloc, which returns the memory that drawing cards frees. The bot is limited to 768 MB
  and the API to 2.5 GB.

## Rolling back

```bash
ops/miku/miku rollback
```

runs the release before this one; the image is still on the server. It refuses if the database has migrations that
release does not know, or lacks one it needs. Then prefer restoring the backup `migrate up` took (its name is in the
output and in the `migrations` collection) over running `down`, unless the migration's notes say `down` is safe. See
[Runbooks](./runbooks.md#undo-a-migration).

## Without Docker

`ecosystem.config.cjs` runs the same two processes under PM2 from a checkout. It is the way back if Docker itself is the
problem. Stop the containers first (`ops/miku/miku stop`), then:

```bash
npm ci && npm run docs:build && pm2 start ecosystem.config.cjs
```

Install `libjemalloc2` on the host so both processes use jemalloc, as the image does. `pm2 sendSignal SIGHUP <api>`
replaces the API's workers one at a time after a code or docs change.

## Before a release that changes behaviour

Run the [pre-deploy checklist](./pre-deploy-checklist.md) on [staging](./staging.md). Never point a test copy at the
live token.

## Redis

`ops/redis/miku.conf` is a dedicated Redis for Miku: loopback only, nothing written to disk, 64 MB, and one user,
`miku`, that can touch only `miku:*` keys with the commands the rate limiter uses. The default user is off. It is
needed only when `API_WORKERS` is above 1.

If Redis cannot be reached, or answers slower than 500 ms, the API keeps serving without its own limits, logs
`rate_limits.store_down` once and `rate_limits.store_recovered` when it is back. Cloudflare's limits still apply in
front.

## Bot memory

The bot keeps at most 1,000 members and users in memory, plus itself, and drops any it has not seen for 30 minutes
(swept every 5 minutes). Messages, presences, reactions, voice states, bans, invites, scheduled events and thread
members are not kept at all. A member not in memory is fetched from Discord when a command needs it.
