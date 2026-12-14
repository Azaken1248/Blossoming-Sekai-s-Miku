# Tasks

## Assign a task

`POST /api/v1/assignments`

`taskType` is one the role lists, or `custom` with `deadlineHours`. Without `deadlineHours` the role table sets the length. A member on hiatus gets the task paused. Repeating a request with the same `Idempotency-Key` returns the first answer with `Idempotency-Replayed: true`.

**Who may call it:** An API key with the `write` scope in `x-api-key`.

**Parameters**

| Name              | In     | Type   | Required | Rules               |
| ----------------- | ------ | ------ | -------- | ------------------- |
| `Idempotency-Key` | header | string | no       | 1 to 255 characters |

**JSON body**

| Field            | Type   | Required | Rules                               |
| ---------------- | ------ | -------- | ----------------------------------- |
| `discordId`      | string | yes      | matches `^\d{17,20}$`; A Discord id |
| `roleCategoryId` | string | yes      | matches `^\d{17,20}$`; A Discord id |
| `roleName`       | string | no       | 1 to 100 characters                 |
| `taskType`       | string | yes      | 1 to 50 characters                  |
| `taskName`       | string | no       | up to 100 characters; default `""`  |
| `description`    | string | no       | up to 1000 characters; default `""` |
| `deadlineHours`  | number | no       | above 0; at most 8760               |

**Answers**

| Status | Meaning                                                                                                    | Content type             |
| ------ | ---------------------------------------------------------------------------------------------------------- | ------------------------ |
| 200    | A replay of an earlier request with the same key                                                           | application/json         |
| 201    | Success                                                                                                    | application/json         |
| 400    | `VALIDATION_FAILED`, `ROLE_UNKNOWN`, `ROLE_NAME_MISMATCH`, `TASK_TYPE_INVALID`, `CUSTOM_DURATION_REQUIRED` | application/problem+json |
| 401    | `UNAUTHORIZED`                                                                                             | application/problem+json |
| 403    | `SCOPE_MISSING`                                                                                            | application/problem+json |
| 404    | `MEMBER_NOT_FOUND`                                                                                         | application/problem+json |
| 409    | `MEMBER_DEBOARDED`                                                                                         | application/problem+json |
| 422    | `IDEMPOTENCY_KEY_REUSED`                                                                                   | application/problem+json |
| 429    | `RATE_LIMITED`                                                                                             | application/problem+json |
| 500    | `INTERNAL`                                                                                                 | application/problem+json |

## Complete a task

`POST /api/v1/assignments/{taskId}/complete`

Marks a pending or late task completed.

**Who may call it:** An API key with the `write` scope in `x-api-key`.

**Parameters**

| Name     | In   | Type   | Required | Rules                    |
| -------- | ---- | ------ | -------- | ------------------------ |
| `taskId` | path | string | yes      | matches `^[0-9a-f]{24}$` |

**Answers**

| Status | Meaning             | Content type             |
| ------ | ------------------- | ------------------------ |
| 200    | Success             | application/json         |
| 400    | `VALIDATION_FAILED` | application/problem+json |
| 401    | `UNAUTHORIZED`      | application/problem+json |
| 403    | `SCOPE_MISSING`     | application/problem+json |
| 409    | `TASK_NOT_OPEN`     | application/problem+json |
| 429    | `RATE_LIMITED`      | application/problem+json |
| 500    | `INTERNAL`          | application/problem+json |

## Extend a task

`POST /api/v1/assignments/{taskId}/extend`

Moves the deadline by `extensionHours`. A task paused for a hiatus cannot be extended.

**Who may call it:** An API key with the `write` scope in `x-api-key`.

**Parameters**

| Name     | In   | Type   | Required | Rules                    |
| -------- | ---- | ------ | -------- | ------------------------ |
| `taskId` | path | string | yes      | matches `^[0-9a-f]{24}$` |

**JSON body**

| Field            | Type   | Required | Rules                 |
| ---------------- | ------ | -------- | --------------------- |
| `extensionHours` | number | yes      | above 0; at most 8760 |

**Answers**

| Status | Meaning                                           | Content type             |
| ------ | ------------------------------------------------- | ------------------------ |
| 200    | Success                                           | application/json         |
| 400    | `VALIDATION_FAILED`, `BAD_ID`                     | application/problem+json |
| 401    | `UNAUTHORIZED`                                    | application/problem+json |
| 403    | `SCOPE_MISSING`                                   | application/problem+json |
| 404    | `NOT_FOUND`, `TASK_NOT_FOUND`                     | application/problem+json |
| 409    | `TASK_CHANGED`, `ALREADY_EXTENDED`, `TASK_PAUSED` | application/problem+json |
| 429    | `RATE_LIMITED`                                    | application/problem+json |
| 500    | `INTERNAL`                                        | application/problem+json |

## List overdue tasks

`GET /api/v1/assignments/overdue`

Pending tasks past their deadline, earliest deadline first.

**Who may call it:** Open when `READ_ACCESS=public`. When gated, see [Access](./index.md#access).

**Parameters**

| Name     | In    | Type    | Required | Rules                                 |
| -------- | ----- | ------- | -------- | ------------------------------------- |
| `limit`  | query | integer | no       | at least 1; at most 200; default `50` |
| `cursor` | query | string  | no       | 1 to 2000 characters                  |

**Answers**

| Status | Meaning                           | Content type             |
| ------ | --------------------------------- | ------------------------ |
| 200    | Success                           | application/json         |
| 400    | `VALIDATION_FAILED`, `BAD_CURSOR` | application/problem+json |
| 401    | `UNAUTHORIZED`, `LOGIN_REQUIRED`  | application/problem+json |
| 403    | `STAFF_ONLY`, `SCOPE_MISSING`     | application/problem+json |
| 429    | `RATE_LIMITED`                    | application/problem+json |
| 500    | `INTERNAL`                        | application/problem+json |

## Get a member’s next pending task

`GET /api/v1/assignments/pending/{discordId}`

The member’s next pending task.

**Who may call it:** Open when `READ_ACCESS=public`. When gated, see [Access](./index.md#access).

**Parameters**

| Name        | In   | Type   | Required | Rules                               |
| ----------- | ---- | ------ | -------- | ----------------------------------- |
| `discordId` | path | string | yes      | matches `^\d{17,20}$`; A Discord id |

**Answers**

| Status | Meaning                            | Content type             |
| ------ | ---------------------------------- | ------------------------ |
| 200    | Success                            | application/json         |
| 400    | `VALIDATION_FAILED`                | application/problem+json |
| 401    | `UNAUTHORIZED`, `LOGIN_REQUIRED`   | application/problem+json |
| 403    | `PROFILE_PRIVATE`, `SCOPE_MISSING` | application/problem+json |
| 404    | `NOT_FOUND`                        | application/problem+json |
| 429    | `RATE_LIMITED`                     | application/problem+json |
| 500    | `INTERNAL`                         | application/problem+json |
