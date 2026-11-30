import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isObjectIdText, isSnowflake } from '../../Utils/domain/ids.ts';

test('a snowflake is 17 to 20 digits and nothing else', () => {
    for (const id of ['10000000000000000', '100000000000000001', '10000000000000000000'])
        assert.ok(isSnowflake(id), id);
    for (const id of [
        '1000000000000000',
        '100000000000000000000',
        '10000000000000000a',
        ' 100000000000000001',
        '../1',
        '',
    ]) {
        assert.equal(isSnowflake(id), false, id);
    }
});

test('a stored record id is 24 lower-case hex characters and nothing else', () => {
    assert.ok(isObjectIdText('0123456789abcdef01234567'));
    for (const id of [
        '0123456789abcdef0123456',
        '0123456789abcdef012345678',
        '0123456789ABCDEF01234567',
        'x0123456789abcdef01234567',
        '0123456789abcdef01234567x',
        '100000000000000001',
        '',
    ]) {
        assert.equal(isObjectIdText(id), false, id);
    }
});
