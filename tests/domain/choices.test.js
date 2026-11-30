import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { choiceLabel, MAX_CHOICES, OWN_ROLE_MARK, roleChoices, taskChoices } from '../../Utils/domain/choices.ts';

const RULES = {
    va1: { name: 'VA', tasks: { skit: 1, story: 2 } },
    va2: { name: 'VA', tasks: { skit: 1, joke_cover: 3 } },
    ed: { name: 'editor', tasks: { color_mv: 1, skit: 1 } },
    bot: { name: 'BOT DEV', tasks: { bug_fix: 1 } },
};

const values = (choices) => choices.map(({ value }) => value);

describe('choice labels', () => {
    test('turn stored values into readable names', () => {
        assert.deepEqual(['joke_cover', 'editor', 'VA', 'BOT DEV', '2d_mv', 'a_b_c'].map(choiceLabel), [
            'Joke Cover',
            'Editor',
            'VA',
            'Bot Dev',
            '2d Mv',
            'A B C',
        ]);
    });
});

describe('role choices', () => {
    test("list the member's own roles first, marked, then the rest, each name once and alphabetically", () => {
        assert.deepEqual(roleChoices(RULES, '', ['VA']), [
            { name: `VA${OWN_ROLE_MARK}`, value: 'VA' },
            { name: 'Bot Dev', value: 'BOT DEV' },
            { name: 'Editor', value: 'editor' },
        ]);
        assert.equal(OWN_ROLE_MARK, ' (their role)');
        assert.deepEqual(values(roleChoices(RULES, '', [])), ['BOT DEV', 'editor', 'VA']);
        assert.deepEqual(values(roleChoices(RULES, '', ['editor', 'VA'])), ['editor', 'VA', 'BOT DEV']);
    });

    test('match what is typed against the name or the value, ignoring case and spaces around it', () => {
        assert.deepEqual(values(roleChoices(RULES, ' EDI ', [])), ['editor']);
        assert.deepEqual(values(roleChoices(RULES, 'bot d', [])), ['BOT DEV']);
        assert.deepEqual(values(roleChoices(RULES, 'heir', ['VA'])), ['VA']);
        assert.deepEqual(values(roleChoices(RULES, 'zz', [])), []);
    });

    test('stop at the 25 Discord allows', () => {
        const many = Object.fromEntries(
            Array.from({ length: 30 }, (_, index) => [
                `r${String(index)}`,
                { name: `role ${String(index + 10)}`, tasks: {} },
            ]),
        );
        const choices = roleChoices(many, '', []);
        assert.equal(MAX_CHOICES, 25);
        assert.equal(choices.length, 25);
        assert.equal(choices[24].value, 'role 34');
    });
});

describe('task choices', () => {
    test("list the chosen role's task types across every rule of that name, then Custom", () => {
        assert.deepEqual(taskChoices(RULES, 'VA', ''), [
            { name: 'Joke Cover', value: 'joke_cover' },
            { name: 'Skit', value: 'skit' },
            { name: 'Story', value: 'story' },
            { name: 'Custom', value: 'custom' },
        ]);
        assert.deepEqual(values(taskChoices(RULES, 'editor', '')), ['color_mv', 'skit', 'custom']);
    });

    test('list every task type when the role is not chosen or not known', () => {
        const every = ['bug_fix', 'color_mv', 'joke_cover', 'skit', 'story', 'custom'];
        assert.deepEqual(values(taskChoices(RULES, null, '')), every);
        assert.deepEqual(values(taskChoices(RULES, 'Singer', '')), every);
    });

    test('match what is typed, and stop at 25', () => {
        assert.deepEqual(values(taskChoices(RULES, 'VA', 'cov')), ['joke_cover']);
        assert.deepEqual(values(taskChoices(RULES, 'VA', 'CUST')), ['custom']);
        assert.deepEqual(values(taskChoices(RULES, 'VA', 'e_c')), ['joke_cover']);
        const tasks = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`t${String(index + 10)}`, 1]));
        const choices = taskChoices({ big: { name: 'Big', tasks } }, 'Big', '');
        assert.equal(choices.length, 25);
        assert.equal(choices[24].value, 't34');
    });
});
