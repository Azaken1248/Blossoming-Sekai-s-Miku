import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_HOST,
    DEFAULT_PORT,
    DEFAULT_READS,
    DEFAULT_WRITES,
    readHost,
    readLimit,
    readPort,
    readWorkers,
    MAX_API_WORKERS,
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

describe('readWorkers', () => {
    test('runs one API worker unless told otherwise', () => {
        assert.equal(readWorkers(undefined), 1);
        assert.equal(readWorkers(' '), 1);
    });
    test('takes whole numbers from 1 to 64', () => {
        assert.equal(MAX_API_WORKERS, 64);
        assert.deepEqual(['1', '3', '64'].map(readWorkers), [1, 3, 64]);
    });
    test('refuses anything else', () => {
        for (const raw of ['0', '65', '-2', '1.5', 'auto']) {
            assert.throws(() => readWorkers(raw), {
                name: 'RangeError',
                message: `API_WORKERS must be a whole number from 1 to 64, got "${raw}"`,
            });
        }
    });
});
