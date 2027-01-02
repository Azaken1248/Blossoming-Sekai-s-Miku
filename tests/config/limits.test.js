import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { currentLimits, guildSettings, guildSettingsSchema } from '../../Config/guildSettings.ts';
import { LIMITS, REMINDER_THRESHOLDS } from '../../Config/roleTable.ts';
import { DAY } from '../../Utils/domain/durations.ts';
import { buttonExpired, submissionApprovedLog } from '../../Discord/views/approvals.ts';
import { extensionRefusals } from '../../Discord/views/extension.ts';
import { help } from '../../Discord/views/help.ts';
import { alreadyOnboarded, restored, welcomed } from '../../Discord/views/members.ts';
import { demotionDm, demotionLog, rolesKept, rolesKeptRetrying } from '../../Discord/views/notifier.ts';
import { deadlineMissed } from '../../Discord/views/scheduler.ts';
import { strikeAdded, strikeRemoved } from '../../Discord/views/strikes.ts';
import { GUILD_ENV } from './settings.js';

for (const [name, value] of Object.entries(GUILD_ENV)) process.env[name] ??= value;
const settings = guildSettings.current();
const problemsWith = (changes) =>
    guildSettingsSchema.safeParse({ ...settings, ...changes }).error?.issues.map(({ path }) => path.join('.')) ?? [];
const limitsWith = (changes) => problemsWith({ limits: { ...LIMITS, ...changes } });

describe('limits', () => {
    test('are part of the settings, with the values members know', () => {
        assert.deepEqual(LIMITS, {
            strikes: 3,
            extensionsPerTask: 2,
            requestLifetimeMs: 14 * DAY,
            timeAfterReviewMs: 2 * DAY,
            similarDeadlineMs: DAY / 2,
            lateReminderMs: DAY / 2,
            timeAfterLateReminderMs: DAY,
        });
        assert.deepEqual(settings.limits, LIMITS);
        assert.deepEqual(settings.reminders, REMINDER_THRESHOLDS);
        assert.equal(currentLimits(), settings.limits);
        assert.deepEqual(problemsWith({}), []);
    });

    test('stay within what the database stores', () => {
        assert.deepEqual(limitsWith({ strikes: 1, extensionsPerTask: 1 }), []);
        for (const strikes of [0, 4, 1.5]) assert.deepEqual(limitsWith({ strikes }), ['limits.strikes']);
        for (const extensionsPerTask of [0, 3, 1.5]) {
            assert.deepEqual(limitsWith({ extensionsPerTask }), ['limits.extensionsPerTask']);
        }
        for (const name of Object.keys(LIMITS).filter((key) => key.endsWith('Ms'))) {
            assert.deepEqual(limitsWith({ [name]: 0 }), [`limits.${name}`]);
        }
    });

    test('refuse a final reminder that does not come after the first', () => {
        for (const band of ['SHORT_TASK', 'MEDIUM_TASK', 'LONG_TASK']) {
            const { firstReminder } = REMINDER_THRESHOLDS[band];
            const changed = { ...REMINDER_THRESHOLDS[band], finalReminder: firstReminder };
            const reminders = { ...REMINDER_THRESHOLDS, [band]: changed };
            assert.deepEqual(problemsWith({ reminders }), [`reminders.${band}`]);
            const { error } = guildSettingsSchema.safeParse({ ...settings, reminders });
            assert.equal(error.issues[0].message, 'needs its final reminder after the first');
        }
    });

    test('are what every message shows, whatever they are', () => {
        const task = { discordUserId: '1', taskName: 'Song' };
        const roles = { dmFailed: false, failed: false };
        const strikeTexts = [
            alreadyOnboarded('1', 1, 7).content,
            restored('1', 1, 7).content,
            welcomed('1', 1, 7).content,
            strikeAdded('1', 'late', { strikes: 1, changed: true }, roles, 7).content,
            strikeRemoved('1', { strikes: 1, changed: true }, 7).content,
            deadlineMissed(task, 1, true, 7),
            submissionApprovedLog(task, { strikes: 1, forgiven: true }, 7),
        ];
        for (const text of strikeTexts) assert.match(text, /1\/7/);
        const reached = [
            demotionDm(7),
            demotionLog('1', 7),
            rolesKept('1', 7).content,
            rolesKeptRetrying('1', 7).content,
            strikeAdded('1', 'late', { strikes: 7, changed: false }, roles, 7).content,
        ];
        for (const text of reached) assert.match(text, /\b7 strikes/);
        assert.match(buttonExpired(9 * DAY).content, /more than 9 days old/);
        assert.match(extensionRefusals(5).ALREADY_EXTENDED(), /\(5\)/);
        assert.match(JSON.stringify(help(5)), /up to 5 extensions/);
    });
});
