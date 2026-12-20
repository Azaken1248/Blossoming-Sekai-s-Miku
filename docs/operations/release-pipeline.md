# Release pipeline

Every merge to `main` goes to [staging](./staging.md) by itself. Only a release goes further: it goes live when somebody
approves it in Jenkins. A release is a commit on `main` that changes the version in `package.json`.

## Make a release

1. On a new branch from the newest `main`, run `npm run release`. It picks the next version from the files in `changelog.d`,
   writes them into `CHANGELOG.md` under that version, and deletes them.
2. Read `CHANGELOG.md` as somebody who was not there. Correct it, and add a short summary under the version if it helps.
3. Commit it as `release <version>`, open the pull request and merge it.
4. Merge nothing else until it is live. A release can no longer be approved once something newer has passed on staging.
5. Actions gives the image the version as a second name, tags the commit `v<version>` and publishes the notes on GitHub.
6. Approve it in Jenkins.

A fix that cannot wait is released the same way, with whatever else is on `main`.

## What happens to a merge

1. GitHub tells Jenkins about the push, and Actions builds and tests the image.
2. **Staging.** Jenkins waits up to 30 minutes for that commit's image, deploys it to staging, tries its migrations on a
   copy of live data, and runs `smoke`. A failure ends the release here.
3. **Approve**, for a release only. Any other merge ends here, and goes live with the next release. The build page lists what
   changes since the last one. A change that can affect the bot also asks for the
   [pre-deploy checklist](./pre-deploy-checklist.md): without its box ticked, Jenkins asks again. The wait has no effect on
   anything else and ends after 14 days.
4. **Live.** The commit is recorded as approved and deployed. After 30 seconds its containers and logs are checked.

The server checks this too: it refuses to approve a commit that is not a release, or one that something newer has followed
on staging.

## What Jenkins may do

Jenkins can run one command, `ops/jenkins/miku-release`, as the user that owns the checkouts. It takes no arguments. It
reads one request, and accepts only these three, for a commit that is on `main`:

| Request                   | Does                                                           |
| ------------------------- | -------------------------------------------------------------- |
| `stage <commit>`          | Step 2                                                         |
| `changes <commit>`        | Lists what the commit changes on live, and the checks it needs |
| `release <commit> <name>` | Step 4, only for a release that was the last to pass staging   |

It needs no Docker access, no registry login and none of Miku's secrets. The worst a stolen Jenkins login can do to Miku is release a
version that is already merged and tested.

## Set up once

Live and staging must both run from a checkout that has `main` checked out, with no local changes.

1. Install the command, owned by root, so that no release can change it:

   ```bash
   sudo install -o root -g root -m 755 ops/jenkins/miku-release /usr/local/sbin/miku-release
   sudo install -o root -g root -m 644 ops/jenkins/release.conf.example /etc/miku-release.conf
   ```

   Put the two folders in `/etc/miku-release.conf`. A change to `ops/jenkins/miku-release` needs the first line again.

2. Allow it, with `sudo visudo -f /etc/sudoers.d/miku-release`. The `""` refuses arguments:

   ```
   <agent user> ALL=(<owner>) NOPASSWD: /usr/local/sbin/miku-release ""
   ```

3. In Jenkins, add an agent with the label `miku-release` that runs as `<agent user>`, a user of its own with no other
   rights, and set the variable `MIKU_OWNER` on it to `<owner>`. Builds of other projects must not run there.
4. Turn approvals on: set `MIKU_STAGING` in the **live** `ops/miku/.env` to the staging folder. From then on
   `ops/miku/miku deploy` there refuses a commit that was not approved. A release cannot be approved without it.
5. Create a Pipeline job: definition from SCM, this repository, branch `*/main`, script `Jenkinsfile`. Keep apostrophes out of
   its name and its folder's: they break every shell step.
6. Add a webhook on GitHub for pushes, to `https://<jenkins>/github-webhook/` with the slash, and the same secret in Jenkins
   under System, GitHub, Shared secrets. That secret counts for every job, so the webhooks of other projects need it too.
7. Build the job once by hand. Only then does it listen for pushes, and look for missed ones every 30 minutes.

## Without Jenkins

```bash
ops/miku/miku approve && ops/miku/miku deploy
```

in the live folder releases the checked-out commit, if it is a release and was the last to pass `smoke` on staging. When staging itself is
the problem:

```bash
ops/miku/miku deploy --without-approval "<reason>"
```

Both are written to `ops/miku/.approvals` with the time and the name. `rollback` never needs an approval.

## When a release fails

| Stage   | Live        | Do                                                                                                                                                         |
| ------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Staging | Not touched | Read the build's log. Fix it with a new merge, or use Replay or Build Now if it was a passing problem                                                      |
| Live    | See the log | A release that does not start puts the one before back by itself. One that starts but logs errors stays: decide between a fix and `ops/miku/miku rollback` |

Stopping a build in Jenkins does not stop a deploy that has begun. It finishes on the server.
