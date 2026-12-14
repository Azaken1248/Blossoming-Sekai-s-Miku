# Introduction

Miku is the Discord bot and web API that the Blossoming Sekai crew uses to hand out creative work, keep track of
deadlines and hold members to them. Owners assign tasks to members by role (a voice actor gets a skit, a mixer gets a
cover). Miku reminds members before each deadline, takes their submissions and extension requests to managers for
approval, gives a strike for a missed deadline and removes a member's crew roles at three strikes. Members can pause
everything with a hiatus.

The same data is open to the crew's website through the API: member profiles, task history, ID cards and analytics.

## What it is made of

| Part      | What it does                                                                                    |
| --------- | ----------------------------------------------------------------------------------------------- |
| The bot   | Slash commands, approval buttons and the hourly scheduler that sends reminders and late notices |
| The API   | `/api/v1` for the website and trusted programs, "Log in with Discord", ID cards and share pages |
| MongoDB 8 | Every member, task, request, audit row, login session and lease, as a single-node replica set   |
| Redis     | Rate-limit counts shared between API workers (only when the API runs more than one)             |
| GlitchTip | Self-hosted error reports                                                                       |

Both processes run TypeScript directly on Node 26 with no build step, and share one code base: the bot and the API are
two front doors to the same services. See [Architecture](../architecture/overview.md).

## Tech stack

- **Runtime:** Node.js 26 (type stripping), TypeScript 6 in strict mode
- **Discord:** discord.js 14
- **Data:** MongoDB 8 through Mongoose 9, with transactions
- **API:** Express 5 with helmet, cors and express-rate-limit; express-session and connect-mongo for logins; Redis and
  rate-limit-redis for shared limits
- **Validation:** zod for every setting and every API request
- **Observability:** pino JSON logs, @sentry/node reporting to GlitchTip
- **Cards:** sharp, with bundled Inter and JetBrains Mono fonts
- **Quality:** ESLint, Prettier, node:test, c8, Stryker, CodeQL, gitleaks
- **Process manager:** PM2

## Where to go next

- New to Miku's words? Read the [Glossary](./glossary.md).
- Using the bot: [Commands](../functional/commands.md) and [Tasks](../functional/tasks.md).
- Running it: [Deployment](../operations/deployment.md) and [Configuration](../operations/configuration.md).
- Changing it: [Setup](../development/setup.md) and [Contributing](../development/contributing.md).
- Calling it: the [API reference](../api/index.md).
