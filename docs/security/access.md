# Access

## API keys

Programs call the API with a named key in `x-api-key`. Keys are made on the server and shown once:

```bash
npm run keys -- create --name website --scopes read,write
npm run keys -- list
npm run keys -- revoke <key id>
```

A key is `miku_<id>_<secret>`; only a SHA-256 hash of the secret is stored. Creating and revoking a key are written to the audit trail, and every write made with a key names it. To rotate, create a new key, switch the caller, then revoke the old one. A missing key on a write is a 401, a key without the `write` scope a 403 `SCOPE_MISSING`, and an unknown, malformed or revoked key a 401 on any route.

## Website login

The website logs people in with Discord. Only onboarded members, managers, owners and admins (`ADMIN_USER_IDS`) can log in; the API checks the server at login and again at most every 10 minutes, so someone who leaves or is deboarded loses access within 10 minutes. A login lasts `SESSION_DAYS` (30 by default). The session lives in the `sessions` collection; the cookie is `__Host-sekai.sid` in production (`HttpOnly`, `Secure`, `SameSite=Lax`, this host only). Deleting a row there ends that session. A login never writes data except the member's own profile visibility.

## Reads

With `READ_ACCESS=public` (the default) every read is open, as before. With `READ_ACCESS=gated`:

| Read                                                                                    | Logged out       | Member                                                                              | Manager, owner, admin, `read` key |
| --------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------- | --------------------------------- |
| A profile, its summary, stats, tasks, requests, history, pending task, card, share page | public ones only | their own and public ones                                                           | all                               |
| The member list (search)                                                                | no               | everyone; a private profile's row has only id, name, avatar and `profileVisibility` | all                               |
| Overdue tasks, analytics, every read on the old paths                                   | no               | no                                                                                  | yes                               |

The `reason` of a request or a history entry is for the member, staff and `read` keys. Everyone else gets `null`, on public profiles and with `READ_ACCESS=public` too.

A refusal is 401 `LOGIN_REQUIRED` when no one is logged in, and 403 `PROFILE_PRIVATE`, `STAFF_ONLY` or `SCOPE_MISSING` otherwise. A private profile's card and share link show a plain "private profile" picture and page instead, so a link preview never shows the details. Members choose with `/visibility` or on the website; profiles start private. Cards of a profile seen only because of who is logged in are sent `Cache-Control: private, no-store`.

## Caching

Caching, which Cloudflare follows when its Browser Cache TTL is set to respect existing headers:

| Answer                                                                                  | `Cache-Control`                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Card image and share page of a profile anyone can see                                   | `public, max-age=60, s-maxage=300, stale-while-revalidate=60`: browsers recheck after a minute (a 304 when the card is unchanged), Cloudflare keeps it five minutes, so a profile made private can still show there for up to five minutes |
| Card image and share page seen only because of who is logged in                         | `private, no-store`                                                                                                                                                                                                                        |
| Landing page                                                                            | `public, max-age=300, s-maxage=3600, stale-while-revalidate=60`                                                                                                                                                                            |
| Everything else: JSON, problems, private and missing pages, placeholders, login, health | `no-store`                                                                                                                                                                                                                                 |

## Old paths

`/api/users/...` and `/api/assignments/...` answer exactly as before until **30 December 2026**, with `Deprecation`, `Sunset` and a `Link: <…>; rel="successor-version"` header naming the new path. Each call is logged as `http.deprecated`, so the logs show when nothing calls them any more.
