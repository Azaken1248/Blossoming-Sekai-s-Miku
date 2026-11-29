import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guildSettings } from '../../Config/guildSettings.ts';
import { logAction } from '../../Discord/notifier.ts';
import { captureLogs } from '../support/logs.js';

test('a log channel that refuses the message is logged without the message itself', async (t) => {
    const logs = captureLogs(t);
    const channelId = guildSettings.current().channels.log;
    const guild = {
        channels: {
            cache: new Map([
                [
                    channelId,
                    {
                        send: async () => {
                            throw new Error('Missing Permissions');
                        },
                    },
                ],
            ]),
        },
    };
    await logAction(guild, 'strike reason that stays private', { username: 'owner.one' });
    assert.deepEqual(logs.errors(), [['log_channel.send_failed', 'Error: Missing Permissions']]);
    assert.equal(logs.lines[0].channelId, channelId);
    assert.ok(!JSON.stringify(logs.lines).includes('private'));
    assert.ok(!JSON.stringify(logs.lines).includes('owner.one'));
});
