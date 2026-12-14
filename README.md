# Blossoming Sekai's Miku

A comprehensive Discord bot for managing creative project workflows, deadlines, and team coordination. Built with a focus on accountability, flexibility, and user-friendly interactions.

## Introduction

Blossoming Sekai's Miku is a task management bot designed for creative teams working on collaborative projects. It handles task assignment, deadline tracking, submission approvals, extension requests, and team member status management. The bot features an intelligent reminder system, strike-based accountability, and hiatus management to support teams in maintaining productivity while respecting individual needs.

Key features include:

- Role-based task assignment with configurable deadlines
- Multi-tier reminder system with customizable thresholds
- Approval workflow for submissions, extensions, and hiatus requests
- Strike management with automatic demotion
- Hiatus system that pauses tasks and restarts them with their full time on return
- Custom task support with flexible durations
- Comprehensive permission system
- Detailed task history and analytics

## Tech Stack

### Core Technologies

- **Node.js 26** - Runtime, running TypeScript directly through type stripping
- **TypeScript 6** - Strict types for the bot, the services and the API
- **Discord.js 14** - Discord API wrapper
- **MongoDB 8** - Database for persistent storage
- **Mongoose 9** - MongoDB object modeling

### Additional Dependencies

- **Express 5** - Web server framework for the API, with `helmet`, `cors` and `express-rate-limit`
- **express-session** and **connect-mongo** - "Log in with Discord" sessions, stored in MongoDB
- **redis** and **rate-limit-redis** - Rate-limit counts shared between API workers
- **zod** - Validates every setting and every API request body
- **pino** - JSON logs
- **@sentry/node** - Error reports to the self-hosted GlitchTip
- **sharp** - Draws the ID card PNG
- **dotenv** - Reads the root `.env`

### Development Tools

- **ESLint, Prettier, node:test, c8, Stryker** - Lint, format, tests, coverage and mutation testing
- **PM2** - Runs the bot and the API in production from `ecosystem.config.cjs`

## Directory Structure

```
blossoming-sekai's-miku/
├── bot.js                  # Bot entry point (pm2 runs this); checks the config, starts Discord/bot.ts
├── .env.example            # Every setting, with the development server's ids
├── Config/                 # The only code that reads the environment
│   ├── variables.ts        # One zod schema per variable
│   ├── guildSettings.ts    # Channels, access and roles: schema, env source, derived views
│   ├── roleTable.ts        # Task types, deadlines and extensions per role
│   └── check.ts            # What each process needs; stops start-up on a bad value
├── Runtime/                # Shared by every process
│   ├── logger.ts           # pino JSON logs: redaction, safe error fields, context ids
│   ├── context.ts          # Request, interaction and scheduler-run ids for every log line
│   ├── report.ts           # Error reports to GlitchTip (Sentry SDK), off without SENTRY_DSN
│   ├── shutdown.ts         # Ordered shutdown on SIGINT/SIGTERM with a 10 s deadline
│   ├── crash.ts            # Logs, reports and exits on an uncaught error
│   └── healthServer.ts     # The bot's /health/live and /health/ready
├── ecosystem.config.cjs    # pm2 settings for both processes
├── ops/glitchtip/          # Compose file for the self-hosted GlitchTip
├── ops/mongo/              # Compose file, config and setup for Miku's own MongoDB
├── ops/redis/              # Redis config for the shared API rate-limit counts
├── PERMISSIONS.md          # Who may run which command (generated: npm run docs:permissions)
├── CONTRIBUTING.md         # Layer rules, adding a command, the checks a change must pass
├── docs/adr/               # Architecture decision records
├── docs/api/               # API reference site (generated pages, VitePress)
├── .github/workflows/      # CI, nightly mutation testing, CodeQL
│
├── Cards/                  # the ID card, drawn to PNG with sharp for /card and the API; fonts.conf
├── API/                    # Express API: no schemas or data layer, only Services
│   ├── api.js              # Entry point (pm2 runs this); starts server.ts
│   ├── app.ts              # Middleware and routes
│   ├── v1/                 # /api/v1: request schemas, problem answers, routes
│   ├── access/             # Who may read what: API keys, logins, gated reads
│   ├── auth/               # "Log in with Discord"
│   ├── middleware/         # Request logs and the old-path deprecation headers
│   ├── routes/, controllers/  # Read the request, call a service, answer
│   ├── discord/            # Discord REST client and guild lookup
│   ├── cards/              # ID card, profile card and share pages
│   └── views/              # Miku's description and the landing page
├── DB/
│   ├── db.js               # MongoDB connection; refuses to start with migrations pending
│   ├── Migrations/         # One file per migration; the only place indexes are created
│   └── Schemas/            # Mongoose schemas
│
├── Discord/
│   ├── bot.ts              # Client, database connection, event routing, login
│   ├── router.ts           # Command name and custom id → handler
│   ├── guard.ts            # Applies the permission policies and onboarding
│   ├── commands/           # Slash command handlers: options → service → view
│   ├── components/         # Approve/deny buttons, pickers, history pager
│   ├── views/              # Every reply, embed and message members see
│   ├── notifier.ts         # Log, approval and request channel posts, demotion
│   ├── scheduler.ts        # Hourly reminders and overdue strikes
│   └── definitions.ts      # Slash command definitions
│
├── Services/               # Business rules; no Discord, Express or Mongoose
├── Utils/
│   ├── DBUtils/            # Repositories: the only code that reads the schemas
│   ├── Migrations/         # npm run migrate: runner, lock, history, command line
│   ├── domain/             # Plain rules and types shared by every layer
│   └── permissions.ts      # Permission levels and policies
│
├── scripts/                # npm run backup, restore, mirror, migrate, keys, check:config, db:*
├── tools/                  # Coverage, lint and docs gates; load and scale tools
└── tests/                  # node:test suites; tests/characterisation records the bot's behaviour
```

## Installation

### Prerequisites

- Node.js 26 (see `.nvmrc`; `nvm use` picks it up)
- MongoDB 8 as a replica set, because task writes use transactions (`ops/mongo/setup.sh` starts one; see [Database](#database))
- A Discord bot token
- Redis, only if the API runs more than one worker (`API_WORKERS`)

### Setup Steps

1. Clone the repository:

```bash
git clone <repository-url>
cd blossoming-sekai's-miku
```

2. Install the exact versions in `package-lock.json`:

```bash
npm ci
```

3. Copy `.env.example` to `.env` in the repository root and fill it in (see [Configuration](#configuration)). The bot, the API and the backup all read this one file, whatever folder they start in.

4. Check it:

```bash
npm run check:config
```

It prints `ok` for the bot, the API, the backup, the key tool and migrations, or lists each problem by variable name. Values are never printed.

5. Build the database's collections and indexes (see [Migrations](#migrations)):

```bash
npm run migrate -- up
```

6. Build the API reference site, which the API serves at `/api/v1/docs/`. Run it again after each deploy:

```bash
npm run docs:build
```

7. Start the bot and the API:

```bash
npm run start:bot
npm run start:api
```

In production PM2 runs both, with the settings in `ecosystem.config.cjs` (see [Running in production](#running-in-production)):

```bash
pm2 start ecosystem.config.cjs
```

## Commands

### Task Management

| Command       | Description                                           | Permission                  | Usage                                                   |
| ------------- | ----------------------------------------------------- | --------------------------- | ------------------------------------------------------- |
| `/assign`     | Assign a task to a user                               | Owners only                 | `/assign user:@user role:VA task:skit name:"Task Name"` |
| `/bulkassign` | Assign one task to up to 25 members, picked in a menu | Owners only                 | `/bulkassign role:VA task:skit name:"Task Name"`        |
| `/removetask` | Remove a task that is not completed                   | Managers & Owners           | `/removetask user:@user task:"Task Name"`               |
| `/submit`     | Submit a completed task                               | Onboarded users (self only) | `/submit task:"Task Name"`                              |
| `/extension`  | Request a deadline extension                          | Onboarded users (self only) | `/extension task:"Task Name" reason:"Reason"`           |
| `/tasks`      | View detailed task list                               | Everyone                    | `/tasks user:@user`                                     |
| `/history`    | View task completion history                          | Everyone                    | `/history user:@user status:COMPLETED`                  |

### User Management

| Command          | Description                                 | Permission                                 | Usage                                     |
| ---------------- | ------------------------------------------- | ------------------------------------------ | ----------------------------------------- |
| `/onboard`       | Onboard a new user                          | Owners only                                | `/onboard user:@user`                     |
| `/deboard`       | Deboard a member, keeping their work        | Owners only                                | `/deboard user:@user message:"Thank you"` |
| `/card`          | Show a member's ID card                     | Crew (onboarded members, managers, owners) | `/card user:@user`                        |
| `/checkfree`     | Members with no active task, or one member  | Everyone                                   | `/checkfree user:@user`                   |
| `/profile`       | View user profile                           | Crew (onboarded members, managers, owners) | `/profile user:@user`                     |
| `/visibility`    | Make your website profile public or private | Onboarded members (self)                   | `/visibility setting:Public`              |
| `/strike list`   | View users with strikes, 20 per page        | Managers & Owners                          | `/strike list`                            |
| `/strike add`    | Add a strike to a user                      | Managers & Owners                          | `/strike add user:@user reason:"Reason"`  |
| `/strike remove` | Remove a strike from a user                 | Managers & Owners                          | `/strike remove user:@user`               |

### Hiatus Management

| Command                  | Description             | Permission                      | Usage                                        |
| ------------------------ | ----------------------- | ------------------------------- | -------------------------------------------- |
| `/hiatus`                | Request or grant hiatus | Onboarded users / Owners        | `/hiatus reason:"Taking a break"`            |
| `/hiatus` (direct grant) | Grant hiatus to a user  | Owners only                     | `/hiatus user:@user reason:"Approved break"` |
| `/endhiatus`             | End hiatus              | Onboarded users (self) / Owners | `/endhiatus user:@user`                      |

### Utility Commands

| Command   | Description                    | Permission | Usage     |
| --------- | ------------------------------ | ---------- | --------- |
| `/help`   | Display all available commands | Everyone   | `/help`   |
| `/ping`   | Check bot response time        | Everyone   | `/ping`   |
| `/uptime` | Check bot uptime               | Everyone   | `/uptime` |

### How commands behave

- Commands exist only in the server set by `GUILD_ID`. On start the bot compares its definitions with what Discord holds and only re-registers when they differ (`commands.unchanged` otherwise). Any commands left registered globally from older versions are removed.
- The `role` and `task` options of `/assign` and `/bulkassign` are suggestions as you type. On `/assign` every role from the role table the member holds (Bot Dev included) comes first, marked "(their role)"; typing searches the rest. The task list follows the chosen role, plus Custom. Typed values are still checked when the command runs.
- Permission is checked from the member data Discord sends with the command, before anything is posted. A refusal is a private reply only the person who asked can see; approval messages are never edited by a refusal.
- `/profile` and `/card` are for onboarded members, managers and owners. Anyone else gets a private, friendly note that they are for the crew.
- `/profile`, `/tasks`, `/history` and `/checkfree` can be used once every 10 seconds per member, `/card` once every 30. Managers and owners are not held back. A repeat inside the window gets a private "try again in N s".
- `/strike list` and `/checkfree` show 20 members per page with Previous and Next buttons for whoever ran it (5 minutes): most strikes first, and free members before those on hiatus, each with their most recently completed task. `/tasks` is split at Discord's limits: 1024 characters per field, 25 fields and 6000 characters per message, extra messages sent as follow-ups.
- Approve and Deny buttons stop working 14 days after the request was posted; pressing one then removes them.
- A `/bulkassign` picker stays usable for 15 minutes, across bot restarts and deploys. Its session is kept in MongoDB (`bulkassignsessions`, removed by a TTL index) and taken once, so a second pick of the same picker gets "expired" and nobody is assigned twice.
- The bot keeps each member's Discord name, avatar and role ids on their record (`discord` on `users`: every name Discord shows for them, nickname first, in `discord.names`, and their search pieces in `discordNameGrams`), updated as members join, change and leave, and checked against the whole server once at each start (`members.synced` in the log). Member lists on the API read this instead of asking Discord.
- If the approval channel cannot be reached, a submission, extension or hiatus request is refused to the member instead of being lost. Failed direct messages are logged as `dm.failed` and named in the moderator's reply.

## Features

### Task Assignment System

- Role-based task categories (VA, SVA, Mixer, Composer, etc.)
- Pre-configured task types with default deadlines
- Custom task support with flexible duration and extension settings
- Automatic deadline calculation based on role and task type

### Reminder System

- Two-tier reminders (first reminder and final reminder); when both are due in one run only the final is sent
- Configurable thresholds based on task duration
- Automatic reminder scheduling via interval-based scheduler
- Smart reminder tracking to prevent duplicates; a message Discord refuses is retried on the next run
- The scheduler reads only tasks near or past their deadline, 50 at a time, and holds a lease in MongoDB (`leases`) so only one bot copy runs it. It reads each due task in full, so at very large sizes its time is bound by disk reads: on the server's 5400 rpm disk the scale test needed 20 s for all three scans at 100k members and over 2 minutes at 1M, against milliseconds at today's size
- Missed deadlines are announced from a notice kept on the task until the log message and any demotion succeed

### Approval Workflow

- Button-based approval system for submissions
- Extension request approval by managers and owners
- Hiatus request approval by managers and owners
- Channel-specific notifications for requesters

### Strike Management

- Automatic strike addition on missed deadlines
- Strike removal on task completion
- Configurable 3-strike system with automatic demotion
- Role removal upon reaching maximum strikes

### Hiatus System

- Request-based hiatus for regular users
- Direct grant capability for owners
- Starting a hiatus pauses every pending task: it keeps no deadline (`deadline: null`) and records `pausedAt`, so no reminder or strike can reach it
- A task assigned to a member already on hiatus starts paused
- Ending a hiatus gives each paused task its full length again from that moment (`durationMs`, stored at assignment, custom tasks included) and resets both reminders
- A paused task cannot be extended; it can still be submitted, completed or removed. A task completed while paused is due when it was completed

### Permission System

- Role-based access control
- Admin user bypass for developers
- Granular permissions for different command types
- Read-only access for informational commands

### History and Analytics

- Comprehensive task history with filtering
- Paginated results for large datasets
- Filter by user, task name, status, or role
- Status tracking (PENDING, COMPLETED, LATE, EXCUSED)

## Configuration

Every setting comes from the root `.env` and is checked when a process starts. A missing or malformed value stops start-up with a list of every problem, by variable name; values are never printed. Each variable has one name. `API_KEY` is no longer read: API keys live in the database (see [Access](#access)); if it is still set, start-up and `npm run check:config` warn about it.

### Process settings

| Variable                                     | Used by          | Notes                                                                                                                                                                                 |
| -------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MONGO_URI`                                  | bot, API, backup | Required. `mongodb://` or `mongodb+srv://`                                                                                                                                            |
| `NODE_ENV`                                   | all              | `development` (default), `test` or `production`                                                                                                                                       |
| `BOT_TOKEN`                                  | bot, API         | Required by the bot. The API uses it for names, avatars and roles                                                                                                                     |
| `GUILD_ID`                                   | bot, API         | Required by the bot: commands are registered to this server only. The API uses it for members and roles; without it, only avatars                                                     |
| `READ_ACCESS`                                | API              | `public` (default): every read is open. `gated`: reads follow [Access](#access). Gated needs the four login settings, `BOT_TOKEN` and `GUILD_ID`                                      |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | API              | The bot's own Discord application, used for "Log in with Discord". Set all four login settings or none                                                                                |
| `SESSION_SECRET`                             | API              | Signs the session cookie. At least 32 characters: `openssl rand -base64 48`                                                                                                           |
| `API_PUBLIC_URL`                             | API              | The API's public address, for the login callback: `https://sekaiapi.azaken.com`                                                                                                       |
| `SESSION_DAYS`                               | API              | How long a login lasts, 1 to 365. Default `30`                                                                                                                                        |
| `PORT`, `HOST`                               | API              | Default `3000` and `127.0.0.1`, so only the same machine, such as a Cloudflare Tunnel, can reach it                                                                                   |
| `CORS_ORIGINS`                               | API              | Comma-separated. Default `https://sekai.azaken.com`                                                                                                                                   |
| `FRONTEND_URL`                               | API              | Where share links send people. Default `https://sekai.azaken.com`                                                                                                                     |
| `RATE_LIMIT_READS`, `RATE_LIMIT_WRITES`      | API              | Requests per client every 5 minutes; default 300 and 30. The API trusts the forwarded address only from a proxy on the same machine                                                   |
| `API_WORKERS`                                | API              | Worker processes the API starts, 1 to 64 (default 1). Above 1 the API runs a primary that starts and replaces the workers; set it to the core count minus one                         |
| `REDIS_URL`                                  | API              | `redis://` or `rediss://`. Where API workers share rate-limit counts. Required when `API_WORKERS` is above 1; blank keeps counts in memory                                            |
| `BACKUP_DIR`, `BACKUP_RETENTION_DAYS`        | backup           | See [Backups](#backups)                                                                                                                                                               |
| `BACKUP_COPY_DIR`, `MIRROR_URI`              | backup           | Optional second copies of each backup. See [Backups](#backups). `MIRROR_URI` must name a database ending in `_mirror`                                                                 |
| `MIGRATE_MONGO_URI`                          | migrate          | Optional. The login `npm run migrate` uses instead of `MONGO_URI`, so the bot and the API never hold the right to change collection rules. Must name the same database as `MONGO_URI` |
| `DEV_USER_IDS`                               | backup           | Comma-separated Discord ids that get a DM when a backup, copy or mirror fails. Needs `BOT_TOKEN`                                                                                      |
| `LOG_LEVEL`                                  | all              | `info` (default), or `fatal`, `error`, `warn`, `debug`, `trace`, `silent`. `debug` adds one line per task in each scheduler run                                                       |
| `SENTRY_DSN`                                 | all              | A GlitchTip project's DSN. Blank turns error reports off                                                                                                                              |
| `BOT_HEALTH_PORT`                            | bot              | Port of the bot's health server on `127.0.0.1`. Default `2020`; `0` picks a free one                                                                                                  |

### Server settings

The ids that differ between Discord servers. `Config/guildSettings.ts` validates them with the same schema that an admin API will use later, and code reads them through a source, so they can later come from the database instead of `.env`.

| Variable                                                                                                                                                                                    | Notes                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `LOG_CHANNEL_ID`, `REMINDER_CHANNEL_ID`, `APPROVAL_CHANNEL_ID`                                                                                                                              | Required                                                                                                              |
| `OWNER_ROLE_ID`                                                                                                                                                                             | Required                                                                                                              |
| `MANAGER_ROLE_IDS`, `ADMIN_USER_IDS`                                                                                                                                                        | Required; comma-separated, may be empty                                                                               |
| `ROLE_ID_VA`, `ROLE_ID_SVA`, `ROLE_ID_TRANSLYRICIST`, `ROLE_ID_LYRICIST`, `ROLE_ID_COMPOSER`, `ROLE_ID_EDITOR`, `ROLE_ID_MIXER`, `ROLE_ID_ARTIST`, `ROLE_ID_SKIT_WRITER`, `ROLE_ID_BOT_DEV` | At least one. A role with no id is off on that server. Every role except Bot Dev is a crew role, removed at 3 strikes |

Task types, deadlines, extensions, reminder thresholds and the scheduler interval are the same on every server and live in `Config/roleTable.ts`.

## Running in production

### Processes

pm2 runs both processes from `ecosystem.config.cjs`, on the Node that runs `pm2 start`:

```bash
nvm use 26 && pm2 start ecosystem.config.cjs && pm2 save
```

The bot runs as one process: one Discord connection and one scheduler. The API runs as one pm2 process that starts `API_WORKERS` workers itself with Node's `cluster` module, so the workers always run on the Node that runs the API, whichever Node pm2 itself uses. On the server it is the core count minus one, so the bot and MongoDB tools keep a core. Each process opens at most 20 MongoDB connections, so even 15 workers and the bot stay well inside the hosted cluster's 500. Workers share login sessions and bulk-assign pickers through MongoDB and rate-limit counts through Redis (`REDIS_URL`); member, role and card caches stay per worker. The primary starts the workers one at a time, giving each 90 s to listen, so on a small CPU they do not slow each other down by loading at once; it tells pm2 it is ready once every worker listens, replaces a worker that dies (waiting 1 s, doubling to 30 s while it keeps failing), and exits 1 if a worker cannot start at all. `pm2 sendSignal SIGHUP miku-sekai-api` reloads the workers one at a time, stopping each old one only after its replacement listens, so code changes go live without dropping requests; a change to the primary itself (`API/api.js`, `API/primary.ts`, `API/cluster.ts`), to `.env` or to the Node version needs `pm2 restart miku-sekai-api`. pm2 signals only the primary (`treekill: false`), which passes SIGTERM to each worker and waits for them to finish. A worker shutting down stops taking new connections, answers with `Connection: close` so busy clients reconnect to a worker that stays, and closes connections still idle after a second. If the API cannot listen (a port already taken, say) it exits 1 with the error rather than reporting itself ready. Only the first worker logs the login status at start. The bot and the API keep Node's compile cache in `.cache/compile`, so after the first start each process loads its code about twice as fast; Node checks each file against its cached copy, so a deploy needs no clean-up, and setting `NODE_DISABLE_COMPILE_CACHE=1` turns it off.

If Redis cannot be reached, or answers slower than 500 ms, the API keeps serving without limits, logs `rate_limits.store_down` once, and logs `rate_limits.store_recovered` when it is back; Cloudflare's limits still apply in front.

`ops/redis/miku.conf` is the dedicated Redis for Miku: loopback only, nothing written to disk, 64 MB, and one user, `miku`, that can touch only `miku:*` keys with the commands the rate limiter uses. The default user is off.

The bot keeps at most 1,000 members and users in memory, plus itself, and drops any it has not seen for 30 minutes (swept every 5 minutes). Messages, presences, reactions, voice states, bans, invites, scheduled events and thread members are not kept at all. A member not in memory is fetched from Discord when a command needs it.

The config also sets `FONTCONFIG_FILE` to `Cards/fonts.conf`, so cards are drawn with the bundled Inter and JetBrains Mono fonts (from `@expo-google-fonts`) plus the system fonts for anything else, such as Japanese names. A process started another way sets it itself on Linux. After changing the config, apply it with `pm2 startOrReload ecosystem.config.cjs --update-env`.

### Cards

`/card` and `GET /api/v1/users/:discordId/card.png` draw the same ID card in Miku, from the database and the server: name, avatar, flair, status, strikes, Miku's quote, every server role that fits, the top three work roles, tasks done and the join date. A drawn card is kept by a hash of what it shows (200 at most) and avatars for 10 minutes, so a repeat costs nothing; the API also sends an `ETag` and answers `304` when it has not changed. Avatars come only from Discord's CDN, with a 3 s limit, shrunk to the size the card draws them at; requests for the same avatar share one download, and a failed one is not tried again for a minute. A member with no avatar, or one that could not be fetched, gets their initials drawn on the card. Each process draws at most 2 cards at once with up to 32 waiting; past that the API answers `503` with `Retry-After: 1` and the placeholder picture. The sticker on the card and the placeholder are shrunk the first time a process needs them, to 120 px and 870 px, the sizes they are shown at; the files in `Cards/stickers` stay full size. The API's lookups of the member and user on Discord stop after 3 s, and the card is then drawn from what is stored. Inside Discord, privacy does not apply. `CARD_SERVICE_URL` is no longer read and `check:config` warns if it is still set.

Each process checks its settings, connects to MongoDB, and only then listens (API) or logs in to Discord (bot). On SIGINT or SIGTERM it stops taking work, waits up to 10 s for what is in flight (requests, the scheduler run), closes Discord, the health server and MongoDB, then exits 0. A second signal, or the deadline, exits 1. pm2 waits 12 s before killing.

### Logs

Every line is one JSON object on standard output, which pm2 writes to `~/.pm2/logs/`. Each line has `level`, `time`, `service` (`bot`, `api` or `backup`) and an `event` name, for example `command.done`, `command.failed`, `button.done`, `scheduler.run`, `http.request` or `auth.rejected`. Lines inside one command carry its `interactionId`, `command` and `userId`; lines inside one API request carry its `requestId` (Cloudflare's `CF-Ray`, also returned as `X-Request-Id`); a scheduler run carries a `runId`.

Logs hold Discord ids only, never usernames, task titles, reasons or message text. Tokens, keys, request bodies and headers are redacted. On the server, `grep` and `jq` read them; on a development machine, `pino-pretty` (a dev dependency) formats them:

```bash
pm2 logs blossoming-sekai-bot --raw --lines 50 | jq -c 'select(.level != "debug") | {time, event, level}'
```

### Health

| Check                                               | Answers                                                                                         |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /health/live` on the API                       | 200 while the process runs                                                                      |
| `GET /health/ready` on the API                      | 200 with MongoDB connected, otherwise 503. `rateLimits` says `up`, `down` or `memory`           |
| `GET http://127.0.0.1:BOT_HEALTH_PORT/health/live`  | 200 while the bot runs                                                                          |
| `GET http://127.0.0.1:BOT_HEALTH_PORT/health/ready` | 200 when Discord is ready, MongoDB is connected and the scheduler ran within the last two hours |

Neither check is rate limited or logged, and neither returns anything personal.

### Error reports

With `SENTRY_DSN` set, failed commands, buttons and scheduler runs, API 500s, failed logins and crashes are reported to GlitchTip. Reports carry the error, the event name and ids; no user info, headers, bodies, cookies, query strings or breadcrumbs, and no tracing. `ops/glitchtip/compose.yml` runs GlitchTip on `127.0.0.1` only; it needs `SECRET_KEY` and `POSTGRES_PASSWORD` in `ops/glitchtip/.env`.

## Audit trail

Every privileged change is stored in the `auditevents` collection, in the same transaction as the change itself, so a strike never exists without its row or the other way round. Rows are kept forever and never edited.

| Field     | Holds                                                                                                                                                                                                                                                                                                                                                                               |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `at`      | When                                                                                                                                                                                                                                                                                                                                                                                |
| `action`  | `strike.added`, `strike.removed`, `strike.forgiven`, `member.onboarded`, `member.reactivated`, `member.deboarded`, `member.demoted`, `task.assigned`, `task.removed`, `task.completed`, `task.extended`, `submission.approved` / `denied`, `extension.approved` / `denied`, `hiatus.started`, `hiatus.denied`, `hiatus.ended`, `admin.override`, `apikey.created`, `apikey.revoked` |
| `actor`   | `{ kind: 'member', id }` for a Discord user, `{ kind: 'api', id, name }` for the API key that made the change, `{ kind: 'system', name: 'scheduler' }`, or `{ kind: 'system', name: 'cli' }` for `npm run keys`                                                                                                                                                                     |
| `via`     | `slash`, `component` (a button or menu), `api`, `scheduler` or `cli`                                                                                                                                                                                                                                                                                                                |
| `target`  | `discordId`, and `taskId` and `taskTitle` for a task; `keyId` and `keyName` for a key                                                                                                                                                                                                                                                                                               |
| `reason`  | The reason given, if any (strike, hiatus, deboard message)                                                                                                                                                                                                                                                                                                                          |
| `change`  | What moved, for example `{ strikes: { from: 2, to: 3 } }` or the old and new deadline                                                                                                                                                                                                                                                                                               |
| `context` | `interactionId`, `command`, `customId`, `requestId` or `runId`, matching the log lines                                                                                                                                                                                                                                                                                              |

Logins and logouts are logged (`auth.login`, `auth.login_denied`, `auth.logout`, `auth.session_ended`) but not stored here. A strike that could not move (already at 0 or 3) writes no row. `admin.override` is written when a check passes only because the user is in `ADMIN_USER_IDS`. A change with no actor in context is refused rather than stored unattributed. To read the trail, for example everything done to one member:

```js
db.auditevents.find({ 'target.discordId': '<id>' }).sort({ at: -1 })
```

## Database

Miku keeps its data in its own MongoDB on the server, started from `ops/mongo/compose.yml`:

- MongoDB 8.0, pinned by digest. A version bump is a pull request.
- A single-node replica set, `rs0`, because task writes use transactions.
- Reachable on `127.0.0.1:27017` only. Inside the container it listens on every address so Docker can forward the port; the host side is loopback.
- Authentication on, with a key file. Three users: `admin` (root, for setup and maintenance by hand), `miku` (read and write on `sekai`, and on `sekai_rehearsal` for restore drills) for the bot and the API, and `miku-migrate` (read and write plus `dbAdmin` on both) for `npm run migrate` only.
- 0.5 GB cache inside a 1 GB container limit. Data lives in the `miku-mongo-data` volume. It restarts with Docker unless stopped by hand.

Set it up once, from the repository root, on the server:

```
bash ops/mongo/setup.sh
```

It creates `~/miku-mongo/` (or `MONGO_SECRETS_DIR`) with the key file and the three passwords, readable only by you, starts the container, creates the replica set and the users, and adds `LOCAL_MONGO_URI` and `MIGRATE_MONGO_URI` to `.env`. Running it again changes nothing, except a password whose file you replaced, and adds whichever of the two addresses `.env` lacks. Passwords never appear on a command line or in the logs.

To drop the rehearsal database after a drill:

```
docker compose -f ops/mongo/compose.yml exec -T mongo mongosh --quiet --file /ops/drop-rehearsal.js
```

### Migrations

Collections and indexes are created by migrations, never at start-up: the bot, the API and the key tool connect with Mongoose's `autoIndex` and `autoCreate` off. Each migration is a file in `DB/Migrations/` with an id (`0001-baseline`, `0002-...`), an `up`, a `down` and a `verify` that checks the result, counts included, after either direction. `index.ts` lists them in order.

```
npm run migrate -- status            # applied, pending, and any the code does not know
npm run migrate -- up                # apply everything pending, in order
npm run migrate -- down              # revert the newest
npm run migrate -- down --to <id>    # revert everything after <id>, newest first
```

`--database <name>_rehearsal` runs any of these on another database of the same server, with no backup, so a migration can be tried up, down and up again on a restored copy before it touches live data. Only names ending in `_rehearsal` are accepted:

```
npm run restore -- <BACKUP_DIR>/sekai-<newest> MONGO_URI --database sekai_rehearsal
npm run migrate -- up --database sekai_rehearsal
npm run migrate -- down --to 0001-baseline --database sekai_rehearsal
npm run migrate -- up --database sekai_rehearsal
```

| Migration                    | What it does                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0001-baseline`              | Every collection and the indexes the app used to build at start-up                                                                                                                                                                                                                                                                                                                                                              |
| `0002-drop-member-task-list` | Removes each member's `assignments` id list; tasks are found by `userId`. `down` rebuilds the lists from the tasks                                                                                                                                                                                                                                                                                                              |
| `0003-task-source-id`        | Unique index on `sourceId`, so a repeated `/assign`, bulk assign or keyed API request makes one task                                                                                                                                                                                                                                                                                                                            |
| `0004-extended-from-count`   | `extensionCount` is the only record of extensions; a task flagged `hasExtended` with no count gets 1, and the flag is removed. Answers still show `hasExtended`                                                                                                                                                                                                                                                                 |
| `0005-timestamps`            | `createdAt` and `updatedAt` on members and tasks, set from `joinedAt` or `assignedAt` (else the id's time). Mongoose keeps them current from then on                                                                                                                                                                                                                                                                            |
| `0006-deboarded-names`       | `deboarded_at` and `deboarded_statusMessage` become `deboardedAt` and `deboardedMessage`                                                                                                                                                                                                                                                                                                                                        |
| `0007-free-members-index`    | Replaces `{discordUserId, status}` with `{discordUserId, status, completedAt, deadline}`, which also serves "most recently completed task" for `/checkfree`                                                                                                                                                                                                                                                                     |
| `0008-read-indexes`          | Adds `_id` as the tie-break to the strikes and audit-by-member indexes and adds `{discordUserId, assignedAt, _id}`, so the strikes list, member history, member task pages and audit pages read in index order instead of sorting in memory                                                                                                                                                                                     |
| `0009-member-search-grams`   | Gives every member `searchGrams`, the lower-cased three-letter pieces and first one and two letters of their name and Discord id, indexed with `joinedAt` and `_id` so a search reads matching members already newest first. `down` removes the field and the index                                                                                                                                                             |
| `0010-discord-name-grams`    | Gives every member with a Discord display name `discord.names` (that name, until the bot's next start fills in their nickname and Discord username) and `discordNameGrams`, the same pieces of those names, indexed with `joinedAt` and `_id`, so search finds the names Discord shows. The bot rewrites both on every Discord update. `down` removes them and the index                                                        |
| `0011-task-pause-and-length` | Gives every task `durationMs`: the role table length for its type, else the deadline it was assigned with (audit log), else its deadline less its extensions, else one week. Pending tasks of members on hiatus get `deadline: null` and `pausedAt` (when the hiatus started); pending tasks left at 2099 by members already back restart with their full length. `down` puts paused tasks back at 2099 and removes both fields |
| `0012-write-validation`      | Fills fields the app already read as a default when missing (`extensionCount` 0, both reminder flags `false`, `strikes` 0, `isOnHiatus` and `isDeboarded` `false`, `profileVisibility` `private`), checks every row passes, then gives `assignments` and `users` the rules in [Write rules](#write-rules). Stops before adding rules if any row would break them. `down` removes the rules and keeps the filled values          |

To undo `0011-task-pause-and-length`, restore the backup taken before it ran rather than running `down` and then `up`: `down` puts paused tasks back at 2099, so a second `up` can no longer measure a length from the original deadline and gives those tasks one week.

`migrate` connects with `MIGRATE_MONGO_URI` when it is set, else `MONGO_URI`. Adding or removing collection rules needs `dbAdmin`, which `miku` does not have, so set `MIGRATE_MONGO_URI` (`ops/mongo/setup.sh` adds it) before applying `0012-write-validation`.

#### Write rules

MongoDB itself refuses a task or member write that breaks these rules, whatever wrote it (the bot, the API, a migration or a hand-run script), with error 121 `Document failed validation`:

- Tasks: `userId` an id; `discordUserId`, `roleCategoryId`, `roleName` and `taskType` non-empty text; `status` one of `PENDING`, `COMPLETED`, `LATE`, `EXCUSED`; `assignedAt` a date; `deadline` a date or `null`; `durationMs` above 0; `extensionCount` 0 to 2; both reminder flags true or false. A pending task has either a deadline or `pausedAt`, never both and never neither; any other task has no `pausedAt`. A completed task has `completedAt`, except tasks created before 2026-11-25, when completion times were not yet recorded.
- Members: `discordId` non-empty text; `strikes` 0 to 3; `isOnHiatus` and `isDeboarded` true or false; `profileVisibility` `public` or `private`; `roles` a list of text.

Role names and task types are checked by the app against the role table instead, so a change to the role table never needs a migration.

`npm run db:orphans` lists tasks whose member no longer exists, oldest first, and changes nothing.

`up` and `down` take a backup into `BACKUP_DIR` first (the same backup as the nightly one, verified) and record its name with each migration in the `migrations` collection; with nothing to do they take none. A lease named `migrations` keeps two runs from overlapping; it expires after 30 minutes if a run dies. A failed step stops the run, records nothing for that migration and names the backup to restore from. `up` refuses when the database has a migration the code does not know (deploy that code first) and when a pending migration is older than one already applied (give it a newer id).

The bot and the API check the `migrations` collection after connecting. If the code knows a migration the database has not had, they log `db.migrations_pending` with the ids and exit 1, so run `migrate up` before restarting them. Migrations the code does not know only log `db.migrations_unknown`: that is the state after rolling the code back. `0001-baseline` creates every collection and the indexes the app used to build at start-up, written out in the migration itself; on a database that already has them it changes nothing, and a conflicting index fails it rather than being replaced. Tests build every database with the migrations, and one test fails if a schema declares an index no migration creates. The `sessions` collection's expiry index stays with connect-mongo, which manages that collection.

## Backups

`npm run backup` makes a backup. It needs Node only, no MongoDB tools.

Add to `.env`:

- `BACKUP_DIR` - Where backups go. Use a different disk from the server's own, or a synced folder, so one failure cannot lose both
- `BACKUP_RETENTION_DAYS` - Days to keep (default `14`). The newest backup is never removed
- `BACKUP_COPY_DIR` - Optional. Each verified backup is copied here and checked again, with the same retention. Collect it from here
- `MIRROR_URI` - Optional. Each verified backup is restored here, replacing what was there, so an off-site database always holds last night's data. The database name must end in `_mirror` and the address must differ from `MONGO_URI`, so the mirror can never drop live data
- `DEV_USER_IDS` - Optional. Who gets a Discord DM, sent with `BOT_TOKEN`, when any step fails

Each run writes `sekai-<UTC time>/`: one gzipped EJSON file per collection plus `manifest.json` with counts and indexes. It then re-reads every file to check the counts, deletes backups past retention and logs the database size. The copy and the mirror run only after that check. If the copy fails the mirror still runs; any failure exits with code 1 and sends the DM. A failed backup leaves nothing half written.

Backups contain member data. Keep `BACKUP_DIR` and `BACKUP_COPY_DIR` readable only by the account that runs the bot.

Run it nightly. On Windows (Task Scheduler):

```powershell
schtasks /Create /TN "Sekai backup" /SC DAILY /ST 03:00 /TR "cmd /c cd /d \"C:\path\to\Blossoming Sekai's Miku\" && npm run backup >> backup.log 2>&1"
```

On Linux (`crontab -e`):

```
0 3 * * * cd "/path/to/Blossoming Sekai's Miku" && npm run backup >> backup.log 2>&1
```

If the cron line names a Node binary by its full path, update it when Node is upgraded, or every backup fails.

`npm run mirror` restores the newest backup into `MIRROR_URI` by hand, for example to seed the mirror the first time.

To restore, point at an empty database. Restore refuses any database that already has one of the backed-up collections, so it cannot overwrite live data. The target is an address or, better, the name of a `.env` line holding one, so no password goes on the command line. `--database` picks another database on the same server:

```
npm run restore -- <BACKUP_DIR>/sekai-20261122T030000Z LOCAL_MONGO_URI --database sekai_rehearsal
```

To check a database against a backup, collection by collection (document counts, and every index with its options):

```
npm run db:compare -- <BACKUP_DIR>/sekai-20261122T030000Z LOCAL_MONGO_URI --database sekai_rehearsal
```

It prints `ok` or `DIFF` per collection and exits 1 on any difference. With no `.env` line named it checks `MONGO_URI`.

## Development

CI runs the same checks on every pull request. Run them locally with:

```
npm run typecheck
npm run lint
npm run format:check
npm run docs:check
npm run coverage
```

`npm run docs:check` fails when `PERMISSIONS.md` no longer matches the permission policies and command definitions, or when the API reference in `docs/api` (its `openapi.json` and one page per route group) no longer matches the routes and request schemas in `API/v1/docs/catalogue.ts`; `npm run docs:permissions` and `npm run docs:api` rewrite them. A test fails if a route the API serves is missing from the catalogue, or the catalogue lists one it does not serve. `npm run docs:build` builds the reference site into `docs/api/.vitepress/dist`, which is not committed. How to make a change, and the rules each layer follows, are in [CONTRIBUTING.md](CONTRIBUTING.md).

`npm run coverage` runs the tests and then the coverage gate. Every file must be fully covered unless `coverage-floors.json` lists it with the number of lines, branches, functions and statements it may leave uncovered. The gate fails if any file goes over its cap, and also if a file improves without its cap being lowered, so the caps always match reality. After adding tests, run `npm run coverage:update` to lower the caps; it never raises them. A cap can only go up by editing the file, which shows in review.

The characterisation suite in `tests/characterisation/` records everything the bot says and stores for each command, button, menu and scheduler run. Regenerate its recordings with `--test-update-snapshots` only when a change is meant to alter behaviour.

`npm run scale:scheduler` seeds a throwaway in-memory MongoDB with 1,000,000 pending tasks (`--tasks`, `--members`, `--horizon-days`, `--overdue-share` change it) and prints how long the scheduler takes to find due reminders, overdue tasks and pending notices. It never connects to `MONGO_URI`.

The rate-limit tests against a real Redis run when `REDIS_TEST_URL` points at a throwaway one (CI starts a Redis service; locally, `docker run --rm -p 6390:6379 redis:8.4-alpine` and `REDIS_TEST_URL=redis://127.0.0.1:6390`). They are skipped locally without it and fail in CI without it.

`npm run load:api` starts the API with 1, 2, 4 and 8 workers against a throwaway in-memory MongoDB and prints requests per second and latency for three routes (`--workers`, `--seconds`, `--connections`, `--members`, `--redis`). It blanks every `.env` value it does not set, so it never reaches Discord, GlitchTip or `MONGO_URI`.

`npm run mutation` runs Stryker over `Utils/domain/`, `Services/`, `Config/` and `Runtime/` against their unit tests and fails below a 95% mutation score. The HTML report goes to `reports/mutation/`. CI runs it on pull requests that touch that code and every night.

CI also fails on:

- a production dependency with a moderate or worse advisory
- any dependency with a high or worse advisory
- a secret anywhere in the history (gitleaks)

CodeQL scans every pull request with the `security-extended` queries and reports what it finds as a code scanning check on the PR.

Dependabot opens weekly update PRs for npm packages and GitHub Actions. It holds back major versions of TypeScript and `@types/node`, which move with typescript-eslint support and the Node runtime.

### Scale proof

The `scale:` scripts prove the data layer, API and bot at production size against a real MongoDB on the same machine. They refuse any address that is not `127.0.0.1`, `localhost` or `[::1]`, and any database whose name does not start with `sekai_scale`, so they cannot touch the live database.

- `npm run scale:run -- --uri mongodb://127.0.0.1:PORT/sekai_scale?directConnection=true --out DIR` seeds steps of 10k members and 1M tasks, 100k and 10M, then 1M and 100M (`--steps 10000:1000000,...` changes them). It also seeds 10 audit events per member. After each step it times every hot read and checks with the profiler that none scans a collection, then times the full passes and the three scheduler scans. Each step's numbers go to `DIR/results/`. Progress is saved after every batch, so a stopped run picks up where it left off when started again. Each timed read has a budget (`--budget-seconds`, 120 by default). A read that runs over it is stopped in MongoDB and recorded as over budget, so one slow query cannot hold up the run.
- `npm run scale:status -- --out DIR` shows the phase, progress, rate and time left. It also shows free disk and the `sekai-scale-mongo` container's CPU, memory and disk use, and says when the run has stopped or stalled. With `--uri`, it also lists the long MongoDB calls running on the scratch database, such as an index build and how far it has got, and a run waiting on one counts as running, not stalled.
- `SCALE_REDIS_URL=... npm run scale:load -- --uri ... --out DIR` starts the API on the seeded data. The Redis address comes only from `SCALE_REDIS_URL`, so its password never appears in a command line or the process list. It raises connections from 8 to 256 over a mix of the roster, member summary, history, tasks and a cached card, and stops at the first level past 250 ms p97.5 or 1% errors. It then probes each route on its own, including cards drawn fresh. `--api-cpus 0-2` pins the API to those cores.
  - The API runs with a local Discord stub (`tools/scale/discordStub.js`). It answers member, user and role lookups and serves a 512 px avatar after 50 ms, so cards go through the real avatar download and shrink without calling Discord. Any other outside address is refused.
  - Every level and probe records the count of each status code and of timeouts, shown in the report's answers column. A share of failures is taken over the requests sent, so a timeout counts once.
  - `DIR/load.json` is rewritten after every level, probe and memory sample, and marked complete at the end. Memory of the API primary and each worker is sampled every 5 s (`--memory-seconds`).
  - On Ctrl-C or SIGTERM it records what it has, stops the API it started and exits with 130 or 143. If the load tool is killed outright, the API stops itself when its link to the tool closes.
  - A `TimeoutNegativeWarning` from the load tool comes from autocannon's request timer firing late. It means the load tool's own core is saturated and its numbers are less exact, not that the API is slow; give it a core of its own or more `--threads`.
- `npm run scale:bot -- --out DIR` adds 10k, 100k and 1M members to a bot client that uses the real cache limits. It records the heap after each, and again after an idle sweep.
- `npm run scale:report -- --out DIR` writes `DIR/report.md`, which compares every number with its target. A load run that did not finish is marked partial, with what it reached.

On the server's 5400 rpm disk, with MongoDB's cache at 1.5 GB, the 1M-member run (100M tasks, 16 GB of indexes) found no read scanning a collection. Member search answered in 204 ms. The reads that pass 100 ms there are the ones that fetch many of one member's tasks: the task tally behind the summary (1.4 s p95 for 269 tasks), member history (364 ms for 50), task by name (237 ms) and the member tasks page (149 ms). Each already reads only the tasks it returns, so the time is disk seeks, not the query; at 10k members the tally takes 16 ms. A covering index would add several GB more to the same cache, so it waits until a real server nears that size. The scheduler and the analytics full passes are the other limits on this disk (see Reminder System and the stats `503`).

## Permission Roles

### Owner

- Highest access level
- Can assign tasks, onboard users, and grant hiatus
- Can perform actions on behalf of other users
- Can approve all types of requests

### Manager

- Can manage strikes (add/remove)
- Can approve/deny extension requests
- Can approve/deny hiatus requests

### Onboarded User

- Can submit tasks
- Can request extensions for own tasks
- Can request hiatus
- Can end own hiatus

### Admin Users

- Hardcoded user IDs that bypass all role restrictions
- Reserved for bot developers/maintainers

See [PERMISSIONS.md](PERMISSIONS.md) for detailed permission documentation.

## Database Schema

### User Schema

- Discord user ID and username
- Strike count (0-3)
- Hiatus status, and whether and when they were deboarded, with the deboard message
- Their crew roles and join date
- Profile visibility on the website: `private` (default, including records from before the setting) or `public`
- The Discord snapshot (`discord`: names, avatar, role ids, whether they are in the server) and its search pieces
- `createdAt` and `updatedAt`
- Tasks are not listed on the member; they are found by `userId` and `discordUserId` on each task

### Hiatus Request Schema

- Member, reason and the channel the request was made in
- When it was requested
- Status (pending, approved, denied), who decided and when; a request is decided once

### Task Request Schema

- A submission or extension request: the task, the member, who asked (an owner may ask for a member), the reason (extensions) and the channel
- When it was asked; status pending, approved or denied, who decided and when
- At most one pending request per task and kind; asking again while one is pending reuses it. A request whose approval message could not be posted is withdrawn. Stored from 2026-12 on; older requests were never stored

### API Key Schema

- Name and scopes (`read`, `write`)
- SHA-256 hash of the secret; the key itself is never stored
- When it was created, last used (to the minute) and revoked

### Assignment Schema

- User reference
- Discord user ID for quick lookups
- Role category and name
- Task type and custom name
- Description
- Assignment and deadline dates; `deadline` is `null` while the task is paused for a hiatus, with `pausedAt` set
- `durationMs`, the length the task was given, which sets its reminder times and its restart after a hiatus
- `extensionCount` (0 to 2) and, for custom tasks, the extension length
- Reminder tracking flags, and the late notice and strikes for an overdue task
- Submission channel ID for notifications
- Status (PENDING, COMPLETED, LATE, EXCUSED) and `completedAt`
- `createdAt` and `updatedAt`

## API Endpoints

`npm run start:api` starts it. Every route is under `/api/v1`. Routes marked _key_ need an `x-api-key` header with the `write` scope. Who may read what is in [Access](#access).

The full reference, with every parameter, body field and problem code, is at `/api/v1/docs/`, and the same description as OpenAPI 3.0 is at `/api/v1/openapi.json`. Both are built from the request schemas the API checks and are open to anyone; the reference site needs `npm run docs:build` on the server, and answers 503 `DOCS_NOT_BUILT` until then.

| Route                                                        | What it does                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health/live`, `GET /health/ready`                      | See [Health](#health)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `GET /api/v1/users?search&limit&cursor`                      | Members, newest first, with names, avatars and roles from Discord when `BOT_TOKEN` and `GUILD_ID` are set. `search` finds any part of the server nickname, Discord display name, Discord username, stored username or id, ignoring case; one or two characters match the start. It reads only members holding every three-letter piece of the text (`searchGrams`, `discordNameGrams`), and stops after 2 s with `503 QUERY_TOO_SLOW` |
| `POST /api/v1/users` _key_                                   | Create a member (`discordId`, `username`)                                                                                                                                                                                                                                                                                                                                                                                             |
| `GET /api/v1/users/:discordId`                               | A member with their tasks                                                                                                                                                                                                                                                                                                                                                                                                             |
| `GET /api/v1/users/:discordId/summary`                       | Profile summary used by the web app                                                                                                                                                                                                                                                                                                                                                                                                   |
| `GET /api/v1/users/:discordId/stats`                         | Totals (open, overdue, completed on time and late, excused), on-time rate, extensions used, completions per month for the last 12 months and per role                                                                                                                                                                                                                                                                                 |
| `GET /api/v1/users/:discordId/tasks?status&limit&cursor`     | The member's tasks, newest first                                                                                                                                                                                                                                                                                                                                                                                                      |
| `GET /api/v1/users/:discordId/requests`                      | The latest 50 submission, extension and hiatus requests, newest first, each `open`, `closed` (its task finished), `expired` (past the 14 days its buttons work), `approved` or `denied`                                                                                                                                                                                                                                               |
| `GET /api/v1/users/:discordId/history?type&limit&cursor`     | Audit rows about the member, latest first; `type` is `all`, `strikes`, `hiatus`, `tasks` or `membership`. Who made each change is not shown                                                                                                                                                                                                                                                                                           |
| `GET /api/v1/users/:discordId/card.png`                      | The ID card image. A missing member gets 404, a failed render 500, too many cards drawing at once 503, all with the placeholder picture                                                                                                                                                                                                                                                                                               |
| `GET /api/v1/users/:discordId/share`                         | Link preview page that redirects to the web profile                                                                                                                                                                                                                                                                                                                                                                                   |
| `POST /api/v1/users/:discordId/strikes/add`, `/remove` _key_ | Change an existing member's strikes                                                                                                                                                                                                                                                                                                                                                                                                   |
| `POST /api/v1/assignments` _key_                             | Assign a task: `discordId`, `roleCategoryId`, `taskType` (one the role lists, or `custom`), optional `deadlineHours` (required for `custom`; otherwise the role rule sets the deadline), `roleName` (must be the name of the role `roleCategoryId` picks, in any case; else 400 `ROLE_NAME_MISMATCH`), `taskName`, `description`                                                                                                      |
| `POST /api/v1/assignments/:taskId/complete`, `/extend` _key_ | Complete a task, or extend it by `extensionHours`; a task paused for a hiatus is a 409 `TASK_PAUSED` problem                                                                                                                                                                                                                                                                                                                          |
| `GET /api/v1/assignments/pending/:discordId`                 | A member's next pending task                                                                                                                                                                                                                                                                                                                                                                                                          |
| `GET /api/v1/assignments/overdue?limit&cursor`               | Overdue tasks, earliest deadline first                                                                                                                                                                                                                                                                                                                                                                                                |
| `GET /api/v1/analytics/assignments?…&sort&limit&cursor`      | Filtered and sorted tasks                                                                                                                                                                                                                                                                                                                                                                                                             |
| `GET /api/v1/analytics/users?limit&cursor`                   | Members, newest first, 200 a page by default                                                                                                                                                                                                                                                                                                                                                                                          |
| `GET /api/v1/analytics/stats?groupBy&…`                      | Grouped totals, kept in Redis for 5 minutes per query; one computation per query at a time. Analytics queries stop after 10 s with `503 QUERY_TOO_SLOW`; for stats that answer is kept for 60 s with `Retry-After: 60`, so repeats don't start the scan again                                                                                                                                                                         |
| `GET /api/v1/openapi.json`, `GET /api/v1/docs/`              | This API as OpenAPI 3.0, and the reference site built from it                                                                                                                                                                                                                                                                                                                                                                         |
| `GET /share/user/:discordId`, `/card.svg`                    | Share page and its SVG card                                                                                                                                                                                                                                                                                                                                                                                                           |
| `PUT /api/v1/me/visibility` _session_                        | Set your own profile `public` or `private`. Needs a login session, the `x-csrf-token` from `/auth/me`, and an allowed `Origin`                                                                                                                                                                                                                                                                                                        |
| `GET /auth/discord/login?return=/path`                       | Starts "Log in with Discord" (`identify` only), returning to that path on the site afterwards                                                                                                                                                                                                                                                                                                                                         |
| `GET /auth/discord/callback`                                 | Where Discord sends the browser back. Failures return to the site as `/?login=cancelled`, `failed`, `denied` or `unavailable`                                                                                                                                                                                                                                                                                                         |
| `GET /auth/me`                                               | Who is logged in: `id`, `username`, `role` (`member` or `staff`), `csrfToken`, `visibility`. 401 when no one is                                                                                                                                                                                                                                                                                                                       |
| `POST /auth/logout` _session_                                | Ends the session (CSRF token and allowed `Origin` required)                                                                                                                                                                                                                                                                                                                                                                           |

### Answers

- One item is `{ "data": … }`. A list is `{ "data": [ … ], "page": { "next": "…", "limit": 50 } }`; pass `next` back as `cursor` for the following page, until `next` is `null`. Lists default to 50 (tasks 100, analytics members 200) and take at most 200.
- Every refusal and failure is [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem details, `application/problem+json`: `type`, `title`, `status`, `code`, `detail` when there is more to say, `errors` (each with `path` and `message`) when the request was not valid, and the `requestId` also sent as `X-Request-Id`. A 500 never carries detail; it is logged and reported.
- The three analytics answers still carry `"success": true` for the web app's current release. It goes with the old paths.

### Requests and headers

- Writes take JSON only, at most 64 kB, and the key is checked before the body is read. A larger body is a 413 `BODY_TOO_LARGE` problem, and any other content type is a 415 `UNSUPPORTED_MEDIA_TYPE` problem.
- `POST /api/v1/assignments` takes an optional `Idempotency-Key` header (1 to 255 visible ASCII characters), kept per key or login. Sending the same key and body again returns the first task with `200` and `Idempotent-Replayed: true` and makes no second task or audit event, even when the two requests arrive together. The same key with a different body is a 422 `IDEMPOTENCY_KEY_REUSED` problem. Retry a failed or timed-out create with the same key.
- Past the rate limit, v1 answers a 429 `RATE_LIMITED` problem with `Retry-After`.
- Every answer carries `Strict-Transport-Security: max-age=63072000` (this host only), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` and a Content Security Policy. JSON may load nothing. The landing and share pages allow only their own styles, by the SHA-256 hash of each style block, so every visitor gets the same page and Cloudflare can cache it. The card images can be embedded on other sites; everything else is same-origin only.
- The pages use the system fonts. To use a hosted font, set it in `API/views/fonts.ts`; the pages and their policy both follow it.

### Access

**Keys.** Programs call the API with a named key in `x-api-key`. Keys are made on the server and shown once:

```bash
npm run keys -- create --name website --scopes read,write
npm run keys -- list
npm run keys -- revoke <key id>
```

A key is `miku_<id>_<secret>`; only a SHA-256 hash of the secret is stored. Creating and revoking a key are written to the audit trail, and every write made with a key names it. To rotate, create a new key, switch the caller, then revoke the old one. A missing key on a write is a 401, a key without the `write` scope a 403 `SCOPE_MISSING`, and an unknown, malformed or revoked key a 401 on any route.

**Login.** The website logs people in with Discord. Only onboarded members, managers, owners and admins (`ADMIN_USER_IDS`) can log in; the API checks the server at login and again at most every 10 minutes, so someone who leaves or is deboarded loses access within 10 minutes. A login lasts `SESSION_DAYS` (30 by default). The session lives in the `sessions` collection; the cookie is `__Host-sekai.sid` in production (`HttpOnly`, `Secure`, `SameSite=Lax`, this host only). Deleting a row there ends that session. A login never writes data except the member's own profile visibility.

**Reads.** With `READ_ACCESS=public` (the default) every read is open, as before. With `READ_ACCESS=gated`:

| Read                                                                                    | Logged out       | Member                                                                              | Manager, owner, admin, `read` key |
| --------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------- | --------------------------------- |
| A profile, its summary, stats, tasks, requests, history, pending task, card, share page | public ones only | their own and public ones                                                           | all                               |
| The member list (search)                                                                | no               | everyone; a private profile's row has only id, name, avatar and `profileVisibility` | all                               |
| Overdue tasks, analytics, every read on the old paths                                   | no               | no                                                                                  | yes                               |

A refusal is 401 `LOGIN_REQUIRED` when no one is logged in, and 403 `PROFILE_PRIVATE`, `STAFF_ONLY` or `SCOPE_MISSING` otherwise. A private profile's card and share link show a plain "private profile" picture and page instead, so a link preview never shows the details. Members choose with `/visibility` or on the website; profiles start private. Cards of a profile seen only because of who is logged in are sent `Cache-Control: private, no-store`.

Caching, which Cloudflare follows when its Browser Cache TTL is set to respect existing headers:

| Answer                                                                                  | `Cache-Control`                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Card image and share page of a profile anyone can see                                   | `public, max-age=60, s-maxage=300, stale-while-revalidate=60`: browsers recheck after a minute (a 304 when the card is unchanged), Cloudflare keeps it five minutes, so a profile made private can still show there for up to five minutes |
| Card image and share page seen only because of who is logged in                         | `private, no-store`                                                                                                                                                                                                                        |
| Landing page                                                                            | `public, max-age=300, s-maxage=3600, stale-while-revalidate=60`                                                                                                                                                                            |
| Everything else: JSON, problems, private and missing pages, placeholders, login, health | `no-store`                                                                                                                                                                                                                                 |

### Old paths

`/api/users/...` and `/api/assignments/...` answer exactly as before until **30 December 2026**, with `Deprecation`, `Sunset` and a `Link: <…>; rel="successor-version"` header naming the new path. Each call is logged as `http.deprecated`, so the logs show when nothing calls them any more.

### Slash command text

Discord limits what members can type, and the bot trims anything longer and drops control characters: task names 100 characters, descriptions 1000, extension, hiatus and strike reasons 500, deboard messages 500.

## Credits

### Development

- **Primary Developer**: Azaken/Aza
- **Bot Character**: Hatsune Miku (Project SEKAI)
- **Framework**: Discord.js v14
- **Server Owner**: Charlie
- **Bot Icon**: Sunny

### Acknowledgments

- Discord.js community for excellent documentation
- Project SEKAI for character inspiration
- MongoDB team for reliable database solutions

### License

This project is licensed under the [MIT](LICENSE) License.

---

**Note**: This bot is designed for the Blossoming SEKAI creative community. All configuration should be adjusted to match your specific server structure and workflow requirements.
