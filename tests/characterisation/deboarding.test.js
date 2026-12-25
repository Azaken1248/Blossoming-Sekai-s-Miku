import { describe, test } from 'node:test';
import { DAY, NOW, recording, run, seedTask, setUser, useCharacterisation } from './harness.js';

const state = useCharacterisation('deboarding');
const HOUR = 60 * 60 * 1000;
const command = (name, user, options) => state.world.command(name, { user, options });

describe('deboarded members', () => {
    test('closes the open tasks of the member and names up to five of them', async (t) => {
        for (const name of ['One', 'Two', 'Three', 'Four', 'Five', 'Six']) {
            await seedTask(state, state.cast.va, { taskName: name });
        }
        await run(state, command('deboard', state.cast.owner, { user: state.cast.va }));
        t.assert.snapshot(await recording(state));
    });

    test('closes one open task by its type when it has no name', async (t) => {
        await seedTask(state, state.cast.va, { taskName: '' });
        await run(state, command('deboard', state.cast.owner, { user: state.cast.va }));
        t.assert.snapshot(await recording(state));
    });

    test('closes the tasks of deboarded members instead of reminding, striking or announcing them', async (t) => {
        const { va } = state.cast;
        await setUser(state, va, { isDeboarded: true, deboardedAt: new Date(NOW - DAY) });
        await seedTask(state, va, { taskName: 'Due soon', deadline: new Date(NOW + 10 * HOUR) });
        await seedTask(state, va, { taskName: 'Overdue', deadline: new Date(NOW - HOUR) });
        await seedTask(state, va, {
            taskName: 'Not announced',
            status: 'LATE',
            deadline: new Date(NOW - DAY),
            lateNotice: true,
            lateStrikes: 1,
        });
        await state.bot.ready();
        t.assert.snapshot(await recording(state));
    });

    test('/checkfree for one deboarded member says so', async (t) => {
        await setUser(state, state.cast.va, { isDeboarded: true, deboardedAt: new Date(NOW - DAY) });
        await run(state, command('checkfree', state.cast.owner, { user: state.cast.va }));
        t.assert.snapshot(await recording(state));
    });
});
