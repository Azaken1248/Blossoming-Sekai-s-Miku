import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { LINE_GROUPS, LINES, say } from '../../Config/lines.ts';

const every = Object.entries(LINES);
const failing = (refuse) => every.filter(([key, line]) => refuse(line, key)).map(([key]) => key);

describe('say', () => {
    test('gives the text, with each value in its place', () => {
        assert.equal(say('list.first'), 'First');
        assert.equal(say('strike.listMember', { member: '<@1>', count: 2 }), '• <@1>: **2** strike(s)');
    });

    test('leaves what a member typed alone, even when it looks like a value or a pattern', () => {
        assert.equal(
            say('strike.addedLog', { member: '<@1>', reason: '{member} $& $1' }),
            '⚡ Added strike to <@1>. Reason: {member} $& $1',
        );
    });
});

describe('the list of lines', () => {
    test('has no key in two groups', () => {
        const listed = LINE_GROUPS.flatMap(({ lines }) => Object.keys(lines));
        assert.equal(new Set(listed).size, listed.length);
        assert.deepEqual(listed.sort(), Object.keys(LINES).sort());
    });

    test('says who a line is for and when it is used', () => {
        assert.deepEqual(
            failing(({ side, when, text }) => !['customer', 'dev'].includes(side) || !when.trim() || !text.trim()),
            [],
        );
        assert.equal(LINES['member.welcomed'].side, 'customer');
        assert.equal(LINES['error.command'].side, 'dev');
    });

    test('has no brace that is not a value', () => {
        assert.deepEqual(
            failing(({ text }) => /[{}]/.test(text.replaceAll(/\{[a-z]+\}/g, ''))),
            [],
        );
    });

    test('fits what Discord allows', () => {
        const isHint = (key) => /^(command|option|choice)\./.test(key);
        assert.deepEqual(
            failing(({ text }, key) => text.length > (isHint(key) ? 100 : 1024)),
            [],
        );
    });

    test('has no line that nothing uses', async () => {
        const files = (await readdir('Discord', { recursive: true })).filter((file) => file.endsWith('.ts'));
        const sources = await Promise.all(files.map((file) => readFile(path.join('Discord', file), 'utf8')));
        const code = [...sources, await readFile('DB/Schemas/user.ts', 'utf8')].join('\n');
        assert.deepEqual(
            failing((_line, key) => !code.includes(`'${key}'`)),
            [],
        );
    });
});
