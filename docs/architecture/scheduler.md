# Scheduler

The bot runs the scheduler once at start and then every 60 minutes. Each run first closes the open
tasks of deboarded members and the requests nobody answered for 14 days, then does three scans, in order:

1. **Reminders.** Pending tasks with a deadline inside the reminder window get their first or final reminder (see
   [Reminders](../functional/reminders.md)). For each
   member found, all their tasks near a deadline are read and grouped, so tasks on different pages still share a message.
   A deadline that moves because the reminder was late is stored, with its audit row, only if nobody changed it in the
   meantime.
2. **Overdue.** Pending tasks past their deadline whose final reminder was sent become `LATE` and give their member one strike. The status change,
   the strike and the audit row are one transaction.
3. **Notices.** Late tasks whose announcement has not gone out yet are announced in the log channel, and a member who
   reached three strikes loses their crew roles. An announcement that was posted is marked, so only the role removal is
   tried again. The notice is cleared once both are done, or once the member is back below three strikes.

## Safety

- **One runner.** A run first claims the `scheduler` lease in MongoDB (10 minutes) and renews it between pages. A
  second bot copy finds the lease held, logs `scheduler.standby` and does nothing.
- **No overlap.** If a run is still going when the next is due, the next is skipped and `scheduler.overlap_skipped` is
  logged.
- **Requests on hold.** Both the reminder and the overdue scan leave out tasks with a request made in time. The
  requests of a page are read after the page, so one sent just before a deadline is seen.
- **Small reads.** Each scan reads only tasks near or past their deadline, 50 at a time, through indexes. Paused tasks
  have no deadline and are never read.
- **Retries by design.** A reminder flag is set only after Discord accepts the message, and a late notice is cleared
  only after it is posted, so a failure is retried on the next run instead of lost.
- **Stoppable.** On shutdown the bot waits up to 10 seconds for a run in progress. Anything it did not reach is still due and is picked up by the next run.

## Signals

- Each run logs `scheduler.run` with how many tasks it closed for deboarded members, how many unanswered requests it
  closed, how many reminders, moved deadlines, strikes and notices it sent or failed, how many role removals failed, and how long it took.
  Every line from one run carries the same `runId`.
- A failed run logs `scheduler.failed` and is reported to GlitchTip.
- The bot's readiness check fails when the scheduler has not finished a run in two hours
  ([Observability](../operations/observability.md)).

## Limits

At today's size a run takes milliseconds. At very large sizes it is bound by disk reads: on the production server's
5400 rpm disk the three scans took 20 seconds at 100,000 members and over two minutes at a million. See
[Capacity](../operations/capacity.md).
