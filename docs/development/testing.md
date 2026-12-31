# Testing and checks

CI runs these on every pull request, and builds this site. Run them locally with:

```
npm run typecheck
npm run lint
npm run format:check
npm run docs:check
npm run changelog:check
npm run coverage
```

## Generated documentation

`npm run docs:check` fails when a generated page no longer matches the code it describes:

| Page                                                | Generated from                                               | Rewrite with               |
| --------------------------------------------------- | ------------------------------------------------------------ | -------------------------- |
| `PERMISSIONS.md`                                    | The permission policies and command definitions              | `npm run docs:permissions` |
| `docs/functional/role-table.md`                     | `Config/roleTable.ts`                                        | `npm run docs:roles`       |
| `docs/functional/lines.md`                          | `Config/lines/`                                              | `npm run docs:lines`       |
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

Dependabot opens weekly update PRs for npm packages and GitHub Actions. It holds back major versions of TypeScript and `@types/node`, which move with typescript-eslint support and the Node runtime. It also holds back minor and major versions of `mongodb`: mongoose brings its own driver version, and a different one here would install two. Raise `mongodb` by hand, with its entry under `overrides`, when a mongoose update moves to a newer driver.

## Weekly load test

Every Sunday at 03:30 UTC, by hand from the Actions tab, and on pull requests that change it or the scale tools, the
**Weekly load test** workflow
(`.github/workflows/load.yml`) runs the scale suite at 10,000 members with 1,000,000 tasks on a GitHub runner:
`scale:run` (hot reads with the collection-scan check, full passes, scheduler scans), `scale:load` (2 workers,
8 to 64 connections, then each route on its own) and `scale:bot`. The runner installs `libjemalloc2`, so the API runs with the same allocator as in production. `npm run scale:gate -- --out DIR` then applies the
limits, writes them to the run's summary, and fails the job if any check fails:

| Check                               | Fails when                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------- |
| Collection scans                    | Any hot read scans a collection                                                     |
| Reads, full passes, scheduler scans | Any of them errors or is stopped by its budget                                      |
| Slowest hot read                    | p95 at or over 200 ms (twice the 100 ms target)                                     |
| Scheduler                           | The three scans take 20 s or more (twice 10 s)                                      |
| Each route                          | p97.5 at or over 500 ms (twice 250 ms), or over 1% failed answers                   |
| API load                            | It did not finish, or no route was probed                                           |
| API worker memory                   | 512 MiB or more in any phase but drawing cards from scratch, or nothing was sampled |
| Bot heap                            | 1 GiB or more                                                                       |

Speed limits are twice the targets because shared runners vary in speed; the report still marks each target met or
missed. Mixed-load throughput and cold card drawing (its speed and its memory) are reported, never checked. Drawing 200
different cards in a burst is a deliberate worst case, already bounded by each worker's render queue (2 drawing, 32
waiting), and a 4-core runner running MongoDB, the API and the load tool at once cannot show production throughput. The full report and the raw results are kept as the
run's `weekly-load-report` artifact for 90 days. GitHub emails the repository owner when a scheduled run fails.

## In Discord

Before a change to the bot is deployed, it runs in a private test server with its own bot and an empty database: see
the [pre-deploy checklist](../operations/pre-deploy-checklist.md).

The production-size scale proof is on [Capacity](../operations/capacity.md).
