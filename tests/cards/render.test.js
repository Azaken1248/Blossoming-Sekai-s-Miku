import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createLru } from '../../Cards/cache.ts';
import { FONT_CONFIG, useBundledFonts } from '../../Cards/fonts.ts';
import { AVATAR_TTL_MS, createCachedLoader } from '../../Cards/images.ts';
import { createCardRenderer, initialsAvatar } from '../../Cards/render.ts';

const card = (changes = {}) => ({
    discordId: '1',
    username: 'Miku Fan',
    avatarUrl: 'https://cdn.discordapp.com/avatars/1/a.png',
    isOnHiatus: false,
    strikes: 0,
    joinedAt: null,
    description: 'hi',
    serverRoles: [],
    workRoles: [],
    tasksCompleted: 0,
    ...changes,
});

describe('the card cache', () => {
    test('keeps the most recently used entries up to its limit', () => {
        const lru = createLru(2);
        lru.set('a', 1);
        lru.set('b', 2);
        assert.equal(lru.get('a'), 1);
        lru.set('c', 3);
        assert.deepEqual([lru.get('a'), lru.get('b'), lru.get('c'), lru.size()], [1, undefined, 3, 2]);
        lru.set('a', 4);
        assert.deepEqual([lru.get('a'), lru.size()], [4, 2]);
        assert.equal(lru.get('missing'), undefined);
    });
});

describe('avatars', () => {
    test('are fetched once per ten minutes, and a failed fetch is not kept', async () => {
        let now = 0;
        const asked = [];
        const answers = { a: 'data:a', b: '' };
        const load = createCachedLoader(
            async (url) => {
                asked.push(url);
                return answers[url];
            },
            () => now,
        );
        assert.equal(await load('a'), 'data:a');
        assert.equal(await load('a'), 'data:a');
        assert.equal(await load('b'), '');
        assert.equal(await load('b'), '');
        now = AVATAR_TTL_MS - 1;
        await load('a');
        now = AVATAR_TTL_MS;
        await load('a');
        assert.deepEqual(asked, ['a', 'b', 'b', 'a']);
        assert.equal(AVATAR_TTL_MS, 600_000);
    });

    test('drop the oldest when too many are kept', async () => {
        const asked = [];
        const load = createCachedLoader(
            async (url) => {
                asked.push(url);
                return `data:${url}`;
            },
            () => 0,
            1000,
            1,
        );
        await load('a');
        await load('b');
        await load('a');
        assert.deepEqual(asked, ['a', 'b', 'a']);
    });
});

describe('the card renderer', () => {
    const renderer = () => {
        const drawn = [];
        const loaded = [];
        const render = createCardRenderer({
            loadImage: async (url) => {
                loaded.push(url);
                return 'data:avatar';
            },
            rasterise: async (svg) => {
                drawn.push(svg);
                return Buffer.from(`png${String(drawn.length)}`);
            },
            decor: 'data:decor',
            kept: 1,
        });
        return { render, drawn, loaded };
    };

    test('draws a PNG with an ETag, and reuses it when nothing it draws has changed', async () => {
        const { render, drawn } = renderer();
        const first = await render(card());
        const again = await render(card());
        assert.equal(first.png.toString(), 'png1');
        assert.match(first.etag, /^"[0-9a-f]{32}"$/);
        assert.equal(again, first);
        assert.equal(drawn.length, 1);
        const changed = await render(card({ strikes: 1 }));
        assert.notEqual(changed.etag, first.etag);
        assert.equal(drawn.length, 2);
        assert.match(drawn[0], /href="data:avatar"/);
        assert.match(drawn[0], /href="data:decor"/);
    });

    test('uses an initials picture when the member has no avatar', async () => {
        const { render, loaded } = renderer();
        await render(card({ avatarUrl: null, username: 'Len K' }));
        assert.deepEqual(loaded, [initialsAvatar('Len K')]);
        assert.equal(
            initialsAvatar('Len K'),
            'https://api.dicebear.com/9.x/initials/png?seed=Len%20K&backgroundColor=313244&textColor=94e2d5',
        );
    });
});

describe('fonts', () => {
    test('point the renderer at the bundled fonts unless already set', () => {
        const env = {};
        assert.equal(useBundledFonts(env), FONT_CONFIG);
        assert.equal(env.FONTCONFIG_FILE, FONT_CONFIG);
        assert.deepEqual(
            [path.basename(path.dirname(FONT_CONFIG)), path.basename(FONT_CONFIG)],
            ['Cards', 'fonts.conf'],
        );
        const set = { FONTCONFIG_FILE: '/etc/custom.conf' };
        assert.equal(useBundledFonts(set), '/etc/custom.conf');
        assert.equal(typeof useBundledFonts(), 'string');
    });
});
