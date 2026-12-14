# 0009 — MongoDB enforces record shape; the app enforces the roles

**Status:** accepted

## Decision

Migration `0012-write-validation` gives `assignments` and `users` strict collection validators: field types, status
values, lengths, extension and strike limits, and the paused-or-running rule for pending tasks. MongoDB refuses a write
that breaks them, whoever makes it. Role names and task types are checked by the app against `Config/roleTable.ts`.

## Why

Mongoose validators skip most updates, and migrations and hand-run scripts write past them; only the database sees
every write. Role names stay in the app so that changing the role table never needs a migration.

## Consequences

- Test fixtures and tools write complete records. Tests that need an old-style record insert it with
  `bypassDocumentValidation`.
- Completed tasks created before 2026-11-25 may lack `completedAt`, because completion times were not recorded then.
- The API answers `400 ROLE_NAME_MISMATCH` when `roleName` is not the name of the role `roleCategoryId` picks.
