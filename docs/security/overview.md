# Security overview

## What Miku protects

| Asset                                 | Threat                                        | Control                                                                                           |
| ------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Member data (strikes, tasks, history) | Read by someone who should not see it         | `READ_ACCESS=gated`, private profiles by default, staff-only analytics ([Access](./access.md))    |
| Task and strike records               | Changed without permission or without a trace | Permission policies checked in one place; every privileged change audited in the same transaction |
| Records                               | Malformed writes from any source              | MongoDB collection rules ([write rules](../architecture/data-model.md#write-rules))               |
| API keys                              | Stolen from the database                      | Only a SHA-256 hash of the secret is stored; keys are shown once                                  |
| Website logins                        | Session theft, cross-site requests            | `__Host-` cookie, `HttpOnly`, `Secure`, `SameSite=Lax`; CSRF token and `Origin` check on writes   |
| The bot token and other secrets       | Leaked through logs, errors or the repo       | Redacted logs, no personal data in error reports, gitleaks in hooks and CI                        |
| The database                          | A leaked app password used to destroy data    | The app login cannot change collections; migrations use a separate login                          |
| The service                           | Floods of requests                            | Per-client rate limits, body size limits, query time limits, card render queue                    |

## Controls in place

### Access

- Every slash command and button passes a permission policy (`COMMAND_POLICY`, `APPROVAL_POLICY`) applied in one
  place, `Discord/guard.ts`. A test fails if a command has no policy.
- Admin bypasses are written to the audit trail as `admin.override`.
- API writes need a key with the `write` scope; the one website write needs a login, a CSRF token and an allowed
  `Origin`.
- Logins are limited to the crew and rechecked against the server at most every 10 minutes.

### Requests

- Every API request is checked against a zod schema before any work; invalid requests are a `400` with each problem.
- Writes take JSON only, at most 64 kB, and the key is checked before the body is read.
- Rate limits per client: 300 reads and 30 writes every 5 minutes by default. The API trusts forwarded addresses only
  from a proxy on the same machine.
- Search stops after 2 seconds and analytics after 10, so a heavy query cannot starve others.

### Answers and headers

- Every answer carries `Strict-Transport-Security: max-age=63072000`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` and a Content Security Policy.
- JSON answers may load nothing. HTML pages, this documentation site included, allow only their own files plus the
  SHA-256 hashes of their inline scripts and styles. Card images may be embedded elsewhere; everything else is
  same-origin only.
- A `500` never carries detail; it is logged and reported.

### Secrets

- Settings come only from `.env`, checked at start; values are never printed by the checks or the logs.
- Logs hold Discord ids only, never usernames, task titles, reasons or message text. Tokens, keys, request bodies and
  headers are redacted.
- Error reports carry the error, the event name and ids; no user data, headers, bodies, cookies, query strings or
  breadcrumbs.
- Passwords never appear on a command line: tools take the name of a `.env` line instead.
- The pre-commit hook and CI run gitleaks over every change and the whole history.

### Infrastructure

- MongoDB, Redis and GlitchTip listen on `127.0.0.1` only. The API listens on `127.0.0.1` by default and is reached
  through a tunnel.
- MongoDB runs with authentication and a key file. The app login (`miku`) can read and write but not change
  collections; `miku-migrate` adds `dbAdmin` for migrations only; `admin` is for maintenance by hand.
- Redis has one user restricted to `miku:*` keys and the commands the rate limiter uses; the default user is off.
- Backups contain member data; keep `BACKUP_DIR` and `BACKUP_COPY_DIR` readable only by the account that runs Miku.
  The mirror database must end in `_mirror`, and restore refuses a database that already has data.

### Supply chain

- Exact versions from `package-lock.json` (`npm ci`).
- CI fails on a production dependency with a moderate or worse advisory, or any dependency with a high or worse one.
- CodeQL scans every pull request with the `security-extended` queries.
- Dependabot opens weekly update pull requests for npm packages and GitHub Actions.

## Reporting a problem

Report it privately with
[Report a vulnerability](https://github.com/Azaken1248/Blossoming-Sekai-s-Miku/security/advisories/new) on GitHub, not in
a public issue. [SECURITY.md](https://github.com/Azaken1248/Blossoming-Sekai-s-Miku/blob/main/SECURITY.md) says what to
include and what happens next.
