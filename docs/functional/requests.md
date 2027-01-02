# Requests and approvals

Three things members ask for need someone else's yes:

| Request    | Asked with   | Decided by       | Approval does                                                       |
| ---------- | ------------ | ---------------- | ------------------------------------------------------------------- |
| Submission | `/submit`    | Owners           | Completes the task and takes a strike off                           |
| Extension  | `/extension` | Managers, owners | Moves the deadline by the extension length and counts one extension |
| Hiatus     | `/hiatus`    | Managers, owners | Starts the hiatus and pauses every pending task                     |

## How a request travels

1. The member asks. Owners can ask for a member (`user:` option).
2. Miku stores the request and posts it in the approval channel with Approve and Deny buttons.
3. Someone allowed to decide presses one. Miku checks their permission from Discord's member data first; a refusal is
   a private reply and never changes the message.
4. The decision is stored with who made it and when, written to the audit trail, and the member and the channel the
   request was made in are told.

## Waiting never costs time

A request made before the deadline puts the task on hold: no reminders and no strike until it is answered. A request
made after the deadline does not, and `/extension` is refused then.

| Answer                | New deadline                                                             |
| --------------------- | ------------------------------------------------------------------------ |
| Submission approved   | None, the task is completed                                              |
| Extension approved    | The old deadline plus the extension, and at least 2 days from the answer |
| Denied                | The old deadline, or 2 days from the answer if that is later             |
| No answer for 14 days | The same as denied, counted from when the request is closed              |

The 2 days after a denial or a missing answer are a top-up, given **once per task**. After it, the member gets back only
the time that was left when they asked, counting at most 2 days. Asking again and again therefore gains nothing: with
one hour left, every later denial leaves one hour. Example: a task is due on Friday at 18:00 and submitted on Friday at
12:00. A denial on Monday at 10:00 makes it due on Wednesday at 10:00.

The message that gives the new deadline counts as the first reminder; the final one still follows. Every deadline moved
this way is in the audit trail. The 2 days and the 14 days are `timeAfterReviewMs` and `requestLifetimeMs` in the server
settings.

## Rules

- A request is decided once. Each card carries its own request, so a second press, or two people pressing at once, changes
  nothing more: the card shows who decided, and the member hears one answer.
- There is at most one pending request per task and kind. Asking again while one is pending posts no second
  card; the member is told it is already waiting, and an extension keeps its first reason. If the card was deleted from
  the channel, asking again posts it anew.
- Buttons stop working 14 days after the request was posted. The next hourly run closes the card, tells the member in the
  reminder channel and the staff in the log channel, and asking again starts a new request.
- When the task goes away, so does the request: `/removetask` and `/deboard` close the waiting cards at once.
- A card that closes without an answer, for example because the task is paused, leaves the member free to ask again.
- If the approval message cannot be posted, the request is withdrawn and the member is told, so nothing waits on a
  message nobody can see.
- The API shows a member's latest 50 requests, each `open`, `closed` (its task finished or was removed), `expired`, `approved` or
  `denied`. Requests are stored from December 2026; older ones were never stored.
