import { describe, test } from 'node:test';
import { config } from '../support/guild.js';
import { HIATUS_CHANNEL_ID, recording, run, seedTask, useCharacterisation } from './harness.js';

const state = useCharacterisation('audit');
const command = (name, user, options = {}, subcommand = null) =>
    state.world.command(name, { user, options, subcommand });
const click = (customId, user, embeds) => state.world.button(customId, { user, message: { embeds } });

const admin = () => {
    const [id] = config.ADMIN_USER_IDS;
    const user = state.world.createUser({ id, username: 'admin.one', dmFails: false });
    state.world.addMember(user, { roles: [] });
    return user;
};

describe('admin overrides', () => {
    test('an admin with no role who strikes a member is recorded as using the override', async (t) => {
        await run(state, command('strike', admin(), { user: state.cast.va, reason: 'Missed call' }, 'add'));
        t.assert.snapshot(await recording(state));
    });

    test('an admin approving a hiatus request is recorded as using the override', async (t) => {
        const embed = { title: 'Hiatus Request', footer: { text: `Channel: ${HIATUS_CHANNEL_ID}` } };
        await run(state, click(`hiatus_approve_${state.cast.va.id}`, admin(), [embed]));
        t.assert.snapshot(await recording(state));
    });

    test('an owner acting through their role is not recorded as overriding', async (t) => {
        await seedTask(state, state.cast.va, { taskName: 'Gone soon' });
        await run(state, command('removetask', state.cast.owner, { user: state.cast.va, task: 'Gone soon' }));
        t.assert.snapshot(await recording(state));
    });
});
