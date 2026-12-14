# Testing and checks

CI runs these on every pull request, and builds this site. Run them locally with:

```
npm run typecheck
npm run lint
npm run format:check
npm run docs:check
npm run coverage
```

## Generated documentation

`npm run docs:check` fails when a generated page no longer matches the code it describes:

| Page                                                | Generated from                                               | Rewrite with               |
| --------------------------------------------------- | ------------------------------------------------------------ | -------------------------- |
| `PERMISSIONS.md`                                    | The permission policies and command definitions              | `npm run docs:permissions` |
| `docs/functional/role-table.md`                     | `Config/roleTable.ts`                                        | `npm run docs:roles`       |
| `docs/api/` (`openapi.json` and one page per group) | The routes and request schemas in `API/v1/docs/catalogue.ts` | `npm run docs:api`         |

A test fails if a route the API serves is missing from the catalogue, or the catalogue lists one it does not serve.
`npm run docs:build` builds this site into `docs/.vitepress/dist`, which is not committed; it fails on a broken link.
`npx vitepress dev docs` serves it locally with live reload. How to make a change is in
[Contributing](./contributing.md).

## Coverage

`npm run coverage` runs the tests and then the coverage gate. Every file must be fully covered unless `coverage-floors.json` lists it with the number of lines, branches, functions and statements it may leave uncovered. The gate fails if any file goes over its cap, and also if a file improves without its cap being lowered, so the caps always match reality. After adding tests, run `npm run coverage:update` to lower the caps; it never raises them. A cap can only go up by editing the file, which shows in review.

## Characterisation

The characterisation suite in `tests/characterisation/` records everything the bot says and stores for each command, button, menu and scheduler run. Regenerate its recordings with `--test-update-snapshots` only when a change is meant to alter behaviour.

## Performance tools

`npm run scale:scheduler` seeds a throwaway in-memory MongoDB with 1,000,000 pending tasks (`--tasks`, `--members`, `--horizon-days`, `--overdue-share` change it) and prints how long the scheduler takes to find due reminders, overdue tasks and pending notices. It never connects to `MONGO_URI`.

## Redis tests

The rate-limit tests against a real Redis run when `REDIS_TEST_URL` points at a throwaway one (CI starts a Redis service; locally, `docker run --rm -p 6390:6379 redis:8.4-alpine` and `REDIS_TEST_URL=redis://127.0.0.1:6390`). They are skipped locally without it and fail in CI without it.

`npm run load:api` starts the API with 1, 2, 4 and 8 workers against a throwaway in-memory MongoDB and prints requests per second and latency for three routes (`--workers`, `--seconds`, `--connections`, `--members`, `--redis`). It blanks every `.env` value it does not set, so it never reaches Discord, GlitchTip or `MONGO_URI`.

## Mutation testing

`npm run mutation` runs Stryker over `Utils/domain/`, `Services/`, `Config/` and `Runtime/` against their unit tests and fails below a 95% mutation score. The HTML report goes to `reports/mutation/`. CI runs it on pull requests that touch that code and every night.

## CI

CI also fails on:

- a production dependency with a moderate or worse advisory
- any dependency with a high or worse advisory
- a secret anywhere in the history (gitleaks)

CodeQL scans every pull request with the `security-extended` queries and reports what it finds as a code scanning check on the PR.

Dependabot opens weekly update PRs for npm packages and GitHub Actions. It holds back major versions of TypeScript and `@types/node`, which move with typescript-eslint support and the Node runtime.

The production-size scale proof is on [Capacity](../operations/capacity.md).
