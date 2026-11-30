import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MISSING, NOW, at, useRepositories } from './repositorySupport.js';

useRepositories();

const store = async () => {
    const { default: TaskRequest } = await import('../../DB/Schemas/taskRequest.ts');
    const { createTaskRequestRepository } = await import('../../Utils/DBUtils/taskRequests.ts');
    await TaskRequest.init();
    let now = NOW;
    return {
        TaskRequest,
        later: (offset) => {
            now = at(offset);
        },
        requests: createTaskRequestRepository({ requests: TaskRequest, clock: { now: () => now } }),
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
        await requests.decide('submission', MISSING, 'deny', '5');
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
        await requests.open(asked());
        const decided = await requests.decide('submission', MISSING, 'approve', '5');
        await requests.withdraw(decided.id);
        assert.equal(await TaskRequest.countDocuments(), 1);
    });

    test('decides the pending request once, recording who and when', async () => {
        const { requests, later } = await store();
        await requests.open(asked({ kind: 'extension' }));
        later(5000);
        const decided = await requests.decide('extension', MISSING, 'approve', '5');
        assert.deepEqual([decided.status, decided.decidedBy, decided.decidedAt], ['approved', '5', at(5000)]);
        assert.equal(await requests.decide('extension', MISSING, 'deny', '6'), null);
        assert.equal(await requests.decide('submission', MISSING, 'deny', '6'), null);
        await requests.open(asked());
        assert.equal((await requests.decide('submission', MISSING, 'deny', '6')).status, 'denied');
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
