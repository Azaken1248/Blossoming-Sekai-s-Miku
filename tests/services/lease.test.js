import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createLeaseService } from '../../Services/leaseService.ts';
import { fakes } from './fakes.js';

describe('lease', () => {
    const service = (claims) => {
        let call = 0;
        const leases = fakes({ claim: () => claims[call++] ?? false, release: undefined });
        return { calls: leases.calls, ...createLeaseService({ leases: leases.port, owner: 'me', ttlMs: 600 }) };
    };

    test('runs the work while held, renews through it and releases after', async () => {
        const run = service([true, true, false]);
        const result = await run.hold('scheduler', async (keepGoing) => [await keepGoing(), await keepGoing()]);
        assert.deepEqual(result, [true, false]);
        assert.deepEqual(run.calls, [
            ['claim', 'scheduler', 'me', 600],
            ['claim', 'scheduler', 'me', 600],
            ['claim', 'scheduler', 'me', 600],
            ['release', 'scheduler', 'me'],
        ]);
    });

    test('stands by without running or releasing when another owner holds it', async () => {
        const run = service([false]);
        let ran = false;
        assert.equal(
            await run.hold('scheduler', async () => {
                ran = true;
            }),
            null,
        );
        assert.equal(ran, false);
        assert.deepEqual(run.calls, [['claim', 'scheduler', 'me', 600]]);
    });

    test('releases when the work fails', async () => {
        const run = service([true]);
        await assert.rejects(
            run.hold('scheduler', () => Promise.reject(new Error('boom'))),
            /boom/,
        );
        assert.deepEqual(run.calls.at(-1), ['release', 'scheduler', 'me']);
    });
});
