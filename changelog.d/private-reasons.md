bump: minor

### Added

- `SECURITY.md`, with a private way to report a vulnerability.

### Changed

- Command errors, and answers that changed nothing, are visible only to the person who ran the command.
- A failed button or menu tells only the person who pressed it, and leaves the message as it was.

### Fixed

- The documentation said reminders are direct messages. They are posted in the reminder channel.

### Security

- The API returns the reasons in a member's requests and history only to that member, staff and keys with the `read`
  scope. Anyone else gets `null`, on public profiles too.
- Miku's messages can no longer mention a role, `@everyone` or `@here`.
