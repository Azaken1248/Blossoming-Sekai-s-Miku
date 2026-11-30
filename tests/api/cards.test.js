import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { escapeHtml, escapeXml, stripEmojis, wrapText } from '../../Cards/text.ts';
import { drawIdCard, fitChips, fitName, joinedText } from '../../Cards/idCard.ts';
import { drawProfileCard } from '../../API/cards/profileCard.ts';
import { redirectPage, sharePage } from '../../API/cards/sharePages.ts';
import { createStickerPicker, stickerFile, stickerImage } from '../../Cards/stickers.ts';

describe('text', () => {
    test('escapes every XML and HTML special character', () => {
        assert.equal(
            escapeXml(`<a href="x">Tom & 'Jerry'</a>`),
            '&lt;a href=&quot;x&quot;&gt;Tom &amp; &apos;Jerry&apos;&lt;/a&gt;',
        );
        assert.equal(
            escapeHtml(`<a href="x">Tom & 'Jerry'</a>`),
            '&lt;a href=&quot;x&quot;&gt;Tom &amp; &#039;Jerry&#039;&lt;/a&gt;',
        );
        assert.equal(escapeXml('&lt;'), '&amp;lt;');
    });
    test('strips emoji and trims', () => {
        assert.equal(stripEmojis(' 🌸 Miku ❤️ '), 'Miku');
    });
    test('wraps at the last space before the limit', () => {
        assert.deepEqual(wrapText('short', 10), ['short', '']);
        assert.deepEqual(wrapText('one two three', 8), ['one two', 'three']);
    });
    test('cuts a word with no space and shortens a long second line', () => {
        assert.deepEqual(wrapText('abcdefghij', 4), ['abcd', 'fghij'.slice(0, 1) + '...']);
        assert.deepEqual(wrapText('aaaa bbbbbbbbbb', 6), ['aaaa', 'bbb...']);
    });
});

const ARCHITECT = '1213817849693478972';
const FOUNDER = '657310325925740561';
const QUOTED = '383329758697750528';

const card = (changes = {}) => ({
    discordId: '1',
    username: 'Miku',
    avatarUrl: null,
    isOnHiatus: false,
    strikes: 0,
    joinedAt: '2026-01-05T00:00:00.000Z',
    description: 'short',
    serverRoles: [],
    workRoles: [],
    tasksCompleted: 0,
    ...changes,
});

const idCard = (changes = {}, images = { avatar: 'data:avatar', decor: 'data:decor' }) =>
    drawIdCard(card(changes), images);

describe('id card', () => {
    test('draws the avatar, sticker, name, id, quote, counts and join date', () => {
        const svg = idCard({ tasksCompleted: 12 });
        assert.match(svg, /href="data:avatar" clip-path="url\(#avatarClip\)"/);
        assert.match(svg, /href="data:decor"/);
        assert.match(svg, /class="title">Miku</);
        assert.match(svg, /class="subtitle">@1</);
        assert.match(svg, /y="151" class="quote">short</);
        assert.doesNotMatch(svg, /y="169"/);
        assert.match(svg, /class="value" fill="#94e2d5">12</);
        assert.match(svg, />1\/5\/2026</);
        assert.match(svg, /font-family: 'Inter'/);
        assert.match(svg, /font-family: 'JetBrains Mono'/);
    });

    test('a two-line quote, and every role as a chip until the row is full', () => {
        const svg = idCard({
            description: 'word '.repeat(20),
            serverRoles: ['Owner', 'VA', 'Editor', 'Mixer', 'Translyricist', 'Bot Dev', 'Lyricist'],
            workRoles: ['VA'],
        });
        assert.match(svg, /y="142" class="quote">/);
        assert.match(svg, /y="160" class="quote">/);
        assert.match(svg, />Translyricist</);
        assert.doesNotMatch(svg, />Bot Dev</);
        assert.match(svg, />\+2</);
    });

    test('shows status and strikes as the website does', () => {
        assert.match(idCard(), />Active</);
        assert.match(idCard(), />Clean Record</);
        assert.match(idCard({ isOnHiatus: true }), />On Hiatus</);
        assert.match(idCard({ strikes: 1 }), />1 Strike</);
        assert.match(idCard({ strikes: 3 }), />3 Strikes</);
    });

    test('adds flair and the custom quote for the people who have them', () => {
        assert.match(idCard({ discordId: ARCHITECT }), />ARCHITECT</);
        assert.match(idCard({ discordId: FOUNDER }), />FOUNDER</);
        assert.match(idCard({ discordId: QUOTED }), /My confusion has expanded/);
    });

    test('fills in missing roles, an unknown join date and a missing name', () => {
        const svg = idCard({ joinedAt: null, username: '' });
        assert.match(svg, />Member</);
        assert.match(svg, /class="chip" text-anchor="middle">-</);
        assert.match(svg, />Unknown</);
        assert.match(svg, />Unknown User</);
        assert.match(idCard({ joinedAt: 'not a date' }), />Unknown</);
    });

    test('drops emoji and escapes what it draws', () => {
        const svg = idCard({ username: 'Miku 🌸 <b>', description: '✨ hi & bye', serverRoles: ['🎵', 'VA'] });
        assert.match(svg, />Miku {2}&lt;b&gt;</);
        assert.match(svg, />hi &amp; bye</);
        assert.doesNotMatch(svg, />🎵</);
    });

    test('cuts a name that would run under the sticker, counting wide characters wider', () => {
        assert.equal(fitName('Miku Fan'), 'Miku Fan');
        assert.equal(fitName('Len Kagamine the Second'), 'Len Kagamine t...');
        assert.equal(fitName('がくぽ Len Kagamine the Second'), 'がくぽ Len Kaga...');
        assert.equal(fitName('ab', 10), '...');
    });

    test('fits chips into the row, keeping room for the count of the rest', () => {
        assert.deepEqual(fitChips(['VA', 'Editor'], 402), ['VA', 'Editor']);
        assert.deepEqual(fitChips(['a'.repeat(30), 'b'.repeat(30)], 402), ['a'.repeat(30), '+1']);
        assert.deepEqual(fitChips(['a'.repeat(60)], 402), ['+1']);
        assert.deepEqual(fitChips([], 402), []);
    });

    test('formats the join date in UTC as the website does', () => {
        assert.equal(joinedText('2026-01-05T23:30:00.000Z'), '1/5/2026');
        assert.equal(joinedText(new Date('2026-12-31T00:00:00.000Z')), '12/31/2026');
        assert.equal(joinedText(undefined), 'Unknown');
    });
});

describe('profile card', () => {
    test('falls back for every missing field', () => {
        const svg = drawProfileCard({ discordId: '', username: '' }, {}, []);
        assert.match(svg, /aria-label="Unknown User profile card"/);
        assert.match(svg, /ID: unknown/);
        assert.match(svg, /Server Roles: Crew Member/);
        assert.match(svg, /Work Roles: No task role data/);
        assert.match(svg, /seed=miku/);
        assert.match(svg, /Joined: Unknown/);
        assert.match(svg, /Strikes: 0/);
        assert.match(svg, /Tasks Done: 0/);
        assert.match(svg, />This teammate keeps adding sparkles to Sekai!</);
        assert.doesNotMatch(svg, /<image x="930"/);
        assert.match(drawProfileCard({ discordId: '' }, {}, []), /seed=Miku%20Fan/);
    });
    test('uses the stored roles, the stored picture and the name as a seed', () => {
        const stored = drawProfileCard({ discordId: '', username: 'va', roles: ['VA'], profileImageUrl: 'p' }, {}, [
            's',
        ]);
        assert.match(stored, /Server Roles: VA/);
        assert.match(stored, /href="p"/);
        assert.match(stored, /<image x="930"/);
        assert.doesNotMatch(stored, /<image x="1010"/);
        assert.match(stored, />va keeps adding sparkles/);
        assert.match(drawProfileCard({ discordId: '', username: 'va' }, {}, []), /seed=va/);
    });
    test('prefers the live roles, the avatar and the description', () => {
        const svg = drawProfileCard(
            {
                discordId: '7',
                username: 'va',
                actualRoles: ['A', 'B', 'C'],
                roles: ['X'],
                avatarUrl: 'a',
                mikuDescription: 'hi',
                strikes: 2,
                isOnHiatus: true,
                joinedAt: '2026-01-10',
            },
            { tasksCompleted: 4, topTaskRoles: ['T'] },
            ['s1', 's2'],
        );
        assert.match(svg, /Server Roles: A • B</);
        assert.match(svg, /Work Roles: T</);
        assert.match(svg, /href="a"/);
        assert.match(svg, />hi</);
        assert.match(svg, />On Hiatus</);
        assert.match(svg, /Strikes: 2/);
        assert.match(svg, /Tasks Done: 4/);
        assert.match(svg, /<image x="1010"/);
    });
});

describe('share pages', () => {
    test('the redirect page falls back for missing fields', () => {
        const html = redirectPage({ discordId: '1' }, 'https://web', 'n1');
        assert.match(html, /Sekai User's Sekai Profile/);
        assert.match(html, /Roles: Crew Member/);
        assert.match(html, /Strikes: 0\/3/);
        assert.match(html, /#94e2d5/);
        assert.match(html, /url=https:\/\/web\/profile\/1"/);
        assert.match(html, /href="https:\/\/web\/profile\/1">/);
        assert.match(html, /<style nonce="n1">/);
        assert.doesNotMatch(html, /style="/);
    });
    test('the redirect page shows strikes in red', () => {
        const html = redirectPage(
            { discordId: '1', username: 'va', strikes: 1, roles: ['VA'], tasksCompleted: 2 },
            'w',
            'n',
        );
        assert.match(html, /#f38ba8/);
        assert.match(html, /Roles: VA/);
        assert.match(html, /Tasks Completed: 2/);
    });
    test('the share page falls back for missing fields', () => {
        const html = sharePage({ discordId: '1' }, 'https://api', 'https://web', 'n2');
        assert.match(html, /<style nonce="n2">/);
        assert.doesNotMatch(html, /style="/);
        assert.match(html, /content="https:\/\/api\/api\/v1\/users\/1\/card\.png"/);
        assert.match(html, /<a href="https:\/\/web\/profile\/1">/);
        assert.match(html, /Sekai User • Blossoming Sekai Profile/);
        assert.match(html, /User • 0 tasks done • Active • 0 strike\(s\) • Miku-approved teammate!/);
        assert.match(html, /<div class="title">Sekai User<\/div>/);
    });
});

describe('stickers', () => {
    test('a named sticker is read from the card folder, and a missing one is empty', () => {
        assert.match(stickerImage('PNG 1.png'), /^data:image\/png;base64,iVBOR/);
        assert.equal(stickerImage('PNG 0.png'), '');
        assert.equal(stickerFile('PNG 1.png').subarray(1, 4).toString(), 'PNG');
        assert.equal(stickerFile('PNG 0.png').length, 0);
    });
    test('no folder means no stickers', () => {
        assert.deepEqual(createStickerPicker(path.join(os.tmpdir(), 'no-such-sticker-folder'))(), []);
    });
    test('skips a sticker that cannot be read and picks in shuffled order', () => {
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'stickers-'));
        fs.writeFileSync(path.join(folder, 'PNG 1.png'), 'one');
        fs.writeFileSync(path.join(folder, 'PNG 2.png'), 'two');
        fs.mkdirSync(path.join(folder, 'PNG 3.png'));
        fs.writeFileSync(path.join(folder, 'other.png'), 'x');
        const pick = createStickerPicker(folder, () => 0);
        assert.deepEqual(pick(3).sort(), ['data:image/png;base64,b25l', 'data:image/png;base64,dHdv']);
        const defaults = createStickerPicker(folder)();
        assert.ok(defaults.length <= 2 && defaults.every((uri) => uri.startsWith('data:image/png;base64,')));
        fs.rmSync(folder, { recursive: true });
    });
});
