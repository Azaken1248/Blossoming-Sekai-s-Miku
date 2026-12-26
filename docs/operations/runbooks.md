# Runbooks

Each entry says how the problem shows, how to confirm it, and what to do. `<PORT>` is the API port. In
production, run npm scripts through the image: `npm run backup` is `ops/miku/miku backup` (see
[Deployment](./deployment.md#commands)).

## The API answers 503 on `/health/ready`

- **Confirm:** `curl -s http://127.0.0.1:<PORT>/health/ready` shows which check failed.
- **Do:** MongoDB is unreachable. `docker compose -f ops/mongo/compose.yml ps` should show it healthy; if not,
  `docker compose -f ops/mongo/compose.yml up -d` and read its logs. The API recovers by itself once MongoDB is back.

## The bot or the API exits at start with `db.migrations_pending`

- **Confirm:** `npm run migrate -- status` lists pending migrations.
- **Do:** the code is newer than the database. Rehearse and apply them as in
  [Deployment](./deployment.md#deploying-a-release), then start the processes.

## A deploy fails or a container keeps restarting

- **Confirm:** `ops/miku/miku status`, then `ops/miku/miku logs bot` or `logs api`.
- **Do:** a failed deploy has already put the earlier release back, or says that it could not. `config.invalid` names the
  setting to fix in `.env`; then `ops/miku/miku restart`. `EADDRINUSE` on the bot's health port means a second bot is
  running: stop that one.

## No reminders or late notices

- **Confirm:** the bot's `/health/ready` fails on the scheduler, or the logs have `scheduler.failed` or no
  `scheduler.run` in the last two hours. `scheduler.standby` on every run means another copy holds the lease.
- **Do:** read the `scheduler.failed` error (also in GlitchTip). If a second bot copy is running, stop it. If the bot
  died while holding the lease, the lease expires after 10 minutes and the next run takes it.

## Commands fail with `ConnectTimeoutError`

- **Confirm:** `ops/miku/miku logs bot` has `discord.connect_slow` lines, and `command.failed` with this error.
- **Do:** the server could not open a connection to Discord. The bot starts a new attempt every 0.6 seconds, five in all, so
  a short drop only shows as `discord.connect_slow`. A command still fails when Discord cannot be reached within its limit
  of three seconds. After `command.reply_failed` with code 10062 nothing was done: the member runs the command again. If it
  keeps happening, look at the server's network.

## A member was not demoted, or did not get a message

- **Confirm:** `demotion.failed` or `dm.failed` in the logs for their id.
- **Do:** Discord refused it: the bot's role is below the member's roles, or the member blocks direct messages. Fix the
  role order in Discord. After a missed deadline the removal is tried again every run until it succeeds. After
  `/strike add`, run that command again: at 3 strikes it adds nothing and only removes the roles.

## Writes fail with `Document failed validation` (121)

- **Confirm:** the error in the logs or GlitchTip, with the collection.
- **Do:** something tried to store a record that breaks the [write rules](../architecture/data-model.md#write-rules).
  Nothing was stored. Find the code path from the event name and fix it; never remove the rules to get a write through.

## Rate limits are off (`rate_limits.store_down`)

- **Do:** check Redis (`docker ps`, its logs). The API keeps serving with Cloudflare's limits only, and logs
  `rate_limits.store_recovered` when Redis is back.

## Analytics answer `503 QUERY_TOO_SLOW`

- **Do:** a query passed its time limit (2 s for member search, 10 s for analytics). The stats answer is kept 60
  seconds so repeats do not start the scan again. If it happens at normal size, see [Capacity](./capacity.md).

## A backup failed

- **Confirm:** the DM to `DEV_USER_IDS`, the backup log, exit code 1.
- **Do:** fix the cause (disk full, `BACKUP_DIR` missing, MongoDB down, mirror unreachable), then run
  `npm run backup` by hand. A failed run leaves nothing half written.

## Restore after data loss

1. Stop the bot and the API: `ops/miku/miku stop`.
2. Restore the newest good backup into an empty database:
   `npm run restore -- <BACKUP_DIR>/sekai-<time> LOCAL_MONGO_URI --database <new name>`.
3. Check it: `npm run db:compare -- <BACKUP_DIR>/sekai-<time> LOCAL_MONGO_URI --database <new name>` prints `ok` for
   every collection.
4. Point `MONGO_URI` (and `MIGRATE_MONGO_URI`) at it, run `npm run check:config` and `npm run migrate -- status`, then
   start both again with `ops/miku/miku restart`.

Restore refuses a database that already has data, so it can never overwrite live data.

## Undo a migration

- **Preferred:** restore the backup `migrate up` took before it ran, as above. Its name is in the command's output and
  in the `migrations` collection.
- **`down`:** `npm run migrate -- down` reverts the newest. Read the migration's notes first; some cannot be undone and
  redone without losing information (`0011` is one).

## A secret leaked

| Secret                  | Do                                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| An API key              | `npm run keys -- revoke <key id>`; make a new one with `npm run keys -- create` and switch the caller     |
| `BOT_TOKEN`             | Reset it in the Discord developer portal, update `.env`, restart both processes                           |
| `DISCORD_CLIENT_SECRET` | Reset it in the developer portal, update `.env`, restart the API                                          |
| `SESSION_SECRET`        | Replace it and restart the API. Every website login ends                                                  |
| A MongoDB password      | Replace its file in the secrets folder and run `bash ops/mongo/setup.sh` again; update `.env` and restart |

## Slash commands are missing or out of date

- **Confirm:** the bot logs `commands.registered` or `commands.unchanged` at start.
- **Do:** restart the bot; it re-registers when its definitions differ from Discord's. Check `GUILD_ID` is the server
  you are looking at.
