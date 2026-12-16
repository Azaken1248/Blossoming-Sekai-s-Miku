import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import path from 'node:path';
import { MongoClient } from 'mongodb';
import mongoose from 'mongoose';
import { envGuildSettings } from '../../Config/guildSettings.ts';
import { sampleId, sampleWorld } from '../../Staging/world.ts';
import { startDatabase } from '../support/database.js';
import { discordGet } from '../support/stagingGuild.js';

const DAY = 86_400_000;

let database;
let client;
let db;
let api;
let bot;
let env;
let runStagingCli;
let botReady = 200;

const listen = async (handler) => {
    const server = createServer(handler).listen(0, '127.0.0.1');
    await once(server, 'listening');
    return server;
};

before(async () => {
    database = await startDatabase('sekai_staging');
    await mongoose.disconnect();
    client = await MongoClient.connect(database.uri);
    db = client.db();
    const { default: app } = await import('../../API/app.ts');
    ({ runStagingCli } = await import('../../Staging/cli.ts'));
    api = await listen(app);
    bot = await listen((_req, res) => res.writeHead(botReady).end());
    env = {
        ...process.env,
        MONGO_URI: database.uri,
        BOT_TOKEN: 'fake-token',
        GUILD_ID: '900000000000000001',
        HOST: '127.0.0.1',
        PORT: String(api.address().port),
        BOT_HEALTH_PORT: String(bot.address().port),
    };
});

after(async () => {
    api.close();
    bot.close();
    api.closeAllConnections();
    await client.close();
    await database.stop();
});

beforeEach(() => {
    botReady = 200;
});

const staging = async (args, changes = {}, discord = () => Promise.reject(new Error('no Discord here'))) => {
    const printed = [];
    const errors = [];
    const out = { print: (line) => printed.push(line), error: (line) => errors.push(line) };
    const code = await runStagingCli(args, { ...env, ...changes }, out, discord);
    return { code, printed, errors };
};

describe('the sample world', () => {
    test('starts no reminder or strike, and follows the roles in the settings', () => {
        const now = new Date('2026-12-16T00:00:00Z');
        const settings = envGuildSettings().current();
        const world = sampleWorld(settings, now);
        assert.equal(new Set(world.map(({ member }) => member.discordId)).size, world.length);
        const pending = world.flatMap(({ tasks }) => tasks).filter(({ status }) => status === 'PENDING');
        assert.ok(pending.length > 0);
        for (const { deadline, durationMs, pausedAt } of pending) {
            if (pausedAt) assert.equal(deadline, null);
            else assert.ok(deadline - now > (durationMs > 21 * DAY ? 7 : 5) * DAY);
        }
        const one = { roles: settings.roles.slice(0, 1) };
        assert.ok(sampleWorld(one, now).every(({ member }) => member.roles[0] === one.roles[0].name));
    });
});

describe('staging reset', () => {
    test('empties everything but keys, leases and migrations, then adds the samples', async () => {
        const migrations = await db.collection('migrations').countDocuments();
        await db.collection('apikeys').insertOne({ name: 'kept' });
        await db.collection('sessions').insertOne({ gone: true });
        for (let run = 0; run < 2; run += 1) {
            const { code, printed, errors } = await staging(['reset']);
            assert.deepEqual([code, errors], [0, []]);
            assert.deepEqual(printed, ['Emptied sekai_staging, then added 8 sample members and 11 tasks']);
        }
        assert.equal(await db.collection('users').countDocuments(), 8);
        assert.equal(await db.collection('assignments').countDocuments(), 11);
        assert.equal(await db.collection('migrations').countDocuments(), migrations);
        assert.equal(await db.collection('apikeys').countDocuments({ name: 'kept' }), 1);
        assert.equal(await db.collection('sessions').countDocuments(), 0);
        const deboarded = await db.collection('users').findOne({ isDeboarded: true });
        assert.ok(deboarded.deboardedAt < new Date());
    });
});

describe('staging smoke', () => {
    test('passes against a complete staging setup', async () => {
        const { code, printed } = await staging(['smoke'], {}, discordGet());
        assert.deepEqual(
            printed.filter((line) => !line.startsWith('ok ')),
            ['Every staging check passed'],
        );
        assert.equal(code, 0);
    });

    test('passes the bot, API and rule checks, reports Discord, and leaves nothing behind', async () => {
        const counts = async () => {
            const names = ['users', 'assignments', 'apikeys', 'auditevents', 'taskrequests', 'hiatusrequests'];
            return Promise.all(names.map((name) => db.collection(name).countDocuments()));
        };
        const before = await counts();
        const { code, printed } = await staging(['smoke']);
        const failed = printed.filter((line) => line.startsWith('FAIL'));
        assert.equal(failed.length, 4);
        assert.ok(failed.every((line) => /^FAIL {2}Discord: .*: no Discord here$/.test(line)));
        assert.equal(printed.filter((line) => line.startsWith('ok')).length, 11);
        assert.equal(printed.at(-1), 'Staging checks failed');
        assert.equal(code, 1);
        assert.deepEqual(await counts(), before);
    });

    test('names a bot that is not ready', async () => {
        botReady = 503;
        const { printed } = await staging(['smoke']);
        assert.equal(printed[0], 'FAIL  The bot is ready: /health/ready did not answer 200');
    });
});

describe('staging due', () => {
    test('lists the tasks of a member and moves one', async () => {
        await staging(['reset']);
        const listed = await staging(['due', '--member', sampleId(0)]);
        assert.match(listed.printed[0], /^[0-9a-f]{24} {2}\S.* {2}Opening skit {2}due /);
        assert.deepEqual((await staging(['due', '--member', sampleId(7)])).printed, ['No pending tasks.']);
        const id = listed.printed[0].slice(0, 24);
        const moved = await staging(['due', '--task', id, '--at', 'overdue']);
        assert.equal(moved.code, 0);
        assert.match(moved.printed.join('\n'), /^Moved: .*\nRestart the staging bot/);
        const { errors } = await staging(['due', '--task', id]);
        assert.match(errors.join('\n'), /^Give --member, or --task and --at\nUsage:/);
    });
});

describe('what the staging commands refuse', () => {
    test('an unknown command, and any other database before connecting to it', async () => {
        assert.match((await staging([])).errors.join('\n'), /^No command given\nUsage:/);
        assert.match((await staging(['seed'])).errors.join('\n'), /^Unknown command: seed\nUsage:/);
        const live = database.uri.replace('sekai_staging', 'sekai');
        assert.deepEqual(await staging(['reset'], { MONGO_URI: live }), {
            code: 1,
            printed: [],
            errors: ['refusing database "sekai": it must be sekai_staging'],
        });
    });

    test('the script exits 1 with the reason', async () => {
        const script = path.resolve(import.meta.dirname, '../../scripts/staging.js');
        const child = spawn(process.execPath, [script, 'reset'], {
            env: { ...env, MONGO_URI: 'mongodb://127.0.0.1/sekai' },
        });
        let error = '';
        child.stderr.on('data', (chunk) => (error += chunk));
        const [code] = await once(child, 'exit');
        assert.equal(code, 1);
        assert.match(error, /refusing database "sekai"/);
        const listing = spawn(process.execPath, [script, 'due', '--member', sampleId(7)], { env });
        let printed = '';
        listing.stdout.on('data', (chunk) => (printed += chunk));
        await once(listing, 'exit');
        assert.match(printed, /No pending tasks\./);
    });
});
