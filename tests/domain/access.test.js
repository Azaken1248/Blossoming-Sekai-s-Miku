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
    rosterScope,
    safeReturnPath,
    seesEverything,
    sessionExpired,
    sessionRoleOf,
    tokensMatch,
    VISIBILITIES,
    visibilityOf,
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

    test('the member list holds what the viewer may see', () => {
        assert.deepEqual(rosterScope('public', ANONYMOUS), { kind: 'all' });
        assert.deepEqual(rosterScope('gated', staff), { kind: 'all' });
        assert.deepEqual(rosterScope('gated', key(['read'])), { kind: 'all' });
        assert.deepEqual(rosterScope('gated', key(['write'])), { kind: 'public', alsoId: null });
        assert.deepEqual(rosterScope('gated', ANONYMOUS), { kind: 'public', alsoId: null });
        assert.deepEqual(rosterScope('gated', member), { kind: 'public', alsoId: OWN });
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
