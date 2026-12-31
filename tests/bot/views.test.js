import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EmbedBuilder } from 'discord.js';
import { sameCommands } from '../../Discord/commandSync.ts';
import { commandDefinitions } from '../../Discord/definitions.ts';
import {
    chunkLines,
    clip,
    EMBED_LIMITS,
    intoMessages,
    listFields,
    listWithin,
    paged,
    spreadFields,
} from '../../Discord/views/format.ts';
import { taskRefusal } from '../../Discord/views/approvals.ts';

const frame = () => new EmbedBuilder().setTitle('T').setDescription('D').setFooter({ text: 'F' });

describe('text that must fit a Discord limit', () => {
    test('is cut with an ellipsis only when it is too long', () => {
        assert.equal(clip('abc', 3), 'abc');
        assert.equal(clip('abcd', 3), 'ab…');
        assert.deepEqual(EMBED_LIMITS, {
            title: 256,
            fieldValue: 1024,
            fields: 25,
            characters: 6000,
            embedsPerMessage: 10,
        });
    });

    test('a list too long for a message stops at a whole line and says how many are left', () => {
        assert.equal(listWithin(['aa', 'bb'], 6), 'aa\nbb');
        assert.equal(listWithin(['aa', 'bb', 'c'], 6), 'aa\nbb\n…and 1 more. See them all with `/tasks`');
        assert.equal(listWithin(['aaaaaa', 'b'], 6), '…and 2 more. See them all with `/tasks`');
    });

    test('lines are packed into chunks, and a single line too long for a chunk is cut to fit', () => {
        assert.deepEqual(chunkLines(['aa', 'bb', 'cc'], 6), ['aa\nbb\n', 'cc\n']);
        assert.deepEqual(chunkLines(['x'.repeat(10), 'y'], 6), ['xxxx…\n', 'y\n']);
        assert.deepEqual(chunkLines([]), []);
        assert.deepEqual(listFields('Name', ['a', 'b']), [{ name: 'Name', value: 'a\nb\n' }]);
        assert.deepEqual(
            listFields(
                'Name',
                Array.from({ length: 300 }, () => 'line'),
            ).map(({ name }) => name),
            ['Name', 'Name (Cont.)'],
        );
    });
});

describe('fields spread over embeds', () => {
    test('start a new embed after 25 fields', () => {
        const fields = Array.from({ length: 26 }, (_, index) => ({ name: String(index), value: 'v' }));
        const embeds = spreadFields(frame, fields);
        assert.deepEqual(
            embeds.map((embed) => embed.data.fields.length),
            [25, 1],
        );
        assert.equal(embeds[1].data.title, 'T');
        assert.equal(embeds[0].data.fields[0].inline, false);
    });

    test('start a new embed before passing 6000 characters, counting the frame and an author', () => {
        const big = { name: 'n', value: 'v'.repeat(1023), inline: true };
        const authored = () => frame().setAuthor({ name: 'A' });
        const embeds = spreadFields(authored, [big, big, big, big, big, big]);
        assert.deepEqual(
            embeds.map((embed) => embed.data.fields.length),
            [5, 1],
        );
        assert.equal(embeds[0].data.fields[0].inline, true);
        const fill = [
            ...Array.from({ length: 5 }, () => ({ name: 'n', value: 'v'.repeat(1023) })),
            { name: 'n', value: 'v'.repeat(875) },
        ];
        const counts = (title) =>
            spreadFields(() => new EmbedBuilder().setTitle(title), fill).map((embed) => embed.data.fields.length);
        assert.deepEqual(counts('abcd'), [6]);
        assert.deepEqual(counts('abcde'), [5, 1]);
    });

    test('an embed with no fields is still sent once', () => {
        assert.deepEqual(
            paged(frame, []).map(({ embeds }) => embeds.length),
            [1],
        );
    });
});

describe('embeds grouped into messages', () => {
    test('share a message up to 10 embeds and 6000 characters', () => {
        const small = Array.from({ length: 11 }, () => frame());
        assert.deepEqual(
            intoMessages(small).map(({ embeds }) => embeds.length),
            [10, 1],
        );
        const large = () => new EmbedBuilder().setDescription('d'.repeat(3000));
        assert.deepEqual(
            intoMessages([large(), large(), large()]).map(({ embeds }) => embeds.length),
            [2, 1],
        );
        const over = () => new EmbedBuilder().setDescription('d'.repeat(3001));
        assert.deepEqual(
            intoMessages([over(), over()]).map(({ embeds }) => embeds.length),
            [1, 1],
        );
        assert.deepEqual(intoMessages([]), []);
    });
});

describe('command definitions compared with what Discord holds', () => {
    const wanted = commandDefinitions();
    const asDiscordReturnsThem = (commands) =>
        commands.map((command) => ({
            id: '1',
            application_id: '2',
            version: '3',
            type: 1,
            ...command,
            options: command.options?.map(({ required, autocomplete, ...option }) => ({
                ...option,
                ...(required ? { required } : {}),
                ...(autocomplete ? { autocomplete } : {}),
            })),
        }));

    test('match regardless of order, ids and the defaults Discord leaves out', () => {
        assert.equal(sameCommands(asDiscordReturnsThem([...wanted].reverse()), wanted), true);
        assert.equal(sameCommands([{ name: 'a', description: 'b' }], [{ name: 'a', description: 'b', type: 1 }]), true);
    });

    test('differ on any change a member would see', () => {
        const changed = (edit) => sameCommands(edit(structuredClone(wanted)), wanted);
        assert.equal(sameCommands([], wanted), false);
        assert.equal(
            changed((commands) => {
                commands[0].description = 'new';
                return commands;
            }),
            false,
        );
        assert.equal(
            changed((commands) => {
                commands[0].options[1].autocomplete = false;
                return commands;
            }),
            false,
        );
        const history = (commands) => commands.find(({ name }) => name === 'history');
        assert.equal(
            changed((commands) => {
                history(commands).options[2].choices.pop();
                return commands;
            }),
            false,
        );
        const strike = (commands) => commands.find(({ name }) => name === 'strike');
        assert.equal(
            changed((commands) => {
                strike(commands).options[1].options[1].max_length = 10;
                return commands;
            }),
            false,
        );
        assert.equal(
            changed((commands) => {
                commands[0].type = 2;
                return commands;
            }),
            false,
        );
    });
});

test('a refusal with no words of its own on a request card is left to the general error', () => {
    assert.equal(taskRefusal('TASK_RESOLVED'), '⚠️ That task has already been resolved.');
    assert.equal(taskRefusal('STORE_BROKEN'), undefined);
});
