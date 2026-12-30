# Configuration

Every setting comes from the root `.env` and is checked when a process starts. A missing or malformed value stops
start-up with a list of every problem by variable name; values are never printed. `npm run check:config` runs the same
checks for every process without starting anything. `.env.example` lists every setting.

## Process settings

| Variable                                     | Used by          | Notes                                                                                                                                                                                 |
| -------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MONGO_URI`                                  | bot, API, backup | Required. `mongodb://` or `mongodb+srv://`                                                                                                                                            |
| `NODE_ENV`                                   | all              | `development` (default), `test` or `production`                                                                                                                                       |
| `BOT_TOKEN`                                  | bot, API         | Required by the bot. The API uses it for names, avatars and roles                                                                                                                     |
| `GUILD_ID`                                   | bot, API         | Required by the bot: commands are registered to this server only. The API uses it for members and roles; without it, only avatars                                                     |
| `READ_ACCESS`                                | API              | `public` (default): every read is open. `gated`: reads follow [Access](../security/access.md). Gated needs the four login settings, `BOT_TOKEN` and `GUILD_ID`                        |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | API              | The bot's own Discord application, used for "Log in with Discord". Set all four login settings or none                                                                                |
| `SESSION_SECRET`                             | API              | Signs the session cookie. At least 32 characters: `openssl rand -base64 48`                                                                                                           |
| `API_PUBLIC_URL`                             | API              | The API's public address, for the login callback: `https://sekaiapi.azaken.com`                                                                                                       |
| `SESSION_DAYS`                               | API              | How long a login lasts, 1 to 365. Default `30`                                                                                                                                        |
| `PORT`, `HOST`                               | API              | Default `3000` and `127.0.0.1`, so only the same machine, such as a Cloudflare Tunnel, can reach it                                                                                   |
| `SHARE_PORT`, `READY_FILE`                   | API              | Set by `ops/miku/compose.yml`, not in `.env`. `SHARE_PORT=true` lets a second API listen on the same port during a deploy; `READY_FILE` is written once every worker listens          |
| `CORS_ORIGINS`                               | API              | Comma-separated. Default `https://sekai.azaken.com`                                                                                                                                   |
| `FRONTEND_URL`                               | API              | Where share links send people. Default `https://sekai.azaken.com`                                                                                                                     |
| `RATE_LIMIT_READS`, `RATE_LIMIT_WRITES`      | API              | Requests per client every 5 minutes; default 300 and 30. The API trusts the forwarded address only from a proxy on the same machine                                                   |
| `API_WORKERS`                                | API              | Worker processes the API starts, 1 to 64 (default 1). Above 1 the API runs a primary that starts and replaces the workers; set it to the core count minus one                         |
| `REDIS_URL`                                  | API              | `redis://` or `rediss://`. Where API workers share rate-limit counts. Required when `API_WORKERS` is above 1; blank keeps counts in memory                                            |
| `BACKUP_DIR`, `BACKUP_RETENTION_DAYS`        | backup           | See [Backups](./backups.md)                                                                                                                                                           |
| `BACKUP_COPY_DIR`, `MIRROR_URI`              | backup           | Optional second copies of each backup. See [Backups](./backups.md). `MIRROR_URI` must name a database ending in `_mirror`                                                             |
| `MIGRATE_MONGO_URI`                          | migrate          | Optional. The login `npm run migrate` uses instead of `MONGO_URI`, so the bot and the API never hold the right to change collection rules. Must name the same database as `MONGO_URI` |
| `DEV_USER_IDS`                               | backup           | Comma-separated Discord ids that get a DM when a backup, copy or mirror fails. Needs `BOT_TOKEN`                                                                                      |
| `LOG_LEVEL`                                  | all              | `info` (default), or `fatal`, `error`, `warn`, `debug`, `trace`, `silent`. `debug` adds one line per task in each scheduler run                                                       |
| `SENTRY_DSN`                                 | all              | A GlitchTip project's DSN. Blank turns error reports off                                                                                                                              |
| `BOT_HEALTH_PORT`                            | bot              | Port of the bot's health server on `127.0.0.1`. Default `2020`; `0` picks a free one                                                                                                  |

## Server settings

The ids that differ between Discord servers. `Config/guildSettings.ts` validates them with the same schema that an admin API will use later, and code reads them through a source, so they can later come from the database instead of `.env`.

| Variable                                                                                                                                                                                    | Notes                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `LOG_CHANNEL_ID`, `REMINDER_CHANNEL_ID`, `APPROVAL_CHANNEL_ID`                                                                                                                              | Required                                                                                              |
| `OWNER_ROLE_ID`                                                                                                                                                                             | Required                                                                                              |
| `MANAGER_ROLE_IDS`, `ADMIN_USER_IDS`                                                                                                                                                        | Required; comma-separated, may be empty                                                               |
| `ROLE_ID_VA`, `ROLE_ID_SVA`, `ROLE_ID_TRANSLYRICIST`, `ROLE_ID_LYRICIST`, `ROLE_ID_COMPOSER`, `ROLE_ID_EDITOR`, `ROLE_ID_MIXER`, `ROLE_ID_ARTIST`, `ROLE_ID_SKIT_WRITER`, `ROLE_ID_BOT_DEV` | At least one. A role with no id is off on that server. Every one is a crew role, removed at 3 strikes |

Task types, deadlines, extensions, reminder thresholds, the strike and extension limits, how long a request stays open and the scheduler interval are the same on every server and live in `Config/roleTable.ts`. The limits and reminder thresholds are checked together with the ids. They cannot go above 3 strikes or 2 extensions, because the database refuses more.

## Changing a setting

1. Edit `.env`.
2. Run `npm run check:config` and fix anything it lists.
3. Restart the processes that read it (the "Used by" column): `ops/miku/miku restart` in production.

`API_KEY` and `CARD_SERVICE_URL` are no longer read; `check:config` warns if either is still set.
