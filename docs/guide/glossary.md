# Glossary

| Term       | Meaning                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Member     | Anyone with a record in Miku. A member is onboarded by an owner and can later be deboarded                                                       |
| Onboarded  | A member who is active: not deboarded. Most self-service commands need it                                                                        |
| Deboarded  | A former member. Their record and finished work are kept; they can no longer use member commands or log in                                       |
| Crew       | Onboarded members, managers and owners. Some commands and the website login are for the crew only                                                |
| Owner      | Holder of the owner role (`OWNER_ROLE_ID`). Assigns tasks, onboards, deboards, grants hiatus and approves everything                             |
| Manager    | Holder of a manager role (`MANAGER_ROLE_IDS`). Manages strikes, removes tasks and approves extensions and hiatus requests                        |
| Admin      | A Discord id in `ADMIN_USER_IDS`. Passes every check; each time that is the only reason a check passed, an `admin.override` audit row is written |
| Role       | A work role from the role table (VA, SVA, mixer, artist and so on). It sets which task types a member can get and how long they last             |
| Crew role  | Every role except Bot Dev. Crew roles are removed from a member who reaches three strikes                                                        |
| Task       | One piece of work assigned to one member, with a type, a length and a deadline. Stored in `assignments`                                          |
| Task type  | A kind of work a role does, such as `skit` or `full_cover`, with a fixed length, or `custom` with a length given at assignment                   |
| Length     | `durationMs`: how long a task was given. Sets its reminder times and its restart after a hiatus                                                  |
| Extension  | Extra time on a task, approved by a manager or owner. At most two per task                                                                       |
| Submission | A member telling Miku a task is done. It completes the task once an owner approves it                                                            |
| Strike     | A mark for a missed deadline (or added by hand). Three strikes remove a member's crew roles                                                      |
| Hiatus     | A break. Every pending task is paused and gets its full length back when the hiatus ends                                                         |
| Paused     | A pending task with no deadline (`deadline: null`, `pausedAt` set) because its member is on hiatus                                               |
| Late       | A task whose deadline passed before it was completed. It can still be submitted                                                                  |
| Request    | A submission, extension or hiatus request waiting for a decision. Stored in `taskrequests` or `hiatusrequests`                                   |
| Audit row  | One stored record of a privileged change: who, what, when and through which door. Stored in `auditevents`                                        |
| Problem    | An API refusal or failure, as RFC 9457 problem details with a stable `code`                                                                      |
| Lease      | A short-lived lock in MongoDB (`leases`) that lets only one process run the scheduler or a migration                                             |
| Staging    | A permanent second copy of Miku with its own bot, server and made-up members, where a release is tried before it goes live                       |
| Rehearsal  | A restored copy of the live database (`sekai_rehearsal`) where migrations are tried before they touch live data                                  |
