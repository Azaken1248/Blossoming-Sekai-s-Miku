import { describe, test } from 'node:test';
import { recording, run, seedTask, useCharacterisation } from './harness.js';

const state = useCharacterisation('requests');
const command = (name, user, options = {}) => state.world.command(name, { user, options, subcommand: null });
const click = (customId, user, message = {}) => state.world.button(customId, { user, message });

describe('submission and extension requests are stored', () => {
    test('a submission is stored when asked, once however often it is asked, and approved by who pressed', async (t) => {
        const { va, owner } = state.cast;
        const task = await seedTask(state, va, { taskName: 'Morning skit' });
        await run(state, command('submit', va));
        await run(state, command('submit', va));
        state.cooldowns.clear();
        await run(state, click(`submit_approve_${task._id}`, owner));
        t.assert.snapshot(await recording(state));
    });

    test('an extension is stored with its reason and denied by who pressed', async (t) => {
        const { va, manager } = state.cast;
        const task = await seedTask(state, va, { taskName: 'Evening skit' });
        await run(state, command('extension', va, { reason: 'Exams this week' }));
        await run(state, click(`extension_deny_${task._id}`, manager));
        t.assert.snapshot(await recording(state));
    });

    test('a request for a task picked from the menu is withdrawn when the approval cannot be posted', async (t) => {
        const { va } = state.cast;
        const first = await seedTask(state, va, { taskName: 'First' });
        await seedTask(state, va, { taskName: 'Second' });
        const { channels } = state.world.guild;
        t.mock.method(channels.cache, 'get', () => undefined);
        t.mock.method(channels, 'fetch', async () => {
            throw new Error('Missing Access');
        });
        await run(
            state,
            state.world.stringSelect(`submit_select_${va.id}`, { user: va, values: [first._id.toString()] }),
        );
        t.assert.snapshot(await recording(state));
    });
});
