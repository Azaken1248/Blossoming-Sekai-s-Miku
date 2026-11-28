import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_CARD_SERVICE_URL,
    DEFAULT_HOST,
    DEFAULT_PORT,
    DEFAULT_READS,
    DEFAULT_WRITES,
    readCardServiceUrl,
    readHost,
    readLimit,
    readPort,
} from '../../Config/parsers.ts';

describe('readPort and readHost', () => {
    test('defaults to 3000 when PORT is unset or blank', () => {
        assert.equal(readPort(undefined), DEFAULT_PORT);
        assert.equal(readPort('  '), DEFAULT_PORT);
    });

    test('reads a valid port, including both limits', () => {
        assert.equal(readPort('2019'), 2019);
        assert.equal(readPort('1'), 1);
        assert.equal(readPort('65535'), 65535);
    });

    for (const value of ['0', '65536', '-1', '80.5', 'http']) {
        test(`refuses PORT=${value}`, () => {
            assert.throws(() => readPort(value), RangeError);
        });
    }

    test('listens on the loopback address only when HOST is unset or blank', () => {
        assert.equal(DEFAULT_HOST, '127.0.0.1');
        assert.equal(readHost(undefined), '127.0.0.1');
        assert.equal(readHost('   '), '127.0.0.1');
    });

    test('reads an IPv4 or IPv6 address, or localhost, trimming spaces', () => {
        assert.equal(readHost('0.0.0.0'), '0.0.0.0');
        assert.equal(readHost(' 192.168.1.20 '), '192.168.1.20');
        assert.equal(readHost('::'), '::');
        assert.equal(readHost('::1'), '::1');
        assert.equal(readHost('localhost'), 'localhost');
    });

    for (const value of ['example.com', '256.1.1.1', 'http://127.0.0.1', '127.0.0.1:2019', '[::1]']) {
        test(`refuses HOST=${value}`, () => {
            assert.throws(() => readHost(value), {
                name: 'RangeError',
                message: `HOST must be an IP address or localhost, got "${value}"`,
            });
        });
    }
});

describe('readLimit', () => {
    test('defaults to 300 reads and 30 writes per window', () => {
        assert.deepEqual([DEFAULT_READS, DEFAULT_WRITES], [300, 30]);
        assert.equal(readLimit(undefined, DEFAULT_READS, 'RATE_LIMIT_READS'), 300);
        assert.equal(readLimit(' ', DEFAULT_WRITES, 'RATE_LIMIT_WRITES'), 30);
    });
    test('takes whole numbers', () => {
        assert.equal(readLimit('5', DEFAULT_READS, 'RATE_LIMIT_READS'), 5);
        assert.equal(readLimit('1', DEFAULT_READS, 'RATE_LIMIT_READS'), 1);
    });
    test('refuses anything else', () => {
        for (const raw of ['0', '-1', '1.5', 'many']) {
            assert.throws(() => readLimit(raw, DEFAULT_READS, 'RATE_LIMIT_READS'), {
                name: 'RangeError',
                message: `RATE_LIMIT_READS must be a whole number above 0, got "${raw}"`,
            });
        }
    });
});

describe('readCardServiceUrl', () => {
    test('reads its address from the environment, defaulting to the live one', () => {
        assert.equal(DEFAULT_CARD_SERVICE_URL, 'https://sekaicard.azaken.com');
        assert.deepEqual([undefined, '', '  '].map(readCardServiceUrl), Array(3).fill(DEFAULT_CARD_SERVICE_URL));
        assert.equal(readCardServiceUrl(' http://localhost:3051/ '), 'http://localhost:3051');
        assert.equal(readCardServiceUrl('https://cards.test/base'), 'https://cards.test/base');
        for (const value of ['cards.test', 'ftp://cards.test', 'file:///etc/passwd']) {
            assert.throws(() => readCardServiceUrl(value), {
                name: 'RangeError',
                message: `CARD_SERVICE_URL must be an http or https address, got "${value}"`,
            });
        }
    });
});
