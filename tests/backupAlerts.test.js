import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    ALERT_TIMEOUT_MS,
    alertDevelopers,
    alertText,
    MAX_ALERT_LENGTH,
    readAlertConfig,
    sendAlerts,
} from '../Utils/Backup/backupAlerts.js';

const TOKEN = 't'.repeat(40);
const FIRST = '100000000000000001';
const SECOND = '100000000000000002';

const silentLog = () => {
    const lines = { info: [], error: [] };
    return { lines, info: (line) => lines.info.push(line), error: (line) => lines.error.push(line) };
};

const fakeDiscord = (answer = () => ({ status: 200 })) => {
    const calls = [];
    const fetch = async (url, init) => {
        calls.push({ url, init, body: JSON.parse(init.body) });
        const { status, json } = answer(url, JSON.parse(init.body));
        return { ok: status < 300, status, json: async () => json ?? { id: `dm-${calls.length}` } };
    };
    return { calls, fetch };
};

describe('readAlertConfig', () => {
    test('reads the token and the developer ids', () => {
        assert.deepEqual(readAlertConfig({ BOT_TOKEN: ` ${TOKEN} `, DEV_USER_IDS: `${FIRST},${SECOND}` }), {
            botToken: TOKEN,
            userIds: [FIRST, SECOND],
        });
        assert.deepEqual(readAlertConfig({}), { botToken: null, userIds: [] });
    });
});

describe('alertText', () => {
    test('names the job, the host and the error', () => {
        assert.equal(
            alertText('backup', new TypeError('bad'), 'AzaBuntu'),
            'Miku backup on AzaBuntu failed.\nTypeError: bad',
        );
        assert.match(alertText('mirror', new Error('x')), /^Miku mirror on \S+ failed\.\nError: x$/);
    });

    test('keeps the message under the Discord limit', () => {
        const text = alertText('backup', new Error('x'.repeat(3000)), 'host');
        assert.equal(text.length, MAX_ALERT_LENGTH);
        assert.ok(text.endsWith('…'));
    });
});

describe('sendAlerts', () => {
    test('opens a DM with each developer and sends the text without pinging anyone', async () => {
        const discord = fakeDiscord();
        const results = await sendAlerts({ botToken: TOKEN, userIds: [FIRST, SECOND] }, 'hello', discord.fetch);
        assert.deepEqual(results, [
            { userId: FIRST, sent: true },
            { userId: SECOND, sent: true },
        ]);
        assert.deepEqual(
            discord.calls.map(({ url, body }) => [url, body]),
            [
                ['https://discord.com/api/v10/users/@me/channels', { recipient_id: FIRST }],
                [
                    'https://discord.com/api/v10/channels/dm-1/messages',
                    { content: 'hello', allowed_mentions: { parse: [] } },
                ],
                ['https://discord.com/api/v10/users/@me/channels', { recipient_id: SECOND }],
                [
                    'https://discord.com/api/v10/channels/dm-3/messages',
                    { content: 'hello', allowed_mentions: { parse: [] } },
                ],
            ],
        );
        const { init } = discord.calls[0];
        assert.equal(init.method, 'POST');
        assert.deepEqual(init.headers, { Authorization: `Bot ${TOKEN}`, 'Content-Type': 'application/json' });
        assert.ok(init.signal instanceof AbortSignal);
        assert.equal(ALERT_TIMEOUT_MS, 5000);
    });

    test('one developer failing does not stop the others', async () => {
        const discord = fakeDiscord((url, body) => ({ status: body.recipient_id === FIRST ? 403 : 200 }));
        const results = await sendAlerts({ botToken: TOKEN, userIds: [FIRST, SECOND] }, 'x', discord.fetch);
        assert.deepEqual(results, [
            { userId: FIRST, sent: false, reason: 'Discord answered 403' },
            { userId: SECOND, sent: true },
        ]);
    });

    test('a network failure is reported per developer', async () => {
        const fetch = async () => {
            throw new Error('getaddrinfo ENOTFOUND discord.com');
        };
        assert.deepEqual(await sendAlerts({ botToken: TOKEN, userIds: [FIRST] }, 'x', fetch), [
            { userId: FIRST, sent: false, reason: 'getaddrinfo ENOTFOUND discord.com' },
        ]);
    });

    test('uses the global fetch by default', async (t) => {
        const fetch = t.mock.method(globalThis, 'fetch', async () => ({
            ok: true,
            status: 200,
            json: async () => ({ id: 'dm' }),
        }));
        await sendAlerts({ botToken: TOKEN, userIds: [FIRST] }, 'x');
        assert.equal(fetch.mock.callCount(), 2);
    });
});

describe('alertDevelopers', () => {
    const env = { BOT_TOKEN: TOKEN, DEV_USER_IDS: `${FIRST},${SECOND}` };

    test('sends the failure to every developer and logs each result', async () => {
        const discord = fakeDiscord((url, body) => ({ status: body.recipient_id === SECOND ? 500 : 200 }));
        const log = silentLog();
        const results = await alertDevelopers('backup', env, log, discord.fetch)(new Error('Atlas down'));
        assert.equal(results.length, 2);
        assert.match(discord.calls[1].body.content, /^Miku backup on \S+ failed\.\nError: Atlas down$/);
        assert.deepEqual(log.lines.info, [`Alert sent to ${FIRST}`]);
        assert.deepEqual(log.lines.error, [`Alert to ${SECOND} failed: Discord answered 500`]);
    });

    for (const [label, missing] of [
        ['developers', { BOT_TOKEN: TOKEN }],
        ['bot token', { DEV_USER_IDS: FIRST }],
    ]) {
        test(`logs and sends nothing without the ${label}`, async () => {
            const discord = fakeDiscord();
            const log = silentLog();
            assert.deepEqual(await alertDevelopers('backup', missing, log, discord.fetch)(new Error('x')), []);
            assert.equal(discord.calls.length, 0);
            assert.deepEqual(log.lines.error, ['No alert sent: DEV_USER_IDS or BOT_TOKEN is not set']);
        });
    }

    test('logs to the console and uses the global fetch by default', async (t) => {
        const error = t.mock.method(console, 'error', () => {});
        const fetch = t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 401 }));
        await alertDevelopers('backup', { BOT_TOKEN: TOKEN, DEV_USER_IDS: FIRST })(new Error('x'));
        assert.equal(fetch.mock.callCount(), 1);
        assert.equal(error.mock.callCount(), 1);
    });
});
