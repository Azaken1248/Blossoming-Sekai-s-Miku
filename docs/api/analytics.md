# Analytics

## List tasks for analytics

`GET /api/v1/analytics/assignments`

Tasks with their member. Any other query field filters by that field; `sort` orders by allowed fields, `-` first for descending.

**Who may call it:** Open when `READ_ACCESS=public`. When gated, see [Access](./index.md#access).

**Parameters**

| Name      | In    | Type    | Required | Rules                                                               |
| --------- | ----- | ------- | -------- | ------------------------------------------------------------------- |
| `limit`   | query | integer | no       | at least 1; at most 200; default `100`                              |
| `cursor`  | query | string  | no       | 1 to 2000 characters                                                |
| `sort`    | query | string  | no       | up to 200 characters                                                |
| `filters` | query | object  | no       | Any other field filters on that field, for example `status=PENDING` |

**Answers**

| Status | Meaning                                        | Content type             |
| ------ | ---------------------------------------------- | ------------------------ |
| 200    | Success                                        | application/json         |
| 400    | `VALIDATION_FAILED`, `BAD_QUERY`, `BAD_CURSOR` | application/problem+json |
| 401    | `UNAUTHORIZED`, `LOGIN_REQUIRED`               | application/problem+json |
| 403    | `STAFF_ONLY`, `SCOPE_MISSING`                  | application/problem+json |
| 429    | `RATE_LIMITED`                                 | application/problem+json |
| 500    | `INTERNAL`                                     | application/problem+json |
| 503    | `QUERY_TOO_SLOW`                               | application/problem+json |

## List members for analytics

`GET /api/v1/analytics/users`

Members, newest first, without their tasks. Other query fields filter as on tasks.

**Who may call it:** Open when `READ_ACCESS=public`. When gated, see [Access](./index.md#access).

**Parameters**

| Name      | In    | Type    | Required | Rules                                                               |
| --------- | ----- | ------- | -------- | ------------------------------------------------------------------- |
| `limit`   | query | integer | no       | at least 1; at most 200; default `200`                              |
| `cursor`  | query | string  | no       | 1 to 2000 characters                                                |
| `sort`    | query | string  | no       | up to 200 characters                                                |
| `filters` | query | object  | no       | Any other field filters on that field, for example `status=PENDING` |

**Answers**

| Status | Meaning                                        | Content type             |
| ------ | ---------------------------------------------- | ------------------------ |
| 200    | Success                                        | application/json         |
| 400    | `VALIDATION_FAILED`, `BAD_QUERY`, `BAD_CURSOR` | application/problem+json |
| 401    | `UNAUTHORIZED`, `LOGIN_REQUIRED`               | application/problem+json |
| 403    | `STAFF_ONLY`, `SCOPE_MISSING`                  | application/problem+json |
| 429    | `RATE_LIMITED`                                 | application/problem+json |
| 500    | `INTERNAL`                                     | application/problem+json |
| 503    | `QUERY_TOO_SLOW`                               | application/problem+json |

## Count tasks by a field

`GET /api/v1/analytics/stats`

Totals grouped by `groupBy` (`status` by default), after the same filters as the task list. Kept for 5 minutes per query. Analytics queries stop after 10 s with `503 QUERY_TOO_SLOW`; for stats that answer is kept for 60 s with `Retry-After: 60`.

**Who may call it:** Open when `READ_ACCESS=public`. When gated, see [Access](./index.md#access).

**Parameters**

| Name      | In    | Type   | Required | Rules                                                               |
| --------- | ----- | ------ | -------- | ------------------------------------------------------------------- |
| `filters` | query | object | no       | Any other field filters on that field, for example `status=PENDING` |

**Answers**

| Status | Meaning                          | Content type             |
| ------ | -------------------------------- | ------------------------ |
| 200    | Success                          | application/json         |
| 400    | `BAD_QUERY`, `BAD_CURSOR`        | application/problem+json |
| 401    | `UNAUTHORIZED`, `LOGIN_REQUIRED` | application/problem+json |
| 403    | `STAFF_ONLY`, `SCOPE_MISSING`    | application/problem+json |
| 429    | `RATE_LIMITED`                   | application/problem+json |
| 500    | `INTERNAL`                       | application/problem+json |
| 503    | `QUERY_TOO_SLOW`                 | application/problem+json |
