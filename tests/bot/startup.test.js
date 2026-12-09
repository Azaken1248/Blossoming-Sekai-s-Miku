import { test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { connectMigrated } from '../support/fakeDatabase.js';
import { DiscordWorld } from '../support/discord.js';
import { loadBot } from '../support/bot.js';

test('a rejected Discord login is logged and exits with status 1', async (t) => {
    t.mock.method(mongoose, 'connect', connectMigrated);
    const exit = t.mock.method(process, 'exit', () => {});
    const world = new DiscordWorld();
    const bot = await loadBot(world, {
        login: () =>
            Promise.reject(Object.assign(new Error('An invalid token was provided.'), { code: 'TokenInvalid' })),
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(bot.logs.errors(), [['startup.login_failed', 'Error: An invalid token was provided.']]);
    assert.deepEqual(
        exit.mock.calls.map((call) => call.arguments),
        [[1]],
    );
    const { makeCache, sweepers } = world.client.options;
    assert.equal(typeof makeCache, 'function');
    assert.deepEqual([sweepers.guildMembers.interval, sweepers.users.interval], [300, 300]);
});
