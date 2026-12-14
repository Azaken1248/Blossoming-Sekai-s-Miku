# Architecture overview

![System context](../diagrams/system-context.svg)

## Processes

| Process | Entry point       | Does                                                                                      | Scales                                                                 |
| ------- | ----------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Bot     | `bot.js`          | One Discord connection: slash commands, buttons, menus, member sync, the hourly scheduler | One copy. A lease makes sure only one scheduler runs even if two start |
| API     | `API/api.js`      | `/api/v1`, "Log in with Discord", cards and share pages, health checks                    | A primary starts `API_WORKERS` workers with Node's `cluster`           |
| Backup  | `npm run backup`  | Nightly backup, copy and mirror                                                           | Run by cron or Task Scheduler                                          |
| Migrate | `npm run migrate` | Database changes, one numbered migration at a time                                        | A lease stops two runs overlapping                                     |

Each process checks its settings, connects to MongoDB, refuses to start if a migration is pending, and only then
listens or logs in. On `SIGINT` or `SIGTERM` it stops taking work, waits up to 10 seconds for what is in flight, closes
its connections and exits.

## Stores

| Store     | Holds                                                                                                          |
| --------- | -------------------------------------------------------------------------------------------------------------- |
| MongoDB   | Members, tasks, requests, audit rows, API keys, login sessions, bulk-assign pickers, leases, migration history |
| Redis     | API rate-limit counts shared between workers, and cached analytics totals                                      |
| Disk      | Backups (`BACKUP_DIR`, optional `BACKUP_COPY_DIR`) and pm2 logs                                                |
| GlitchTip | Error reports, with no personal data                                                                           |

MongoDB runs as a single-node replica set so that writes touching several records can be transactions
([ADR 0005](../adr/0005-transactions-for-multi-record-writes.md), [ADR 0007](../adr/0007-self-hosted-mongodb.md)).

## Outside services

| Service    | Used for                                        | If it is down                                                          |
| ---------- | ----------------------------------------------- | ---------------------------------------------------------------------- |
| Discord    | Commands, messages, member data, avatars, login | The bot waits and reconnects; the API serves stored names and initials |
| Cloudflare | TLS, caching and the tunnel in front of the API | The API is unreachable from outside                                    |
| Redis      | Shared rate limits                              | The API keeps serving without its own limits and logs it               |
| GlitchTip  | Error reports                                   | Reports are dropped; logs still have everything                        |

## Request paths

- **Slash command:** Discord → bot router → permission guard → service → repository → MongoDB, then the reply view,
  then any channel posts or direct messages after the write has committed.
- **API call:** Cloudflare → API worker → rate limit → access check → request schema → service → repository →
  MongoDB → `{ data }` or a problem.
- **Scheduler run:** timer → lease → three scans (reminders, overdue, notices) → service → Discord messages.

## Where to read more

- [Layers](./layers.md): how the code is split and what each part may use.
- [Data model](./data-model.md): every collection and the rules MongoDB enforces.
- [Scheduler](./scheduler.md) and [Audit trail](./audit.md).
- [Decision records](../adr/): why it is built this way.
