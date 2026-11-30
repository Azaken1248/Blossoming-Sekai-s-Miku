import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { withContext } from '../../Runtime/context.ts';
import { AuditActorMissing } from '../../Utils/domain/audit.ts';
import { NOW, User, member, members, storedMember, useRepositories } from './repositorySupport.js';

useRepositories();

const trail = async () => {
    const { default: AuditEvent } = await import('../../DB/Schemas/auditEvent.ts');
    const { createAuditTrail } = await import('../../Utils/DBUtils/auditTrail.ts');
    const { createTransactionRunner } = await import('../../Utils/DBUtils/transaction.ts');
    const { currentContext } = await import('../../Runtime/context.ts');
    return {
        AuditEvent,
        audit: createAuditTrail({
            events: AuditEvent,
            transaction: createTransactionRunner(mongoose.connection),
            clock: { now: () => NOW },
            context: currentContext,
        }),
    };
};

const rows = async (AuditEvent) => AuditEvent.find({}, { _id: 0 }).sort({ _id: 1 }).lean();

const asMember = (run) =>
    withContext({ interactionId: 'i1', userId: '9', command: 'strike', requestId: undefined }, run);

describe('the audit trail', () => {
    test('saves the change and its rows together, with who, how, when and the linked log ids', async () => {
        const { AuditEvent, audit } = await trail();
        await member('11', { strikes: 1 });
        const result = await asMember(() =>
            audit.within(async (note) => {
                const strikes = await members.addStrike('11');
                note({
                    action: 'strike.added',
                    target: { discordId: '11' },
                    reason: ' late\u0007',
                    change: { strikes: { from: 1, to: strikes } },
                });
                note({ action: 'member.demoted', target: { discordId: '11' } });
                return strikes;
            }),
        );
        assert.equal(result, 2);
        assert.equal((await storedMember('11')).strikes, 2);
        assert.deepEqual(await rows(AuditEvent), [
            {
                at: NOW,
                action: 'strike.added',
                actor: { kind: 'member', id: '9' },
                via: 'slash',
                target: { discordId: '11' },
                reason: ' late',
                change: { strikes: { from: 1, to: 2 } },
                context: { interactionId: 'i1', command: 'strike' },
            },
            {
                at: NOW,
                action: 'member.demoted',
                actor: { kind: 'member', id: '9' },
                via: 'slash',
                target: { discordId: '11' },
                context: { interactionId: 'i1', command: 'strike' },
            },
        ]);
    });

    test('rolls the change back with its rows when the work fails after changing data', async () => {
        const { AuditEvent, audit } = await trail();
        await member('11', { strikes: 1 });
        await assert.rejects(
            asMember(() =>
                audit.within(async (note) => {
                    await members.addStrike('11');
                    note({ action: 'strike.added', target: { discordId: '11' } });
                    throw new Error('refused');
                }),
            ),
            /refused/,
        );
        assert.equal((await storedMember('11')).strikes, 1);
        assert.deepEqual(await rows(AuditEvent), []);
    });

    test('refuses the change when nobody can be named as making it, and keeps nothing', async () => {
        const { AuditEvent, audit } = await trail();
        await member('11', { strikes: 1 });
        await assert.rejects(
            audit.within(async (note) => {
                await members.addStrike('11');
                note({ action: 'strike.added', target: { discordId: '11' } });
            }),
            AuditActorMissing,
        );
        assert.equal((await storedMember('11')).strikes, 1);
        assert.deepEqual(await rows(AuditEvent), []);
    });

    test('writes nothing when the work notes nothing, and records the scheduler and the API', async () => {
        const { AuditEvent, audit } = await trail();
        assert.equal(await audit.within(async () => 'quiet'), 'quiet');
        assert.equal(await AuditEvent.countDocuments(), 0);
        await withContext({ runId: 'r1' }, () =>
            audit.within(async (note) => note({ action: 'strike.added', target: { discordId: '1' } })),
        );
        await withContext({ requestId: 'q1', keyId: 'k1', keyName: 'website' }, () =>
            audit.within(async (note) => note({ action: 'task.completed', target: { discordId: '1', taskId: 't' } })),
        );
        await withContext({ cli: 'keys' }, () =>
            audit.within(async (note) => note({ action: 'apikey.created', target: { keyId: 'k2', keyName: 'cron' } })),
        );
        const [scheduler, api, cli] = await rows(AuditEvent);
        assert.deepEqual(
            [cli.actor, cli.via, cli.target, cli.context],
            [{ kind: 'system', name: 'cli' }, 'cli', { keyId: 'k2', keyName: 'cron' }, {}],
        );
        assert.deepEqual(
            [scheduler.actor, scheduler.via, scheduler.context, api.actor, api.via, api.context, api.target],
            [
                { kind: 'system', name: 'scheduler' },
                'scheduler',
                { runId: 'r1' },
                { kind: 'api', id: 'k1', name: 'website' },
                'api',
                { requestId: 'q1' },
                { discordId: '1', taskId: 't' },
            ],
        );
    });

    test('an inner transaction joins the outer one, so both commit or neither does', async () => {
        const { createTransactionRunner } = await import('../../Utils/DBUtils/transaction.ts');
        const transaction = createTransactionRunner(mongoose.connection);
        await member('11', { strikes: 0 });
        await assert.rejects(
            transaction(async (outer) =>
                transaction(async (inner) => {
                    assert.equal(inner, outer);
                    await User.updateOne({ discordId: '11' }, { strikes: 2 });
                    throw new Error('stop');
                }),
            ),
            /stop/,
        );
        assert.equal((await storedMember('11')).strikes, 0);
    });

    test('refuses fields it does not know, so a row is never stored half-understood', async () => {
        const { AuditEvent } = await trail();
        await assert.rejects(
            AuditEvent.create({
                at: NOW,
                action: 'strike.added',
                actor: { kind: 'api' },
                via: 'api',
                target: { discordId: '1' },
                context: {},
                extra: 1,
            }),
            /extra/,
        );
    });
});
