# Reminders and deadlines

The bot's scheduler runs every hour. Each run sends reminders for tasks close to their deadline and marks tasks whose
deadline has passed as late. How it does this safely is on [Scheduler](../architecture/scheduler.md).

## Reminders

- Every task can get two reminders: a first one and a final one, posted in the reminder channel with a
  mention of the member.
- When each is sent depends on how long the task was given, from the [role table](./role-table.md#reminder-times):
  a week-long task is first reminded 2 days before its deadline, a three-week task 5 days before, a longer one a week
  before. The final reminder is a day before for all of them.
- If both are due in the same run, only the final one is sent.
- Tasks of one member with similar deadlines share one message, soonest first. Similar means within 12 hours of the
  soonest task in the message. A task joins the message even if its own reminder is not due for up to 12 hours, so a
  final reminder can come up to 36 hours before the deadline. Tasks further apart get their own message, and a message
  holds at most eight tasks.
- Each reminder is sent once. A message Discord refuses is tried again on the next run.
- A deboarded member gets no reminders, strikes or notices: their open tasks are closed
  (see [Tasks](./tasks.md#when-a-member-is-deboarded)).
- A paused task gets no reminders. When a hiatus ends, the reminders are set again from the new deadline.
- An extension sets both reminders again from the new deadline.
- A task waiting for an answer gets none
  (see [Requests](./requests.md#waiting-never-costs-time)).

## When a reminder is late

Nobody gets a strike without a warning. If Miku was offline, or Discord refused the message, and the final reminder goes
out more than 12 hours late or after the deadline:

- the task is due 24 hours after that reminder, and the message says so;
- the log channel lists every task whose deadline moved, and the audit trail records it as `task.postponed`.

This depends only on when Miku posted, so a member cannot cause it. A message that gives a new deadline 24 hours away or
less, such as a denial, counts as the final reminder. While the reminder channel cannot be written to, a task without its
final reminder does not go late; the logs show `scheduler.send_failed` or `scheduler.channel_missing`.

The 12 and 24 hours are limits in the server settings.

## Missed deadlines

- A pending task whose final reminder was sent and whose deadline has passed becomes `LATE`, and its member gets one
  strike for it. A task gives at most one strike however long it stays late. A task that was submitted, or whose
  extension was asked for, in time is skipped until the answer.
- The log channel announces the missed deadline. If the strike was the third, the member's crew roles are removed in
  the same step (see [Strikes](./strikes.md)).
- The announcement is posted once. If Discord refuses it, or the role removal, only the part that failed is tried again
  on the next run, so an outage delays them but never loses them.
- A late task can still be submitted. Approving it completes the task and takes a strike off, if the member has any.
