# Pre-deploy checklist

Automated tests cover the rules, but not how a change looks and feels in Discord. Before deploying a change to the bot,
deploy it to [staging](./staging.md) and go through this list there. Nothing here touches the live server, its members or
its data.

## When to run it

| Change                                                               | Run                                |
| -------------------------------------------------------------------- | ---------------------------------- |
| Commands, buttons, messages, the scheduler, services, the data layer | Core, plus the sections it touches |
| A migration                                                          | Core and [Migrations](#migrations) |
| API only, docs, CI, tooling                                          | Not needed                         |

The core takes about ten minutes. Paste the [sign-off](#sign-off) into the pull request when it is done.

## Each run

1. **Deploy the release to staging** and let it check itself. In the staging folder:

   ```sh
   git pull && ops/miku/miku deploy --migrate && ops/miku/miku smoke
   ```

   Expect `Ready for the checklist` at the end.

2. **Start from the samples**, so the second account is not onboarded yet:

   ```sh
   ops/miku/miku staging reset
   ```

3. Go through the core, then the sections the change touches. "Owner" is your account, "member" the second one, which holds
   only the `VA` role.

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

Moves a task's deadline so the scheduler acts now. In the staging folder:

```sh
ops/miku/miku staging due --member <member ID>
```

lists the member's pending tasks with their IDs. Then, for one of them:

| #   | Do                                                                | Expect, after restarting the bot                                                        |
| --- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | `ops/miku/miku staging due --task <ID> --at first`                | The first reminder in `reminders`, mentioning the member                                |
| 2   | `ops/miku/miku staging due --task <ID> --at final`                | The final reminder                                                                      |
| 3   | `ops/miku/miku staging due --task <ID> --at overdue`              | The task is late, the member has one strike, `log` announces it                         |
| 4   | Repeat 3 on two more tasks                                        | At three strikes the member loses `VA` and gets a DM                                    |
| 5   | `ops/miku/miku staging due --task <ID> --at missed`               | A final reminder that says it is late, due in 24 hours, no strike; `log` lists the task |
| 6   | Move two tasks of one member with `--at final`, then restart once | One message lists both tasks                                                            |
| 7   | Owner `/strike remove user:member`                                | One strike fewer; roles are not given back                                              |

The scheduler runs once when the bot starts, then hourly, so run `ops/miku/miku restart` after each move.

### Requests

| #   | Do                                                                                                    | Expect                                         |
| --- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 1   | Member `/extension`, owner presses Deny                                                               | The deadline is unchanged; the member is told  |
| 2   | Press Approve on the same request                                                                     | It is already decided                          |
| 3   | Member `/hiatus`, owner Denies                                                                        | No hiatus; tasks keep their deadlines          |
| 4   | Owner `/submit task:… user:member` for the member                                                     | Same as the member asking                      |
| 5   | Member `/submit`, wait two minutes, then move that task with `staging due … --at overdue` and restart | No strike; `/tasks` shows since when it waits  |
| 6   | Owner presses Deny on it                                                                              | The member is told a new deadline 2 days ahead |

### Assigning

| #   | Do                                               | Expect                                  |
| --- | ------------------------------------------------ | --------------------------------------- |
| 1   | `/assign` a `custom` task with `duration_days:3` | A three-day task                        |
| 2   | `/bulkassign` one task to you and the member     | One task each                           |
| 3   | `/assign` while the member is on hiatus          | The new task starts paused              |
| 4   | Manager or owner `/removetask`                   | The task is gone from `/tasks`          |
| 5   | `/checkfree`                                     | Lists only members with no pending task |

### Members

| #   | Do                                                  | Expect                                        |
| --- | --------------------------------------------------- | --------------------------------------------- |
| 1   | Owner `/deboard user:member` with an open task      | Deboarded; the reply names the task it closed |
| 2   | Owner `/onboard user:member` again                  | Back, with the same history                   |
| 3   | Member `/visibility setting:Private`, then `Public` | Each is confirmed                             |
| 4   | Owner `/strike add`, `/strike list`                 | The strike shows in the list                  |

### Migrations

Run the core on the release before the change first, so the database has data written the old way. Then deploy the change
with `--migrate` and check that `/tasks`, `/history` and `/profile` still show that data.

Also rehearse it on a copy of live data, from the production folder: see [Rehearsing](./migrations.md#rehearsing).

## Sign-off

```md
Pre-deploy checklist on <commit>, <date>
- [ ] Staging checks passed
- [ ] Core 1-14
- [ ] Sections: <names, or none>
- Anything unexpected: <none, or what>
```
