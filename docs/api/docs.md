# Docs

## Get this API description

`GET /api/v1/openapi.json`

This OpenAPI document, built from the request schemas the API itself checks.

**Who may call it:** Anyone.

**Answers**

| Status | Meaning        | Content type             |
| ------ | -------------- | ------------------------ |
| 200    | Success        | application/json         |
| 429    | `RATE_LIMITED` | application/problem+json |
| 500    | `INTERNAL`     | application/problem+json |

## Read the API reference

`GET /api/v1/docs/`

The API reference site, built from this document.

**Who may call it:** Anyone.

**Answers**

| Status | Meaning          | Content type             |
| ------ | ---------------- | ------------------------ |
| 200    | Success          | text/html                |
| 429    | `RATE_LIMITED`   | application/problem+json |
| 500    | `INTERNAL`       | application/problem+json |
| 503    | `DOCS_NOT_BUILT` | application/problem+json |
