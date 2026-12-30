import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { describeMember as describeWith } from '../../Utils/domain/description.ts';

const describeMember = (facts) => describeWith(facts, 3);

const facts = (changes = {}) => ({
    username: 'Len',
    strikes: 0,
    isOnHiatus: false,
    tasksCompleted: 0,
    topTaskRoles: [],
    ...changes,
});

describe("Miku's description", () => {
    test('rests a member on hiatus, before anything else', () => {
        assert.equal(
            describeMember(facts({ isOnHiatus: true, strikes: 3, tasksCompleted: 20 })),
            "✨ Len is taking a lil' rest! Miku's saving up the spotlight for their next grand entrance~ 💙",
        );
    });

    test('cheers on a member one strike from the limit', () => {
        const cheer = '💫 Len has so much potential! Miku believes in you and your amazing comeback story~ ⭐';
        assert.equal(describeMember(facts({ strikes: 2, tasksCompleted: 20 })), cheer);
        assert.notEqual(describeMember(facts({ strikes: 1 })), cheer);
        assert.equal(describeWith(facts({ strikes: 1 }), 2), cheer);
    });

    test('calls fifteen finished tasks a superstar', () => {
        const star = '🎵 Len is a Sekai superstar! Your consistent magic keeps the whole vibe alive~ ✨💖';
        assert.equal(describeMember(facts({ tasksCompleted: 15, topTaskRoles: ['VA'] })), star);
        assert.notEqual(describeMember(facts({ tasksCompleted: 14 })), star);
    });

    test('names up to two roles, with the right article', () => {
        assert.equal(
            describeMember(facts({ topTaskRoles: ['VA', 'Editor', 'Mixer'] })),
            '🌸 Len shines brightest as a VA & Editor creator! Miku adores your dedication~ 💚',
        );
        assert.equal(
            describeMember(facts({ topTaskRoles: ['Editor'] })),
            '🌸 Len shines brightest as an Editor creator! Miku adores your dedication~ 💚',
        );
        assert.equal(
            describeMember(facts({ topTaskRoles: ['artist'] })),
            '🌸 Len shines brightest as an artist creator! Miku adores your dedication~ 💚',
        );
        assert.equal(
            describeMember(facts({ topTaskRoles: ['Mixer & Editor'] })),
            '🌸 Len shines brightest as a Mixer & Editor creator! Miku adores your dedication~ 💚',
        );
    });

    test('encourages someone just starting', () => {
        assert.equal(
            describeMember(facts()),
            "🌟 Len is growing brighter every day! Miku can't wait to see what magic you'll create~ 💫",
        );
    });
});
