import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BaseChannel, Client, MessagePayload } from 'discord.js';
import { sendAnswer } from '../../Discord/guard.ts';
import { MEMBER_MENTIONS } from '../../Discord/mentions.ts';
import { reportCommandFailure, reportComponentFailure } from '../../Discord/privateReplies.ts';
import { privately } from '../../Discord/views/private.ts';

const recorder = () => {
    const sent = [];
    return {
        sent,
        interaction: {
            editReply: async (message) => sent.push(['edit', message]),
            followUp: async (message) => sent.push(['followUp', message]),
            deleteReply: async () => sent.push(['delete']),
        },
    };
};

test('edits the first message in and sends the rest as follow-ups, in order', async () => {
    const { sent, interaction } = recorder();
    await sendAnswer(interaction, [{ content: 'one' }, { content: 'two' }, { content: 'three' }]);
    assert.deepEqual(sent, [
        ['edit', { content: 'one' }],
        ['followUp', { content: 'two' }],
        ['followUp', { content: 'three' }],
    ]);
});

test('a single answer is one edit', async () => {
    const { sent, interaction } = recorder();
    await sendAnswer(interaction, { content: 'only' });
    assert.deepEqual(sent, [['edit', { content: 'only' }]]);
});

test('a private answer removes the public placeholder and is shown to the asker alone', async () => {
    const { sent, interaction } = recorder();
    await sendAnswer(interaction, privately({ content: 'no such task' }));
    assert.deepEqual(sent, [['delete'], ['followUp', { content: 'no such task', flags: 64 }]]);
});

test('a private answer still arrives when the placeholder cannot be removed', async () => {
    const { sent, interaction } = recorder();
    interaction.deleteReply = () => Promise.reject(new Error('Unknown message'));
    await sendAnswer(interaction, privately({ content: 'no such task' }));
    assert.deepEqual(sent, [['followUp', { content: 'no such task', flags: 64 }]]);
});

test('a text answer is public', async () => {
    const { sent, interaction } = recorder();
    await sendAnswer(interaction, 'plain');
    assert.deepEqual(sent, [['edit', 'plain']]);
});

test('a failure notice that Discord refuses too is logged, not thrown', async () => {
    const refused = () => Promise.reject(new Error('Unknown interaction'));
    const interaction = { deferred: true, replied: false, deleteReply: refused, followUp: refused, reply: refused };
    await reportCommandFailure(interaction);
    await reportComponentFailure(interaction);
    await reportComponentFailure({ ...interaction, deferred: false });
});

test('a member can be pinged, a role or everyone cannot', () => {
    const client = new Client({ intents: [], allowedMentions: MEMBER_MENTIONS });
    const channel = Object.assign(Object.create(BaseChannel.prototype), { client });
    const { body } = MessagePayload.create(channel, '@everyone @here <@&1> <@2>').resolveBody();
    assert.deepEqual(body.allowed_mentions, { parse: ['users'] });
    client.destroy();
});
