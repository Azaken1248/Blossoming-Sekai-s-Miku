# Tasks

A task is one piece of work for one member: a role, a task type, a name, an optional description, a length and a
deadline.

![Task lifecycle: pending, paused, late, completed](../diagrams/task-lifecycle.svg)

## Assigning

- Owners assign with `/assign` (one member) or `/bulkassign` (up to 25), and trusted programs with
  `POST /api/v1/assignments`.
- The role must be one the [role table](./role-table.md) has, switched on for the server, and the task type one that
  role lists, or `custom`.
- A listed type gets the role table's length. A custom task needs a length in days (`duration_days`) and may have its
  own extension length (`extension_days`); without one it uses the role's.
- The length is stored on the task (`durationMs`). It sets the reminder times and is the time a task gets back when a
  hiatus ends.
- The member must be onboarded. Someone never onboarded, or deboarded, is refused until an owner runs `/onboard`;
  `/bulkassign` skips only them and says why. A member on hiatus can: the task starts [paused](./hiatus.md).
- Assigning is safe to repeat. The same `/assign`, the same bulk pick, or the same API request with the same
  `Idempotency-Key` makes one task, not two.
- The log channel gets a note. `/bulkassign` also sends each member a direct message.

## Statuses

| Status      | Meaning                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------ |
| `PENDING`   | Assigned and not yet done. Has a deadline, or is paused while its member is on hiatus      |
| `LATE`      | Its deadline passed before it was completed. Still open: it can be submitted and completed |
| `COMPLETED` | Done. Has `completedAt`. A completed task can never be removed                             |
| `EXCUSED`   | Closed unfinished because its member was deboarded. Never reminded or struck               |

## Finishing

- The member runs `/submit`. With one open task it is picked for them; with several they name it or pick
  from a menu. A menu holds 25 tasks; up to five menus are shown, and any task beyond that is submitted by name.
- The submission goes to the approval channel. An owner approves or denies it (see
  [Requests and approvals](./requests.md)).
- Approval marks the task `COMPLETED` and takes one strike off the member, if they have any. The log channel and the
  member are told.
- Programs can complete a task directly with `POST /api/v1/assignments/{taskId}/complete`; that path forgives no
  strike.

## Extending

- The member runs `/extension` with a reason. Managers and owners approve or deny it.
- Approval moves the deadline by the role's extension length and counts one extension. Some task types have their own
  length in the [role table](./role-table.md), and a custom task can too.
- At most two extensions per task. A paused task cannot be extended: it has no deadline to move. Neither can
  one whose deadline has passed, unless the request was made before it.
- Programs can extend directly with `POST /api/v1/assignments/{taskId}/extend`.

## Removing

- Managers and owners remove a task that is not completed with `/removetask`. A completed task is permanent.
- Removing is written to the audit trail as `task.removed`.

## When a member is deboarded

- Their open tasks, late ones included, become `EXCUSED` in the same step. The reply and the log channel name up to five
  of them, so staff know what to hand over.
- Each hourly run does the same for any deboarded member who still has an open task, such as one deboarded before this
  rule existed.
- `/onboard` brings the member back but not these tasks; assign them again if they are still wanted.
- Each closed task is written to the audit trail as `task.excused`.

## Rules the database enforces

Whatever writes a task, MongoDB refuses it unless it has the right shape: a known status, a length above zero, 0 to 2
extensions, and either a deadline or a pause, never both. See
[Data model](../architecture/data-model.md#write-rules).
