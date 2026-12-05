import { describe, mock, test } from 'node:test';
import { config } from '../support/guild.js';
import {
    DAY,
    GENERAL_CHANNEL_ID,
    NOW,
    ROLE,
    recording,
    run,
    seedTask,
    setUser,
    useCharacterisation,
    BULK_ID,
} from './harness.js';

const state = useCharacterisation('behaviour');
const command = (name, user, options = {}, subcommand = null) =>
    state.world.command(name, { user, options, subcommand });
const click = (customId, user, message = {}) => state.world.button(customId, { user, message });
const suggest = (name, user, focused, options = {}) =>
    state.world.autocomplete(name, { user, options, focused: { name: focused[0], value: focused[1] } });

const requestHiatus = async (user, reason = 'Exams') => {
    await run(state, command('hiatus', user, { reason }));
    const request = await state.HiatusRequest.findOne({ discordId: user.id });
    state.world.take();
    return request._id.toString();
};

const hideApprovalChannelFromCache = (t) => {
    const { channels } = state.world.guild;
    const approval = channels.cache.get(config.APPROVAL_CHANNEL_ID);
    const get = channels.cache.get.bind(channels.cache);
    t.mock.method(channels.cache, 'get', (id) => (id === config.APPROVAL_CHANNEL_ID ? undefined : get(id)));
    t.mock.method(channels, 'fetch', async (id) => {
        state.world.record('channelFetch', id, null);
        return approval;
    });
};

describe('approval buttons expire after 14 days', () => {
    test('a press on an older request is refused privately and its buttons are removed', async (t) => {
        const { owner, va } = state.cast;
        const task = await seedTask(state, va, { taskName: 'Old skit' });
        await run(state, click(`submit_approve_${task._id}`, owner, { createdTimestamp: NOW - 15 * DAY }));
        t.assert.snapshot(await recording(state));
    });

    test('a press just inside the 14 days still decides the request', async (t) => {
        const { owner, va } = state.cast;
        const task = await seedTask(state, va, { taskName: 'Recent skit' });
        await run(state, click(`submit_deny_${task._id}`, owner, { createdTimestamp: NOW - 14 * DAY }));
        t.assert.snapshot(await recording(state));
    });

    test('an expired message whose buttons cannot be removed is still refused, and the failure logged', async (t) => {
        const message = {
            createdTimestamp: NOW - 20 * DAY,
            edit: async () => {
                throw new Error('Unknown Message');
            },
        };
        await run(state, click('extension_approve_0123456789abcdef01234567', state.cast.manager, message));
        t.assert.snapshot({ ...(await recording(state)), logs: state.bot.logs.events() });
    });
});

describe('the approval channel is fetched when it is not cached', () => {
    test('/submit reaches an uncached approval channel', async (t) => {
        hideApprovalChannelFromCache(t);
        await seedTask(state, state.cast.va, { taskName: 'Fetched skit' });
        await run(state, command('submit', state.cast.va));
        t.assert.snapshot(await recording(state));
    });

    test('/submit and /extension tell the member when the approval channel cannot be reached', async (t) => {
        state.world.channels.delete(config.APPROVAL_CHANNEL_ID);
        await seedTask(state, state.cast.va, { taskName: 'Stranded skit' });
        await run(state, command('submit', state.cast.va));
        await run(state, command('extension', state.cast.va, { reason: 'Sick' }));
        t.assert.snapshot(await recording(state));
    });

    test('/hiatus withdraws a request that cannot reach the approval channel', async (t) => {
        state.world.channels.delete(config.APPROVAL_CHANNEL_ID);
        await run(state, command('hiatus', state.cast.va, { reason: 'Exams' }));
        t.assert.snapshot(await recording(state));
    });

    test('picking tasks to submit counts the ones that could not be sent', async (t) => {
        state.world.channels.delete(config.APPROVAL_CHANNEL_ID);
        const { va } = state.cast;
        const one = await seedTask(state, va, { taskName: 'First' });
        const two = await seedTask(state, va, { taskName: 'Second' });
        await run(
            state,
            state.world.stringSelect(`submit_select_${va.id}`, {
                user: va,
                values: [one._id.toString(), two._id.toString(), '0123456789abcdef01234567'],
            }),
        );
        t.assert.snapshot(await recording(state));
    });
});

describe('role and task suggestions', () => {
    test("/assign lists the member's own roles first, marked, then the rest", async (t) => {
        const { owner, editor } = state.cast;
        await run(state, suggest('assign', owner, ['role', ''], { user: editor }));
        t.assert.snapshot(state.world.take());
    });

    test('a role outside the crew, such as Bot Dev, is marked as theirs too', async (t) => {
        const [botDev] = Object.entries(config.RULES).find(([, rule]) => rule.name === 'BOT DEV');
        const dev = state.world.createUser({ id: '100000000000000009', username: 'dev.one' });
        state.world.addMember(dev, { roles: [botDev, ROLE.VA] });
        await run(state, suggest('assign', state.cast.owner, ['role', ''], { user: dev }));
        const [{ payload }] = state.world.take();
        t.assert.snapshot(JSON.parse(payload.content).slice(0, 3));
    });

    test('typing narrows the roles, and a member outside the server gets no own roles', async (t) => {
        const { owner, stranger, va } = state.cast;
        await run(state, suggest('assign', owner, ['role', 'ix'], { user: va }));
        await run(state, suggest('assign', owner, ['role', 'va'], { user: stranger }));
        await run(state, suggest('assign', owner, ['role', ''], {}));
        t.assert.snapshot(state.world.take());
    });

    test('/bulkassign lists every role alphabetically', async (t) => {
        await run(state, suggest('bulkassign', state.cast.owner, ['role', '']));
        t.assert.snapshot(state.world.take());
    });

    test("the task option lists the chosen role's tasks and Custom, or every task for an unknown role", async (t) => {
        const { owner } = state.cast;
        await run(state, suggest('assign', owner, ['task', ''], { role: 'editor' }));
        await run(state, suggest('assign', owner, ['task', 'cov'], { role: 'SVA' }));
        await run(state, suggest('assign', owner, ['task', ''], { role: 'nobody' }));
        await run(state, suggest('assign', owner, ['name', 'x'], { role: 'VA' }));
        t.assert.snapshot(state.world.take());
    });

    test('a suggestion that cannot be sent is logged and goes no further', async (t) => {
        const interaction = suggest('assign', state.cast.owner, ['role', '']);
        interaction.respond = async () => {
            throw new Error('Unknown interaction');
        };
        await run(state, interaction);
        t.assert.snapshot({ discord: state.world.take(), logs: state.bot.logs.events() });
    });

    test('a typed role that does not exist is refused with how to pick one', async (t) => {
        await run(state, command('assign', state.cast.owner, { user: state.cast.va, role: 'Singer', task: 'skit' }));
        t.assert.snapshot(await recording(state));
    });
});

describe('failed direct messages', () => {
    test('/bulkassign names the members it could not DM', async (t) => {
        const { owner, va } = state.cast;
        const closed = state.world.createUser({ id: '100000000000000008', username: 'closed.dms', dmFails: true });
        state.world.addMember(closed, { roles: [ROLE.VA] });
        await run(state, command('bulkassign', owner, { role: 'VA', task: 'skit' }));
        state.world.take();
        await run(state, state.world.userSelect(`bulkassign_select_${BULK_ID}`, { user: owner, users: [va, closed] }));
        t.assert.snapshot({ ...(await recording(state)), logs: state.bot.logs.events() });
    });

    test('/strike tells the moderator when the demotion DM could not be sent', async (t) => {
        const { manager, quiet } = state.cast;
        await setUser(state, quiet, { strikes: 2 });
        await run(state, command('strike', manager, { user: quiet, reason: 'Missed three' }, 'add'));
        t.assert.snapshot(await recording(state));
    });
});

describe('long lists are split at Discord limits', () => {
    test('/strike list spreads many members over fields and messages', async (t) => {
        for (let index = 0; index < 400; index += 1) {
            await state.User.create({
                discordId: String(300000000000000000n + BigInt(index)),
                username: `member${String(index)}`,
                strikes: 1 + (index % 3),
            });
        }
        await run(state, command('strike', state.cast.manager, {}, 'list'));
        const discord = state.world.take();
        t.assert.snapshot(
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
            })),
        );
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

describe('read commands have a cooldown per member', () => {
    test('a second /profile within 10 seconds is refused privately, and allowed after', async (t) => {
        const { va } = state.cast;
        await run(state, command('profile', va));
        state.world.take();
        await run(state, command('profile', va));
        const refused = state.world.take();
        mock.timers.setTime(NOW + 10_000);
        await run(state, command('profile', va));
        const allowed = state.world.take().map(({ kind }) => kind);
        t.assert.snapshot({ refused, allowed });
    });

    test('/card waits 30 seconds, other members and commands are not held back, managers are exempt', async (t) => {
        const { va, editor, manager } = state.cast;
        t.mock.method(globalThis, 'fetch', async () => new Response('missing', { status: 404 }));
        await run(state, command('card', va));
        mock.timers.setTime(NOW + 29_000);
        await run(state, command('card', va));
        await run(state, command('card', editor));
        await run(state, command('tasks', va));
        await run(state, command('card', manager));
        await run(state, command('card', manager));
        t.assert.snapshot(
            state.world.take().map(({ kind, target, payload }) => [kind, target, payload?.flags ?? null]),
        );
    });
});

describe('hiatus requests are stored', () => {
    test('/hiatus stores the request and its buttons carry the request id', async (t) => {
        await run(state, command('hiatus', state.cast.va, { reason: 'Exams' }));
        t.assert.snapshot(await recording(state));
    });

    test('approving pauses tasks, records the decision and notifies the channel it came from', async (t) => {
        const { va, manager } = state.cast;
        await seedTask(state, va, { taskName: 'Pending skit' });
        const id = await requestHiatus(va);
        await run(state, click(`hiatus_approve_${id}`, manager));
        t.assert.snapshot(await recording(state));
    });

    test('a second decision on the same request is refused', async (t) => {
        const { va, manager, owner } = state.cast;
        const id = await requestHiatus(va);
        await run(state, click(`hiatus_deny_${id}`, manager));
        state.world.take();
        await run(state, click(`hiatus_approve_${id}`, owner));
        t.assert.snapshot(await recording(state));
    });

    test('two managers approving at the same moment start one hiatus', async (t) => {
        const { va, manager, owner } = state.cast;
        await seedTask(state, va, { taskName: 'Pending skit' });
        const id = await requestHiatus(va);
        await Promise.all([
            run(state, click(`hiatus_approve_${id}`, manager)),
            run(state, click(`hiatus_approve_${id}`, owner)),
        ]);
        const { discord, audit, database } = await recording(state);
        t.assert.snapshot({
            outcomes: discord
                .filter(({ kind }) => kind === 'editReply')
                .map(({ payload }) => payload.content.replace(/<@\d+>/, '<@someone>'))
                .sort(),
            announcements: discord.filter(({ kind }) => kind === 'channelSend').length,
            audit: audit.map(({ action }) => action),
            requests: database.hiatusRequests.map(({ status }) => status),
        });
    });

    test('a request that no longer exists closes the message', async (t) => {
        await run(state, click('hiatus_approve_0123456789abcdef01234567', state.cast.owner));
        t.assert.snapshot(await recording(state));
    });

    test('the request is stored with the channel it was asked in', async (t) => {
        await requestHiatus(state.cast.editor, 'Trip');
        const [stored] = await state.HiatusRequest.find({}, { _id: 0 }).lean();
        t.assert.snapshot({ ...stored, channelId: stored.channelId === GENERAL_CHANNEL_ID });
    });
});

describe("Miku's profile", () => {
    test('is recognised by the running bot user, not a fixed id', async (t) => {
        await run(state, command('profile', state.cast.va, { user: state.world.client.user }));
        t.assert.snapshot(await recording(state));
    });
});

describe('permission checks use the member data Discord sends', () => {
    test('roles sent as a plain list of ids are read, and refusals need no lookup', async (t) => {
        const { owner, va } = state.cast;
        const fetch = t.mock.method(state.world.guild.members, 'fetch');
        const asOwner = command('assign', owner, { user: va, role: 'VA', task: 'skit' });
        asOwner.member = { roles: [config.OWNER_ROLE_ID] };
        const asPlain = command('onboard', va, { user: va });
        asPlain.member = { roles: [] };
        await run(state, asOwner);
        await run(state, asPlain);
        const discord = state.world.take().map(({ kind, payload }) => [kind, payload?.flags ?? null]);
        t.assert.snapshot({ discord, memberLookups: fetch.mock.calls.map(({ arguments: [id] }) => id) });
    });

    test('a member missing from the interaction is looked up', async (t) => {
        const { owner } = state.cast;
        const interaction = command('strike', owner, {}, 'list');
        interaction.member = null;
        await run(state, interaction);
        t.assert.snapshot(state.world.take().map(({ kind }) => kind));
    });
});

describe('approval button edge cases', () => {
    test('a button another handler owns is ignored here', async (t) => {
        const { handleApprovalButton } = await import('../../Discord/components/approvals.ts');
        await handleApprovalButton(click('history_next', state.cast.owner));
        t.assert.snapshot(state.world.take());
    });

    test('a hiatus button with no request id closes the message', async (t) => {
        await run(state, click('hiatus_approve', state.cast.owner));
        t.assert.snapshot(state.world.take());
    });

    test('a hiatus decision that fails for another reason is reported as an error', async (t) => {
        const id = await requestHiatus(state.cast.va);
        t.mock.method(
            state.HiatusRequest,
            'findOneAndUpdate',
            () => {
                throw new Error('connection reset');
            },
            { times: 1 },
        );
        await run(state, click(`hiatus_approve_${id}`, state.cast.manager));
        t.assert.snapshot(await recording(state));
    });
});

describe('profiles are for the crew', () => {
    test('someone who is not onboarded is told politely that /profile and /card are for the crew', async (t) => {
        const { newcomer } = state.cast;
        await run(state, command('profile', newcomer));
        await run(state, command('card', newcomer));
        t.assert.snapshot(await recording(state));
    });

    test('managers and owners use them without a record of their own', async (t) => {
        const { owner, va } = state.cast;
        await setUser(state, owner, { isDeboarded: true });
        await run(state, command('profile', owner, { user: va }));
        t.assert.snapshot(await recording(state));
    });
});

describe('/visibility', () => {
    test('shows a member their setting, private to start with, and changes it', async (t) => {
        const { va } = state.cast;
        await run(state, command('visibility', va));
        await run(state, command('visibility', va, { setting: 'public' }));
        await run(state, command('visibility', va));
        await run(state, command('visibility', va, { setting: 'private' }));
        t.assert.snapshot(await recording(state));
    });

    test('is only for onboarded members', async (t) => {
        await run(state, command('visibility', state.cast.newcomer, { setting: 'public' }));
        t.assert.snapshot(await recording(state));
    });
});
