import { before, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { VERSION } from '../../Runtime/version.ts';
import { captureLogs } from '../support/logs.js';

const calls = [];
const scope = {
    tags: {},
    setTag(key, value) {
        this.tags[key] = value;
    },
};

mock.module('@sentry/node', {
    namedExports: {
        init: (options) => calls.push(['init', options]),
        linkedErrorsIntegration: () => 'linked-errors',
        withScope: (callback) => {
            scope.tags = {};
            callback(scope);
        },
        captureException: (error) => calls.push(['capture', error.message, { ...scope.tags }]),
        flush: async (ms) => calls.push(['flush', ms]),
    },
});

let report;

before(async () => {
    report = await import('../../Runtime/report.ts');
});

beforeEach(() => {
    calls.length = 0;
});

describe('reporting', () => {
    test('stays off without SENTRY_DSN, so reports and flushes do nothing', async () => {
        report.reportError(new Error('before start'), { event: 'command.failed' });
        await report.flushReports(100);
        assert.deepEqual(calls, []);
        assert.equal(report.startReporting('bot', { SENTRY_DSN: ' ' }), false);
        report.reportError(new Error('x'), { event: 'command.failed' });
        await report.flushReports(100);
        assert.deepEqual(calls, []);
    });

    test('starts with errors only, nothing personal, and tags the service', (t) => {
        const logs = captureLogs(t);
        assert.equal(
            report.startReporting('api', { SENTRY_DSN: 'https://key@glitchtip.test/1', NODE_ENV: 'production' }),
            true,
        );
        const [[name, options]] = calls;
        assert.equal(name, 'init');
        assert.deepEqual(
            { ...options, beforeSend: typeof options.beforeSend },
            {
                dsn: 'https://key@glitchtip.test/1',
                environment: 'production',
                release: VERSION,
                serverName: 'api',
                initialScope: { tags: { service: 'api' } },
                dataCollection: {
                    userInfo: false,
                    cookies: false,
                    httpHeaders: false,
                    httpBodies: [],
                    urlQueryParams: false,
                },
                defaultIntegrations: false,
                integrations: ['linked-errors'],
                tracesSampleRate: 0,
                maxBreadcrumbs: 0,
                beforeSend: 'function',
            },
        );
        assert.equal(options.beforeSend, report.scrubEvent);
        assert.deepEqual(logs.events(), ['reporting.started']);
    });

    test('reports with the event and every set tag, then flushes', async () => {
        report.startReporting('bot', { SENTRY_DSN: 'https://key@glitchtip.test/1' });
        calls.length = 0;
        report.reportError(new Error('boom'), {
            event: 'command.failed',
            command: 'assign',
            count: 2,
            skip: undefined,
        });
        await report.flushReports(500);
        assert.deepEqual(calls, [
            ['capture', 'boom', { event: 'command.failed', command: 'assign', count: '2' }],
            ['flush', 500],
        ]);
    });

    test('reads the process environment by default', () => {
        const saved = process.env.SENTRY_DSN;
        delete process.env.SENTRY_DSN;
        assert.equal(report.startReporting('backup'), false);
        if (saved !== undefined) process.env.SENTRY_DSN = saved;
    });
});

describe('scrubEvent', () => {
    test('keeps only the user id and the request method and path', () => {
        const scrubbed = report.scrubEvent({
            message: 'boom',
            breadcrumbs: [{ message: 'clicked' }],
            user: { id: '42', username: 'miku', ip_address: '203.0.113.9' },
            request: { method: 'GET', url: 'https://api.test/x?search=name', headers: { cookie: 'c' }, data: 'd' },
        });
        assert.deepEqual(scrubbed, {
            message: 'boom',
            user: { id: '42' },
            request: { method: 'GET', url: 'https://api.test/x' },
        });
    });

    test('drops a user without an id and handles a bare request', () => {
        assert.deepEqual(report.scrubEvent({ user: { username: 'miku' }, request: {} }), { request: {} });
        assert.deepEqual(report.scrubEvent({ message: 'plain' }), { message: 'plain' });
    });
});
