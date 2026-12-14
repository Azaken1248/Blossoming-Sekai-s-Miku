# Me

## Set your profile visibility

`PUT /api/v1/me/visibility`

For the logged-in member. Needs the `x-csrf-token` header and a JSON body.

**Who may call it:** A website login, with the `x-csrf-token` header.

**JSON body**

| Field        | Type                | Required | Rules |
| ------------ | ------------------- | -------- | ----- |
| `visibility` | `public`, `private` | yes      |       |

**Answers**

| Status | Meaning                  | Content type             |
| ------ | ------------------------ | ------------------------ |
| 200    | Success                  | application/json         |
| 400    | `VALIDATION_FAILED`      | application/problem+json |
| 401    | `LOGIN_REQUIRED`         | application/problem+json |
| 403    | `CSRF_FAILED`            | application/problem+json |
| 415    | `UNSUPPORTED_MEDIA_TYPE` | application/problem+json |
| 429    | `RATE_LIMITED`           | application/problem+json |
| 500    | `INTERNAL`               | application/problem+json |
