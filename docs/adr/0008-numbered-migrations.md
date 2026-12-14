# 0008 — Every database change is a numbered migration

**Status:** accepted

## Decision

Indexes, collection rules and data rewrites change only through numbered files in `DB/Migrations/`, applied with
`npm run migrate`. Each has `up`, `down` and `verify`. The bot and the API refuse to start while a migration is
pending.

## Why

Production, tests and rehearsals get the same database through the same steps, each change can be rehearsed on a
restored copy and undone, and nothing changes the database as a side effect of starting a process.

## Consequences

- A migration on `main` is never renamed or edited: production records ids, so a fix is a new migration.
- `migrate up` takes a backup first, and holds a lock so two runs cannot overlap.
- Every test database runs every migration, so tests see production's indexes and rules.
- Each migration is rehearsed `up`, `down`, `up` on `sekai_rehearsal` before production.
