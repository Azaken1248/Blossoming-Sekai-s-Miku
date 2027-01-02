import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../support/guild.js';
import { NOW, ROLE, run, seedTask, setUser, useCharacterisation } from './harness.js';

const state = useCharacterisation('late_notices');
const HOUR = 60 * 60 * 1000;

const hourlyRun = async () => {
    state.world.take();
    await state.bot.ready();
    return logged();
};
const logged = () =>
    state.world
        .take()
        .filter(({ target }) => target === config.LOG_CHANNEL_ID)
        .map(({ payload }) => payload.content);

const strike = (sub, user, reason = 'Missed call') =>
    run(state, state.world.command('strike', { user: state.cast.owner, subcommand: sub, options: { user, reason } }));

const refuseRoles = (user) => {
    const { roles } = state.world.guild.members.cache.get(user.id);
    const allowed = roles.remove;
    roles.remove = async () => {
        throw Object.assign(new Error('Missing Permissions'), { code: 50013 });
    };
    return () => {
        roles.remove = allowed;
    };
};

const missed = (user, taskName) =>
    seedTask(state, user, {
        taskName,
        roleCategoryId: ROLE.EDITOR,
        deadline: new Date(NOW - HOUR),
        finalReminderSent: true,
    });
const rolesOf = (user) => state.world.guild.members.cache.get(user.id).roles.cache.size;

describe('late notices', () => {
    test('is posted once while the roles cannot be removed, and the roles go once they can', async () => {
        const { editor } = state.cast;
        await setUser(state, editor, { strikes: 2 });
        const allow = refuseRoles(editor);
        await missed(editor, 'One');
        await missed(editor, 'Two');
        const first = await hourlyRun();
        assert.equal(first.filter((line) => line.includes('Deadline Missed')).length, 2);
        assert.equal(first.filter((line) => line.includes("couldn't remove their crew roles")).length, 1);
        assert.equal(first.filter((line) => line.includes('No strike added')).length, 1);
        assert.deepEqual(await hourlyRun(), []);
        assert.ok(rolesOf(editor) > 0);
        allow();
        const last = await hourlyRun();
        assert.equal(last.length, 1);
        assert.match(last[0], /Demotion Notice/);
        assert.deepEqual(await hourlyRun(), []);
    });

    test('does not remove the roles of a member who lost a strike in the meantime', async () => {
        const { editor } = state.cast;
        await setUser(state, editor, { strikes: 2 });
        const allow = refuseRoles(editor);
        await missed(editor, 'One');
        await hourlyRun();
        const held = rolesOf(editor);
        await strike('remove', editor);
        allow();
        assert.deepEqual(await hourlyRun(), []);
        assert.equal(rolesOf(editor), held);
        await setUser(state, editor, { strikes: 3 });
        assert.deepEqual(await hourlyRun(), []);
    });
});

describe('/strike', () => {
    const answer = async (...args) => {
        state.world.take();
        await strike(...args);
        const entries = state.world.take();
        return {
            reply: entries.findLast(({ kind }) => ['editReply', 'followUp'].includes(kind)).payload.content,
            log: entries.filter(({ target }) => target === config.LOG_CHANNEL_ID).map(({ payload }) => payload),
        };
    };

    test('says when the roles could not be removed, and trying again removes them', async () => {
        const { editor } = state.cast;
        await setUser(state, editor, { strikes: 2 });
        const allow = refuseRoles(editor);
        const failed = await answer('add', editor);
        assert.match(failed.reply, /Strike added .*3\/3.*couldn't remove their crew roles/s);
        assert.doesNotMatch(failed.reply, /maximum/);
        assert.equal(failed.log.length, 2);
        assert.deepEqual(failed.log[1].allowedMentions, { parse: [] });
        allow();
        const again = await answer('add', editor);
        assert.match(again.reply, /already at the maximum of 3 strikes, so nothing was added/);
        assert.equal(again.log.length, 1);
        assert.match(again.log[0].content, /Demotion Notice/);
    });

    test('the third strike removes every work role, Bot Dev included, and leaves other roles', async () => {
        const [botDev] = Object.entries(config.RULES).find(([, rule]) => rule.name === 'BOT DEV');
        const { editor } = state.cast;
        state.world.addMember(editor, { roles: [botDev, ROLE.EDITOR, '100000000000000999'] });
        await setUser(state, editor, { strikes: 2 });
        const { log } = await answer('add', editor);
        assert.ok(log.some(({ content }) => content.includes('Demotion Notice')));
        assert.deepEqual(
            [...state.world.guild.members.cache.get(editor.id).roles.cache.keys()],
            ['100000000000000999'],
        );
    });

    test('removing from a member without strikes changes and logs nothing', async () => {
        const { reply, log } = await answer('remove', state.cast.va);
        assert.match(reply, /has no strikes, so there was nothing to remove/);
        assert.deepEqual(log, []);
    });
});
