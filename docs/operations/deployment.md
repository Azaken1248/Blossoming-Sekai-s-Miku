# Deployment

Miku runs as two long-lived processes under PM2, from `ecosystem.config.cjs`: the bot and the API. The commands below
work on any Linux host; replace the paths and names with your own.

## Processes

```bash
nvm use 26 && pm2 start ecosystem.config.cjs && pm2 save
```

- **The bot** is one process: one Discord connection and one scheduler.
- **The API** is one PM2 process whose primary starts `API_WORKERS` workers with Node's `cluster` module. Set it to the
  core count minus one, so the bot and MongoDB keep a core.
  - Workers start one at a time, each with 90 seconds to listen. The primary tells PM2 it is ready once every worker
    listens, replaces a worker that dies (waiting 1 s, doubling to 30 s while it keeps failing), and exits 1 if a
    worker cannot start at all.
  - Workers share logins and bulk-assign pickers through MongoDB and rate-limit counts through Redis. Member, role and
    card caches are per worker.
  - Each process opens at most 20 MongoDB connections.
- **Shutdown.** On `SIGINT` or `SIGTERM` a process stops taking work, waits up to 10 seconds for what is in flight,
  closes Discord, its health server and MongoDB, then exits 0. A second signal, or the deadline, exits 1. PM2 waits 12
  seconds before killing. PM2 signals only the API primary, which passes the signal to each worker.
- **Compile cache.** Both keep Node's compile cache in `.cache/compile`, so later starts load about twice as fast. A
  deploy needs no clean-up; `NODE_DISABLE_COMPILE_CACHE=1` turns it off.
- **Fonts.** The config sets `FONTCONFIG_FILE` to `Cards/fonts.conf`, so cards use the bundled fonts. After changing
  the config, apply it with `pm2 startOrReload ecosystem.config.cjs --update-env`.
- **Memory allocator.** Drawing cards makes many short-lived image buffers, and glibc's allocator keeps much of that
  memory after it is freed. When `libjemalloc2` is installed (`apt install libjemalloc2`), the config preloads jemalloc
  into both processes, which returns it. It also sets `MALLOC_CONF` so jemalloc gives freed memory back after about a
  second, using a background thread, instead of its default ten; a `MALLOC_CONF` already in the environment wins. Without the package the processes use the normal allocator. Starting PM2 with
  `MIKU_ALLOCATOR=system` turns jemalloc off. To check which one a process uses:
  `grep -c libjemalloc /proc/$(pm2 pid <api>)/maps` prints a number above 0 for jemalloc.

## Restart or reload

| Change                                                                                       | Do                                                                                         |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Bot code, slash command definitions                                                          | `pm2 restart <bot>`                                                                        |
| API code only                                                                                | `pm2 sendSignal SIGHUP <api>`: workers are replaced one at a time with no dropped requests |
| The API primary (`API/api.js`, `API/primary.ts`, `API/cluster.ts`), `.env`, the Node version | `pm2 restart <api>`                                                                        |
| Anything under `docs/`                                                                       | `npm run docs:build`; no restart                                                           |
| A new migration                                                                              | Stop both, migrate, start both (below)                                                     |

## Deploying a release

1. **Get the code.**

   ```bash
   git pull && npm ci && npm run check:config && npm run docs:build
   ```

2. **If the release has a migration, rehearse it** on a restored copy (see [Migrations](./migrations.md#rehearsing)):

   ```bash
   npm run backup
   npm run restore -- <BACKUP_DIR>/sekai-<newest> MONGO_URI --database sekai_rehearsal
   npm run migrate -- up --database sekai_rehearsal
   npm run migrate -- down --to <previous id> --database sekai_rehearsal
   npm run migrate -- up --database sekai_rehearsal
   ```

3. **Apply it.** The bot and the API refuse to start while a migration is pending, so stop them first:

   ```bash
   pm2 stop <bot> <api> && npm run migrate -- up && pm2 restart <bot> <api> && pm2 save
   ```

   Without a migration, restart or reload only what changed (table above).

4. **Check it.**

   ```bash
   pm2 ls
   curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:<PORT>/health/ready
   curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:<BOT_HEALTH_PORT>/health/ready
   npm run -s migrate -- status | tail -1
   ```

   Expect both processes `online`, `200` twice, and `Up to date`. Then read the last minutes of logs for `level` 50 or
   above (see [Observability](./observability.md)).

## Rolling back

- **Code only:** check out the previous release, `npm ci`, and restart or reload as above.
- **With a migration:** prefer restoring the backup `migrate up` took (its name is in the output and in the
  `migrations` collection) over running `down`, unless the migration's notes say `down` is safe. See
  [Runbooks](./runbooks.md#undo-a-migration).

## Before a release that changes behaviour

Try it in a private test Discord server with its own bot token and the rehearsal database first. Two copies of the bot
on one token both answer every command, so never point a test copy at the live token.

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
