# Database

Miku keeps its data in its own MongoDB, started from `ops/mongo/compose.yml`, on the same host as the bot and the API
([ADR 0007](../adr/0007-self-hosted-mongodb.md)):

- MongoDB 8.0, pinned by digest. A version bump is a pull request.
- A single-node replica set, `rs0`, because task writes use transactions.
- Reachable on `127.0.0.1:27017` only. Inside the container it listens on every address so Docker can forward the port; the host side is loopback.
- Authentication on, with a key file. Three users: `admin` (root, for setup and maintenance by hand), `miku` (read and write on `sekai`, and on `sekai_rehearsal` for restore drills) for the bot and the API, and `miku-migrate` (read and write plus `dbAdmin` on both) for `npm run migrate` only.
- 0.5 GB cache inside a 1 GB container limit. Data lives in the `miku-mongo-data` volume. It restarts with Docker unless stopped by hand.

Set it up once, from the repository root:

```
bash ops/mongo/setup.sh
```

It creates `~/miku-mongo/` (or `MONGO_SECRETS_DIR`) with the key file and the three passwords, readable only by you, starts the container, creates the replica set and the users, and adds `LOCAL_MONGO_URI` and `MIGRATE_MONGO_URI` to `.env`. Running it again changes nothing, except a password whose file you replaced, and adds whichever of the two addresses `.env` lacks. Passwords never appear on a command line or in the logs.

[Staging](./staging.md) has a database of its own on the same server, `sekai_staging`, and two logins that can open nothing else: `miku-staging` (read and write) and `miku-staging-migrate` (the same plus `dbAdmin`). `ops/mongo/staging.sh <staging .env>` creates them, keeps their passwords in the same folder and writes their addresses to that file.

To drop the rehearsal database after a drill done by hand:

```
docker compose -f ops/mongo/compose.yml exec -T mongo mongosh --quiet --file /ops/drop-rehearsal.js
```

## Collection rules need a second login

The bot and the API connect as `miku`, which can read and write but not change collection rules. `npm run migrate`
connects with `MIGRATE_MONGO_URI` (the `miku-migrate` login) when it is set, so a leaked app password can never drop
or reshape a collection. `npm run db:orphans` lists tasks whose member no longer exists and changes nothing.
