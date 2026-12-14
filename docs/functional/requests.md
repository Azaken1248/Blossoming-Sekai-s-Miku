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

- A request is decided once. A second press finds it decided.
- There is at most one pending request per task and kind. Asking again while one is pending reuses it.
- Buttons stop working 14 days after the request was posted. Pressing one then removes them.
- If the approval message cannot be posted, the request is withdrawn and the member is told, so nothing waits on a
  message nobody can see.
- The API shows a member's latest 50 requests, each `open`, `closed` (its task finished), `expired`, `approved` or
  `denied`. Requests are stored from December 2026; older ones were never stored.
