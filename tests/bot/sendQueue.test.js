import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { REST } from 'discord.js';

const MESSAGES = 5000;
const LIMIT = 500;
const WINDOW_MS = 100;
const SHARED_EVERY = 1000;

let server;
let base;
const seen = { delivered: [], bucket429: 0, shared429: 0 };

const startServer = () => {
    let remaining = LIMIT;
    let resetAt = Date.now() + WINDOW_MS;
    let requests = 0;
    return http.createServer((req, res) => {
        let body = '';
        req.on('data', (chunk) => {
            body += chunk;
        });
        req.on('end', () => {
            requests += 1;
            const now = Date.now();
            if (now >= resetAt) {
                remaining = LIMIT;
                resetAt = now + WINDOW_MS;
            }
            const resetAfter = Math.max(resetAt - now, 1) / 1000;
            const headers = {
                'content-type': 'application/json',
                'x-ratelimit-bucket': 'channel-messages',
                'x-ratelimit-limit': String(LIMIT),
                'x-ratelimit-reset-after': String(resetAfter),
                'x-ratelimit-reset': String(resetAt / 1000),
            };
            if (requests % SHARED_EVERY === 0) {
                seen.shared429 += 1;
                res.writeHead(429, {
                    ...headers,
                    'x-ratelimit-remaining': String(remaining),
                    'retry-after': '0.02',
                    'x-ratelimit-scope': 'shared',
                });
                res.end(JSON.stringify({ message: 'You are being rate limited.', retry_after: 0.02, global: false }));
                return;
            }
            if (remaining === 0) {
                seen.bucket429 += 1;
                res.writeHead(429, { ...headers, 'x-ratelimit-remaining': '0', 'retry-after': String(resetAfter) });
                res.end(
                    JSON.stringify({ message: 'You are being rate limited.', retry_after: resetAfter, global: false }),
                );
                return;
            }
            remaining -= 1;
            seen.delivered.push(JSON.parse(body).content);
            res.writeHead(200, { ...headers, 'x-ratelimit-remaining': String(remaining) });
            res.end(JSON.stringify({ id: String(seen.delivered.length) }));
        });
    });
};

before(async () => {
    server = startServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${String(server.address().port)}/api`;
});

after(() => new Promise((resolve) => server.close(resolve)));

describe('sending through Discord rate limits', () => {
    test('5,000 messages to one channel all arrive in order, waiting out every 429', { timeout: 60_000 }, async () => {
        const rest = new REST({ api: base, globalRequestsPerSecond: MESSAGES }).setToken('test-token');
        const failures = [];
        try {
            for (let index = 0; index < MESSAGES; index += 1) {
                await rest
                    .post('/channels/1450543772009107596/messages', { body: { content: `reminder ${String(index)}` } })
                    .catch((err) => failures.push(err));
            }
        } finally {
            rest.clearHashSweeper();
            rest.clearHandlerSweeper();
        }
        assert.deepEqual(failures, []);
        assert.equal(seen.delivered.length, MESSAGES);
        assert.deepEqual(
            seen.delivered,
            Array.from({ length: MESSAGES }, (_, index) => `reminder ${String(index)}`),
        );
        assert.ok(seen.shared429 >= 5, `only ${String(seen.shared429)} shared 429s were served`);
    });
});
