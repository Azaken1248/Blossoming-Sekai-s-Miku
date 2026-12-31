# Layers

![Layers](../diagrams/layers.svg)

The bot and the API are two adapters over the same services. Business rules live once, in `Services/` and
`Utils/domain/`, so a rule cannot behave differently in Discord and on the website.

| Layer                | Folder                                  | May use                                                                                            |
| -------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Discord adapter      | `Discord/`                              | Services, domain, Config, Runtime, Cards; discord.js                                               |
| HTTP adapter         | `API/`                                  | Services, domain, Config, Runtime, Cards; Express                                                  |
| Services             | `Services/`                             | Domain, through injected ports; only `Services/index.ts` wires in the data layer, Config and Cards |
| Domain rules         | `Utils/domain/`, `Utils/permissions.ts` | Each other; no MongoDB, Discord or Express                                                         |
| Data layer           | `Utils/DBUtils/`, `DB/`                 | Mongoose and the schemas; no discord.js or Express                                                 |
| Settings and runtime | `Config/`, `Runtime/`                   | No app layer                                                                                       |

ESLint's layer rules fail the build when an import crosses a line.

## Rules every layer follows

- **Injected dependencies.** Services are built by factory functions that take their ports (repositories, clock,
  audit), so tests pass fakes ([ADR 0002](../adr/0002-factory-injection.md)).
- **Refusals are codes.** A service refuses with a `DomainError` from a closed set of codes. The bot turns a code into
  words in `Discord/views/`; the API turns it into a problem with a status
  ([ADR 0003](../adr/0003-domain-errors.md)).
- **Plain objects.** Repositories return typed plain objects, never Mongoose documents
  ([ADR 0004](../adr/0004-plain-objects-from-the-data-layer.md)).
- **Transactions.** A change to several records is one transaction, with its audit row inside it. Discord messages are
  sent after it commits ([ADR 0005](../adr/0005-transactions-for-multi-record-writes.md)).
- **Injected time.** Services read the time from the injected clock, never `Date.now()`
  ([ADR 0006](../adr/0006-injected-time.md)).
- **Wording in one list.** [Everything Miku says](../functional/lines.md) is in `Config/lines/`, each line under a key.
  `Discord/views/` puts lines into messages; handlers hold no text.
- **Settings in one place.** Only `Config/` reads the environment, each value through a zod schema.

## Folder map

| Folder                 | Holds                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `Discord/commands/`    | Slash command handlers: read options, call a service, return a view                   |
| `Discord/components/`  | Approve and deny buttons, pickers, pagers                                             |
| `Discord/views/`       | Builds every reply, embed and message from the lines                                  |
| `Discord/scheduler.ts` | The hourly reminders and late notices                                                 |
| `Discord/guard.ts`     | Applies the permission policies in one place                                          |
| `API/v1/`              | Request schemas, problem answers, routes, the reference catalogue                     |
| `API/access/`          | API keys, logins and gated reads                                                      |
| `API/auth/`            | "Log in with Discord"                                                                 |
| `Services/`            | Business rules, one service per area                                                  |
| `Utils/DBUtils/`       | Repositories: the only code that reads the schemas                                    |
| `DB/Schemas/`          | Mongoose schemas                                                                      |
| `DB/Migrations/`       | Numbered migrations; the only place indexes and collection rules are made             |
| `Config/`              | Settings, server ids, the role table and Miku's lines                                 |
| `Staging/`             | The commands that fill and check staging; they refuse any other database              |
| `Runtime/`             | Logger, log context, error reports, shutdown, crash handling, the bot's health server |
| `Cards/`               | The ID card, drawn with sharp                                                         |
| `scripts/`             | Backup, restore, mirror, migrate, keys, config check, database tools                  |
| `tools/`               | Coverage, lint and docs checks; load and scale tools                                  |
| `tests/`               | node:test suites; `tests/characterisation/` records what the bot says and stores      |
