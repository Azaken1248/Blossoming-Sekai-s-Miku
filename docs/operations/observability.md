# Observability

## Logs

Every line is one JSON object on standard output, which Docker keeps, up to 50 MB per container. Each line has `level`, `time`, `service` (`bot`, `api` or `backup`) and an `event` name, for example `command.done`, `command.failed`, `button.done`, `scheduler.run`, `http.request` or `auth.rejected`. Lines inside one command carry its `interactionId`, `command` and `userId`; lines inside one API request carry its `requestId` (Cloudflare's `CF-Ray`, also returned as `X-Request-Id`); a scheduler run carries a `runId`.

Logs hold Discord ids only, never usernames, task titles, reasons or message text. Tokens, keys, request bodies and headers are redacted. On the server, `grep` and `jq` read them; on a development machine, `pino-pretty` (a dev dependency) formats them:

```bash
ops/miku/miku logs bot | jq -c 'select(.level != "debug") | {time, event, level}'
```

## Health

| Check                                               | Answers                                                                                         |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /health/live` on the API                       | 200 while the process runs, with the `version` that runs                                        |
| `GET /health/ready` on the API                      | 200 with MongoDB connected, otherwise 503. `rateLimits` says `up`, `down` or `memory`           |
| `GET http://127.0.0.1:BOT_HEALTH_PORT/health/live`  | 200 while the bot runs, with the `version` that runs                                            |
| `GET http://127.0.0.1:BOT_HEALTH_PORT/health/ready` | 200 when Discord is ready, MongoDB is connected and the scheduler ran within the last two hours |

Neither check is rate limited or logged, and neither returns anything personal.

## Error reports

With `SENTRY_DSN` set, failed commands, buttons and scheduler runs, API 500s, failed logins and crashes are reported to GlitchTip. Reports carry the error, the event name and ids, and the version that runs; no user info, headers, bodies, cookies, query strings or breadcrumbs, and no tracing. `ops/glitchtip/compose.yml` runs GlitchTip on `127.0.0.1` only; it needs `SECRET_KEY` and `POSTGRES_PASSWORD` in `ops/glitchtip/.env`.

## What to watch

| Signal                                                | Means                                                                         |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| `/health/ready` not 200                               | MongoDB unreachable, or for the bot Discord or the scheduler stale            |
| `scheduler.failed`, or no `scheduler.run` for 2 hours | Reminders and late notices have stopped                                       |
| `db.migrations_pending` and exit 1                    | Code is newer than the database; run `npm run migrate -- up`                  |
| `rate_limits.store_down`                              | Redis unreachable; the API serves without its own limits                      |
| `discord.connect_slow`                                | A connection to Discord did not open within 0.6 seconds, so another was tried |
| `demotion.failed`, `dm.failed`                        | Discord refused a role change or a direct message                             |
| `Document failed validation` (code 121)               | A write broke the [write rules](../architecture/data-model.md#write-rules)    |
| `http.deprecated`                                     | Something still calls the old `/api/users` or `/api/assignments` paths        |
| Backup DM to `DEV_USER_IDS`                           | A backup, copy or mirror failed                                               |

What to do about each is in [Runbooks](./runbooks.md).
