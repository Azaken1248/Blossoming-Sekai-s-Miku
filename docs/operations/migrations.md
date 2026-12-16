# Migrations

Collections and indexes are created by migrations, never at start-up: the bot, the API and the key tool connect with Mongoose's `autoIndex` and `autoCreate` off. Each migration is a file in `DB/Migrations/` with an id (`0001-baseline`, `0002-...`), an `up`, a `down` and a `verify` that checks the result, counts included, after either direction. `index.ts` lists them in order.

```
npm run migrate -- status            # applied, pending, and any the code does not know
npm run migrate -- up                # apply everything pending, in order
npm run migrate -- down              # revert the newest
npm run migrate -- down --to <id>    # revert everything after <id>, newest first
npm run migrate -- rehearse          # try what is pending on a copy of the newest backup
```

## Rehearsing

Try a release's migrations on a copy of live data before deploying them. In the production folder, after `git pull`:

```
ops/miku/miku rehearse
```

It runs the new image against a temporary database, `sekai_rehearsal`: restores the newest backup, migrates up, goes back
down, checks that every collection has the backup's record count and indexes again, migrates up once more, and removes the
copy, also when a step fails. The bot and the API keep running. The last line is `Rehearsal passed`, or `This release has
no new migrations`. From a checkout it is `npm run migrate -- rehearse`.

To look at the migrated copy yourself, do it by hand. `--database <name>_rehearsal` runs any of the commands above on
another database of the same server, with no backup; only names ending in `_rehearsal` are accepted:

```
npm run restore -- <BACKUP_DIR>/sekai-<newest> MONGO_URI --database sekai_rehearsal
npm run migrate -- up --database sekai_rehearsal
```

## History

| Migration                    | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0001-baseline`              | Every collection and the indexes the app used to build at start-up                                                                                                                                                                                                                                                                                                                                                                                  |
| `0002-drop-member-task-list` | Removes each member's `assignments` id list; tasks are found by `userId`. `down` rebuilds the lists from the tasks                                                                                                                                                                                                                                                                                                                                  |
| `0003-task-source-id`        | Unique index on `sourceId`, so a repeated `/assign`, bulk assign or keyed API request makes one task                                                                                                                                                                                                                                                                                                                                                |
| `0004-extended-from-count`   | `extensionCount` is the only record of extensions; a task flagged `hasExtended` with no count gets 1, and the flag is removed. Answers still show `hasExtended`                                                                                                                                                                                                                                                                                     |
| `0005-timestamps`            | `createdAt` and `updatedAt` on members and tasks, set from `joinedAt` or `assignedAt` (else the id's time). Mongoose keeps them current from then on                                                                                                                                                                                                                                                                                                |
| `0006-deboarded-names`       | `deboarded_at` and `deboarded_statusMessage` become `deboardedAt` and `deboardedMessage`                                                                                                                                                                                                                                                                                                                                                            |
| `0007-free-members-index`    | Replaces `{discordUserId, status}` with `{discordUserId, status, completedAt, deadline}`, which also serves "most recently completed task" for `/checkfree`                                                                                                                                                                                                                                                                                         |
| `0008-read-indexes`          | Adds `_id` as the tie-break to the strikes and audit-by-member indexes and adds `{discordUserId, assignedAt, _id}`, so the strikes list, member history, member task pages and audit pages read in index order instead of sorting in memory                                                                                                                                                                                                         |
| `0009-member-search-grams`   | Gives every member `searchGrams`, the lower-cased three-letter pieces and first one and two letters of their name and Discord id, indexed with `joinedAt` and `_id` so a search reads matching members already newest first. `down` removes the field and the index                                                                                                                                                                                 |
| `0010-discord-name-grams`    | Gives every member with a Discord display name `discord.names` (that name, until the bot's next start fills in their nickname and Discord username) and `discordNameGrams`, the same pieces of those names, indexed with `joinedAt` and `_id`, so search finds the names Discord shows. The bot rewrites both on every Discord update. `down` removes them and the index                                                                            |
| `0011-task-pause-and-length` | Gives every task `durationMs`: the role table length for its type, else the deadline it was assigned with (audit log), else its deadline less its extensions, else one week. Pending tasks of members on hiatus get `deadline: null` and `pausedAt` (when the hiatus started); pending tasks left at 2099 by members already back restart with their full length. `down` puts paused tasks back at 2099 and removes both fields                     |
| `0012-write-validation`      | Fills fields the app already read as a default when missing (`extensionCount` 0, both reminder flags `false`, `strikes` 0, `isOnHiatus` and `isDeboarded` `false`, `profileVisibility` `private`), checks every row passes, then gives `assignments` and `users` the rules in [Write rules](../architecture/data-model.md#write-rules). Stops before adding rules if any row would break them. `down` removes the rules and keeps the filled values |

To undo `0011-task-pause-and-length`, restore the backup taken before it ran rather than running `down` and then `up`: `down` puts paused tasks back at 2099, so a second `up` can no longer measure a length from the original deadline and gives those tasks one week.

`migrate` connects with `MIGRATE_MONGO_URI` when it is set, else `MONGO_URI`. Adding or removing collection rules needs `dbAdmin`, which `miku` does not have, so set `MIGRATE_MONGO_URI` (`ops/mongo/setup.sh` adds it) before applying `0012-write-validation`.

## Write rules (0012)

MongoDB itself refuses a task or member write that breaks these rules, whatever wrote it (the bot, the API, a migration or a hand-run script), with error 121 `Document failed validation`:

- Tasks: `userId` an id; `discordUserId`, `roleCategoryId`, `roleName` and `taskType` non-empty text; `status` one of `PENDING`, `COMPLETED`, `LATE`, `EXCUSED`; `assignedAt` a date; `deadline` a date or `null`; `durationMs` above 0; `extensionCount` 0 to 2; both reminder flags true or false. A pending task has either a deadline or `pausedAt`, never both and never neither; any other task has no `pausedAt`. A completed task has `completedAt`, except tasks created before 2026-11-25, when completion times were not yet recorded.
- Members: `discordId` non-empty text; `strikes` 0 to 3; `isOnHiatus` and `isDeboarded` true or false; `profileVisibility` `public` or `private`; `roles` a list of text.

Role names and task types are checked by the app against the role table instead, so a change to the role table never needs a migration.

`npm run db:orphans` lists tasks whose member no longer exists, oldest first, and changes nothing.

## Safety

`up` and `down` take a backup into `BACKUP_DIR` first (the same backup as the nightly one, verified) and record its name with each migration in the `migrations` collection; with nothing to do they take none. A lease named `migrations` keeps two runs from overlapping; it expires after 30 minutes if a run dies. A failed step stops the run, records nothing for that migration and names the backup to restore from. `up` refuses when the database has a migration the code does not know (deploy that code first) and when a pending migration is older than one already applied (give it a newer id).

The bot and the API check the `migrations` collection after connecting. If the code knows a migration the database has not had, they log `db.migrations_pending` with the ids and exit 1, so run `migrate up` before restarting them. Migrations the code does not know only log `db.migrations_unknown`: that is the state after rolling the code back. `0001-baseline` creates every collection and the indexes the app used to build at start-up, written out in the migration itself; on a database that already has them it changes nothing, and a conflicting index fails it rather than being replaced. Tests build every database with the migrations, and one test fails if a schema declares an index no migration creates. The `sessions` collection's expiry index stays with connect-mongo, which manages that collection.
