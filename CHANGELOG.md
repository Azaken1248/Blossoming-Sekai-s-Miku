# Changelog

What changed in each version of Miku, the newest first. Versions follow [semantic versioning](https://semver.org): the first
number rises when members, API callers or the server must change what they do, the second for something new, the third for
fixes. Changes that are not released yet are in [`changelog.d`](changelog.d).

## 2.0.1 - 2026-12-27

### Changed

- Updated discord.js, Mongoose, Sentry and Node.js to their latest compatible releases.

### Security

- Updated undici, the library Miku uses to talk to Discord, to 6.29.2. It fixes four published vulnerabilities, including
  one where a connection that closed partway through an answer could stop the bot.

## 2.0.0 - 2026-12-27

The first numbered release. It covers a new API, login on the website, a rebuilt server setup, and one set of rules for
tasks, strikes and requests in every command.

What to do when moving from 1.0.0:

- **Members:** use slash commands, as those that start with `!` no longer work. Website profiles are private until you make
  yours public with `/visibility`.
- **API callers:** use `/api/v1` and a named key. The shared `API_KEY` no longer works.
- **Server:** put Miku's role above every crew role, Bot Dev included, so that three strikes can remove them. The settings
  file, the database and Docker are described in the [documentation](https://sekaiapi.azaken.com/api/v1/docs/).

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
- `/history`, `/strike list` and `/checkfree` have First and Last buttons next to Previous and Next.
- `SECURITY.md`, with a private way to report a vulnerability.
- Version numbers, this changelog, and a tag and published notes on GitHub for every release.
- The running version in `GET /health/live`, the start-up log and error reports.

### Changed

- Bot Dev is a crew role like every other work role: three strikes remove it, and `/profile` lists it.
- Deboarding a member closes their open tasks as `EXCUSED`. The reply and the log channel name up to five of them, and each
  is stored in the audit trail as `task.excused`.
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
- When Discord refuses to remove a member's crew roles at three strikes, the log channel is told once, and the reply to
  `/strike add` says so. After a missed deadline the removal is tried again every hour, unless the member is back below three
  strikes. Running `/strike add` again also tries again.
- `/extension` finds a task by its type in upper or lower case, as `/submit` already did.
- New bot icon by Mafuyu AsahEli, credited in the README.
- Command errors, and answers that changed nothing, are visible only to the person who ran the command.
- A failed button or menu tells only the person who pressed it, and leaves the message as it was.
- Asking again with `/submit` or `/extension` while a request is waiting no longer posts a second approval card. The member is
  told that it is already waiting, and an extension keeps its first reason.
- Approval buttons carry the id of their request instead of the task. Cards posted by earlier versions keep working. After a
  rollback, cards posted by this version answer "Task not found"; the member can ask again.
- `/removetask` and `/deboard` close the waiting approval cards of the tasks they close.
- A card whose task no longer exists closes and loses its buttons.
- Only a release asks for approval in Jenkins. Every other merge stops after staging, and the
  server refuses to approve it.

### Deprecated

- The API paths `/api/users` and `/api/assignments`. They still answer in this version, but their announced end is 30 December
  2026 and a later version removes them. Use `/api/v1`.

### Removed

- Commands that start with `!`. Every command is a slash command, and the bot no longer reads messages.
- The single shared `API_KEY`.

### Fixed

- Deboarded members got reminders, strikes and late notices for tasks that were still open. The next hourly run closes the
  tasks of members who were deboarded before this version.
- `/checkfree` listed deboarded members as free.
- Approving an old extension request reported an extension on a task that was already completed.
- A command or message was lost when a connection to Discord did not open. The bot now tries again every 0.6 seconds, up to
  five times.
- Custom extension lengths were not saved.
- A hiatus could lose or reset a deadline, and `/endhiatus` ran for members who were not on one.
- A missing member stopped the hourly run, and a reminder that Discord refused was not tried again.
- A request was lost without a word when the approval channel could not be reached.
- Assigning a task through the API failed when the role was left out.
- A missed deadline was announced again every hour while a member's crew roles could not be removed.
- A member whose Discord record could not be read at that moment kept their crew roles without a word.
- The third strike was reported as "already at the maximum". That is now said only when no strike was added, and nothing is
  written to the log channel then. `/strike remove` for a member without strikes says that there was nothing to remove.
- The log channel said "Strike removed" for every approved submission, also when the member had no strikes.
- A deadline missed at three strikes was announced with "Strike added".
- `/history` stopped at the newest 50 tasks and showed 50 as the total. It now counts, searches and pages through all of them.
- `/submit` failed for a member with more than 25 open tasks. The tasks are now spread over several menus.
- `/extension` without a task name failed when the list of open tasks was too long for one message.
- The documentation said reminders are direct messages. They are posted in the reminder channel.
- A second approval card could extend a task twice, or tell a member that work already approved was not approved.
- A second press replaced the name of the person who had decided.

### Security

- The `!` commands skipped the permission check of their slash versions.
- Search text could be used to run a pattern of the sender's choice against the database.
- Internal error details were returned to API callers.
- API keys are stored hashed, and write routes accept only keys with the write scope.
- Content security policy, HSTS and per-caller rate limits on the API.
- Secret scanning, code scanning and dependency audits on every pull request.
- The API returns the reasons in a member's requests and history only to that member, staff and keys with the `read`
  scope. Anyone else gets `null`, on public profiles too.
- Miku's messages can no longer mention a role, `@everyone` or `@here`.

## 1.0.0 - 2026-06-05

The bot and the API as they were before changes were recorded here. This version was not tagged.
