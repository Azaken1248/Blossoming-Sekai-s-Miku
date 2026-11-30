import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_AVATAR, guildLookupOf } from '../../Discord/guildLookup.ts';

const member = (fields = {}) => ({
    id: '1',
    displayName: 'Miku',
    roles: {
        cache: new Map([
            ['r1', { name: '@everyone' }],
            ['r2', { name: 'VA' }],
            ['r3', {}],
        ]),
    },
    displayAvatarURL: (options) => `avatar:${JSON.stringify(options)}`,
    ...fields,
});

const guild = (found) => ({ members: { fetch: async () => (found instanceof Error ? Promise.reject(found) : found) } });

describe('the bot guild lookup', () => {
    test('finds a member by their server name, PNG avatar and roles', async () => {
        const lookup = guildLookupOf(guild(member()));
        assert.deepEqual(await lookup.find('1'), {
            displayName: 'Miku',
            avatarUrl: `avatar:${JSON.stringify(CARD_AVATAR)}`,
            roleNames: ['VA'],
        });
        assert.deepEqual(await lookup.avatar('1'), { avatarUrl: `avatar:${JSON.stringify(CARD_AVATAR)}` });
        assert.equal(await lookup.everyone(), null);
        assert.deepEqual(CARD_AVATAR, { extension: 'png', forceStatic: true, size: 256 });
    });

    test('copes with a member it cannot fetch or with nothing set', async () => {
        const gone = guildLookupOf(guild(new Error('Unknown Member')));
        assert.equal(await gone.find('1'), null);
        assert.deepEqual(await gone.avatar('1'), { avatarUrl: null });
        const bare = guildLookupOf(guild(member({ displayName: undefined, displayAvatarURL: undefined })));
        assert.deepEqual(await bare.find('1'), { displayName: null, avatarUrl: null, roleNames: ['VA'] });
    });
});
