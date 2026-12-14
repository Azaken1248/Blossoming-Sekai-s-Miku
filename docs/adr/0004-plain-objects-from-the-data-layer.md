# 0004 — The data layer returns typed plain objects

**Status:** accepted

## Decision

Repository functions in `Utils/DBUtils/` return read-only plain objects (`.lean()`), with ids as strings and dates as
`Date`, typed by interfaces in `Utils/DBUtils/types.ts`. Writes go through named repository functions, never through
`.save()` on an object a service holds.

## Why

Mongoose stays inside one folder, services are testable with in-memory fakes, a storage change touches one folder, and
lean reads are faster.

## Consequences

- No Mongoose document, `ObjectId` or schema type above `Utils/DBUtils/`; only that folder imports `DB/Schemas/`.
- Repository functions are tested against a real in-memory MongoDB replica set.
