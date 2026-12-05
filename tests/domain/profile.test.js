import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { pickRoles, tallyTasks, avatarUrl } from '../../Utils/domain/profile.ts';

const group = (status, roleName, count, first) => ({
    status,
    roleName,
    count,
    first,
    month: null,
    onTime: null,
    extensions: 0,
});

test('counts every task and the completed ones, and ranks roles by how many tasks they have', () => {
    const groups = [
        group('COMPLETED', 'VA', 1, '01'),
        group('PENDING', 'mixer', 2, '02'),
        group('COMPLETED', 'mixer', 1, '03'),
        group('LATE', null, 1, '04'),
        group('PENDING', '', 1, '06'),
    ];
    assert.deepEqual(tallyTasks(groups, 2), { total: 6, tasksCompleted: 2, topTaskRoles: ['mixer', 'Unknown'] });
    assert.deepEqual(tallyTasks(groups, 3).topTaskRoles, ['mixer', 'Unknown', 'VA']);
    assert.deepEqual(tallyTasks([], 3), { total: 0, tasksCompleted: 0, topTaskRoles: [] });
});

test('breaks a tie by the role seen first, across all of its groups', () => {
    assert.deepEqual(tallyTasks([group(null, 'b', 1, '2'), group(null, 'a', 1, '3')], 1).topTaskRoles, ['b']);
    assert.deepEqual(tallyTasks([group(null, 'a', 1, '3'), group(null, 'b', 1, '2')], 1).topTaskRoles, ['b']);
    const [a5, b4, a1] = [group(null, 'a', 1, '5'), group(null, 'b', 2, '4'), group('COMPLETED', 'a', 1, '1')];
    for (const order of [
        [a5, b4, a1],
        [b4, a5, a1],
        [b4, a1, a5],
        [a1, b4, a5],
    ]) {
        assert.deepEqual(tallyTasks(order, 2).topTaskRoles, ['a', 'b']);
    }
    assert.deepEqual(tallyTasks([group(null, 'b', 1, 'b0'), group(null, 'a', 1, 'a9')], 1).topTaskRoles, ['a']);
});

test('prefers guild roles, then stored roles, then task roles', () => {
    assert.deepEqual(pickRoles(['g'], ['s'], ['t']), ['g']);
    assert.deepEqual(pickRoles([], ['s'], ['t']), ['s']);
    assert.deepEqual(pickRoles([], [], ['t']), ['t']);
});

describe('avatarUrl', () => {
    test('needs an id and a hash', () => {
        assert.equal(avatarUrl(undefined, 'abc'), null);
        assert.equal(avatarUrl('1', null), null);
        assert.equal(avatarUrl('1', ''), null);
    });
    test('animated hashes are gifs, the rest pngs, at 512 pixels', () => {
        assert.equal(avatarUrl('1', 'a_x'), 'https://cdn.discordapp.com/avatars/1/a_x.gif?size=512');
        assert.equal(avatarUrl('1', 'xa_'), 'https://cdn.discordapp.com/avatars/1/xa_.png?size=512');
    });
});
