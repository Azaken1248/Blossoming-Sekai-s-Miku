# Setup

## Prerequisites

- Node.js 26 (see `.nvmrc`; `nvm use` picks it up)
- MongoDB 8 as a replica set, because task writes use transactions (`ops/mongo/setup.sh` starts one; see [Database](../operations/database.md))
- A Discord bot token
- Redis, only if the API runs more than one worker (`API_WORKERS`)

## Steps

1. Clone the repository:

```bash
git clone <repository-url>
cd blossoming-sekai's-miku
```

2. Install the exact versions in `package-lock.json`:

```bash
npm ci
```

3. Copy `.env.example` to `.env` in the repository root and fill it in (see [Configuration](../operations/configuration.md)). The bot, the API and the backup all read this one file, whatever folder they start in.

4. Check it:

```bash
npm run check:config
```

It prints `ok` for the bot, the API, the backup, the key tool and migrations, or lists each problem by variable name. Values are never printed.

5. Build the database's collections and indexes (see [Migrations](../operations/migrations.md)):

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

In production PM2 runs both, with the settings in `ecosystem.config.cjs` (see [Deployment](../operations/deployment.md)):

```bash
pm2 start ecosystem.config.cjs
```
