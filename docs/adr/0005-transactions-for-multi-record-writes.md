# 0005 — Writes that change several records are transactions

**Status:** accepted

## Decision

A change that writes more than one document runs in a MongoDB transaction through one helper
(`Utils/DBUtils/transaction.ts`). That covers assigning and removing a task, marking a task late with its strike,
approving a submission, starting or ending a hiatus, and every change with its audit row. A change to one document
uses one conditional update instead, for example "mark late only if still pending".

## Why

A crash halfway can never leave a half-applied change, such as a strike without its audit row. Transactions are used
only where several documents change together and stay short: every read in them uses an index, and no Discord call
happens inside one.

## Consequences

- Discord side effects (messages, role changes) happen only after the commit, through the notifier.
- Transient transaction errors are retried by the driver's `withTransaction` loop.
- MongoDB must run as a replica set, in production and in tests (`MongoMemoryReplSet`). See
  [0007](0007-self-hosted-mongodb.md).
