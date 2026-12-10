import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMigrateArgs, runMigrateCommand, MigrateUsageError, USAGE } from '../../Utils/Migrations/cli.ts';

const fakeMigrator = (state) => {
    const calls = [];
    return {
        calls,
        status: async () => state,
        up: async () => {
            calls.push(['up']);
            return state.upResult;
        },
        down: async (to) => {
            calls.push(['down', to]);
            return state.downResult;
        },
    };
};

const printed = async (command, migrator) => {
    const lines = [];
    await runMigrateCommand(command, migrator, (line) => lines.push(line));
    return lines;
};

describe('migrate arguments', () => {
    test('reads the three commands and --to with down', () => {
        assert.deepEqual(parseMigrateArgs(['status']), { name: 'status' });
        assert.deepEqual(parseMigrateArgs(['up']), { name: 'up' });
        assert.deepEqual(parseMigrateArgs(['down']), { name: 'down' });
        assert.deepEqual(parseMigrateArgs(['down', '--to', '0001-baseline']), { name: 'down', to: '0001-baseline' });
        assert.deepEqual(parseMigrateArgs(['up', '--database', 'sekai_rehearsal']), {
            name: 'up',
            database: 'sekai_rehearsal',
        });
    });

    test('refuses anything else with the usage line', () => {
        for (const [args, problem] of [
            [[], 'Give one command'],
            [['sideways'], 'Give one command'],
            [['up', 'down'], 'Give one command'],
            [['up', '--to', 'x'], '--to only goes with down'],
            [['down', '--nope'], "Unknown option '--nope'"],
            [['up', '--database', 'sekai'], '--database only takes a rehearsal database, ending in _rehearsal'],
        ]) {
            assert.throws(
                () => parseMigrateArgs(args),
                (error) => {
                    assert.ok(error instanceof MigrateUsageError);
                    assert.ok(error.message.startsWith(problem), error.message);
                    assert.ok(error.message.endsWith(USAGE));
                    return true;
                },
            );
        }
    });
});

describe('migrate output', () => {
    test('status lists applied, unknown and pending migrations', async () => {
        const appliedAt = new Date('2026-12-10T10:00:00.000Z');
        const migrator = fakeMigrator({
            applied: [
                { _id: '0001-baseline', appliedAt, backup: 'sekai-1' },
                { _id: '0009-later', appliedAt, backup: 'sekai-2' },
            ],
            pending: ['0002-next'],
            unknown: ['0009-later'],
        });
        assert.deepEqual(await printed({ name: 'status' }, migrator), [
            'applied  0001-baseline  2026-12-10T10:00:00.000Z  backup sekai-1',
            'unknown  0009-later  2026-12-10T10:00:00.000Z  backup sekai-2',
            'pending  0002-next',
            '1 pending',
        ]);
        assert.deepEqual(await printed({ name: 'status' }, fakeMigrator({ applied: [], pending: [], unknown: [] })), [
            'Up to date',
        ]);
    });

    test('up and down say what they did, or that there was nothing to do', async () => {
        const busy = fakeMigrator({
            upResult: { backup: 'sekai-1', ids: ['0001-a', '0002-b'] },
            downResult: { backup: 'sekai-2', ids: ['0002-b'] },
        });
        assert.deepEqual(await printed({ name: 'up' }, busy), ['Applied 0001-a, 0002-b (backup sekai-1)']);
        assert.deepEqual(await printed({ name: 'down', to: '0001-a' }, busy), ['Reverted 0002-b (backup sekai-2)']);
        assert.deepEqual(busy.calls, [['up'], ['down', '0001-a']]);
        const idle = fakeMigrator({ upResult: { backup: null, ids: [] }, downResult: { backup: null, ids: [] } });
        assert.deepEqual(await printed({ name: 'up' }, idle), ['Nothing to apply']);
        assert.deepEqual(await printed({ name: 'down' }, idle), ['Nothing to revert']);
    });
});
