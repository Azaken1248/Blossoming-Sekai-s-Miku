# 0007 — MongoDB runs on the production server as a replica set

**Status:** accepted

## Decision

Miku's MongoDB runs on the production server in Docker (`ops/mongo/`), as a single-node replica set `rs0`, with
authentication and a key file. It replaced a hosted free-tier cluster. Three users: `admin` for maintenance by hand,
`miku` (read and write) for the bot and the API, and `miku-migrate` (read, write and `dbAdmin`) for migrations only.

## Why

No storage or operation quotas, faster queries on the same machine, and a scale run measured on this hardware. The
bot and the API cannot change indexes or collection rules even if their password leaks.

## Consequences

- Backups are the project's job: nightly backups, a second copy and a mirror (`npm run backup`), with restore drills
  into `sekai_rehearsal`.
- The replica set is what makes [0005](0005-transactions-for-multi-record-writes.md) possible.
- `ops/mongo/setup.sh` is idempotent and keeps every password in files, never on a command line.
