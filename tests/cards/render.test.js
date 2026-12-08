import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createLru } from '../../Cards/cache.ts';
import { FONT_CONFIG, useBundledFonts } from '../../Cards/fonts.ts';
import { initialsOf } from '../../Cards/idCard.ts';
import { AVATAR_TTL_MS, FAILED_TTL_MS, createCachedLoader } from '../../Cards/images.ts';
import { BusyError, createLimit } from '../../Cards/limit.ts';
import { createCardRenderer } from '../../Cards/render.ts';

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
    const counting = (answers) => {
        const asked = [];
        const load = async (url) => {
            asked.push(url);
            return answers[url];
        };
        return { asked, load };
    };

    test('are fetched once per ten minutes, and a failure is kept for one minute', async () => {
        let now = 0;
        const { asked, load } = counting({ a: 'data:a', b: '' });
        const cached = createCachedLoader(load, () => now);
        assert.equal(await cached('a'), 'data:a');
        assert.equal(await cached('a'), 'data:a');
        assert.equal(await cached('b'), '');
        assert.equal(await cached('b'), '');
        now = FAILED_TTL_MS - 1;
        await cached('b');
        now = FAILED_TTL_MS;
        await cached('b');
        now = AVATAR_TTL_MS - 1;
        await cached('a');
        now = AVATAR_TTL_MS;
        await cached('a');
        assert.deepEqual(asked, ['a', 'b', 'b', 'a']);
        assert.deepEqual([AVATAR_TTL_MS, FAILED_TTL_MS], [600_000, 60_000]);
    });

    test('share one fetch between requests that arrive while it runs', async () => {
        let finish;
        const asked = [];
        const cached = createCachedLoader(
            (url) => {
                asked.push(url);
                return new Promise((resolve) => {
                    finish = resolve;
                });
            },
            () => 0,
        );
        const waiting = Array.from({ length: 32 }, () => cached('a'));
        finish('data:a');
        assert.deepEqual(await Promise.all(waiting), Array(32).fill('data:a'));
        assert.equal(await cached('a'), 'data:a');
        assert.deepEqual(asked, ['a']);
    });

    test('treat a loader that throws as a failure', async () => {
        const cached = createCachedLoader(
            async () => {
                throw new Error('down');
            },
            () => 0,
        );
        assert.equal(await cached('a'), '');
    });

    test('drop the oldest when too many are kept', async () => {
        const { asked, load } = counting({ a: 'data:a', b: 'data:b' });
        const cached = createCachedLoader(load, () => 0, { ttlMs: 1000, kept: 1 });
        await cached('a');
        await cached('b');
        await cached('a');
        assert.deepEqual(asked, ['a', 'b', 'a']);
    });
});

describe('the render limit', () => {
    const gate = () => {
        const opened = [];
        const work = () =>
            new Promise((resolve, reject) => {
                opened.push({ resolve, reject });
            });
        return { opened, work };
    };
    const settle = () => new Promise((resolve) => setImmediate(resolve));

    test('runs a few at once, queues the next ones, and turns away the rest', async () => {
        const limit = createLimit(2, 1);
        const { opened, work } = gate();
        const first = limit(work);
        const second = limit(work);
        const third = limit(work);
        await assert.rejects(limit(work), (error) => error instanceof BusyError && error.name === 'BusyError');
        await settle();
        assert.equal(opened.length, 2);
        opened[0].resolve('one');
        assert.equal(await first, 'one');
        await settle();
        assert.equal(opened.length, 3);
        opened[1].reject(new Error('bad svg'));
        await assert.rejects(second, /bad svg/);
        opened[2].resolve('three');
        assert.equal(await third, 'three');
        const after = limit(async () => 'free again');
        assert.equal(await after, 'free again');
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
            decor: async () => 'data:decor',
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

    test('draws initials, with no fetch, when the member has no avatar', async () => {
        const { render, loaded, drawn } = renderer();
        await render(card({ avatarUrl: null, username: 'Len K' }));
        assert.deepEqual(loaded, []);
        assert.match(drawn[0], /class="initials" text-anchor="middle">LK</);
        assert.doesNotMatch(drawn[0], /dicebear/);
    });

    test('draws initials when the avatar could not be fetched', async () => {
        const drawn = [];
        const render = createCardRenderer({
            loadImage: async () => '',
            rasterise: async (svg) => {
                drawn.push(svg);
                return Buffer.from('png');
            },
            decor: async () => 'data:decor',
        });
        await render(card({ username: 'miku' }));
        assert.match(drawn[0], />M</);
    });

    test('passes rendering through the limit', async () => {
        const limited = [];
        const render = createCardRenderer({
            loadImage: async () => 'data:avatar',
            rasterise: async () => Buffer.from('png'),
            decor: async () => 'data:decor',
            limit: (work) => {
                limited.push('render');
                return work();
            },
        });
        await render(card());
        await render(card());
        assert.deepEqual(limited, ['render']);
    });
});

describe('initials', () => {
    test('take the first letter of up to two words, ignoring emoji', () => {
        assert.equal(initialsOf('len kagamine rin'), 'LK');
        assert.equal(initialsOf('🌸 miku'), 'M');
        assert.equal(initialsOf('🌸'), '?');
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
