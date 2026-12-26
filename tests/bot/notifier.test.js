import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { guildSettings } from '../../Config/guildSettings.ts';
import { directMessage, logAction, notify, postForApproval, resolveChannel } from '../../Discord/notifier.ts';
import { captureLogs } from '../support/logs.js';

const channel = (sent, fails = false) => ({
    send: async (payload) => {
        if (fails) throw new Error('Missing Permissions');
        sent.push(payload);
        return { id: String(sent.length) };
    },
});

const guildWith = ({ cached = new Map(), fetched = new Map() } = {}) => ({
    channels: {
        cache: cached,
        fetch: async (id) => {
            if (!fetched.has(id)) throw Object.assign(new Error('Unknown Channel'), { code: 10003 });
            return fetched.get(id);
        },
    },
});

describe('channels', () => {
    test('a log channel that refuses the message is logged without the message itself', async (t) => {
        const logs = captureLogs(t);
        const channelId = guildSettings.current().channels.log;
        const guild = guildWith({ cached: new Map([[channelId, channel([], true)]]) });
        await logAction(guild, 'strike reason that stays private', { username: 'owner.one' });
        assert.deepEqual(logs.errors(), [['channel.send_failed', 'Error: Missing Permissions']]);
        assert.equal(logs.lines[0].channelId, channelId);
        assert.ok(!JSON.stringify(logs.lines).includes('private'));
        assert.ok(!JSON.stringify(logs.lines).includes('owner.one'));
    });

    test('a channel missing from the cache is fetched before giving up', async (t) => {
        const logs = captureLogs(t);
        const sent = [];
        const approvalId = guildSettings.current().channels.approval;
        const guild = guildWith({ fetched: new Map([[approvalId, channel(sent)]]) });
        assert.deepEqual(await postForApproval(guild, { content: 'review me' }), { id: '1' });
        assert.deepEqual(sent, [{ content: 'review me' }]);
        assert.deepEqual(logs.lines, []);
    });

    test('a channel that cannot be fetched or sent to is reported as not delivered', async (t) => {
        const logs = captureLogs(t);
        const approvalId = guildSettings.current().channels.approval;
        assert.equal(await postForApproval(guildWith(), { content: 'lost' }), null);
        assert.equal(await resolveChannel(guildWith(), '1'), null);
        assert.deepEqual(
            logs.lines.map(({ event, channelId }) => [event, channelId]),
            [
                ['channel.unreachable', approvalId],
                ['channel.unreachable', '1'],
            ],
        );
        const refusing = guildWith({ cached: new Map([[approvalId, channel([], true)]]) });
        assert.equal(await postForApproval(refusing, { content: 'refused' }), null);
    });

    test('a notice without a channel is skipped, and one with a channel is sent', async () => {
        const sent = [];
        const guild = guildWith({ cached: new Map([['5', channel(sent)]]) });
        await notify(guild, null, 'nowhere');
        await notify(guild, undefined, 'nowhere');
        await notify(guild, '5', 'here');
        assert.deepEqual(sent, ['here']);
    });
});

describe('direct messages', () => {
    test('a delivered DM reports success, a refused one is logged with the member id only', async (t) => {
        const logs = captureLogs(t);
        const sent = [];
        assert.equal(await directMessage({ id: '1', ...channel(sent) }, 'hello'), true);
        assert.equal(await directMessage({ id: '2', ...channel([], true) }, 'private words'), false);
        assert.deepEqual(sent, ['hello']);
        assert.deepEqual(
            logs.lines.map(({ event, memberId }) => [event, memberId]),
            [['dm.failed', '2']],
        );
        assert.ok(!JSON.stringify(logs.lines).includes('private words'));
    });
});

describe('demotion', () => {
    test('when Discord refuses the role removal, tells no one and reports the failure', async (t) => {
        const logs = captureLogs(t);
        const { checkDemotion } = await import('../../Discord/notifier.ts');
        const { crewRoleIdsOf } = await import('../../Config/guildSettings.ts');
        const [crewRole] = crewRoleIdsOf(guildSettings.current());
        const sent = [];
        const member = {
            id: '20',
            roles: {
                cache: new Map([[crewRole, {}]]),
                remove: async () => {
                    throw new Error('Missing Permissions');
                },
            },
            send: async (payload) => sent.push(payload),
        };
        const guild = { ...guildWith(), members: { fetch: async () => member } };
        assert.deepEqual(await checkDemotion(guild, '20', 3), { dmFailed: false, failed: true });
        assert.deepEqual(sent, []);
        assert.deepEqual(
            logs.lines.map(({ event, memberId }) => [event, memberId]),
            [['demotion.failed', '20']],
        );
        assert.deepEqual(await checkDemotion(guild, '20', 2), { dmFailed: false, failed: false });
    });

    test('a member who left is done, and one who cannot be looked up is a failure', async (t) => {
        const logs = captureLogs(t);
        const { checkDemotion } = await import('../../Discord/notifier.ts');
        const answering = (error) => ({
            ...guildWith(),
            members: {
                fetch: async () => {
                    throw error;
                },
            },
        });
        const left = Object.assign(new Error('Unknown Member'), { code: 10007 });
        assert.deepEqual(await checkDemotion(answering(left), '20', 3), { dmFailed: false, failed: false });
        assert.deepEqual(logs.lines, []);
        const outage = new Error('Service Unavailable');
        assert.deepEqual(await checkDemotion(answering(outage), '20', 3), { dmFailed: false, failed: true });
        assert.deepEqual(
            logs.lines.map(({ event, memberId }) => [event, memberId]),
            [['demotion.failed', '20']],
        );
    });
});
