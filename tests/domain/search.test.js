import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    GRAM_LENGTH,
    gramsToFind,
    MAX_SEARCH_LENGTH,
    PREFIX_MARK,
    SEARCH_TIME_MS,
    searchGramsOf,
} from '../../Utils/domain/search.ts';

test('search limits', () => {
    assert.deepEqual([MAX_SEARCH_LENGTH, GRAM_LENGTH, PREFIX_MARK, SEARCH_TIME_MS], [100, 3, '^', 2_000]);
});

test('a member is stored as the lower-cased three-letter pieces and first one and two letters of each text', () => {
    assert.deepEqual(searchGramsOf('123', 'MiKu'), ['123', '^1', '^12', '^m', '^mi', 'iku', 'mik']);
    assert.deepEqual(searchGramsOf('mi', null, undefined, ''), ['^m', '^mi']);
    assert.deepEqual(searchGramsOf('aaaa'), ['^a', '^aa', 'aaa']);
});

test('pieces count whole characters, so an emoji is never split', () => {
    assert.deepEqual(searchGramsOf('a🎵b'), ['^a', '^a🎵', 'a🎵b']);
    assert.deepEqual(gramsToFind('🎵b'), ['^🎵b']);
});

test('a search of three or more letters looks for every piece, from the end of the text first', () => {
    assert.deepEqual(gramsToFind('Miku'), ['iku', 'mik']);
    assert.deepEqual(gramsToFind('abab'), ['bab', 'aba']);
    assert.deepEqual(gramsToFind('abc'), ['abc']);
});

test('a search of one or two letters looks for names and ids that start with them', () => {
    assert.deepEqual(gramsToFind('M'), ['^m']);
    assert.deepEqual(gramsToFind('Mi'), ['^mi']);
});
