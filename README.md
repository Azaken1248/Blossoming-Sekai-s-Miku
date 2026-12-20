# Blossoming Sekai's Miku

A Discord bot and web API for the Blossoming Sekai creative crew: it assigns work by role, tracks deadlines, takes
submissions and extension requests to staff for approval, gives strikes for missed deadlines, and pauses everything for
members on hiatus.

**Documentation: [sekaiapi.azaken.com/api/v1/docs/](https://sekaiapi.azaken.com/api/v1/docs/)** (source in [`docs/`](docs/))

| Read                                                                               | For                                                                     |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [Introduction](https://sekaiapi.azaken.com/api/v1/docs/guide/introduction.html)    | What Miku is, its parts, and its words                                  |
| [Functional spec](https://sekaiapi.azaken.com/api/v1/docs/functional/tasks.html)   | Roles, commands, tasks, reminders, strikes, requests, hiatus            |
| [Architecture](https://sekaiapi.azaken.com/api/v1/docs/architecture/overview.html) | Processes, layers, data model, scheduler, audit trail, decision records |
| [Changelog](CHANGELOG.md)                                                          | What changed in each version                                            |
| [Operations](https://sekaiapi.azaken.com/api/v1/docs/operations/deployment.html)   | Deploying, configuring, migrations, backups, observability, runbooks    |
| [Security](https://sekaiapi.azaken.com/api/v1/docs/security/overview.html)         | Threats and controls, API keys, logins, gated reads                     |
| [API reference](https://sekaiapi.azaken.com/api/v1/docs/api/)                      | Every `/api/v1` route, generated from the request schemas               |
| [Contributing](CONTRIBUTING.md)                                                    | Layer rules, adding a command or route, the checks                      |

## Quick start

Needs Node.js 26 (see `.nvmrc`), MongoDB 8 as a replica set (`ops/mongo/setup.sh` starts one) and a Discord bot token.

```bash
npm ci
cp .env.example .env        # fill it in
npm run check:config
npm run migrate -- up
npm run docs:build
npm run start:bot
npm run start:api
```

Full steps are in [Setup](https://sekaiapi.azaken.com/api/v1/docs/development/setup.html); production is in [Deployment](https://sekaiapi.azaken.com/api/v1/docs/operations/deployment.html).

## Tech stack

Node.js 26 running TypeScript 6 directly, discord.js 14, MongoDB 8 with Mongoose 9, Express 5, zod, pino, Redis,
sharp, GlitchTip, PM2, and VitePress for this documentation.

## Checks

```bash
npm run typecheck && npm run lint && npm run format:check && npm run docs:check && npm run coverage
```

CI runs these on every pull request, plus the docs site build, dependency audits, gitleaks, CodeQL, nightly mutation
testing and a weekly load test at 10,000 members. See [Testing and checks](https://sekaiapi.azaken.com/api/v1/docs/development/testing.html).

## Credits

### Development

- **Primary Developer**: Azaken/Aza
- **Bot Character**: Hatsune Miku (Project SEKAI)
- **Framework**: Discord.js v14
- **Server Owner**: Charlie
- **Bot Icon**: Mafuyu AsahEli (Discord: follow_the_prescript)
- **Previous Bot Icon**: Sunny

### Acknowledgments

- Discord.js community for excellent documentation
- Project SEKAI for character inspiration
- MongoDB team for reliable database solutions

### License

This project is licensed under the [MIT](LICENSE) License.

---

**Note**: This bot is designed for the Blossoming SEKAI creative community. All configuration should be adjusted to match your specific server structure and workflow requirements.
