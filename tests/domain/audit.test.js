import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { actorFrom, AuditActorMissing, auditReason, strikeChange, taskTarget } from '../../Utils/domain/audit.ts';

describe('actorFrom', () => {
    test('a Discord user acts by slash command, or through a button or menu', () => {
        assert.deepEqual(actorFrom({ userId: '5', interactionId: 'i', requestId: 'r', runId: 'x' }), {
            actor: { kind: 'member', id: '5' },
            via: 'slash',
        });
        assert.deepEqual(actorFrom({ userId: '5', customId: 'hiatus_approve_1' }), {
            actor: { kind: 'member', id: '5' },
            via: 'component',
        });
    });

    test('a scheduler run comes before an API request, which comes last', () => {
        assert.deepEqual(actorFrom({ runId: 'x', requestId: 'r' }), {
            actor: { kind: 'system', name: 'scheduler' },
            via: 'scheduler',
        });
        assert.deepEqual(actorFrom({ requestId: 'r', keyId: 'k', keyName: 'site' }), {
            actor: { kind: 'api', id: 'k', name: 'site' },
            via: 'api',
        });
        assert.deepEqual(actorFrom({ cli: 'keys', requestId: 'r', keyId: 'k', keyName: 'site' }), {
            actor: { kind: 'system', name: 'cli' },
            via: 'cli',
        });
    });

    test('refuses a change with nobody to record as having made it', () => {
        for (const context of [
            {},
            { userId: '', runId: '', requestId: '', cli: '' },
            { interactionId: 'i' },
            { requestId: 'r' },
            { requestId: 'r', keyId: 'k' },
            { requestId: 'r', keyName: 'site' },
            { keyId: 'k', keyName: 'site' },
        ]) {
            assert.throws(
                () => actorFrom(context),
                (error) => {
                    assert.ok(error instanceof AuditActorMissing);
                    assert.equal(error.name, 'AuditActorMissing');
                    assert.equal(error.message, 'A privileged change was made with no actor in context');
                    return true;
                },
            );
        }
    });
});

describe('audit values', () => {
    test('a reason is cleaned, cut to 500 characters, and dropped when empty', () => {
        assert.equal(auditReason('late\u0007 again'), 'late again');
        assert.equal(auditReason('x'.repeat(600)), 'x'.repeat(500));
        for (const empty of ['', null, undefined, '\u0007']) assert.equal(auditReason(empty), undefined);
    });

    test('a strike change is recorded only when the count moved', () => {
        assert.deepEqual(strikeChange(1, 2), { strikes: { from: 1, to: 2 } });
        assert.deepEqual(strikeChange(1, 0), { strikes: { from: 1, to: 0 } });
        assert.equal(strikeChange(3, 3), null);
        assert.equal(strikeChange(1, null), null);
    });

    test('a task target names the owner, the task and its title, falling back to the type', () => {
        const task = { id: 't', discordUserId: '1', taskName: 'Intro', taskType: 'skit' };
        assert.deepEqual(taskTarget(task), { discordId: '1', taskId: 't', taskTitle: 'Intro' });
        assert.deepEqual(taskTarget({ ...task, taskName: '' }), { discordId: '1', taskId: 't', taskTitle: 'skit' });
    });
});
