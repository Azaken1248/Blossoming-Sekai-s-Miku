bump: major

### Added

- Versioned API at `/api/v1`, with validated input, one error format, an OpenAPI description and a reference site at
  `/api/v1/docs/`.
- Login with Discord on the website, and API keys with read and write scopes that can be listed and revoked.
- Profile visibility: members choose whether their website profile is public or private with `/visibility` or on the
  website. Profiles are private until then, and `READ_ACCESS` decides whether reads need a login.
- Role and task suggestions while typing in `/assign` and `/bulkassign`.
- Cooldowns on `/history`, `/checkfree`, `/tasks`, `/profile` and `/card`. Managers and owners have none.
- Audit trail of every privileged change, with who did it, how and why.
- Stored submission, extension and hiatus requests, shown on the member's website profile.
- Numbered database migrations with a check, an undo and a rehearsal on a copy of the newest backup.
- Nightly backups that are verified and copied off the server, with commands to restore and compare.
- API workers, a Redis store for shared rate limits and caching, and a weekly load test.
- Health checks, structured logs and optional error reports for the bot and the API.
- Staging environment with its own bot, Discord server, database and sample members.
- Release pipeline: each merge is deployed to staging, checked, and goes live only after an approval.
- Documentation site with functional, operations and security pages, and decision records.

### Changed

- Hiatus pauses open tasks. Returning starts each one again with its full length, including custom tasks.
- The permission check comes first, and a refusal is visible only to the person who asked.
- Approval buttons stop working after 14 days.
- Tasks and strikes are only accepted for members who are onboarded.
- Profile cards are drawn inside the app. The separate card service is no longer used.
- Long answers from `/tasks`, `/strike list` and `/checkfree` are split over pages or messages.
- The reply to `/bulkassign` names everyone who could not be assigned or sent a direct message.
- `/bulkassign` pickers keep working for 15 minutes, also when the bot restarts in between.
- The bot and the API run as one Docker image, replacing pm2, on a self-hosted MongoDB replica set.
- Settings come from one `.env` file that is checked at start-up. `config.js` is gone.
- Node 26, Express 5, mongoose 9, and strict TypeScript in the app's own code.

### Deprecated

- The API paths `/api/users` and `/api/assignments`. Use `/api/v1`.

### Removed

- Commands that start with `!`. Every command is a slash command, and the bot no longer reads messages.
- The single shared `API_KEY`.

### Fixed

- Custom extension lengths were not saved.
- A hiatus could lose or reset a deadline, and `/endhiatus` ran for members who were not on one.
- A missing member stopped the hourly run, and a reminder that Discord refused was not tried again.
- A request was lost without a word when the approval channel could not be reached.
- Assigning a task through the API failed when the role was left out.

### Security

- The `!` commands skipped the permission check of their slash versions.
- Search text could be used to run a pattern of the sender's choice against the database.
- Internal error details were returned to API callers.
- API keys are stored hashed, and write routes accept only keys with the write scope.
- Content security policy, HSTS and per-caller rate limits on the API.
- Secret scanning, code scanning and dependency audits on every pull request.
