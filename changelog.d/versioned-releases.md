bump: minor

### Added

- Version numbers, this changelog, and a tag and published notes on GitHub for every release.
- The running version in `GET /health/live`, the start-up log and error reports.

### Changed

- Only a release asks for approval in Jenkins. Every other merge stops after staging, and the
  server refuses to approve it.
