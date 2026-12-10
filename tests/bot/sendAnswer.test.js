import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendAnswer } from '../../Discord/guard.ts';

const recorder = () => {
    const sent = [];
    return {
        sent,
        interaction: {
            editReply: async (message) => sent.push(['edit', message]),
            followUp: async (message) => sent.push(['followUp', message]),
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
