# Contributing

Setup, settings and every command are in the [documentation](https://sekaiapi.azaken.com/api/v1/docs/) (source in `docs/`). The decisions below
are explained in the [decision records](https://sekaiapi.azaken.com/api/v1/docs/adr/).

## Layers

Each folder may use only the layers below it. ESLint's layer rules in `eslint.config.js` fail the build when an import
crosses a line.

| Layer                | Folder                                  | May use                                                                                            |
| -------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Discord adapter      | `Discord/`                              | Services, domain, Config, Runtime, Cards; discord.js                                               |
| HTTP adapter         | `API/`                                  | Services, domain, Config, Runtime, Cards; Express                                                  |
| Services             | `Services/`                             | Domain, through injected ports; only `Services/index.ts` wires in the data layer, Config and Cards |
| Domain rules         | `Utils/domain/`, `Utils/permissions.ts` | Each other; no MongoDB, Discord or Express                                                         |
| Data layer           | `Utils/DBUtils/`, `DB/`                 | Mongoose and the schemas; no discord.js or Express                                                 |
| Settings and runtime | `Config/`, `Runtime/`                   | No app layer                                                                                       |

- Everything Miku says is in `Config/lines/`. `Discord/views/` puts the lines into messages with `say(key, values)`; run
  `npm run docs:lines` after changing one.
- Services refuse with a `DomainError` code ([0003](https://sekaiapi.azaken.com/api/v1/docs/adr/0003-domain-errors.html)); each adapter turns codes into
  words.
- Services get the time from the injected `clock`, never `Date.now()` ([0006](https://sekaiapi.azaken.com/api/v1/docs/adr/0006-injected-time.html)).
- A change that writes several records goes through the transaction helper
  ([0005](https://sekaiapi.azaken.com/api/v1/docs/adr/0005-transactions-for-multi-record-writes.html)), and Discord messages are sent after it commits.

## Adding a slash command

1. Define it in `Discord/definitions.ts`.
2. Give it a policy in `COMMAND_POLICY` (`Utils/permissions.ts`): who may run it, whether they must be onboarded, and
   whether it is for the crew only.
3. Put the rule in a service (`Services/`), with unit tests and fakes.
4. Write the handler in `Discord/commands/`: read the options, call the service inside `guarded(interaction, name, …)`,
   return a view.
5. Add the lines it needs to `Config/lines/` and build the replies in `Discord/views/`. Add the command to the `help.`
   lines, then run `npm run docs:lines`.
6. Register the handler in `COMMANDS` in `Discord/router.ts`. A test fails if a registered command has no policy or no
   handler.
7. Add a note for it in `tools/permissionsDoc.js` and run `npm run docs:permissions`.
8. Record its behaviour in `tests/characterisation/` and add it to `docs/functional/commands.md`.

The bot registers changed command definitions itself when it starts.

## Adding an API route

1. Put its params, query and body schemas in `API/v1/schemas.ts` and parse them with `endpoint(...)`.
2. Add the route to `API/v1/routes.ts` behind the guard its access needs.
3. List it in `ROUTES` (`API/v1/docs/catalogue.ts`) with its access, answer and the problem codes it can return. A
   test fails if the API serves a route the catalogue does not list, or the other way round.
4. Run `npm run docs:api` to rewrite the reference in `docs/api`
   ([0010](https://sekaiapi.azaken.com/api/v1/docs/adr/0010-api-reference-site.html)).

## Changing the role table

Edit `Config/roleTable.ts` and run `npm run docs:roles` to rewrite `docs/functional/role-table.md`. Role names and task
types are checked by the app, so no migration is needed.

## Changing the documentation

The site in `docs/` is the project's documentation; the README only points to it. Pages under `docs/api/`,
`docs/functional/role-table.md`, `docs/functional/lines.md` and `PERMISSIONS.md` are generated, so change their source instead. Check a change
with `npm run docs:build`, which fails on a broken link, or preview it with `npx vitepress dev docs`. Diagrams are SVG
files in `docs/diagrams/` drawn with presentation attributes only (no `style`), so the site's security policy needs no
change.

## Changing the database

- Indexes, collection rules and data rewrites go in a new numbered file in `DB/Migrations/`, registered in
  `DB/Migrations/index.ts`, with `up`, `down` and `verify` and its own tests
  ([0008](https://sekaiapi.azaken.com/api/v1/docs/adr/0008-numbered-migrations.html)).
- Never rename or edit a migration once it is on `main`; fix it with a new one.
- Records must pass the collection rules ([0009](https://sekaiapi.azaken.com/api/v1/docs/adr/0009-database-enforces-record-shape.html)). Test fixtures
  write complete records.

## Checks

CI runs these on every pull request, and they all must pass:

```
npm run typecheck
npm run lint
npm run format:check
npm run docs:check
npm run changelog:check
npm run coverage
```

- `npm run coverage` needs every file fully covered, apart from the caps in `coverage-floors.json`.
- `npm run mutation` must stay at or above a 95% mutation score for `Utils/domain/`, `Services/`, `Config/` and
  `Runtime/`. CI runs it when a pull request touches those folders, and every night.
- Change the characterisation recordings (`--test-update-snapshots`) only when a change is meant to alter what members
  see or what is stored, and say so in the pull request.
- Tests that depend on Linux signals, processes or timing must pass on Linux, which is what CI runs.
- A change to the bot's behaviour also goes through the
  [pre-deploy checklist](https://sekaiapi.azaken.com/api/v1/docs/operations/pre-deploy-checklist.html) in a test
  Discord server before it is deployed, with its sign-off pasted into the pull request.

## Changelog and releases

- Every pull request adds a file to `changelog.d/`
  ([format](https://github.com/Azaken1248/Blossoming-Sekai-s-Miku/blob/main/changelog.d/README.md)), even if only to say
  that there is nothing to tell. CI checks it with `npm run changelog:check`.
- A release is a pull request of its own, made with `npm run release`. Only a release goes live
  ([how](https://sekaiapi.azaken.com/api/v1/docs/operations/release-pipeline.html)).

## Commits

- The pre-commit hook formats staged files and scans them for secrets with gitleaks, which must be installed.
- Commit messages: a summary of at most 100 characters with no full stop, a blank line, then a body explaining why the
  change was made. The `commit-msg` hook checks this.
- Never commit `.env` or anything with a secret in it.
