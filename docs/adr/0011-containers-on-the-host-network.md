# 0011 — Production runs one image, on the host's network

**Status:** accepted

## Decision

The bot, the API and every command run from one Docker image, built by CI from `main` and named after its commit.
`ops/miku/compose.yml` runs them on the host's network, as the host's own user, with a read-only filesystem.
`ops/miku/miku` deploys and rolls back. It replaced PM2 running a checkout.

## Why

- What runs is what CI tested: code, Node, system packages and the docs site in one unit, and a rollback is the previous
  image.
- MongoDB's replica set, Redis and the error tracker listen on `127.0.0.1` only. The host's network reaches them without
  opening any of them up.
- An image's code cannot change under a running process, so replacing API workers in place no longer deploys anything.
  Instead the new API starts beside the old one. Both listen on one port (`SHARE_PORT`), and the old one stops once the
  new one is ready.

## Consequences

- Two APIs on one port both answer a health check, so a container also needs its own ready file (`READY_FILE`) before it
  counts as healthy.
- Every container shares the host's name and has small process ids, so lock owners carry a random part.
- The bot is never run twice. Its health port, which is not shared, stops a second copy before it logs in.
- `.env` is mounted read-only and is never in the image or in `docker inspect`.
