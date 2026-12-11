import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemberDirectoryService, MEMBER_PAGE } from '../../Services/memberDirectoryService.ts';
import { NOW, clock, fakes } from './fakes.js';

const member = (id, extra = {}) => ({ user: { id, username: `u${id}` }, ...extra });
const pageOf = (start, count) => Array.from({ length: count }, (_, index) => member(String(start + index)));

const service = (answers = {}) => {
    const directory = fakes({
        present: (profiles) => profiles.length,
        left: undefined,
        leftUnlessSeenSince: 2,
        ...answers,
    });
    return { calls: directory.calls, ...createMemberDirectoryService({ directory: directory.port, clock }) };
};

describe('member directory', () => {
    test('stores a member from their server name, avatar and roles', async () => {
        const run = service();
        await run.seen({
            user: { id: '1', username: 'u1', global_name: 'One', avatar: 'a' },
            nick: 'Uno',
            roles: ['r1'],
        });
        await run.seen({ user: { id: '2', username: 'u2' } });
        await run.seen({ user: { id: '3', global_name: '' } });
        await run.seen({ roles: ['r1'] });
        assert.deepEqual(run.calls, [
            [
                'present',
                [{ discordId: '1', displayName: 'One', names: ['Uno', 'One', 'u1'], avatar: 'a', roleIds: ['r1'] }],
                NOW,
            ],
            ['present', [{ discordId: '2', displayName: 'u2', names: ['u2'], avatar: null, roleIds: [] }], NOW],
            ['present', [{ discordId: '3', displayName: null, names: [], avatar: null, roleIds: [] }], NOW],
            ['present', [], NOW],
        ]);
    });

    test('notes a member who left', async () => {
        const run = service();
        await run.left('1');
        assert.deepEqual(run.calls, [['left', '1', NOW]]);
    });

    test('pages the whole guild after the last id of each full page, then marks the rest as left', async () => {
        const asked = [];
        const pages = [pageOf(0, MEMBER_PAGE), pageOf(MEMBER_PAGE, MEMBER_PAGE), pageOf(2 * MEMBER_PAGE, 3)];
        const run = service({ present: (profiles) => profiles.length - 1 });
        const summary = await run.sync(async (after) => {
            asked.push(after);
            return pages.shift();
        });
        assert.equal(MEMBER_PAGE, 1000);
        assert.deepEqual(asked, [null, '999', '1999']);
        assert.deepEqual(summary, { members: 2003, stored: 2000, left: 2 });
        assert.deepEqual(run.calls.at(-1), ['leftUnlessSeenSince', NOW, NOW]);
    });

    test('stops on a full page whose last member has no id', async () => {
        const full = [...pageOf(0, MEMBER_PAGE - 1), { roles: [] }];
        const asked = [];
        const summary = await service().sync(async (after) => {
            asked.push(after);
            return full;
        });
        assert.deepEqual(asked, [null]);
        assert.equal(summary.members, MEMBER_PAGE - 1);
    });

    test('marks nobody as left when Discord lists nobody', async () => {
        const run = service();
        assert.deepEqual(await run.sync(async () => []), { members: 0, stored: 0, left: 0 });
        assert.deepEqual(run.calls, [['present', [], NOW]]);
    });

    test('marks nobody as left when a page fails', async () => {
        const run = service();
        let call = 0;
        await assert.rejects(
            run.sync(async () => {
                call += 1;
                if (call === 2) throw new Error('rate limited');
                return pageOf(0, MEMBER_PAGE);
            }),
            /rate limited/,
        );
        assert.equal(run.calls.filter(([name]) => name === 'leftUnlessSeenSince').length, 0);
    });
});
