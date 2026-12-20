# Architecture decision records

Each record states a decision, why it was made, and the rules the code follows because of it. Lint, tests or CI enforce
a rule wherever they can. A decision that changes gets a new record that supersedes the old one; old records are kept.

| Record                                               | Decision                                                     | Status   |
| ---------------------------------------------------- | ------------------------------------------------------------ | -------- |
| [0001](0001-typescript-by-type-stripping.md)         | TypeScript runs directly on Node through type stripping      | Accepted |
| [0002](0002-factory-injection.md)                    | Dependencies are injected through factory functions          | Accepted |
| [0003](0003-domain-errors.md)                        | Refusals are `DomainError`s with a closed set of codes       | Accepted |
| [0004](0004-plain-objects-from-the-data-layer.md)    | The data layer returns typed plain objects                   | Accepted |
| [0005](0005-transactions-for-multi-record-writes.md) | Writes that change several records are transactions          | Accepted |
| [0006](0006-injected-time.md)                        | Time and randomness are injected                             | Accepted |
| [0007](0007-self-hosted-mongodb.md)                  | MongoDB runs on the production server as a replica set       | Accepted |
| [0008](0008-numbered-migrations.md)                  | Every database change is a numbered migration                | Accepted |
| [0009](0009-database-enforces-record-shape.md)       | MongoDB enforces record shape; the app enforces the roles    | Accepted |
| [0010](0010-api-reference-site.md)                   | The API reference is generated from the request schemas      | Accepted |
| [0011](0011-containers-on-the-host-network.md)       | Production runs one image, on the host's network             | Accepted |
| [0012](0012-staging-runs-the-production-image.md)    | Staging runs the production image and cannot reach live data | Accepted |
| [0013](0013-jenkins-asks-the-server-decides.md)      | Jenkins asks for a release, the server decides               | Accepted |
| [0014](0014-versioned-releases.md)                   | Only a versioned release goes live                           | Accepted |
