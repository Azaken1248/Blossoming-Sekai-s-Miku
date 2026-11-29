import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, TEXT_LIMITS } from '../../Utils/domain/text.ts';

test('limits are 100 for task names, 1000 for descriptions and 500 for reasons and deboard messages', () => {
    assert.deepEqual(TEXT_LIMITS, { taskName: 100, description: 1000, reason: 500, deboardMessage: 500 });
});

test('keeps text and new lines, drops other control characters, and cuts at the limit', () => {
    assert.equal(cleanText('two\nlines', 100), 'two\nlines');
    assert.equal(cleanText('a\u0000b\tc\rd\u001fe\u007ff ~', 100), 'abcdef ~');
    assert.equal(cleanText('abcdef', 3), 'abc');
    assert.equal(cleanText('a😀b', 2), 'a😀');
    assert.equal(cleanText('', 5), '');
    assert.equal(cleanText(null, 5), null);
});
