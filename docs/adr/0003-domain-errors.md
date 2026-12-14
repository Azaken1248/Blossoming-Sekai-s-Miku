# 0003 — Refusals are `DomainError`s with a closed set of codes

**Status:** accepted

## Decision

When a rule refuses an action, services throw `DomainError` with a `code` from one union type in
`Utils/domain/errors.ts` (for example `TASK_NOT_FOUND`, `NO_EXTENSIONS_LEFT`, `TASK_PAUSED`) and typed details. Each
adapter turns codes into words: `Discord/views/refusals.ts` for members, `API/v1/problem.ts` for the API. Anything
else thrown is unexpected: it is logged, reported, and shown as a generic failure.

## Why

Outcomes are decided by a code, never by reading reply text, and the same refusal reads correctly on Discord and in
the API.

## Consequences

- The domain and service layers contain no wording members see. ESLint blocks non-ASCII text in the Discord command,
  component, notifier and router files, so wording stays in `Discord/views/`.
- The code-to-message maps are typed exhaustively, so a new code without a message fails `tsc`.
