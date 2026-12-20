# 0014 — Only a versioned release goes live

**Status:** accepted

## Decision

Miku has one version, in `package.json`, that follows semantic versioning. A merge that changes it is a release. Every other
merge stops at staging. Each pull request describes its change in a file of its own in `changelog.d`, and the release
gathers those files into `CHANGELOG.md`. GitHub Actions tags the release and publishes its notes; Jenkins only asks whether
to put it live.

## Why

- Approving every merge made each one a deploy, and nobody could say what had changed since a given day.
- One file per pull request never conflicts with another, unlike a shared "unreleased" list.
- The entry is written by whoever made the change, while they know it, and CI notices when it is missing.
- The version step is written down by a person. Commit messages here explain why, and do not say how big a change is.
- The tag needs write access to the repository. Actions has it for one job; Jenkins keeps none
  ([0013](0013-jenkins-asks-the-server-decides.md)).

## Consequences

- Jenkins does not ask for anything else, and the server refuses to approve it. `--without-approval` is the way around, and is
  recorded with its reason.
- Staging can be several merges ahead of production. The release is tested as a whole before it is approved.
- An urgent fix also needs a release, and takes everything already merged with it.
- The version is for the app. The API's contract keeps its own version in its path, `/api/v1`.
- `GET /health/live`, the start-up log and error reports name the version that runs.
