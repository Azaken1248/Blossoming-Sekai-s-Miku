import { before, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { guildSettings } from '../../Config/guildSettings.ts';
import { postponedLog, reminder } from '../../Discord/views/scheduler.ts';
import { captureLogs } from '../support/logs.js';

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-06-15T12:00:00.000Z');
const task = (id) => ({
    id,
    discordUserId: '100000000000000001',
    roleName: 'VA',
    taskType: 'skit',
    taskName: 'x'.repeat(100),
    deadline: new Date(NOW + 24 * HOUR),
});
const late = (id) => ({ task: task(id), postponedFrom: new Date(NOW - HOUR) });

describe('late reminders', () => {
    test('the longest message fits in Discord, and so does every part of the log', () => {
        const reminders = Array.from({ length: 8 }, (_, index) => late(String(index)));
        assert.ok(reminder({ reminderType: 'final', reminders }, 24 * HOUR, NOW).length <= 2000);
        const parts = postponedLog(
            Array.from({ length: 30 }, (_, index) => task(String(index))),
            24 * HOUR,
        );
        assert.ok(parts.length > 1);
        for (const { content } of parts) assert.ok(content.length <= 2000);
        assert.equal(
            parts
                .map(({ content }) => content)
                .join('')
                .split('• ').length,
            31,
        );
    });
});

describe('a run that breaks half way', () => {
    let scheduler;
    let reminderService;

    before(async () => {
        scheduler = await import('../../Discord/scheduler.ts');
        const services = await import('../../Services/index.ts');
        ({ reminderService } = services);
        mock.method(services.leaseService, 'hold', (_name, work) => work(async () => true));
        mock.method(services.reviewService, 'closeUnanswered', async () => true);
        mock.method(reminderService, 'excuseDeboarded', async () => true);
    });

    test('still tells the staff which deadlines it had moved', async (t) => {
        captureLogs(t);
        t.mock.method(reminderService, 'sendReminders', async ({ send }) => {
            await send({ reminderType: 'final', reminders: [late('1')] });
            throw new Error('database unavailable');
        });
        const sent = [];
        const { channels: ids } = guildSettings.current();
        const channel = (name) => ({ send: async (payload) => sent.push([name, payload]) });
        const cache = new Map([
            [ids.reminder, channel('reminder')],
            [ids.log, channel('log')],
        ]);
        const client = { guilds: { cache: new Map([['1', { channels: { cache } }]]) } };
        await assert.rejects(scheduler.runScheduler(client, '1'), /database unavailable/);
        assert.deepEqual(
            sent.map(([name]) => name),
            ['reminder', 'log'],
        );
    });
});
