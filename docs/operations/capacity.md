# Capacity

## Limits at a glance

Measured on the production server (5400 rpm disk, MongoDB cache 1.5 GB) with the scale proof below.

| Members   | Tasks | Slowest hot read, p95 | Reads scanning a collection | Scheduler, three scans       |
| --------- | ----- | --------------------- | --------------------------- | ---------------------------- |
| 10,000    | 1M    | 69 ms                 | none                        | 0.7 s                        |
| 100,000   | 10M   | 194 ms                | none                        | 17 s and one scan over 120 s |
| 1,000,000 | 100M  | 1.4 s                 | none                        | over 120 s                   |

Targets are 100 ms p95 for hot reads and 10 s for the scheduler. Every target is met at 10,000 members, well above
today's size. Past that the limit is disk seeks, not query shape: no read scans a collection at any size.

A smaller run, 10,000 members with 1,000,000 tasks, repeats every week in CI and fails on a collection scan, a
stopped query or a large slowdown. See [Weekly load test](../development/testing.md#weekly-load-test).

## Scale proof

The `scale:` scripts prove the data layer, API and bot at production size against a real MongoDB on the same machine. They refuse any address that is not `127.0.0.1`, `localhost` or `[::1]`, and any database whose name does not start with `sekai_scale`, so they cannot touch the live database.

- `npm run scale:run -- --uri mongodb://127.0.0.1:PORT/sekai_scale?directConnection=true --out DIR` seeds steps of 10k members and 1M tasks, 100k and 10M, then 1M and 100M (`--steps 10000:1000000,...` changes them). It also seeds 10 audit events per member. After each step it times every hot read and checks with the profiler that none scans a collection, then times the full passes and the three scheduler scans. Each step's numbers go to `DIR/results/`. Progress is saved after every batch, so a stopped run picks up where it left off when started again. Each timed read has a budget (`--budget-seconds`, 120 by default). A read that runs over it is stopped in MongoDB and recorded as over budget, so one slow query cannot hold up the run.
- `npm run scale:status -- --out DIR` shows the phase, progress, rate and time left. It also shows free disk and the `sekai-scale-mongo` container's CPU, memory and disk use, and says when the run has stopped or stalled. With `--uri`, it also lists the long MongoDB calls running on the scratch database, such as an index build and how far it has got, and a run waiting on one counts as running, not stalled.
- `SCALE_REDIS_URL=... npm run scale:load -- --uri ... --out DIR` starts the API on the seeded data. The Redis address comes only from `SCALE_REDIS_URL`, so its password never appears in a command line or the process list. It raises connections from 8 to 256 over a mix of the roster, member summary, history, tasks and a cached card, and stops at the first level past 250 ms p97.5 or 1% errors. It then probes each route on its own, including cards drawn fresh. `--api-cpus 0-2` pins the API to those cores.
  - The API runs with a local Discord stub (`tools/scale/discordStub.js`). It answers member, user and role lookups and serves a 512 px avatar after 50 ms, so cards go through the real avatar download and shrink without calling Discord. Any other outside address is refused.
  - Every level and probe records the count of each status code and of timeouts, shown in the report's answers column. A share of failures is taken over the requests sent, so a timeout counts once.
  - `DIR/load.json` is rewritten after every level, probe and memory sample, and marked complete at the end. Memory of the API primary and each worker is sampled every 5 s (`--memory-seconds`).
  - On Ctrl-C or SIGTERM it records what it has, stops the API it started and exits with 130 or 143. If the load tool is killed outright, the API stops itself when its link to the tool closes.
  - A `TimeoutNegativeWarning` from the load tool comes from autocannon's request timer firing late. It means the load tool's own core is saturated and its numbers are less exact, not that the API is slow; give it a core of its own or more `--threads`.
- `npm run scale:bot -- --out DIR` adds 10k, 100k and 1M members to a bot client that uses the real cache limits. It records the heap after each, and again after an idle sweep.
- `npm run scale:report -- --out DIR` writes `DIR/report.md`, which compares every number with its target. A load run that did not finish is marked partial, with what it reached.

## Results

On the production server's 5400 rpm disk, with MongoDB's cache at 1.5 GB, the 1M-member run (100M tasks, 16 GB of indexes) found no read scanning a collection. Member search answered in 204 ms. The reads that pass 100 ms there are the ones that fetch many of one member's tasks: the task tally behind the summary (1.4 s p95 for 269 tasks), member history (364 ms for 50), task by name (237 ms) and the member tasks page (149 ms). Each already reads only the tasks it returns, so the time is disk seeks, not the query; at 10k members the tally takes 16 ms. A covering index would add several GB more to the same cache, so it waits until a real server nears that size. The scheduler and the analytics full passes are the other limits on this disk (see [Scheduler](../architecture/scheduler.md#limits) and the stats `503` in the [API reference](../api/analytics.md)).
