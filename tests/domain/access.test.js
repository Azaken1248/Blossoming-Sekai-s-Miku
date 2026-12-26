import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    ANONYMOUS,
    DEFAULT_VISIBILITY,
    EVERYTHING,
    needsRecheck,
    READ_MODES,
    readVerdict,
    RECHECK_MS,
    rosterRow,
    rosterView,
    safeReturnPath,
    seesEverything,
    seesReasons,
    sessionExpired,
    sessionRoleOf,
    tokensMatch,
    VISIBILITIES,
    visibilityOf,
    withReasonsFor,
    writeVerdict,
} from '../../Utils/domain/access.ts';

const OWN = '100000000000000001';
const OTHER = '100000000000000002';
const member = { kind: 'session', id: OWN, role: 'member' };
const staff = { kind: 'session', id: OTHER, role: 'staff' };
const key = (scopes) => ({ kind: 'key', id: 'k', name: 'site', scopes });
const profile = (discordId, visibility) => ({ kind: 'profile', discordId, visibility });

describe('access', () => {
    test('profiles are private unless their owner chose public', () => {
        assert.deepEqual(VISIBILITIES, ['public', 'private']);
        assert.deepEqual(READ_MODES, ['public', 'gated']);
        assert.equal(DEFAULT_VISIBILITY, 'private');
        assert.deepEqual(EVERYTHING, { kind: 'everything' });
        assert.deepEqual(ANONYMOUS, { kind: 'anonymous' });
        assert.deepEqual(['public', 'private', undefined, null, 'PUBLIC'].map(visibilityOf), [
            'public',
            'private',
            'private',
            'private',
            'private',
        ]);
    });

    test('public reads let everyone see everything', () => {
        for (const viewer of [ANONYMOUS, member, key([])]) {
            assert.equal(readVerdict('public', viewer, EVERYTHING), 'allowed');
            assert.equal(readVerdict('public', viewer, profile(OTHER, 'private')), 'allowed');
        }
    });

    test('gated reads follow who is asking and whose profile it is', () => {
        const cases = [
            [ANONYMOUS, EVERYTHING, 'login'],
            [ANONYMOUS, profile(OTHER, 'public'), 'allowed'],
            [ANONYMOUS, profile(OTHER, 'private'), 'login'],
            [member, EVERYTHING, 'forbidden'],
            [member, profile(OWN, 'private'), 'allowed'],
            [member, profile(OTHER, 'private'), 'forbidden'],
            [member, profile(OTHER, 'public'), 'allowed'],
            [staff, EVERYTHING, 'allowed'],
            [staff, profile(OWN, 'private'), 'allowed'],
            [key(['read']), EVERYTHING, 'allowed'],
            [key(['write']), EVERYTHING, 'forbidden'],
            [key(['write']), profile(OTHER, 'public'), 'allowed'],
            [{ kind: 'key', id: OWN, name: 'x', scopes: ['write'] }, profile(OWN, 'private'), 'forbidden'],
        ];
        for (const [viewer, resource, expected] of cases) {
            assert.equal(readVerdict('gated', viewer, resource), expected, JSON.stringify([viewer, resource]));
        }
    });

    test('staff and read keys see everything, and no one else', () => {
        assert.deepEqual([ANONYMOUS, member, staff, key(['read']), key(['write'])].map(seesEverything), [
            false,
            false,
            true,
            true,
            false,
        ]);
    });

    test('only a key with the write scope may write', () => {
        assert.deepEqual([ANONYMOUS, member, staff, key(['read']), key(['read', 'write'])].map(writeVerdict), [
            'login',
            'login',
            'login',
            'forbidden',
            'allowed',
        ]);
    });

    test('members search everyone, staff and read keys see full rows, and the rest are turned away', () => {
        assert.equal(rosterView('public', ANONYMOUS), 'full');
        assert.equal(rosterView('gated', staff), 'full');
        assert.equal(rosterView('gated', key(['read'])), 'full');
        assert.equal(rosterView('gated', member), 'search');
        assert.equal(rosterView('gated', ANONYMOUS), 'login');
        assert.equal(rosterView('gated', key(['write'])), 'forbidden');
    });

    test('a search row of a private profile carries only who it is', () => {
        const row = { discordId: OTHER, username: 'va', avatarUrl: 'a.png', strikes: 2, isOnHiatus: true };
        const trimmed = { discordId: OTHER, username: 'va', avatarUrl: 'a.png', profileVisibility: 'private' };
        assert.deepEqual(rosterRow(row, 'search', member), trimmed);
        assert.deepEqual(rosterRow({ ...row, profileVisibility: 'private' }, 'search', member), trimmed);
        assert.deepEqual(rosterRow({ ...row, profileVisibility: 'public' }, 'search', member), {
            ...row,
            profileVisibility: 'public',
        });
        assert.deepEqual(rosterRow({ ...row, discordId: OWN }, 'search', member), {
            ...row,
            discordId: OWN,
            profileVisibility: 'private',
        });
        assert.deepEqual(rosterRow(row, 'full', staff), { ...row, profileVisibility: 'private' });
        assert.deepEqual(rosterRow(row, 'search', ANONYMOUS), trimmed);
        assert.deepEqual(rosterRow(row, 'search', key(['read'])), trimmed);
        assert.deepEqual(rosterRow(row, 'search', { kind: 'key', id: OTHER, name: 'x', scopes: [] }), trimmed);
        assert.deepEqual(rosterRow(row, 'full', ANONYMOUS), { ...row, profileVisibility: 'private' });
    });

    test('staff log in as staff, onboarded members as members, anyone else not at all', () => {
        assert.equal(sessionRoleOf({ isStaff: true, isOnboarded: false }), 'staff');
        assert.equal(sessionRoleOf({ isStaff: true, isOnboarded: true }), 'staff');
        assert.equal(sessionRoleOf({ isStaff: false, isOnboarded: true }), 'member');
        assert.equal(sessionRoleOf({ isStaff: false, isOnboarded: false }), null);
    });

    test('membership is checked again after ten minutes, and a session ends at its lifetime', () => {
        assert.equal(RECHECK_MS, 600_000);
        assert.equal(needsRecheck(1_000, 1_000 + RECHECK_MS - 1), false);
        assert.equal(needsRecheck(1_000, 1_000 + RECHECK_MS), true);
        assert.equal(sessionExpired(1_000, 1_999, 1_000), false);
        assert.equal(sessionExpired(1_000, 2_000, 1_000), true);
    });

    test('reasons are for the member, staff and read keys', () => {
        const owner = { kind: 'session', id: OWN, role: 'member' };
        const viewers = [ANONYMOUS, key(['write']), { ...owner, id: OTHER }, owner, staff, key(['read'])];
        assert.deepEqual(
            viewers.map((viewer) => seesReasons(viewer, OWN)),
            [false, false, false, true, true, true],
        );
        const rows = [
            { id: 1, reason: 'Exams' },
            { id: 2, reason: null },
        ];
        assert.deepEqual(withReasonsFor(rows, owner, OWN), rows);
        assert.deepEqual(withReasonsFor(rows, ANONYMOUS, OWN), [
            { id: 1, reason: null },
            { id: 2, reason: null },
        ]);
        assert.equal(rows[0].reason, 'Exams');
    });

    test('only a plain path on the site is a place to return to after login', () => {
        const safe = ['/', '/profile/100000000000000001', '/analytics?tab=tasks&x=1#top', '/a-b_c.d~e%20'];
        for (const path of safe) assert.equal(safeReturnPath(path), path);
        const unsafe = [
            undefined,
            42,
            '',
            'profile',
            'x/profile',
            'https://evil.test',
            '//evil.test',
            '/\\evil.test',
            '/a b',
            '/a\nb',
            '/<script>',
            `/${'a'.repeat(200)}`,
        ];
        for (const path of unsafe) assert.equal(safeReturnPath(path), '/', String(path));
        assert.equal(safeReturnPath(`/${'a'.repeat(199)}`), `/${'a'.repeat(199)}`);
    });

    test('tokens match only exactly', () => {
        assert.equal(tokensMatch('abc', 'abc'), true);
        assert.equal(tokensMatch('abc', 'abd'), false);
        assert.equal(tokensMatch('abc', 'abcd'), false);
        assert.equal(tokensMatch('', ''), true);
    });
});
