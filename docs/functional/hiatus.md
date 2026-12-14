# Hiatus

A hiatus is a break. While a member is on hiatus none of their tasks can run out.

## Starting

- A member asks with `/hiatus` and a reason; managers and owners approve it (see [Requests](./requests.md)).
- An owner can start a member's hiatus directly with `/hiatus user:@user reason:…`.
- Starting a hiatus pauses every pending task: the task keeps no deadline (`deadline: null`) and records when it was
  paused (`pausedAt`). A paused task gets no reminders and no strikes.
- A task assigned to a member already on hiatus starts paused.

## While away

- A paused task can still be submitted, completed or removed. A task completed while paused counts as due when it was
  completed, so it is never late.
- A paused task cannot be extended; there is no deadline to move. The API answers `409 TASK_PAUSED`.
- `/tasks` and the profile show the task as paused, with no deadline.

## Ending

- The member ends it with `/endhiatus`, or an owner ends it for them.
- Each paused task gets its full length again from that moment, custom tasks included, and both reminders are set
  again from the new deadline.
- Tasks finished or removed while the member was away stay finished or removed.

Starting, denying and ending are written to the audit trail as `hiatus.started`, `hiatus.denied` and `hiatus.ended`.
