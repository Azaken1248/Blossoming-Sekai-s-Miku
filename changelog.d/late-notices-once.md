bump: patch

### Changed

- When Discord refuses to remove a member's crew roles at three strikes, the log channel is told once, and the reply to
  `/strike add` says so. After a missed deadline the removal is tried again every hour, unless the member is back below three
  strikes. Running `/strike add` again also tries again.

### Fixed

- A missed deadline was announced again every hour while a member's crew roles could not be removed.
- A member whose Discord record could not be read at that moment kept their crew roles without a word.
- The third strike was reported as "already at the maximum". That is now said only when no strike was added, and nothing is
  written to the log channel then. `/strike remove` for a member without strikes says that there was nothing to remove.
- The log channel said "Strike removed" for every approved submission, also when the member had no strikes.
- A deadline missed at three strikes was announced with "Strike added".
