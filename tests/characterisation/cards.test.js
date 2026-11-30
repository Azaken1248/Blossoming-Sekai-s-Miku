import { describe, test } from 'node:test';
import { DAY, NOW, ROLE, recording, run, seedTask, setUser, useCharacterisation } from './harness.js';

const state = useCharacterisation('cards');
const command = (name, user, options = {}, subcommand = null) =>
    state.world.command(name, { user, options, subcommand });

describe('/card', () => {
    test('shows an archived card for a deboarded member', async (t) => {
        const { va } = state.cast;
        await setUser(state, va, {
            isDeboarded: true,
            deboarded_at: new Date(NOW - DAY),
            deboarded_statusMessage: 'Graduated',
        });
        const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('unused'));
        await run(state, command('card', state.cast.owner, { user: va }));
        t.assert.snapshot({ ...(await recording(state)), fetchCalls: fetch.mock.callCount() });
    });

    test('draws the card in Miku from the database and the server', async (t) => {
        const { va, editor, owner } = state.cast;
        await seedTask(state, va, { taskName: 'Old skit', status: 'COMPLETED' });
        await setUser(state, va, { strikes: 1, roles: [ROLE.VA] });
        const fetch = t.mock.method(
            globalThis,
            'fetch',
            async () => new Response(Buffer.from('avatar'), { status: 200, headers: { 'content-type': 'image/png' } }),
        );
        await run(state, command('card', owner, { user: va }));
        await run(state, command('card', owner, { user: editor }));
        t.assert.snapshot({
            ...(await recording(state)),
            fetched: fetch.mock.calls.map((call) => call.arguments[0]),
            renders: state.renders,
        });
    });

    test('draws a card without the avatar when it cannot be fetched', async (t) => {
        t.mock.method(globalThis, 'fetch', async () => {
            throw new TypeError('fetch failed');
        });
        await run(state, command('card', state.cast.va));
        t.assert.snapshot({ ...(await recording(state)), renders: state.renders.length });
    });

    test('reports a member with no record', async (t) => {
        await run(state, command('card', state.cast.owner, { user: state.cast.newcomer }));
        t.assert.snapshot(await recording(state));
    });

    test('reports a card that could not be drawn', async (t) => {
        state.renderFails = true;
        t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
        await run(state, command('card', state.cast.owner, { user: state.cast.quiet }));
        t.assert.snapshot(await recording(state));
    });
});
