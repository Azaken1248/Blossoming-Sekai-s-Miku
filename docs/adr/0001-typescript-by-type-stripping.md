# 0001 — TypeScript runs directly on Node through type stripping

**Status:** accepted

## Decision

`.ts` files run directly on Node 26 with its built-in type stripping. `tsc --noEmit` type-checks in CI and in the
pre-commit hook. There is no build step and no `dist/`.

## Why

The repository is exactly what runs: no stale build output and no source maps. Tests, coverage and production all run
the same files, and stack-trace line numbers match the source.

## Consequences

- Only erasable syntax (`erasableSyntaxOnly`). Constants are `as const` objects with a derived union type, never
  `enum`. Modules, never `namespace`. Fields are declared and assigned explicitly, never `constructor(private x)`. No
  decorators.
- Relative imports name the `.ts` extension (`allowImportingTsExtensions`).
- `engines` requires Node 26.
