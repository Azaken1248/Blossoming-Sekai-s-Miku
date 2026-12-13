import { describe, test } from 'node:test';
import { PAUSED, WEEK, recording, run, seedTask, setUser, useCharacterisation } from './harness.js';

const state = useCharacterisation('pausedTasks');
const command = (name, user, options = {}, subcommand = null) =>
    state.world.command(name, { user, options, subcommand });

const pauseVa = async () => {
    const { va } = state.cast;
    await setUser(state, va, { isOnHiatus: true });
    await seedTask(state, va, { taskName: 'Paused skit', ...PAUSED, durationMs: 2 * WEEK });
    return va;
};

describe('a member on hiatus', () => {
    test('/assign gives them a paused task with no deadline', async (t) => {
        const { owner, va } = state.cast;
        await setUser(state, va, { isOnHiatus: true });
        await run(state, command('assign', owner, { user: va, role: 'VA', task: 'skit' }));
        t.assert.snapshot(await recording(state));
    });

    test('/profile lists a paused task without a deadline', async (t) => {
        const va = await pauseVa();
        await run(state, command('profile', state.cast.owner, { user: va }));
        t.assert.snapshot(await recording(state));
    });

    test('/checkfree shows a paused current task', async (t) => {
        const va = await pauseVa();
        await run(state, command('checkfree', state.cast.owner, { user: va }));
        t.assert.snapshot(await recording(state));
    });

    test('/submit offers paused tasks as paused', async (t) => {
        const va = await pauseVa();
        await seedTask(state, va, { taskName: 'Paused story', taskType: 'story', ...PAUSED, durationMs: 3 * WEEK });
        await run(state, command('submit', va));
        t.assert.snapshot(await recording(state));
    });

    test('/extension is refused for a paused task', async (t) => {
        const va = await pauseVa();
        await run(state, command('extension', va, { reason: 'Sick' }));
        t.assert.snapshot(await recording(state));
    });

    test('/history shows a paused task without a deadline', async (t) => {
        await pauseVa();
        await run(state, command('history', state.cast.owner));
        t.assert.snapshot(await recording(state));
    });
});
