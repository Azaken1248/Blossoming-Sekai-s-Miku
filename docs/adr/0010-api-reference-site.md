# 0010 — The API reference is generated from the request schemas and built with VitePress

**Status:** accepted

## Decision

`API/v1/docs/catalogue.ts` lists every v1 route with its access, answer and problem codes, and points at the zod
schemas the route itself parses. `buildSpec` turns it into OpenAPI 3.0 with `z.toJSONSchema`; the API serves that at
`/api/v1/openapi.json`. `npm run docs:api` writes the spec and one Markdown page per route group into `docs/api`, and
`npm run docs:build` builds them, with the rest of the project documentation under `docs/`, into a static site the API serves at `/api/v1/docs/`.

## Why

A reference written by hand drifts from the code. Built from the schemas the API checks, the reference cannot show a
field or a limit the API does not enforce. A test walks the Express router and fails when the catalogue and the served
routes differ, so a new route cannot ship undocumented.

## Consequences

- This is the one build step in the repository, an exception to [0001](0001-typescript-by-type-stripping.md). Only
  the docs site is built; the API and the bot still run their source directly. The build output is not committed, so
  the server runs `npm run docs:build` on each deploy; until it has, `/api/v1/docs/` answers 503 `DOCS_NOT_BUILT`.
- CI checks the committed pages and spec match the code (`npm run docs:check`) and builds the site.
- Response bodies are described by their envelope (`{ data }`, a page, or a problem), not field by field.
- The site's Content Security Policy allows only its own files plus the hashes of the inline scripts and styles in the
  built pages, computed when the API first serves the site.
- VitePress is pinned to an exact version. It is a development dependency and never loaded by the running API.
