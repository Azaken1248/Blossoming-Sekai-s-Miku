# 0002 — Dependencies are injected through factory functions

**Status:** accepted

## Decision

Every service is made by a factory that receives its dependencies as one object, for example
`createActivityService({ records, clock })`, and returns a plain object of functions. `Services/index.ts` wires the
real implementations together once. Dependencies are typed by small interfaces the consumer owns (ports), not by the
concrete module.

## Why

Explicit dependencies make the layer rules visible in each signature. Tests pass plain fakes without module mocking. A
new feature is a new factory and one line of wiring, and an implementation can be swapped behind a port without
touching its callers.

## Consequences

- Services never import `discord.js`, `express`, `mongoose` or the schemas. ESLint's `no-restricted-imports` layer
  rules in `eslint.config.js` enforce this for every layer.
- Unit tests inject fakes. Module mocking is kept for the characterisation harness, which drives the whole bot.
- No dependency-injection framework or container.
