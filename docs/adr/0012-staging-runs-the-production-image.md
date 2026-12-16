# 0012 — Staging runs the production image and cannot reach live data

**Status:** accepted

## Decision

Every release is tried on a permanent staging stack first: the same image, started by the same script, with its own
Discord server, bot, Redis and database. Its database logins can open `sekai_staging` and nothing else. Its members are
made up. Migrations are also rehearsed on a temporary copy of the newest live backup.

## Why

- The first run of the checklist on a test bot found a fault that the automated tests had missed.
- Trying the image itself, not a checkout, means what goes live is what was tried.
- The test bot used the live logins with another database name. One wrong line in its `.env` would have opened live data.
- Copies of live data would put real members' strikes and history in a second place. Their accounts are not in the test
  server, so reminders and role changes would not behave as they do live either.
- Made-up data cannot show how a migration treats old records, so that is tried separately, on real data, which is
  removed straight after.

## Consequences

- The `staging` commands write and delete freely, so they check the database's name and host before they connect.
- Both stacks share the host's images. Each tags the releases it may go back to with its own stack's name, and an image is
  removed only when no stack holds it.
- `smoke` cannot run Discord commands or press buttons, so changes to the bot still need a person.
