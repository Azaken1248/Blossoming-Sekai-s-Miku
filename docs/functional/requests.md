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

## Rules

- A request is decided once. Each card carries its own request, so a second press, or two people pressing at once, changes
  nothing more: the card shows who decided, and the member hears one answer.
- There is at most one pending request per task and kind. Asking again while one is pending posts no second
  card; the member is told it is already waiting, and an extension keeps its first reason. If the card was deleted from
  the channel, asking again posts it anew.
- Buttons stop working 14 days after the request was posted. Pressing one then removes them, and
  asking again starts a new request.
- When the task goes away, so does the request: `/removetask` and `/deboard` close the waiting cards at once.
- A card that closes without an answer, for example because the task is paused, leaves the member free to ask again.
- If the approval message cannot be posted, the request is withdrawn and the member is told, so nothing waits on a
  message nobody can see.
- The API shows a member's latest 50 requests, each `open`, `closed` (its task finished or was removed), `expired`, `approved` or
  `denied`. Requests are stored from December 2026; older ones were never stored.
