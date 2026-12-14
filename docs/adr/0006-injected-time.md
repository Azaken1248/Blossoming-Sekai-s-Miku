# 0006 — Time and randomness are injected

**Status:** accepted

## Decision

Services and domain rules receive a `clock` (`{ now(): Date }`) and, where needed, a `random` function. Only the
composition root (`Services/index.ts`) uses the real ones.

## Why

No hidden global dependencies: tests set the time directly, with no global patching that could leak between tests.

## Consequences

- `Date.now()`, `new Date()` without an argument and `Math.random()` do not appear in `Services/` or `Utils/domain/`.
  Mutation testing over those folders catches a rule that quietly reads the real time.
- The characterisation harness freezes time globally, because it drives the whole bot from outside.
