import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, NOW, User, at, member, useRepositories } from './repositorySupport.js';
import { searchGramsOf } from '../../Utils/domain/search.ts';

useRepositories();

const directory = async () => {
    const { createMemberDirectory } = await import('../../Utils/DBUtils/memberDirectory.ts');
    return createMemberDirectory({ members: User });
};

const discordOf = async (discordId) => (await User.findOne({ discordId }).lean()).discord;

describe('member directory records', () => {
    test('stores what Discord shows for members it knows and ignores everyone else', async () => {
        await member('11');
        const records = await directory();
        const stored = await records.present(
            [
                { discordId: '11', displayName: 'Eleven', names: ['Eleven'], avatar: 'a', roleIds: ['r1'] },
                { discordId: '99', displayName: 'Stranger', names: ['Stranger'], avatar: null, roleIds: [] },
            ],
            NOW,
        );
        assert.equal(stored, 1);
        assert.deepEqual(await discordOf('11'), {
            displayName: 'Eleven',
            names: ['Eleven'],
            avatar: 'a',
            roleIds: ['r1'],
            inGuild: true,
            syncedAt: NOW,
        });
        assert.equal(await User.countDocuments({ discordId: '99' }), 0);
        assert.equal(await records.present([], NOW), 0);
    });

    test('stores the search pieces of every Discord name and replaces them when they change', async () => {
        await member('11');
        const records = await directory();
        const pieces = async () =>
            (await User.findOne({ discordId: '11' }).select('+discordNameGrams').lean()).discordNameGrams;
        const names = (...list) => [
            { discordId: '11', displayName: list[1] ?? null, names: list, avatar: null, roleIds: [] },
        ];
        await records.present(names('reese', 'Reese', 'headmusic'), NOW);
        assert.deepEqual(await pieces(), searchGramsOf('reese', 'Reese', 'headmusic'));
        await records.present(names('Mizuki'), NOW);
        assert.deepEqual(await pieces(), searchGramsOf('Mizuki'));
        await records.present(names(), NOW);
        assert.deepEqual(await pieces(), []);
        assert.equal('discordNameGrams' in (await User.findOne({ discordId: '11' }).lean()), false);
    });

    test('a new member has no Discord block until one is stored', async () => {
        await member('11');
        assert.equal(await discordOf('11'), undefined);
    });

    test('marks a member who left', async () => {
        await member('11');
        const records = await directory();
        await records.present(
            [{ discordId: '11', displayName: 'Eleven', names: ['Eleven'], avatar: 'a', roleIds: [] }],
            NOW,
        );
        await records.left('11', at(HOUR));
        assert.deepEqual(await discordOf('11'), {
            displayName: 'Eleven',
            names: ['Eleven'],
            avatar: 'a',
            roleIds: [],
            inGuild: false,
            syncedAt: at(HOUR),
        });
    });

    test('after a sync, marks everyone not seen since it began as left, once', async () => {
        for (const id of ['11', '12', '13', '14']) await member(id);
        const records = await directory();
        await records.present(
            [{ discordId: '11', displayName: null, names: [], avatar: null, roleIds: [] }],
            at(-HOUR),
        );
        await records.present([{ discordId: '12', displayName: null, names: [], avatar: null, roleIds: [] }], NOW);
        await records.left('13', at(-HOUR));
        assert.equal(await records.leftUnlessSeenSince(NOW, at(HOUR)), 2);
        const states = {};
        for (const id of ['11', '12', '13', '14']) {
            const { inGuild, syncedAt } = await discordOf(id);
            states[id] = [inGuild, syncedAt.toISOString()];
        }
        assert.deepEqual(states, {
            11: [false, at(HOUR).toISOString()],
            12: [true, NOW.toISOString()],
            13: [false, at(-HOUR).toISOString()],
            14: [false, at(HOUR).toISOString()],
        });
        assert.equal(await records.leftUnlessSeenSince(NOW, at(2 * HOUR)), 0);
    });
});
