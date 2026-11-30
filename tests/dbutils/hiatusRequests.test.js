import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MISSING, NOW, at, useRepositories } from './repositorySupport.js';

useRepositories();

const store = async () => {
    const { default: HiatusRequest } = await import('../../DB/Schemas/hiatusRequest.ts');
    const { createHiatusRequestRepository } = await import('../../Utils/DBUtils/hiatusRequests.ts');
    await HiatusRequest.init();
    let now = NOW;
    return {
        HiatusRequest,
        later: (offset) => {
            now = at(offset);
        },
        requests: createHiatusRequestRepository({ requests: HiatusRequest, clock: { now: () => now } }),
    };
};

describe('hiatus requests', () => {
    test('opens a pending request with when it was asked, and finds it again', async () => {
        const { requests } = await store();
        const opened = await requests.open({ discordId: '11', reason: 'Exams', channelId: '7' });
        assert.match(opened.id, /^[0-9a-f]{24}$/);
        const expected = { discordId: '11', reason: 'Exams', channelId: '7', requestedAt: NOW, status: 'pending' };
        assert.deepEqual({ ...opened, id: undefined }, { id: undefined, ...expected });
        assert.deepEqual(await requests.find(opened.id), opened);
        const unplaced = await requests.open({ discordId: '12', reason: 'Trip', channelId: null });
        assert.equal(unplaced.channelId, null);
    });

    test('finds nothing for an id that is missing or not a record id at all', async () => {
        const { requests } = await store();
        assert.equal(await requests.find(MISSING), null);
        assert.equal(await requests.find('100000000000000001'), null);
    });

    test('decides a request once, recording who and when; a second decision finds nothing to change', async () => {
        const { requests, later, HiatusRequest } = await store();
        const { id } = await requests.open({ discordId: '11', reason: 'Exams', channelId: '7' });
        later(1000);
        const approved = await requests.decide(id, 'approve', '99');
        assert.equal(approved.status, 'approved');
        assert.equal(await requests.decide(id, 'deny', '98'), null);
        const stored = await HiatusRequest.findById(id).lean();
        assert.deepEqual([stored.status, stored.decidedBy, stored.decidedAt], ['approved', '99', at(1000)]);
        const other = await requests.open({ discordId: '12', reason: 'Trip', channelId: null });
        assert.equal((await requests.decide(other.id, 'deny', '99')).status, 'denied');
    });

    test('two decisions at the same moment: exactly one wins', async () => {
        const { requests } = await store();
        const { id } = await requests.open({ discordId: '11', reason: 'Exams', channelId: '7' });
        const outcomes = await Promise.all([requests.decide(id, 'approve', '1'), requests.decide(id, 'deny', '2')]);
        assert.equal(outcomes.filter((outcome) => outcome === null).length, 1);
    });

    test('withdraws only a request still pending', async () => {
        const { requests, HiatusRequest } = await store();
        const pending = await requests.open({ discordId: '11', reason: 'Exams', channelId: '7' });
        const decided = await requests.open({ discordId: '12', reason: 'Trip', channelId: '7' });
        await requests.decide(decided.id, 'approve', '1');
        await requests.discard(pending.id);
        await requests.discard(decided.id);
        assert.deepEqual(
            (await HiatusRequest.find({}).lean()).map(({ discordId }) => discordId),
            ['12'],
        );
    });

    test('refuses fields it does not know and statuses outside the list', async () => {
        const { HiatusRequest } = await store();
        const base = { discordId: '1', reason: 'r', requestedAt: NOW, status: 'pending' };
        await assert.rejects(HiatusRequest.create({ ...base, extra: 1 }), /extra/);
        await assert.rejects(HiatusRequest.create({ ...base, status: 'maybe' }), /status/);
    });
});
