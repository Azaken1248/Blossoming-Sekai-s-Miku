import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { currentContext, withContext } from '../../Runtime/context.ts';
import { createLogger, levelOf, logger, logSink, nameService, REDACTED, serializeError } from '../../Runtime/logger.ts';
import { captureLogs } from '../support/logs.js';

const into = (lines) => ({ write: (line) => lines.push(JSON.parse(line)) });

describe('serializeError', () => {
    test('keeps the name, message, code, status, stack and causes only', () => {
        const root = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
        const error = Object.assign(new TypeError('request failed', { cause: root }), {
            status: 502,
            requestBody: { token: 'secret' },
            headers: { authorization: 'Bot secret' },
        });
        const serialized = serializeError(error);
        assert.deepEqual(Object.keys(serialized), ['type', 'message', 'status', 'stack', 'cause']);
        assert.equal(serialized.type, 'TypeError');
        assert.equal(serialized.status, 502);
        assert.match(serialized.stack, /^TypeError: request failed/);
        assert.deepEqual(
            { ...serialized.cause, stack: undefined },
            { type: 'Error', message: 'socket hang up', code: 'ECONNRESET', stack: undefined },
        );
        assert.ok(!JSON.stringify(serialized).includes('secret'));
    });

    test('takes a numeric code, and drops other kinds of code and status', () => {
        assert.equal(serializeError(Object.assign(new Error('x'), { code: 50001 })).code, 50001);
        const odd = serializeError(Object.assign(new Error('x'), { code: { a: 1 }, status: '500' }));
        assert.deepEqual([odd.code, odd.status], [undefined, undefined]);
    });

    test('stops following causes after three', () => {
        let error = new Error('level 0');
        for (let level = 1; level <= 5; level += 1) error = new Error(`level ${String(level)}`, { cause: error });
        let depth = 0;
        for (let node = serializeError(error); node.cause; node = node.cause) depth += 1;
        assert.equal(depth, 3);
    });

    test('describes values that are not errors, and errors without a stack', () => {
        assert.deepEqual(serializeError('boom'), { type: 'string', message: 'boom' });
        assert.deepEqual(serializeError(null), { type: 'object', message: 'null' });
        const bare = new Error('bare');
        bare.stack = undefined;
        assert.deepEqual(serializeError(bare), { type: 'Error', message: 'bare' });
    });
});

describe('levelOf', () => {
    test('reads LOG_LEVEL and falls back to info', () => {
        assert.equal(levelOf({ LOG_LEVEL: 'debug' }), 'debug');
        assert.equal(levelOf({ LOG_LEVEL: ' warn ' }), 'warn');
        assert.equal(levelOf({ LOG_LEVEL: 'loud' }), 'info');
        assert.equal(levelOf({ LOG_LEVEL: '' }), 'info');
        assert.equal(levelOf({}), 'info');
        assert.equal(typeof levelOf(), 'string');
    });
});

describe('createLogger', () => {
    test('writes one JSON line per entry with level, time, service and the current context', () => {
        const lines = [];
        const log = createLogger('info', into(lines));
        withContext({ interactionId: '1', command: 'ping' }, () => {
            withContext({ command: 'help' }, () => log.info({ event: 'command.done' }));
        });
        log.debug({ event: 'hidden' });
        assert.equal(lines.length, 1);
        const [line] = lines;
        assert.equal(line.level, 'info');
        assert.match(line.time, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        assert.deepEqual(
            { service: line.service, event: line.event, interactionId: line.interactionId, command: line.command },
            { service: 'miku', event: 'command.done', interactionId: '1', command: 'help' },
        );
        assert.deepEqual(currentContext(), {});
    });

    test('redacts tokens, keys, bodies, headers and database addresses', () => {
        const lines = [];
        createLogger('info', into(lines)).warn({
            token: 't',
            apiKey: 'k',
            authorization: 'a',
            mongoUri: 'm',
            body: { reason: 'private' },
            headers: { cookie: 'c' },
            requestBody: 'r',
            request: { token: 't', apiKey: 'k', authorization: 'a', mongoUri: 'm', body: 'b', headers: 'h' },
            nested: { requestBody: 'r' },
        });
        const [line] = lines;
        assert.equal(REDACTED, '[redacted]');
        for (const key of ['token', 'apiKey', 'authorization', 'mongoUri', 'body', 'headers', 'requestBody']) {
            assert.equal(line[key], REDACTED, key);
            assert.equal(line.request[key] ?? REDACTED, REDACTED, `request.${key}`);
        }
        assert.equal(line.nested.requestBody, REDACTED);
    });

    test('serialises err and error with the safe serializer', () => {
        const lines = [];
        createLogger('info', into(lines)).error({
            err: Object.assign(new Error('a'), { requestBody: 'x' }),
            error: new RangeError('b'),
        });
        assert.deepEqual(
            [lines[0].err.type, lines[0].err.requestBody, lines[0].error.type],
            ['Error', undefined, 'RangeError'],
        );
    });
});

describe('the shared logger', () => {
    test('writes to the shared sink and takes the service name', (t) => {
        const logs = captureLogs(t);
        nameService('backup');
        logger.info({ event: 'x' });
        nameService('api');
        logger.info({ event: 'y' });
        assert.deepEqual(
            logs.lines.map((line) => [line.service, line.event]),
            [
                ['backup', 'x'],
                ['api', 'y'],
            ],
        );
    });

    test('the default sink is standard output', (t) => {
        const write = t.mock.method(process.stdout, 'write', () => true);
        logSink.write('{"a":1}\n');
        assert.deepEqual(write.mock.calls[0].arguments, ['{"a":1}\n']);
    });

    test('the captured view lists events, errors and failures, and clears', (t) => {
        const logs = captureLogs(t);
        logger.info({ event: 'a' });
        logger.error({ event: 'b', label: 'users', err: new Error('down') });
        logger.fatal({ event: 'c' });
        assert.deepEqual(logs.events(), ['a', 'b', 'c']);
        assert.deepEqual(logs.errors(), [['b', 'Error: down'], ['c']]);
        assert.deepEqual(logs.failures(), [['users', 'down']]);
        logs.clear();
        assert.deepEqual(logs.lines, []);
        logs.restore();
    });
});
