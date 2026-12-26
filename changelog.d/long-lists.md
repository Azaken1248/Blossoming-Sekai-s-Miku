bump: patch

### Added

- `/history`, `/strike list` and `/checkfree` have First and Last buttons next to Previous and Next.

### Changed

- `/extension` finds a task by its type in upper or lower case, as `/submit` already did.

### Fixed

- `/history` stopped at the newest 50 tasks and showed 50 as the total. It now counts, searches and pages through all of them.
- `/submit` failed for a member with more than 25 open tasks. The tasks are now spread over several menus.
- `/extension` without a task name failed when the list of open tasks was too long for one message.
