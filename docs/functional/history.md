# History and analytics

## In Discord

- `/tasks` lists a member's tasks in detail.
- `/history` pages through every finished and open task, newest first. It can be searched by member, by part of a task's
  name or type, by status and by role; the filters can be combined.
- `/checkfree` lists members with no active task, free members before those on hiatus, each with their most recently
  completed task. Deboarded members are left out.

## In the API

| Route                            | Gives                                                                                                                               |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `GET /users/{id}/stats`          | Open, overdue, completed on time and late, excused; on-time rate; extensions used; completions per month for 12 months and per role |
| `GET /users/{id}/tasks`          | The member's tasks, newest first                                                                                                    |
| `GET /users/{id}/history`        | Audit rows about the member: strikes, hiatus, tasks or membership. Who made each change is not shown                                |
| `GET /assignments/overdue`       | Overdue tasks, earliest deadline first                                                                                              |
| `GET /analytics/assignments`     | Tasks filtered by any field and sorted                                                                                              |
| `GET /analytics/stats?groupBy=…` | Totals grouped by a field, kept for 5 minutes per query                                                                             |

Analytics reads stop after 10 seconds with `503 QUERY_TOO_SLOW`, so one heavy query cannot slow everything else. Full
details are in the [API reference](../api/analytics.md).

## Completion dates

Tasks completed before 25 November 2026 have no completion date; Miku did not record one then. They count as completed
but are left out of per-month totals.
