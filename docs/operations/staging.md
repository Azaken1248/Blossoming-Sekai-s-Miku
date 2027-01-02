# Staging

A second copy of Miku that runs all the time, for trying a release before it goes live. It runs the same image as
production, on the same host, in a private Discord server with its own bot. It shares nothing with production that could
change live data.

| Part         | Production                                | Staging                                                                |
| ------------ | ----------------------------------------- | ---------------------------------------------------------------------- |
| Folder       | Its own checkout                          | Its own checkout                                                       |
| `MIKU_STACK` | `miku`                                    | `miku-staging`                                                         |
| Discord      | The live server and bot                   | A private server and its own bot                                       |
| Database     | `sekai`                                   | `sekai_staging`, with two logins that can open nothing else            |
| Redis        | Its own                                   | Its own: Redis also holds cached totals, which must not mix            |
| Ports        | `PORT`, `BOT_HEALTH_PORT`                 | Different values for both                                              |
| Backups      | `BACKUP_DIR`, `BACKUP_COPY_DIR`, a mirror | Folders of its own, and no `MIRROR_URI`: it would overwrite the mirror |
| Members      | Real                                      | Made up                                                                |

## Set up once

1. Create the test server and bot: see [Test server and bot](#test-server-and-bot).
2. Clone the repository into a second folder. Copy `.env.test.example` to `.env` and fill it in, with the IDs of the
   test server, a port of its own for `PORT`, `BOT_HEALTH_PORT` and Redis, and no `SENTRY_DSN` or `MIRROR_URI`.
3. Create its database and logins. Run this in the **production** checkout, which holds the database's settings:

   ```bash
   ops/mongo/staging.sh <staging folder>/.env
   ```

   It adds the users `miku-staging` and `miku-staging-migrate`, and writes their addresses to that `.env`. It prints no
   password, and running it again changes nothing.

4. Create `ops/miku/.env` in the staging folder (see [Deployment](./deployment.md#set-up-once)) with
   `MIKU_STACK=miku-staging`.
5. Deploy it and fill it with samples:

   ```bash
   ops/miku/miku deploy --migrate && ops/miku/miku staging reset
   ```

### Test server and bot

You need two Discord accounts: yours (the owner) and a second one (the member).

1. Create a private server with the roles `Owner`, `Manager`, and one per work role: `VA`, `SVA`, `Translyricist`,
   `Lyricist`, `Composer`, `Editor`, `Mixer`, `Bot Dev`. Add three text channels: `log`, `reminders`, `approvals`. Give
   yourself `Owner`, and the second account only `VA`: a task can only go to someone who holds its role.
2. In the Discord Developer Portal create a new application, separate from the live one. Under Bot, turn on the Server
   Members intent and copy the token. Invite it with the `bot` and `applications.commands` scopes and the View Channels,
   Send Messages, Embed Links, Attach Files, Read Message History and Manage Roles permissions.
3. In Server Settings, Roles, drag the bot's role above every work role, or it cannot remove them at three strikes. If
   the three channels are private, add the bot's role to them.

Never use the live token: two bots on one token both answer every command.

## Trying a release

The [release pipeline](./release-pipeline.md) does this after every merge. By hand, in the staging folder, once the Image workflow has passed on `main`:

```bash
git pull && ops/miku/miku deploy --migrate && ops/miku/miku smoke
```

`smoke` prints one line per check and exits 1 if any fails:

- **Containers:** both run this release, are healthy and have not restarted.
- **Discord:** every command is registered, the bot can post in its three channels, the configured roles exist, and it can
  remove work roles.
- **API:** the docs and the spec are served, a write without a key is refused, a task is created and completed, and a
  card is drawn.
- **Rules:** assigning, extending, submitting, approving, hiatus, strikes and deboarding, against the real database.
- **Logs:** no error since the containers started.

It uses two made-up members and a temporary API key, and removes them when it is done.

Discord offers no way for a program to run another bot's commands or press its buttons, so a change to the bot also
needs the [pre-deploy checklist](./pre-deploy-checklist.md). Then approve and deploy the same commit in production. Both stacks use
the image already on the host.

## Commands

| Command                                               | Does                                                                                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `ops/miku/miku smoke`                                 | Every check above                                                                                                      |
| `ops/miku/miku staging reset`                         | Empties the database, keeping API keys and migrations, and adds sample members                                         |
| `ops/miku/miku staging due --member <ID>`             | Lists a member's pending tasks                                                                                         |
| `ops/miku/miku staging due --task <ID> --at <moment>` | Moves a deadline to the `first` or `final` reminder, to `overdue` after its final reminder, or to `missed` without one |

They refuse any database that is not `sekai_staging` on this machine.

The samples cover every state: pending, paused, late and completed tasks, strikes, a hiatus, and a member who left. Their
Discord IDs belong to nobody. The bot treats them as real, so a sample task left for weeks is reminded about and then
marked late; `staging reset` starts over.
