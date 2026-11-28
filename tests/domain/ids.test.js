import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSnowflake } from '../../Utils/domain/ids.ts';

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
