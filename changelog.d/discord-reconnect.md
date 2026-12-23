bump: patch

### Fixed

- A command or message was lost when a connection to Discord did not open. The bot now tries again every 0.6 seconds, up to
  five times.
