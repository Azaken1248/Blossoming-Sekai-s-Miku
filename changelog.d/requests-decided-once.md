bump: minor

### Changed

- Asking again with `/submit` or `/extension` while a request is waiting no longer posts a second approval card. The member is
  told that it is already waiting, and an extension keeps its first reason.
- Approval buttons carry the id of their request instead of the task. Cards posted by earlier versions keep working. After a
  rollback, cards posted by this version answer "Task not found"; the member can ask again.
- `/removetask` and `/deboard` close the waiting approval cards of the tasks they close.
- A card whose task no longer exists closes and loses its buttons.

### Fixed

- A second approval card could extend a task twice, or tell a member that work already approved was not approved.
- A second press replaced the name of the person who had decided.
