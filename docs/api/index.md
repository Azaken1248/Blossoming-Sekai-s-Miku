# Miku API

Every route is under `https://sekaiapi.azaken.com/api/v1`. This reference is built from the request schemas the API
itself checks, so it cannot list a field or a route the API does not have. The same description is
[`openapi.json`](https://sekaiapi.azaken.com/api/v1/openapi.json), for Postman, Swagger Editor or a client generator.

## Answers

- One record: `{ "data": … }`.
- A list: `{ "data": [ … ], "page": { "next": "…", "limit": 50 } }`. Pass `next` back as `cursor` for the next page;
  `next` is `null` on the last page. `limit` is 1 to 200.
- A refusal or failure is a problem, `application/problem+json`:

```json
{
    "type": "https://sekaiapi.azaken.com/problems/validation-failed",
    "title": "Request not valid",
    "status": 400,
    "code": "VALIDATION_FAILED",
    "errors": [{ "path": "body.discordId", "message": "must be a Discord id (17 to 20 digits)" }]
}
```

Act on `code`; `title` and `detail` are for people and may change.

## Access

Writes need an API key with the `write` scope in the `x-api-key` header. Keys are made on the server with
`npm run keys`.

Reads are open when the server runs with `READ_ACCESS=public`. With `READ_ACCESS=gated`:

| Read                                                                    | Logged out       | Member                     | Manager, owner, admin, `read` key |
| ----------------------------------------------------------------------- | ---------------- | -------------------------- | --------------------------------- |
| A profile and everything under it, a member's pending task, card, share | public ones only | their own and public ones  | all                               |
| The member list                                                         | no               | everyone, private rows cut | all                               |
| Overdue tasks and analytics                                             | no               | no                         | yes                               |

A refusal is `401 LOGIN_REQUIRED` when no one is logged in, and `403 PROFILE_PRIVATE`, `STAFF_ONLY` or
`SCOPE_MISSING` otherwise.

## Limits

Each client may make the server's `RATE_LIMIT_READS` reads and `RATE_LIMIT_WRITES` writes every 5 minutes (300 and
30 by default). Past that the answer is `429 RATE_LIMITED` with `Retry-After` in seconds.

## Repeating a write safely

`POST /assignments` takes an `Idempotency-Key` header. Sending the same key and body again returns the first answer
with `Idempotency-Replayed: true` instead of assigning twice; the same key with a different body is
`422 IDEMPOTENCY_KEY_REUSED`.
