# 0013 — Jenkins asks for a release, the server decides

**Status:** accepted

## Decision

Jenkins runs the release pipeline, but holds no rights to Docker, the registry or Miku's files. It can run one root-owned
command without arguments, which accepts three requests and checks each itself: the commit must be on `main`, must be the
newest to have passed on staging, and must not be older than what is live. The approval is recorded on the server, and
`ops/miku/miku deploy` checks it, not only the pipeline.

## Why

- Whoever can run Docker is root on the host. A CI server runs code from many projects, so it should not be able to.
- With the check in `deploy`, a release by hand cannot skip staging by accident either.
- `sudo-rs`, the default on newer Ubuntu, does not match arguments by pattern. Reading the request from the input, with
  arguments refused, works the same on every sudo.
- GitHub cannot hold a Jenkins token safely enough, and a self-hosted Actions runner on a public repository can be made to
  run a stranger's code. A push webhook carries no rights: Jenkins only learns that there is something to look at.

## Consequences

- The push arrives before the image exists, so the pipeline waits for it.
- A change to the command is installed by hand, by somebody with root.
- Jenkins being down stops the pipeline, not releases: the same steps work by hand.
