bump: patch

### Changed

- The strike limit, the extension limit, the reminder times and the 14 days a request stays open are now part of the
  checked server settings. Every value and message is the same as before.

### Security

- Updated ws, the library that keeps Miku's live connection to Discord open, to 8.23.4. It fixes four published
  vulnerabilities that could use up memory or stop the bot.
