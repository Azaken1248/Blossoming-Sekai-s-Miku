import { test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { connectMigrated } from '../support/fakeDatabase.js';
import { DiscordWorld } from '../support/discord.js';
import { loadBot } from '../support/bot.js';

test('connects the database before Discord, answers health, and shuts down in order', async (t) => {
    t.mock.method(mongoose, 'connect', connectMigrated);
    const disconnect = t.mock.method(mongoose, 'disconnect', async () => {});
    const exits = [];
    t.mock.method(process, 'exit', (code) => exits.push(code));
    let rejectLogin;
    const world = new DiscordWorld();
    const bot = await loadBot(world, {
        login: () =>
            new Promise((_resolve, reject) => {
                rejectLogin = reject;
            }),
    });

    const { discordAgent } = await import('../../Discord/connection.ts');
    assert.equal(world.client.options.rest.agent, discordAgent);
    assert.deepEqual(world.client.options.allowedMentions, { parse: ['users'] });

    const events = bot.logs.events();
    assert.deepEqual(events.slice(0, 3), ['startup.begin', 'db.connected', 'health.listening']);
    assert.ok(bot.logs.lines.every((line) => line.service === 'bot'));
    const { port } = bot.logs.lines.find((line) => line.event === 'health.listening');
    assert.ok(port > 0);

    const health = async (path) => {
        const response = await fetch(`http://127.0.0.1:${String(port)}${path}`);
        return [response.status, await response.json()];
    };
    assert.deepEqual(await health('/health/live').then(([status]) => status), 200);
    assert.deepEqual(await health('/health/ready'), [
        503,
        { status: 'unavailable', checks: { discord: true, database: false, scheduler: false } },
    ]);

    process.emit('SIGTERM');
    for (let attempt = 0; attempt < 50 && exits.length === 0; attempt += 1) {
        await new Promise((resolve) => setImmediate(resolve));
    }
    assert.deepEqual(exits, [0]);
    assert.equal(disconnect.mock.callCount(), 1);
    assert.deepEqual(
        bot.logs.lines.filter((line) => line.event === 'shutdown.step').map((line) => line.step),
        ['scheduler', 'discord', 'health', 'database'],
    );

    assert.equal(bot.emit('interactionCreate', {}), undefined);
    rejectLogin(new Error('destroyed while logging in'));
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(exits, [0]);
    assert.deepEqual(bot.logs.errors(), []);
});
