# Commands

Who may run each command, and whether they may act for someone else, is on [Roles and permissions](./roles.md).

## Tasks

| Command       | What it does                                           | Usage                                                   |
| ------------- | ------------------------------------------------------ | ------------------------------------------------------- |
| `/assign`     | Assign a task to a member                              | `/assign user:@user role:VA task:skit name:"Task Name"` |
| `/bulkassign` | Assign one task to up to 25 members, picked in a menu  | `/bulkassign role:VA task:skit name:"Task Name"`        |
| `/removetask` | Remove a task that is not completed                    | `/removetask user:@user task:"Task Name"`               |
| `/submit`     | Submit a finished task for approval                    | `/submit task:"Task Name"`                              |
| `/extension`  | Ask for more time on a task                            | `/extension task:"Task Name" reason:"Reason"`           |
| `/tasks`      | A member's tasks in detail                             | `/tasks user:@user`                                     |
| `/history`    | Task history, filtered by member, task, status or role | `/history user:@user status:COMPLETED`                  |

`/assign` and `/bulkassign` also take `description`, and for custom tasks `duration_days` (required) and
`extension_days`.

## Members

| Command          | What it does                                        | Usage                                     |
| ---------------- | --------------------------------------------------- | ----------------------------------------- |
| `/onboard`       | Onboard a new member, or bring a deboarded one back | `/onboard user:@user`                     |
| `/deboard`       | Deboard a member, keeping their work                | `/deboard user:@user message:"Thank you"` |
| `/card`          | A member's ID card                                  | `/card user:@user`                        |
| `/checkfree`     | Members with no active task, or one member          | `/checkfree user:@user`                   |
| `/profile`       | A member's profile                                  | `/profile user:@user`                     |
| `/visibility`    | Make your website profile public or private         | `/visibility setting:Public`              |
| `/strike list`   | Members with strikes, 20 per page                   | `/strike list`                            |
| `/strike add`    | Add a strike                                        | `/strike add user:@user reason:"Reason"`  |
| `/strike remove` | Remove a strike                                     | `/strike remove user:@user`               |

## Hiatus

| Command                  | What it does                     | Usage                                        |
| ------------------------ | -------------------------------- | -------------------------------------------- |
| `/hiatus`                | Ask for a hiatus                 | `/hiatus reason:"Taking a break"`            |
| `/hiatus` (direct grant) | Start a member's hiatus (owners) | `/hiatus user:@user reason:"Approved break"` |
| `/endhiatus`             | End your hiatus, or a member's   | `/endhiatus user:@user`                      |

## Utility

| Command   | What it does                 |
| --------- | ---------------------------- |
| `/help`   | Every command you can use    |
| `/ping`   | The bot's response time      |
| `/uptime` | How long the bot has been up |

## How commands behave

- **One server.** Commands exist only in the server set by `GUILD_ID`. At start the bot compares its definitions with
  what Discord holds and re-registers only when they differ. Commands left registered globally by older versions are
  removed.
- **Suggestions.** The `role` and `task` options of `/assign` and `/bulkassign` suggest values as you type. On
  `/assign` the roles the member holds come first, marked "(their role)". The task list follows the chosen role, plus
  Custom. Typed values are still checked when the command runs.
- **Permission first.** Permission is checked from the member data Discord sends with the command, before anything is
  posted. A refusal is a private reply only the person who asked can see.
- **Errors are private.** A command that could not do what was asked, because of a mistake, something missing or a
  failure, answers only the person who ran it. So does one that changed nothing, like a second `/submit` of a task
  already waiting. Results stay visible to the channel, and an empty list counts as a result.
- **Mentions.** Miku's messages can mention members, never a role, `@everyone` or `@here`, whatever a task name or a
  reason contains.
- **Crew-only reads.** `/profile` and `/card` are for onboarded members, managers and owners; anyone else gets a
  private note that they are for the crew.
- **Cooldowns.** `/profile`, `/tasks`, `/history` and `/checkfree` can be used once every 10 seconds per member,
  `/card` once every 30. Managers and owners have no cooldown. A repeat inside the window gets a private "try again in
  N s".
- **Pages.** `/strike list` and `/checkfree` show 20 members per page and `/history` 5 tasks, with First, Previous, Next and Last buttons
  that work for 5 minutes for whoever ran the command. `/history` counts and pages through every matching task. `/strike list` puts the most strikes first; `/checkfree` puts free members
  before those on hiatus, each with their most recently completed task. `/tasks` is split at Discord's limits (1024
  characters per field, 25 fields and 6000 characters per message), with extra messages sent as follow-ups.
- **Bulk assign.** A `/bulkassign` picker stays usable for 15 minutes, across restarts and deploys. Its session is
  kept in MongoDB and used once, so picking twice from the same picker assigns nobody twice.
- **Repeats are safe.** A repeated `/assign` or bulk pick makes one task, not two.
- **Nothing is lost.** If the approval channel cannot be reached, a submission, extension or hiatus request is refused
  rather than lost. A direct message Discord refuses is logged as `dm.failed` and named in the moderator's reply.

## Text limits

Discord limits what members can type, and the bot trims anything longer and drops control characters:

| Text                                 | Limit |
| ------------------------------------ | ----- |
| Task name                            | 100   |
| Description                          | 1000  |
| Extension, hiatus and strike reasons | 500   |
| Deboard message                      | 500   |
