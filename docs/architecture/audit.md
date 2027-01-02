# Audit trail

Every privileged change is stored in `auditevents`, in the same transaction as the change itself, so a strike never
exists without its row or the other way round. Rows are kept forever and never edited.

| Field     | Holds                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `at`      | When                                                                                                                                  |
| `action`  | What happened (list below)                                                                                                            |
| `actor`   | `{ kind: 'member', id }`, `{ kind: 'api', id, name }` for an API key, or `{ kind: 'system', name }` for the scheduler or the key tool |
| `via`     | `slash`, `component` (a button or menu), `api`, `scheduler` or `cli`                                                                  |
| `target`  | `discordId`, plus `taskId` and `taskTitle` for a task, or `keyId` and `keyName` for a key                                             |
| `reason`  | The reason given, if any. The API shows it only to the member, staff and `read` keys                                                  |
| `change`  | What moved, for example `{ strikes: { from: 2, to: 3 } }` or the old and new deadline                                                 |
| `context` | `interactionId`, `command`, `customId`, `requestId` or `runId`, matching the log lines                                                |

## Actions

| Area       | Actions                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Strikes    | `strike.added`, `strike.removed`, `strike.forgiven`                                                                             |
| Membership | `member.onboarded`, `member.reactivated`, `member.deboarded`, `member.demoted`                                                  |
| Tasks      | `task.assigned`, `task.removed`, `task.completed`, `task.extended`, `task.postponed`, `task.excused`                            |
| Requests   | `submission.approved`, `submission.denied`, `submission.expired`, `extension.approved`, `extension.denied`, `extension.expired` |
| Hiatus     | `hiatus.started`, `hiatus.denied`, `hiatus.ended`                                                                               |
| Access     | `admin.override`, `apikey.created`, `apikey.revoked`                                                                            |

## Rules

- A change with no actor is refused rather than stored unattributed.
- A strike that could not move (already at 0 or 3) writes no row.
- `admin.override` is written when a check passes only because the person is in `ADMIN_USER_IDS`.
- Logins and logouts are logged, not stored here.
- The API's member history shows these rows without who made each change.

To read everything done to one member:

```js
db.auditevents.find({ 'target.discordId': '<id>' }).sort({ at: -1 });
```
