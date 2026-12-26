# Members

## List members

`GET /api/v1/users`

Members, newest first, with names, avatars and roles. `search` finds any part of a name or the id, ignoring case.

**Who may call it:** Open when `READ_ACCESS=public`. When gated, see [Access](./index.md#access).

**Parameters**

| Name     | In    | Type    | Required | Rules                                 |
| -------- | ----- | ------- | -------- | ------------------------------------- |
| `limit`  | query | integer | no       | at least 1; at most 200; default `50` |
| `cursor` | query | string  | no       | 1 to 2000 characters                  |
| `search` | query | string  | no       | up to 100 characters; default `""`    |

**Answers**

| Status | Meaning                                        | Content type             |
| ------ | ---------------------------------------------- | ------------------------ |
| 200    | Success                                        | application/json         |
| 400    | `VALIDATION_FAILED`, `BAD_QUERY`, `BAD_CURSOR` | application/problem+json |
| 401    | `UNAUTHORIZED`, `LOGIN_REQUIRED`               | application/problem+json |
| 403    | `SCOPE_MISSING`                                | application/problem+json |
| 429    | `RATE_LIMITED`                                 | application/problem+json |
| 500    | `INTERNAL`                                     | application/problem+json |
| 503    | `QUERY_TOO_SLOW`                               | application/problem+json |

## Add a member

`POST /api/v1/users`

Creates the member, or answers with the stored one if the id already exists.

**Who may call it:** An API key with the `write` scope in `x-api-key`.

**JSON body**

| Field       | Type   | Required | Rules                               |
| ----------- | ------ | -------- | ----------------------------------- |
| `discordId` | string | yes      | matches `^\d{17,20}$`; A Discord id |
| `username`  | string | yes      | 1 to 100 characters                 |

**Answers**

| Status | Meaning             | Content type             |
| ------ | ------------------- | ------------------------ |
| 201    | Success             | application/json         |
| 400    | `VALIDATION_FAILED` | application/problem+json |
| 401    | `UNAUTHORIZED`      | application/problem+json |
| 403    | `SCOPE_MISSING`     | application/problem+json |
| 429    | `RATE_LIMITED`      | application/problem+json |
| 500    | `INTERNAL`          | application/problem+json |

## Get a member

`GET /api/v1/users/{discordId}`

The stored member with their tasks.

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

## Get a member summary

`GET /api/v1/users/{discordId}/summary`

The profile summary the website shows.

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

## Get a member’s task statistics

`GET /api/v1/users/{discordId}/stats`

Totals (open, overdue, completed on time and late, excused), on-time rate, extensions used, and completions per month for the last 12 months and per role.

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

## List a member’s tasks

`GET /api/v1/users/{discordId}/tasks`

Newest first, optionally of one status.

**Who may call it:** Open when `READ_ACCESS=public`. When gated, see [Access](./index.md#access).

**Parameters**

| Name        | In    | Type                                      | Required | Rules                                 |
| ----------- | ----- | ----------------------------------------- | -------- | ------------------------------------- |
| `discordId` | path  | string                                    | yes      | matches `^\d{17,20}$`; A Discord id   |
| `limit`     | query | integer                                   | no       | at least 1; at most 200; default `50` |
| `cursor`    | query | string                                    | no       | 1 to 2000 characters                  |
| `status`    | query | `PENDING`, `COMPLETED`, `LATE`, `EXCUSED` | no       |                                       |

**Answers**

| Status | Meaning                            | Content type             |
| ------ | ---------------------------------- | ------------------------ |
| 200    | Success                            | application/json         |
| 400    | `VALIDATION_FAILED`, `BAD_CURSOR`  | application/problem+json |
| 401    | `UNAUTHORIZED`, `LOGIN_REQUIRED`   | application/problem+json |
| 403    | `PROFILE_PRIVATE`, `SCOPE_MISSING` | application/problem+json |
| 404    | `NOT_FOUND`                        | application/problem+json |
| 429    | `RATE_LIMITED`                     | application/problem+json |
| 500    | `INTERNAL`                         | application/problem+json |

## List a member’s requests

`GET /api/v1/users/{discordId}/requests`

The latest 50 submission, extension and hiatus requests, newest first, each `open`, `closed` (its task finished), `expired` (past the 14 days its buttons work), `approved` or `denied`. `reason` is `null` for anyone but the member, staff and a key with the `read` scope.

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

## List a member’s history

`GET /api/v1/users/{discordId}/history`

Audit rows about the member, latest first; `type` is `all`, `strikes`, `hiatus`, `tasks` or `membership`. Who made each change is not shown. `reason` is `null` for anyone but the member, staff and a key with the `read` scope.

**Who may call it:** Open when `READ_ACCESS=public`. When gated, see [Access](./index.md#access).

**Parameters**

| Name        | In    | Type                                              | Required | Rules                                 |
| ----------- | ----- | ------------------------------------------------- | -------- | ------------------------------------- |
| `discordId` | path  | string                                            | yes      | matches `^\d{17,20}$`; A Discord id   |
| `limit`     | query | integer                                           | no       | at least 1; at most 200; default `50` |
| `cursor`    | query | string                                            | no       | 1 to 2000 characters                  |
| `type`      | query | `all`, `strikes`, `hiatus`, `tasks`, `membership` | no       | default `"all"`                       |

**Answers**

| Status | Meaning                            | Content type             |
| ------ | ---------------------------------- | ------------------------ |
| 200    | Success                            | application/json         |
| 400    | `VALIDATION_FAILED`, `BAD_CURSOR`  | application/problem+json |
| 401    | `UNAUTHORIZED`, `LOGIN_REQUIRED`   | application/problem+json |
| 403    | `PROFILE_PRIVATE`, `SCOPE_MISSING` | application/problem+json |
| 404    | `NOT_FOUND`                        | application/problem+json |
| 429    | `RATE_LIMITED`                     | application/problem+json |
| 500    | `INTERNAL`                         | application/problem+json |

## Get a member’s ID card

`GET /api/v1/users/{discordId}/card.png`

A PNG. A missing member gets 404, a failed drawing 500 and too many drawings at once 503, each with a placeholder picture. Sends an `ETag` and answers 304 when unchanged.

**Who may call it:** Open when `READ_ACCESS=public`. When gated, see [Access](./index.md#access).

**Parameters**

| Name        | In   | Type   | Required | Rules                               |
| ----------- | ---- | ------ | -------- | ----------------------------------- |
| `discordId` | path | string | yes      | matches `^\d{17,20}$`; A Discord id |

**Answers**

| Status | Meaning                            | Content type             |
| ------ | ---------------------------------- | ------------------------ |
| 200    | Success                            | image/png                |
| 400    | `VALIDATION_FAILED`                | application/problem+json |
| 401    | `UNAUTHORIZED`, `LOGIN_REQUIRED`   | application/problem+json |
| 403    | `PROFILE_PRIVATE`, `SCOPE_MISSING` | application/problem+json |
| 429    | `RATE_LIMITED`                     | application/problem+json |
| 500    | `INTERNAL`                         | application/problem+json |

## Open a member’s share page

`GET /api/v1/users/{discordId}/share`

An HTML page that sends the visitor to the member’s profile on the website.

**Who may call it:** Open when `READ_ACCESS=public`. When gated, see [Access](./index.md#access).

**Parameters**

| Name        | In   | Type   | Required | Rules                               |
| ----------- | ---- | ------ | -------- | ----------------------------------- |
| `discordId` | path | string | yes      | matches `^\d{17,20}$`; A Discord id |

**Answers**

| Status | Meaning                            | Content type             |
| ------ | ---------------------------------- | ------------------------ |
| 200    | Success                            | text/html                |
| 400    | `VALIDATION_FAILED`                | application/problem+json |
| 401    | `UNAUTHORIZED`, `LOGIN_REQUIRED`   | application/problem+json |
| 403    | `PROFILE_PRIVATE`, `SCOPE_MISSING` | application/problem+json |
| 429    | `RATE_LIMITED`                     | application/problem+json |
| 500    | `INTERNAL`                         | application/problem+json |

## Add a strike

`POST /api/v1/users/{discordId}/strikes/add`

Answers with the member’s new strike count.

**Who may call it:** An API key with the `write` scope in `x-api-key`.

**Parameters**

| Name        | In   | Type   | Required | Rules                               |
| ----------- | ---- | ------ | -------- | ----------------------------------- |
| `discordId` | path | string | yes      | matches `^\d{17,20}$`; A Discord id |

**Answers**

| Status | Meaning             | Content type             |
| ------ | ------------------- | ------------------------ |
| 200    | Success             | application/json         |
| 400    | `VALIDATION_FAILED` | application/problem+json |
| 401    | `UNAUTHORIZED`      | application/problem+json |
| 403    | `SCOPE_MISSING`     | application/problem+json |
| 404    | `NOT_FOUND`         | application/problem+json |
| 429    | `RATE_LIMITED`      | application/problem+json |
| 500    | `INTERNAL`          | application/problem+json |

## Remove a strike

`POST /api/v1/users/{discordId}/strikes/remove`

Answers with the member’s new strike count.

**Who may call it:** An API key with the `write` scope in `x-api-key`.

**Parameters**

| Name        | In   | Type   | Required | Rules                               |
| ----------- | ---- | ------ | -------- | ----------------------------------- |
| `discordId` | path | string | yes      | matches `^\d{17,20}$`; A Discord id |

**Answers**

| Status | Meaning             | Content type             |
| ------ | ------------------- | ------------------------ |
| 200    | Success             | application/json         |
| 400    | `VALIDATION_FAILED` | application/problem+json |
| 401    | `UNAUTHORIZED`      | application/problem+json |
| 403    | `SCOPE_MISSING`     | application/problem+json |
| 404    | `NOT_FOUND`         | application/problem+json |
| 429    | `RATE_LIMITED`      | application/problem+json |
| 500    | `INTERNAL`          | application/problem+json |
