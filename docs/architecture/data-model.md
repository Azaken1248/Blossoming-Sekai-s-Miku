# Data model

All data lives in one MongoDB database. Collections and indexes are made only by
[migrations](../operations/migrations.md); the processes never create them at start-up.

## Collections

| Collection           | One record is                                   | Kept                                            |
| -------------------- | ----------------------------------------------- | ----------------------------------------------- |
| `users`              | A member                                        | Forever; deboarding only marks them             |
| `assignments`        | A task                                          | Forever, except tasks removed before completion |
| `taskrequests`       | A submission or extension request               | Forever                                         |
| `hiatusrequests`     | A hiatus request                                | Forever                                         |
| `auditevents`        | A privileged change ([Audit trail](./audit.md)) | Forever, never edited                           |
| `apikeys`            | An API key (hash only)                          | Forever; revoking only marks it                 |
| `sessions`           | A website login                                 | Until it expires (managed by connect-mongo)     |
| `bulkassignsessions` | A `/bulkassign` picker                          | 15 minutes (TTL index)                          |
| `leases`             | A lock for the scheduler or a migration run     | Until it expires                                |
| `migrations`         | An applied migration and the backup taken first | Forever                                         |

## Members (`users`)

- Discord id and stored username
- Strikes (0 to 3)
- Whether they are on hiatus, whether and when they were deboarded, and the deboard message
- Their crew roles and join date
- Website profile visibility: `private` (the default) or `public`
- A snapshot of their Discord profile (`discord`: every name Discord shows for them, avatar, role ids, whether they are
  in the server), kept current by the bot, plus search pieces (`searchGrams`, `discordNameGrams`) so member search
  reads an index instead of scanning
- `createdAt` and `updatedAt`

Tasks are not listed on the member; they are found by `userId` and `discordUserId` on each task.

## Tasks (`assignments`)

- The member (`userId`, and `discordUserId` for quick lookups)
- Role (`roleCategoryId`, `roleName`), task type, name and description
- `assignedAt`, `deadline` (or `null` with `pausedAt` while paused) and `durationMs`, the length it was given
- `extensionCount` (0 to 2) and, for custom tasks, their own extension length
- Reminder flags (`firstReminderSent`, `finalReminderSent`), and the late notice for an overdue task: the
  strikes, whether one was added, and whether it was posted
- The channel a submission came from
- `status` and `completedAt`
- `sourceId`, unique, so a repeated assignment makes one task
- `createdAt` and `updatedAt`

## Requests

- **Task requests:** the task, the member, who asked (an owner may ask for a member), the reason for extensions, the
  channel, when, and the decision: pending, approved or denied, by whom and when. At most one pending per task and
  kind.
- **Hiatus requests:** the member, reason, channel, when, and the decision.

## API keys

Name, scopes (`read`, `write`), a SHA-256 hash of the secret (never the key itself), and when it was created, last used
(to the minute) and revoked.

## Write rules

MongoDB itself refuses a task or member write that breaks these rules, whatever made it (the bot, the API, a migration
or a script by hand), with error 121 `Document failed validation`
([ADR 0009](../adr/0009-database-enforces-record-shape.md)).

**Tasks**

- `userId` an id; `discordUserId`, `roleCategoryId`, `roleName` and `taskType` non-empty text
- `status` one of `PENDING`, `COMPLETED`, `LATE`, `EXCUSED`
- `assignedAt` a date; `deadline` a date or `null`; `durationMs` above 0; `extensionCount` 0 to 2
- Both reminder flags true or false
- A pending task has a deadline or `pausedAt`, never both and never neither; any other task has no `pausedAt`
- A completed task has `completedAt`, except tasks created before 2026-11-25, when it was not recorded

**Members**

- `discordId` non-empty text; `strikes` 0 to 3
- `isOnHiatus` and `isDeboarded` true or false
- `profileVisibility` `public` or `private`; `roles` a list of text

Role names and task types are checked by the app against the [role table](../functional/role-table.md) instead, so a
role table change never needs a migration.

## Indexes

Every read the bot and API make uses an index; the [scale proof](../operations/capacity.md) checks this with the
profiler at a million members. The main ones:

| Collection    | Index                                                       | Serves                              |
| ------------- | ----------------------------------------------------------- | ----------------------------------- |
| `assignments` | `{ discordUserId, status, completedAt, deadline }`          | A member's open tasks, `/checkfree` |
| `assignments` | `{ discordUserId, assignedAt, _id }`                        | Member task pages and history       |
| `assignments` | `{ sourceId }` unique                                       | Safe repeats of an assignment       |
| `users`       | Strikes with `_id`                                          | `/strike list`                      |
| `users`       | `searchGrams` and `discordNameGrams` with `joinedAt`, `_id` | Member search, newest first         |
| `auditevents` | Target member with `at`, `_id`                              | Member history pages                |

The full set is written out in the migrations in `DB/Migrations/`. A test fails if a schema declares an index no
migration creates.
