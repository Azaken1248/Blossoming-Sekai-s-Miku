bump: minor

### Changed

- Deboarding a member closes their open tasks as `EXCUSED`. The reply and the log channel name up to five of them, and each
  is stored in the audit trail as `task.excused`.

### Fixed

- Deboarded members got reminders, strikes and late notices for tasks that were still open. The next hourly run closes the
  tasks of members who were deboarded before this version.
- `/checkfree` listed deboarded members as free.
- Approving an old extension request reported an extension on a task that was already completed.
