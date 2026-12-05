import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createBulkAssignSessionService } from '../../Services/bulkAssignSessionService.ts';
import { NOW, fakes } from './fakes.js';

describe('bulk-assign session service', () => {
    const service = () => {
        const sessions = fakes({ open: undefined, find: 'found', take: 'taken' });
        return {
            calls: sessions.calls,
            ...createBulkAssignSessionService({
                sessions: sessions.port,
                clock: { now: () => NOW },
                ttlMs: 900,
                newId: () => 'id-1',
            }),
        };
    };

    test('opens a session under a new id that expires after the ttl', async () => {
        const run = service();
        assert.equal(await run.open('11', { taskType: 'skit' }), 'id-1');
        assert.deepEqual(run.calls, [
            ['open', 'id-1', { authorId: '11', request: { taskType: 'skit' } }, new Date(NOW.getTime() + 900)],
        ]);
    });

    test('reads and takes on the current time', async () => {
        const run = service();
        assert.equal(await run.find('id-1'), 'found');
        assert.equal(await run.take('id-1', '11'), 'taken');
        assert.deepEqual(run.calls, [
            ['find', 'id-1', NOW],
            ['take', 'id-1', '11', NOW],
        ]);
    });
});
