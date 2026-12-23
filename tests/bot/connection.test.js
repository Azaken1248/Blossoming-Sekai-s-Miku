import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { REST } from 'discord.js';
import { Agent, buildConnector } from 'undici';
import { CONNECT_TRIES, discordAgent, discordRest, NEXT_TRY_MS, persistent } from '../../Discord/connection.ts';
import { captureLogs } from '../support/logs.js';

const LIMIT_FOR_AN_ANSWER_MS = 3000;
const noAnswer = () => Object.assign(new Error('Connect Timeout Error'), { code: 'UND_ERR_CONNECT_TIMEOUT' });
const fakeSocket = () => ({
    destroyed: false,
    destroy() {
        this.destroyed = true;
    },
});

const dial = (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const logs = captureLogs(t);
    const attempts = [];
    const results = [];
    const options = { hostname: 'discord.com', protocol: 'https:', port: '443' };
    persistent((given, callback) => {
        assert.equal(given, options);
        attempts.push(callback);
    })(options, (...result) => results.push(result));
    return { attempts, results, logs, wait: (ms) => t.mock.timers.tick(ms) };
};

describe('opening a connection to Discord', () => {
    test('is one attempt when it opens at once', (t) => {
        const { attempts, results, logs, wait } = dial(t);
        const socket = fakeSocket();
        attempts[0](null, socket);
        wait(60_000);
        assert.deepEqual(results, [[null, socket]]);
        assert.equal(attempts.length, 1);
        assert.equal(socket.destroyed, false);
        assert.deepEqual(logs.events(), []);
    });

    test('tries again while the first attempt gets no answer, and keeps only the one that opens first', (t) => {
        const { attempts, results, logs, wait } = dial(t);
        wait(NEXT_TRY_MS - 1);
        assert.equal(attempts.length, 1);
        wait(1);
        assert.equal(attempts.length, 2);
        const [late, first] = [fakeSocket(), fakeSocket()];
        attempts[1](null, first);
        attempts[0](null, late);
        wait(60_000);
        assert.deepEqual(results, [[null, first]]);
        assert.deepEqual([first.destroyed, late.destroyed], [false, true]);
        assert.equal(attempts.length, 2);
        assert.deepEqual(
            logs.lines.map(({ level, event, attempt }) => [level, event, attempt]),
            [['warn', 'discord.connect_slow', 2]],
        );
    });

    test('lets a slow first attempt win', (t) => {
        const { attempts, results, wait } = dial(t);
        wait(NEXT_TRY_MS);
        const socket = fakeSocket();
        attempts[0](null, socket);
        attempts[1](noAnswer(), null);
        assert.deepEqual(results, [[null, socket]]);
    });

    test('fails once, with the last error, when no attempt opens', (t) => {
        const { attempts, results, wait } = dial(t);
        for (let step = 1; step < CONNECT_TRIES; step += 1) wait(NEXT_TRY_MS);
        wait(60_000);
        assert.equal(attempts.length, CONNECT_TRIES);
        const errors = attempts.map(() => noAnswer());
        for (const [index, callback] of attempts.entries()) {
            assert.deepEqual(results, []);
            callback(errors[index], null);
        }
        assert.deepEqual(results, [[errors.at(-1), null]]);
    });

    test('still makes the next attempt after one was refused', (t) => {
        const { attempts, results, wait } = dial(t);
        attempts[0](new Error('refused'), null);
        assert.deepEqual(results, []);
        wait(NEXT_TRY_MS);
        const socket = fakeSocket();
        attempts[1](null, socket);
        assert.deepEqual(results, [[null, socket]]);
    });

    test('makes at least four attempts within the time Discord gives a command', () => {
        assert.ok(3 * NEXT_TRY_MS < LIMIT_FOR_AN_ANSWER_MS - 1000);
        assert.ok(CONNECT_TRIES >= 4);
    });
});

describe('a request to Discord', () => {
    let server;
    let received;

    before(async () => {
        server = createServer((req, res) => {
            received.push(`${req.method} ${req.url}`);
            res.setHeader('content-type', 'application/json').end('{"ok":true}');
        });
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    });
    beforeEach(() => {
        received = [];
    });
    after(() => new Promise((resolve) => server.close(resolve)));

    const restLosing = (t, lost) => {
        const open = buildConnector({});
        let attempts = 0;
        const agent = new Agent({
            connect: persistent((options, callback) => {
                attempts += 1;
                if (attempts > lost) open(options, callback);
                else setTimeout(callback, 50, noAnswer(), null);
            }),
        });
        t.after(() => agent.close());
        const rest = new REST({ api: `http://127.0.0.1:${String(server.address().port)}`, agent }).setToken('test');
        t.after(() => {
            rest.clearHashSweeper();
            rest.clearHandlerSweeper();
        });
        return rest;
    };

    for (const lost of [1, 3]) {
        test(`arrives once, in time, after ${String(lost)} lost connection(s)`, async (t) => {
            captureLogs(t);
            const startedAt = performance.now();
            assert.deepEqual(await restLosing(t, lost).post('/interactions/1/x/callback', { auth: false }), {
                ok: true,
            });
            assert.ok(performance.now() - startedAt < LIMIT_FOR_AN_ANSWER_MS);
            assert.deepEqual(received, ['POST /v10/interactions/1/x/callback']);
        });
    }

    test('fails, and never arrives, when Discord cannot be reached', async (t) => {
        captureLogs(t);
        await assert.rejects(restLosing(t, CONNECT_TRIES).post('/channels/1/messages', { auth: false }), {
            code: 'UND_ERR_CONNECT_TIMEOUT',
        });
        assert.deepEqual(received, []);
    });
});

test('the REST clients the bot makes connect this way, with the undici that discord.js uses', (t) => {
    const saved = process.env.BOT_TOKEN;
    process.env.BOT_TOKEN = 'test-bot-token';
    t.after(() => {
        if (saved === undefined) delete process.env.BOT_TOKEN;
        else process.env.BOT_TOKEN = saved;
    });
    const rest = discordRest();
    rest.clearHashSweeper();
    rest.clearHandlerSweeper();
    assert.equal(rest.agent, discordAgent);
    const here = createRequire(import.meta.url);
    const inDiscord = createRequire(here.resolve('discord.js'));
    assert.equal(createRequire(inDiscord.resolve('@discordjs/rest')).resolve('undici'), here.resolve('undici'));
});
