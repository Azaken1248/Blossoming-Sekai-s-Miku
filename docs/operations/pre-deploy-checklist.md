# Pre-deploy checklist

Automated tests cover the rules, but not how a change looks and feels in Discord. Before deploying a change to the bot,
run it in a private test server with its own bot and an empty copy of the database, and go through this list. Nothing
here touches the live server, its members or its data.

## When to run it

| Change                                                               | Run                                |
| -------------------------------------------------------------------- | ---------------------------------- |
| Commands, buttons, messages, the scheduler, services, the data layer | Core, plus the sections it touches |
| A migration                                                          | Core and [Migrations](#migrations) |
| API only, docs, CI, tooling                                          | Not needed                         |

The core takes about ten minutes. Paste the [sign-off](#sign-off) into the pull request when it is done.

## Set up once

You need two Discord accounts: yours (the owner) and a second one (the member).

1. **Test server.** Create a private server. Add the roles `Owner`, `Manager`, and one per work role: `VA`, `SVA`,
   `Translyricist`, `Lyricist`, `Composer`, `Editor`, `Mixer`, `Bot Dev`. Add three text channels: `log`, `reminders`,
   `approvals`. Give yourself `Owner`. Invite the second account and give it only the `VA` role: a task
   can only go to someone who holds its role. Turn on Developer Mode (User Settings, Advanced) so you can copy IDs.
2. **Test bot.** In the Discord Developer Portal create a new application, separate from the live one. Under Bot, turn
   on the Server Members intent and copy the token. Invite it with the `bot` and `applications.commands` scopes and the
   View Channels, Send Messages, Embed Links, Attach Files, Read Message History and Manage Roles permissions. If the
   three channels are private, add the bot's role to them. In Server Settings, Roles, drag the bot's role above every
   work role, or it cannot remove them at three strikes.
3. **Second checkout.** On the same host as the live bot, in a folder of its own:

   ```sh
   git clone <repository> ~/miku-test && cd ~/miku-test && npm ci && cp .env.test.example .env
   ```

4. **Its `.env`.** Fill it in:
   - `MONGO_URI` and `MIGRATE_MONGO_URI`: the live `.env`'s values with the database name changed to `sekai_rehearsal`.
     The tools refuse any other database.
   - `BOT_TOKEN`: the test bot's token. Never the live one: two processes on one token both answer every command.
   - `GUILD_ID`, the three channel IDs, `OWNER_ROLE_ID`, `MANAGER_ROLE_IDS` and every `ROLE_ID_*`: from the test server.
   - `BOT_HEALTH_PORT=2021`, so it does not collide with the live bot's health port.
   - Leave `SENTRY_DSN` empty, so test errors stay out of the live error reports.

   `npm run check:config` should print `ok` on every line.

## Each run

1. **Check out the change** (a branch or a pull request's head):

   ```sh
   cd ~/miku-test && git fetch && git switch --detach origin/<branch> && npm ci
   ```

2. **Empty the database and migrate it.** From the live checkout, drop it; then from the test checkout, migrate it:

   ```sh
   docker compose -f ops/mongo/compose.yml exec -T mongo mongosh --quiet --file /ops/drop-rehearsal.js
   ```

   ```sh
   cd ~/miku-test && npm run migrate -- up --database sekai_rehearsal
   ```

   Expect `Up to date` at the end.

3. **Start the bot** in the foreground:

   ```sh
   cd ~/miku-test && npm run start:bot
   ```

   Expect `commands.registered` (or `commands.unchanged`) and `scheduler.started` in the log. Keep the terminal open.

4. Go through the core, then the sections the change touches. "Owner" is your account, "member" the second one.
5. **Stop it** with Ctrl-C. Expect `shutdown.done` and the prompt back within ten seconds.

## Core

| #   | Who    | Do                                                                      | Expect                                                                    |
| --- | ------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | Owner  | `/ping`, `/uptime`, `/help`                                             | Each answers                                                              |
| 2   | Member | `/assign`                                                               | A private refusal; nothing is created                                     |
| 3   | Owner  | `/assign` the member a `VA` task, before onboarding them                | Refused: they aren't onboarded yet                                        |
| 4   | Owner  | `/onboard user:member`                                                  | Onboarded; the log channel says so                                        |
| 5   | Owner  | `/assign` the member a `VA` task with a listed type                     | The task is created with the role table's length; the log channel says so |
| 6   | Member | `/tasks`                                                                | The task, with its deadline                                               |
| 7   | Member | `/extension` on it                                                      | A request with Approve and Deny in `approvals`                            |
| 8   | Owner  | Approve it                                                              | The deadline moves by the role's extension length; the member is told     |
| 9   | Member | `/submit` it                                                            | A request in `approvals`                                                  |
| 10  | Owner  | Approve it                                                              | The task is completed; `/history user:member` shows it                    |
| 11  | Owner  | `/assign` a second task, then the member runs `/hiatus`, owner Approves | `/tasks` shows the task paused, with no deadline                          |
| 12  | Member | `/extension` on the paused task                                         | Refused: a paused task has no deadline to move                            |
| 13  | Member | `/endhiatus`                                                            | The task gets its full length again from now                              |
| 14  | Owner  | `/profile user:member`, `/card user:member`                             | The profile, and the card image                                           |

## Sections

### Reminders and strikes

Moves a task's deadline so the scheduler acts now. It only writes to `sekai_rehearsal` or a `sekai_test*` database on
this machine.

```sh
cd ~/miku-test && npm run rehearsal:due -- --member <member ID>
```

lists the member's pending tasks with their IDs. Then, for one of them:

| #   | Do                                                  | Expect, after restarting the bot                                |
| --- | --------------------------------------------------- | --------------------------------------------------------------- |
| 1   | `npm run rehearsal:due -- --task <ID> --at first`   | The member gets the first reminder by DM                        |
| 2   | `npm run rehearsal:due -- --task <ID> --at final`   | The final reminder                                              |
| 3   | `npm run rehearsal:due -- --task <ID> --at overdue` | The task is late, the member has one strike, `log` announces it |
| 4   | Repeat 3 on two more tasks                          | At three strikes the member loses `VA` and gets a DM            |
| 5   | Owner `/strike remove user:member`                  | One strike fewer; roles are not given back                      |

The scheduler runs once when the bot starts, then hourly, so restart it (Ctrl-C, `npm run start:bot`) after each move.

### Requests

| #   | Do                                                | Expect                                        |
| --- | ------------------------------------------------- | --------------------------------------------- |
| 1   | Member `/extension`, owner presses Deny           | The deadline is unchanged; the member is told |
| 2   | Press Approve on the same request                 | It is already decided                         |
| 3   | Member `/hiatus`, owner Denies                    | No hiatus; tasks keep their deadlines         |
| 4   | Owner `/submit task:… user:member` for the member | Same as the member asking                     |

### Assigning

| #   | Do                                               | Expect                                  |
| --- | ------------------------------------------------ | --------------------------------------- |
| 1   | `/assign` a `custom` task with `duration_days:3` | A three-day task                        |
| 2   | `/bulkassign` one task to you and the member     | One task each                           |
| 3   | `/assign` while the member is on hiatus          | The new task starts paused              |
| 4   | Manager or owner `/removetask`                   | The task is gone from `/tasks`          |
| 5   | `/checkfree`                                     | Lists only members with no pending task |

### Members

| #   | Do                                                  | Expect                                    |
| --- | --------------------------------------------------- | ----------------------------------------- |
| 1   | Owner `/deboard user:member`                        | Deboarded; their work stays in `/history` |
| 2   | Owner `/onboard user:member` again                  | Back, with the same history               |
| 3   | Member `/visibility setting:Private`, then `Public` | Each is confirmed                         |
| 4   | Owner `/strike add`, `/strike list`                 | The strike shows in the list              |

### Migrations

Run the core on the version before the change first, so the database has data written the old way. Then check out the
change, migrate (`npm run migrate -- up --database sekai_rehearsal`), start the bot, and check that `/tasks`,
`/history` and `/profile` still show that data. Then `npm run migrate -- down --to <previous>` and `up` again; both
must succeed.

## Sign-off

```md
Pre-deploy checklist on <commit>, <date>
- [ ] Core 1-14
- [ ] Sections: <names, or none>
- Anything unexpected: <none, or what>
```
