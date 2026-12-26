import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../support/guild.js';
import { captureLogs } from '../support/logs.js';
import { beforeQuery } from './boundaryHelpers.js';
import { DAY, NOW, PAUSED, run, seedTask, useCharacterisation } from './harness.js';

const state = useCharacterisation('request_cards');
const APPROVALS = config.APPROVAL_CHANNEL_ID;

const send = (name, user, options = {}) => {
    state.cooldowns.clear();
    return run(state, state.world.command(name, { user, options, subcommand: null }));
};
const press = (customId, user) => run(state, state.world.button(customId, { user }));
const requests = () => state.TaskRequest.find({}).sort({ _id: 1 }).lean();
const statuses = async () => (await requests()).map(({ status }) => status);
const taskNow = (task) => state.Assignment.findById(task._id).lean();
const seen = () => state.world.take().map(({ kind, target, payload }) => ({ kind, target, content: payload?.content }));
const cards = (entries) => entries.filter(({ kind, target }) => kind === 'channelSend' && target === APPROVALS);
const reply = (entries) => entries.findLast(({ kind }) => ['editReply', 'followUp'].includes(kind)).content;
const toMember = (entries) => entries.filter(({ kind, target }) => kind === 'channelSend' && target !== APPROVALS);
const audited = async () => {
    const { default: AuditEvent } = await import('../../DB/Schemas/auditEvent.ts');
    return (await AuditEvent.find({}).sort({ _id: 1 }).lean()).map(({ action }) => action);
};
const askedOnce = async (name, options) => {
    const task = await seedTask(state, state.cast.va, { taskName: 'Skit' });
    await send(name, state.cast.va, options);
    const [request] = await requests();
    return { task, request, id: String(request._id), first: seen() };
};
const channel = () => state.world.guild.channels.cache.get(APPROVALS);
const setRequest = (fields) => state.TaskRequest.updateMany({}, fields);

describe('asking again while a request is waiting', () => {
    test('/submit posts one card and says it is waiting', async () => {
        const { first, request } = await askedOnce('submit');
        assert.equal(cards(first).length, 1);
        assert.ok(request.messageId);
        await send('submit', state.cast.va);
        const again = seen();
        assert.equal(cards(again).length, 0);
        assert.equal(
            reply(again),
            "⏳ **Skit** is already waiting for review, so I didn't send it again. Hang tight~ ♪",
        );
        assert.deepEqual(await statuses(), ['pending']);
    });

    test('/extension keeps the first reason', async () => {
        await askedOnce('extension', { reason: 'Exams' });
        await send('extension', state.cast.va, { reason: 'Another' });
        const again = seen();
        assert.equal(cards(again).length, 0);
        assert.equal(
            reply(again),
            '⏳ An extension for **Skit** is already waiting for an answer, so I kept your first request. Hang tight~ ♪',
        );
        assert.equal((await requests())[0].reason, 'Exams');
    });

    test('the task menu counts those already waiting', async () => {
        const { task } = await askedOnce('submit');
        const other = await seedTask(state, state.cast.va, { taskName: 'Other' });
        const pick = (...tasks) =>
            run(
                state,
                state.world.stringSelect(`submit_select_${state.cast.va.id}`, {
                    user: state.cast.va,
                    values: tasks.map(({ _id }) => String(_id)),
                }),
            );
        await pick(task);
        const waiting = "⏳ 1 task(s) already waiting for review, so I didn't send them again~";
        assert.equal(reply(seen()), waiting);
        await pick(task, other);
        const both = seen();
        assert.equal(cards(both).length, 1);
        assert.equal(reply(both), `✅ Successfully sent 1 task(s) for review! Keep up the amazing work~ ♪\n${waiting}`);
    });

    test('a card someone deleted is posted again for the same request', async () => {
        const { request } = await askedOnce('submit');
        channel().messages.forget(request.messageId);
        await send('submit', state.cast.va);
        assert.equal(cards(seen()).length, 1);
        const [now, ...rest] = await requests();
        assert.deepEqual([String(now._id), rest.length], [String(request._id), 0]);
        assert.notEqual(now.messageId, request.messageId);
    });

    test('a card that cannot be checked counts as still there', async (t) => {
        await askedOnce('submit');
        t.mock.method(channel().messages, 'fetch', async () => {
            throw Object.assign(new Error('Missing Access'), { code: 50001 });
        });
        await send('submit', state.cast.va);
        assert.equal(cards(seen()).length, 0);
    });

    test('a request whose card was never recorded gets one, except in its first minute', async () => {
        await askedOnce('submit');
        await setRequest({ $unset: { messageId: '' } });
        await send('submit', state.cast.va);
        assert.equal(cards(seen()).length, 0);
        await setRequest({ $set: { requestedAt: new Date(NOW - 60 * 1000) } });
        await send('submit', state.cast.va);
        assert.equal(cards(seen()).length, 1);
        assert.ok((await requests())[0].messageId);
    });

    test('keeps the request when the approval channel cannot be reached', async (t) => {
        await askedOnce('submit');
        const { channels } = state.world.guild;
        t.mock.method(channels.cache, 'get', () => undefined);
        t.mock.method(channels, 'fetch', async () => {
            throw new Error('Missing Access');
        });
        await send('submit', state.cast.va);
        assert.match(reply(seen()), /couldn't reach the approval channel/);
        assert.deepEqual(await statuses(), ['pending']);
    });

    test('a request older than its buttons is replaced by a new one', async () => {
        await askedOnce('submit');
        await setRequest({ $set: { requestedAt: new Date(NOW - 14 * DAY - 1) } });
        await send('submit', state.cast.va);
        assert.equal(cards(seen()).length, 1);
        assert.deepEqual(await statuses(), ['expired', 'pending']);
    });
});

describe('deciding a request', () => {
    test('a second card cannot extend twice, and shows who decided', async () => {
        const { task, id } = await askedOnce('extension', { reason: 'Exams' });
        const { manager, owner } = state.cast;
        await press(`extension_approve_${id}`, manager);
        const { deadline } = await taskNow(task);
        seen();
        await press(`extension_approve_${id}`, owner);
        const second = seen();
        assert.equal(reply(second), `✅ Extension approved by <@${manager.id}>`);
        assert.deepEqual(toMember(second), []);
        const after = await taskNow(task);
        assert.deepEqual([after.deadline, after.extensionCount], [deadline, 1]);
    });

    test('a card from before this version, which names the task, follows the same rule', async () => {
        const { task } = await askedOnce('extension', { reason: 'Exams' });
        const { manager, owner } = state.cast;
        await press(`extension_deny_${task._id}`, manager);
        seen();
        await press(`extension_approve_${task._id}`, owner);
        assert.equal(reply(seen()), `❌ Extension denied by <@${manager.id}>`);
        assert.equal((await taskNow(task)).extensionCount, 0);
    });

    test('denying after the approval tells the member nothing and records nothing', async () => {
        const { id } = await askedOnce('submit');
        const { owner } = state.cast;
        await press(`submit_approve_${id}`, owner);
        seen();
        const before = await audited();
        await press(`submit_deny_${id}`, owner);
        const second = seen();
        assert.equal(reply(second), `✅ Submission approved by <@${owner.id}>`);
        assert.deepEqual(toMember(second), []);
        assert.deepEqual(await audited(), before);
    });

    test('two people pressing at once decide once', async () => {
        const { task, id } = await askedOnce('extension', { reason: 'Exams' });
        const { manager, owner } = state.cast;
        await Promise.all([press(`extension_approve_${id}`, manager), press(`extension_approve_${id}`, owner)]);
        const entries = seen();
        const [{ decidedBy }] = await requests();
        assert.deepEqual(
            entries.filter(({ kind }) => kind === 'editReply').map(({ content }) => content),
            Array(2).fill(`✅ Extension approved by <@${decidedBy}>`),
        );
        assert.equal(toMember(entries).length, 2);
        assert.equal((await taskNow(task)).extensionCount, 1);
        assert.deepEqual(await audited(), ['extension.approved']);
    });

    test('a request withdrawn while someone presses closes the card and changes nothing', async (t) => {
        const { task, id } = await askedOnce('submit');
        beforeQuery(t, state.TaskRequest, 'findOneAndUpdate', 1, () => state.TaskRequest.deleteMany({}));
        await press(`submit_approve_${id}`, state.cast.owner);
        const entries = seen();
        assert.equal(reply(entries), '⚠️ That request is closed.');
        assert.deepEqual([toMember(entries), (await taskNow(task)).status], [[], 'PENDING']);
    });

    test('a denied request can be asked again, with a new card', async () => {
        const { id } = await askedOnce('submit');
        await press(`submit_deny_${id}`, state.cast.owner);
        seen();
        await send('submit', state.cast.va);
        assert.equal(cards(seen()).length, 1);
        assert.deepEqual(await statuses(), ['denied', 'pending']);
    });

    test('denying a task finished elsewhere closes the card without telling the member', async () => {
        const { task, id } = await askedOnce('submit');
        await state.Assignment.updateOne({ _id: task._id }, { $set: { status: 'COMPLETED' } });
        await press(`submit_deny_${id}`, state.cast.owner);
        const entries = seen();
        assert.equal(reply(entries), '⚠️ That task has already been resolved.');
        assert.deepEqual(toMember(entries), []);
        assert.deepEqual([await statuses(), await audited()], [['closed'], []]);
    });

    test('a card closed because the task is paused leaves the member free to ask again', async () => {
        const { task, id } = await askedOnce('extension', { reason: 'Exams' });
        await state.Assignment.updateOne({ _id: task._id }, { $set: PAUSED });
        await press(`extension_approve_${id}`, state.cast.manager);
        assert.match(reply(seen()), /paused for a hiatus/);
        assert.deepEqual(await statuses(), ['closed']);
        await state.Assignment.updateOne(
            { _id: task._id },
            { $set: { deadline: new Date(NOW + DAY), pausedAt: null } },
        );
        await send('extension', state.cast.va, { reason: 'Back now' });
        assert.equal(cards(seen()).length, 1);
        assert.deepEqual(await statuses(), ['closed', 'pending']);
    });
});

describe('when the task goes away', () => {
    test('/removetask closes the card, and a late press says so', async () => {
        const { id, request } = await askedOnce('submit');
        const { owner, va } = state.cast;
        await send('removetask', owner, { user: va, task: 'Skit' });
        assert.deepEqual(
            seen().filter(({ kind }) => kind === 'messageEdit'),
            [
                {
                    kind: 'messageEdit',
                    target: `${APPROVALS}/${request.messageId}`,
                    content: `🗑️ Closed: <@${owner.id}> removed the task.`,
                },
            ],
        );
        assert.deepEqual(await statuses(), ['closed']);
        await press(`submit_approve_${id}`, owner);
        assert.equal(reply(seen()), '⚠️ That request is closed.');
    });

    test('/deboard closes every waiting card of the member', async () => {
        await askedOnce('submit');
        await send('extension', state.cast.va, { reason: 'Exams' });
        seen();
        const { owner, va } = state.cast;
        await send('deboard', owner, { user: va });
        assert.deepEqual(
            seen()
                .filter(({ kind }) => kind === 'messageEdit')
                .map(({ content }) => content),
            Array(2).fill(`👋 Closed: <@${owner.id}> deboarded the member.`),
        );
        assert.deepEqual(await statuses(), ['closed', 'closed']);
    });

    test('/removetask closes a request that has no recorded card', async () => {
        await askedOnce('submit');
        await setRequest({ $unset: { messageId: '' } });
        await send('removetask', state.cast.owner, { user: state.cast.va, task: 'Skit' });
        assert.deepEqual(
            seen().filter(({ kind }) => kind === 'messageEdit'),
            [],
        );
        assert.deepEqual(await statuses(), ['closed']);
    });

    test('a card that cannot be edited is logged and the command still finishes', async (t) => {
        const { request } = await askedOnce('submit');
        channel().messages.forget(request.messageId);
        const logs = captureLogs(t);
        await send('removetask', state.cast.owner, { user: state.cast.va, task: 'Skit' });
        assert.deepEqual(
            logs.lines
                .filter(({ event }) => event === 'card.close_failed')
                .map(({ level, messageId }) => [level, messageId]),
            [['warn', request.messageId]],
        );
        assert.match(reply(seen()), /Skit/);
    });

    test('a channel that cannot be reached does not stop the command', async (t) => {
        await askedOnce('submit');
        const { channels } = state.world.guild;
        t.mock.method(channels.cache, 'get', () => undefined);
        t.mock.method(channels, 'fetch', async () => {
            throw new Error('Missing Access');
        });
        await send('removetask', state.cast.owner, { user: state.cast.va, task: 'Skit' });
        assert.match(reply(seen()), /Skit/);
        assert.deepEqual(await statuses(), ['closed']);
    });

    test('a task deleted another way closes the card on the next press', async () => {
        const { task, id } = await askedOnce('submit');
        await state.Assignment.deleteOne({ _id: task._id });
        await press(`submit_approve_${id}`, state.cast.owner);
        assert.equal(reply(seen()), '⚠️ That task no longer exists.');
        assert.deepEqual(await statuses(), ['closed']);
    });
});
