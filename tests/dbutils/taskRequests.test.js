import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, MISSING, NOW, at, useRepositories } from './repositorySupport.js';
import { limits } from '../support/limits.js';

useRepositories();

const store = async () => {
    const { default: TaskRequest } = await import('../../DB/Schemas/taskRequest.ts');
    const { createTaskRequestRepository } = await import('../../Utils/DBUtils/taskRequests.ts');
    let now = NOW;
    return {
        TaskRequest,
        later: (offset) => {
            now = at(offset);
        },
        requests: createTaskRequestRepository({ requests: TaskRequest, clock: { now: () => now }, limits }),
    };
};

const asked = (fields = {}) => ({
    kind: 'submission',
    taskId: MISSING,
    discordId: '11',
    requestedBy: '11',
    reason: null,
    channelId: '7',
    ...fields,
});

describe('task requests', () => {
    test('stores a pending request with who asked and when, in the taskrequests collection', async () => {
        const { requests, TaskRequest } = await store();
        const { request, created } = await requests.open(asked({ requestedBy: '99', reason: 'why' }));
        assert.equal(created, true);
        assert.match(request.id, /^[0-9a-f]{24}$/);
        assert.deepEqual(
            { ...request, id: undefined },
            {
                id: undefined,
                kind: 'submission',
                taskId: MISSING,
                discordId: '11',
                requestedBy: '99',
                reason: 'why',
                channelId: '7',
                requestedAt: NOW,
                status: 'pending',
                decidedBy: null,
                decidedAt: null,
                messageId: null,
            },
        );
        assert.equal(TaskRequest.collection.collectionName, 'taskrequests');
    });

    test('keeps one pending request per task and kind, handing back the one already open', async () => {
        const { requests, later } = await store();
        const first = await requests.open(asked());
        later(1000);
        const again = await requests.open(asked({ requestedBy: '12' }));
        assert.deepEqual(again, { request: first.request, created: false });
        const extension = await requests.open(asked({ kind: 'extension' }));
        assert.equal(extension.created, true);
        await requests.decide(first.request.id, 'deny', '5');
        const fresh = await requests.open(asked());
        assert.equal(fresh.created, true);
        assert.notEqual(fresh.request.id, first.request.id);
    });

    test('lets any other storage failure through', async (t) => {
        const { requests, TaskRequest } = await store();
        t.mock.method(TaskRequest, 'create', async () => {
            throw new Error('down');
        });
        await assert.rejects(requests.open(asked()), /down/);
    });

    test('withdraws only a pending request', async () => {
        const { requests, TaskRequest } = await store();
        const open = await requests.open(asked());
        await requests.withdraw(open.request.id);
        assert.equal(await TaskRequest.countDocuments(), 0);
        const again = await requests.open(asked());
        const decided = await requests.decide(again.request.id, 'approve', '5');
        await requests.withdraw(decided.id);
        assert.equal(await TaskRequest.countDocuments(), 1);
    });

    test('decides the pending request once, recording who and when', async () => {
        const { requests, later } = await store();
        const { request } = await requests.open(asked({ kind: 'extension' }));
        const { request: other } = await requests.open(asked());
        later(5000);
        const decided = await requests.decide(request.id, 'approve', '5');
        assert.deepEqual([decided.status, decided.decidedBy, decided.decidedAt], ['approved', '5', at(5000)]);
        assert.equal(await requests.decide(request.id, 'deny', '6'), null);
        assert.equal((await requests.decide(other.id, 'deny', '6')).status, 'denied');
    });

    test('finds a request by its id and kind', async () => {
        const { requests } = await store();
        const { request } = await requests.open(asked());
        assert.deepEqual(await requests.find('submission', request.id), request);
        for (const [kind, id] of [
            ['extension', request.id],
            ['submission', MISSING],
            ['submission', 'nope'],
        ]) {
            assert.equal(await requests.find(kind, id), null);
        }
    });

    test('finds the newest request of a task, decided or not', async () => {
        const { requests, later } = await store();
        const task = { id: MISSING, discordUserId: '11' };
        assert.equal(await requests.latestFor('submission', task), null);
        const first = await requests.open(asked());
        await requests.decide(first.request.id, 'deny', '5');
        assert.equal((await requests.latestFor('submission', task)).status, 'denied');
        later(1000);
        const second = await requests.open(asked());
        await requests.open(asked({ kind: 'extension' }));
        assert.equal((await requests.latestFor('submission', task)).id, second.request.id);
    });

    test('replaces a request whose buttons have expired', async () => {
        const { requests, later, TaskRequest } = await store();
        const old = await requests.open(asked());
        const extension = await requests.open(asked({ kind: 'extension' }));
        later(14 * DAY);
        assert.equal((await requests.open(asked())).created, false);
        later(14 * DAY + 1);
        assert.equal((await requests.open(asked())).created, true);
        const statusOf = async ({ request }) => (await TaskRequest.findById(request.id).lean()).status;
        assert.deepEqual([await statusOf(old), await statusOf(extension)], ['expired', 'pending']);
    });

    test('remembers the message of a card', async () => {
        const { requests } = await store();
        const { request } = await requests.open(asked());
        await requests.rememberCard(request.id, '77');
        assert.equal((await requests.find('submission', request.id)).messageId, '77');
    });

    test('closes only what is waiting, one by one or for tasks', async () => {
        const { requests } = await store();
        const decided = await requests.open(asked({ taskId: 'a' }));
        await requests.decide(decided.request.id, 'approve', '5');
        await requests.close(decided.request.id);
        const single = await requests.open(asked({ taskId: 'b' }));
        await requests.close(single.request.id);
        const both = [
            await requests.open(asked({ taskId: 'a' })),
            await requests.open(asked({ taskId: 'a', kind: 'extension' })),
        ];
        await requests.open(asked({ taskId: 'c' }));
        assert.deepEqual(
            await requests.closeForTasks(['a', 'b']),
            both.map(({ request }) => request),
        );
        assert.deepEqual(await requests.closeForTasks([]), []);
        const states = (await requests.forMember('11', 9)).map(({ taskId, status }) => `${taskId} ${status}`).sort();
        assert.deepEqual(states, ['a approved', 'a closed', 'a closed', 'b closed', 'c pending']);
    });

    test('lists a member newest first, up to the limit', async () => {
        const { requests, later } = await store();
        await requests.open(asked({ taskId: 'a' }));
        later(1000);
        await requests.open(asked({ taskId: 'b' }));
        later(2000);
        await requests.open(asked({ taskId: 'c' }));
        await requests.open(asked({ taskId: 'd', discordId: '12' }));
        assert.deepEqual(
            (await requests.forMember('11', 2)).map(({ taskId }) => taskId),
            ['c', 'b'],
        );
    });
});

describe('requests nobody answered', () => {
    test('are found once they are more than 14 days old, and expire once', async () => {
        const { requests, later, TaskRequest } = await store();
        const { request } = await requests.open(asked());
        await requests.open(asked({ kind: 'extension', taskId: 'other' }));
        later(14 * DAY);
        assert.deepEqual(await requests.listUnanswered(), []);
        assert.equal(await requests.unansweredFor('submission', MISSING), null);
        later(14 * DAY + 1);
        assert.deepEqual(
            (await requests.listUnanswered()).map(({ kind }) => kind),
            ['submission', 'extension'],
        );
        assert.deepEqual(await requests.unansweredFor('submission', MISSING), request);
        assert.equal(await requests.unansweredFor('extension', MISSING), null);
        assert.equal(await requests.expire(request.id), true);
        assert.equal(await requests.expire(request.id), false);
        assert.deepEqual(
            (await TaskRequest.find().sort('_id').lean()).map(({ status }) => status),
            ['expired', 'pending'],
        );
        assert.deepEqual((await requests.listUnanswered()).length, 1);
    });

    test('waiting requests are found by task, whatever their kind', async () => {
        const { requests } = await store();
        const first = await requests.open(asked({ taskId: 'a' }));
        await requests.open(asked({ kind: 'extension', taskId: 'a' }));
        await requests.open(asked({ taskId: 'b' }));
        await requests.open(asked({ taskId: 'c' }));
        await requests.decide(first.request.id, 'deny', '5');
        assert.deepEqual(
            (await requests.waitingFor(['a', 'b'])).map(({ kind, taskId }) => `${taskId} ${kind}`).sort(),
            ['a extension', 'b submission'],
        );
        assert.deepEqual(await requests.waitingFor([]), []);
    });
});
