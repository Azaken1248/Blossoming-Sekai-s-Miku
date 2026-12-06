import { describe, test } from 'node:test';
import { NOW, run, seedTask, useCharacterisation } from './harness.js';

const state = useCharacterisation('longLists');
const command = (name, user, options = {}, subcommand = null) =>
    state.world.command(name, { user, options, subcommand });

const seedMembers = (count, fields = () => ({})) =>
    state.User.insertMany(
        Array.from({ length: count }, (_, index) => ({
            discordId: String(300000000000000000n + BigInt(index)),
            username: `member${String(index)}`,
            ...fields(index),
        })),
    );

const embedSizes = (discord) =>
    discord.map(({ kind, payload }) => ({
        kind,
        embeds: payload?.embeds?.map((embed) => ({
            fields: embed.fields?.length ?? 0,
            characters:
                (embed.title?.length ?? 0) +
                (embed.description?.length ?? 0) +
                (embed.footer?.text.length ?? 0) +
                (embed.fields ?? []).reduce((sum, field) => sum + field.name.length + field.value.length, 0),
        })),
    }));

describe('long lists are split at Discord limits', () => {
    test('/strike list shows one page of 20 however many members have strikes', async (t) => {
        await seedMembers(400, (index) => ({ strikes: 1 + (index % 3) }));
        await run(state, command('strike', state.cast.manager, {}, 'list'));
        t.assert.snapshot(embedSizes(state.world.take()));
    });

    test('/checkfree spreads a very long list over several messages', async (t) => {
        await seedMembers(400);
        await run(state, command('checkfree', state.cast.manager));
        t.assert.snapshot(embedSizes(state.world.take()));
    });

    test('/tasks puts more than 25 tasks into a second message and shortens long descriptions', async (t) => {
        const { va } = state.cast;
        for (let index = 0; index < 27; index += 1) {
            await seedTask(state, va, {
                taskName: `Skit ${String(index).padStart(2, '0')}`,
                description: index === 0 ? 'd'.repeat(1000) : '',
                assignedAt: new Date(NOW - index * 1000),
            });
        }
        await run(state, command('tasks', va));
        const discord = state.world.take();
        t.assert.snapshot(
            discord.map(({ kind, payload }) => ({
                kind,
                fields: payload?.embeds?.map((embed) => embed.fields.map(({ name, value }) => [name, value.length])),
            })),
        );
    });
});
