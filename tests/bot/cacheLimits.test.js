import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import { Client, Collection, LimitedCollection } from 'discord.js';
import { cacheOptions, IDLE_MS, MEMBERS_KEPT, RecentCollection, SWEEP_SECONDS } from '../../Discord/cacheLimits.ts';

const BOT_ID = '100000000000000009';
const GUILD_ID = '100000000000000001';
const START = Date.UTC(2026, 11, 5);

const clock = () => {
    let now = START;
    return { now: () => now, pass: (ms) => (now += ms) };
};

const clientWith = (options) => {
    const client = new Client({ intents: [], ...options });
    client.user = { id: BOT_ID };
    const guild = client.guilds._add({ id: GUILD_ID, name: 'Sekai', roles: [], channels: [], members: [], emojis: [] });
    return { client, guild };
};

const join = (guild, id) =>
    guild.members._add({ user: { id, username: `u${id}` }, roles: [], joined_at: new Date(START).toISOString() });

const memberId = (n) => String(200000000000000000n + BigInt(n));

const sweep = (client) => ({
    members: client.sweepers.sweepGuildMembers(client.sweepers.options.guildMembers.filter()),
    users: client.sweepers.sweepUsers(client.sweepers.options.users.filter()),
});

describe('the recent-member collection', () => {
    const entry = (id) => ({ id, client: { user: { id: BOT_ID } } });

    test('marks an entry idle 30 minutes after it was last stored or read', () => {
        const time = clock();
        const cache = new RecentCollection(time.now);
        cache.set('a', entry('a'));
        time.pass(IDLE_MS - 1);
        assert.equal(cache.idle('a'), false);
        assert.equal(cache.get('a').id, 'a');
        time.pass(IDLE_MS - 1);
        assert.equal(cache.idle('a'), false);
        time.pass(1);
        assert.equal(cache.idle('a'), true);
        assert.equal(cache.get('missing'), undefined);
        assert.equal(cache.idle('missing'), true);
        assert.equal(IDLE_MS, 30 * 60 * 1000);
    });

    test('forgets when an entry was seen once it is removed', () => {
        const time = clock();
        const cache = new RecentCollection(time.now);
        cache.set('a', entry('a')).set('b', entry('b'));
        assert.equal(cache.delete('a'), true);
        cache.clear();
        cache.set('a', entry('a'));
        time.pass(IDLE_MS);
        cache.delete('a');
        cache.set('a', entry('a'));
        assert.equal(cache.idle('a'), false);
        cache.clear();
        assert.equal(cache.size, 0);
        assert.equal(cache.idle('a'), true);
    });

    test('holds at most 1,000 and never drops the bot to make room', () => {
        const cache = new RecentCollection(clock().now);
        cache.set(BOT_ID, entry(BOT_ID));
        for (let n = 0; n < MEMBERS_KEPT + 50; n += 1) cache.set(memberId(n), entry(memberId(n)));
        assert.equal(cache.size, MEMBERS_KEPT);
        assert.ok(cache.has(BOT_ID));
        assert.ok(cache.has(memberId(MEMBERS_KEPT + 49)));
        assert.ok(!cache.has(memberId(0)));
        assert.equal(MEMBERS_KEPT, 1000);
    });
});

describe('the bot client caches', () => {
    test('keeps members and users in recent collections and leaves out what the bot never reads', () => {
        const { client, guild } = clientWith(cacheOptions(clock().now));
        assert.ok(guild.members.cache instanceof RecentCollection);
        assert.ok(client.users.cache instanceof RecentCollection);
        assert.equal(guild.presences.cache.maxSize, 0);
        assert.equal(guild.voiceStates.cache.maxSize, 0);
        assert.equal(guild.bans.cache.maxSize, 0);
        assert.equal(guild.invites.cache.maxSize, 0);
        assert.ok(guild.roles.cache instanceof Collection && !(guild.roles.cache instanceof LimitedCollection));
        assert.ok(!(guild.channels.cache instanceof LimitedCollection));
        assert.equal(SWEEP_SECONDS, 300);
        client.destroy();
    });

    test('a sweep drops members and users idle for 30 minutes and keeps the bot and recent ones', () => {
        const time = clock();
        const { client, guild } = clientWith(cacheOptions(time.now));
        join(guild, BOT_ID);
        for (let n = 0; n < 5; n += 1) join(guild, memberId(n));
        time.pass(IDLE_MS - 1000);
        assert.ok(guild.members.cache.get(memberId(0)));
        assert.ok(client.users.cache.get(memberId(0)));
        time.pass(1000);
        assert.deepEqual(sweep(client), { members: 4, users: 4 });
        assert.deepEqual([...guild.members.cache.keys()].sort(), [memberId(0), BOT_ID].sort());
        assert.deepEqual([...client.users.cache.keys()].sort(), [memberId(0), BOT_ID].sort());
        client.destroy();
    });

    test('memory stays flat as members come and go, where the default cache keeps every one', () => {
        const forceGc = () => {
            v8.setFlagsFromString('--expose-gc');
            vm.runInNewContext('gc')();
        };
        const heapAfter = (options) => {
            forceGc();
            const before = process.memoryUsage().heapUsed;
            const { client, guild } = clientWith(options);
            for (let n = 0; n < 50_000; n += 1) join(guild, memberId(n));
            forceGc();
            const grown = process.memoryUsage().heapUsed - before;
            const sizes = [guild.members.cache.size, client.users.cache.size];
            client.destroy();
            return { grown, sizes };
        };
        const capped = heapAfter(cacheOptions(clock().now));
        const uncapped = heapAfter({});
        assert.deepEqual(capped.sizes, [MEMBERS_KEPT, MEMBERS_KEPT]);
        assert.deepEqual(uncapped.sizes, [50_000, 50_000]);
        assert.ok(capped.grown < 16 * 1024 * 1024, `capped grew ${String(capped.grown)}`);
        assert.ok(uncapped.grown > capped.grown * 5, `uncapped ${String(uncapped.grown)}`);
    });
});
