import { randomUUID } from 'node:crypto';
import { guildSettings } from '../Config/guildSettings.ts';
import { SCHEDULER_INTERVAL_MINUTES } from '../Config/roleTable.ts';
import { withContext } from '../Runtime/context.ts';
import { logger } from '../Runtime/logger.ts';
import { reportError } from '../Runtime/report.ts';
import { reminderService } from '../Services/index.ts';
import type { OverdueSkip } from '../Services/reminderService.ts';
import { DAY, MINUTE } from '../Utils/domain/durations.ts';
import type { ReminderType, Task } from '../Utils/domain/model.ts';
import { checkDemotion, resolveChannel } from './notifier.ts';
import type { GuildPort } from './ports.ts';
import { deadlineMissed, reminder } from './views/scheduler.ts';

export interface SchedulerClient {
    readonly guilds: { readonly cache: { first(): GuildPort | undefined } };
}

export const SCHEDULER_INTERVAL_MS = SCHEDULER_INTERVAL_MINUTES * MINUTE;

export interface RunTally {
    reminders: { sent: number; skipped: number; channelMissing: number };
    overdue: Record<OverdueSkip, number> & { struck: number; channelMissing: number };
}

const emptyTally = (): RunTally => ({
    reminders: { sent: 0, skipped: 0, channelMissing: 0 },
    overdue: { struck: 0, hiatus: 0, orphaned: 0, changed: 0, noMemberRecord: 0, channelMissing: 0 },
});

const logPending = async (): Promise<void> => {
    if (!logger.isLevelEnabled('debug')) return;
    for (const task of await reminderService.pending()) {
        logger.debug({
            event: 'scheduler.pending',
            taskId: task.id,
            memberId: task.discordUserId,
            deadline: task.deadline.toISOString(),
            firstReminderSent: task.firstReminderSent,
            finalReminderSent: task.finalReminderSent,
        });
    }
};

const sendReminder = async (guild: GuildPort, tally: RunTally, task: Task, reminderType: ReminderType) => {
    const channelId = guildSettings.current().channels.reminder;
    const channel = await resolveChannel(guild, channelId);
    if (!channel) {
        tally.reminders.channelMissing += 1;
        logger.warn({ event: 'scheduler.channel_missing', channel: 'reminder', channelId, taskId: task.id });
        return;
    }
    const daysLeft = Math.ceil((task.deadline.getTime() - Date.now()) / DAY);
    await channel.send(reminder(task, reminderType, daysLeft));
    tally.reminders.sent += 1;
    logger.debug({ event: 'scheduler.reminder_sent', taskId: task.id, memberId: task.discordUserId, reminderType });
};

const runReminders = async (guild: GuildPort, tally: RunTally): Promise<void> => {
    await reminderService.sendReminders({
        send: (task, reminderType) => sendReminder(guild, tally, task, reminderType),
        skip: (task) => {
            tally.reminders.skipped += 1;
            logger.debug({ event: 'scheduler.reminder_skipped', taskId: task.id, reason: 'hiatus' });
        },
    });
};

const announceOverdue = async (guild: GuildPort, tally: RunTally, task: Task, strikes: number): Promise<void> => {
    tally.overdue.struck += 1;
    logger.debug({ event: 'scheduler.task_late', taskId: task.id, memberId: task.discordUserId, strikes });
    const channelId = guildSettings.current().channels.log;
    const channel = await resolveChannel(guild, channelId);
    if (channel) await channel.send(deadlineMissed(task, strikes));
    else {
        tally.overdue.channelMissing += 1;
        logger.warn({ event: 'scheduler.channel_missing', channel: 'log', channelId, taskId: task.id });
    }
    await checkDemotion(guild, task.discordUserId, strikes);
};

const SKIP_LEVEL: Readonly<Record<OverdueSkip, 'debug' | 'warn'>> = {
    hiatus: 'debug',
    orphaned: 'warn',
    changed: 'debug',
    noMemberRecord: 'warn',
};

const runOverdue = async (guild: GuildPort, tally: RunTally): Promise<void> => {
    await reminderService.strikeOverdue({
        struck: (task, strikes) => announceOverdue(guild, tally, task, strikes),
        skip: (task, reason) => {
            tally.overdue[reason] += 1;
            logger[SKIP_LEVEL[reason]]({ event: 'scheduler.overdue_skipped', taskId: task.id, reason });
        },
    });
};

export const runScheduler = async (client: SchedulerClient, startup = false): Promise<RunTally | null> => {
    const guild = client.guilds.cache.first();
    if (!guild) {
        logger.warn({ event: 'scheduler.no_guild' });
        return null;
    }
    const startedAt = performance.now();
    const tally = emptyTally();
    await logPending();
    await runReminders(guild, tally);
    await runOverdue(guild, tally);
    logger.info({ event: 'scheduler.run', startup, ...tally, ms: Math.round(performance.now() - startedAt) });
    return tally;
};

export interface Scheduler {
    stop(): Promise<void>;
    lastRunAt(): number | null;
}

export const startScheduler = async (client: SchedulerClient, now: () => number = Date.now): Promise<Scheduler> => {
    let current: Promise<void> | null = null;
    let lastRunAt: number | null = null;

    const tick = (startup: boolean): Promise<void> => {
        if (current) {
            logger.warn({ event: 'scheduler.overlap_skipped' });
            return current;
        }
        current = withContext({ runId: randomUUID() }, async () => {
            try {
                await runScheduler(client, startup);
                lastRunAt = now();
            } catch (err) {
                logger.error({ event: 'scheduler.failed', startup, err });
                reportError(err, { event: 'scheduler.failed' });
            }
        }).finally(() => {
            current = null;
        });
        return current;
    };

    await tick(true);
    const timer = setInterval(() => {
        void tick(false);
    }, SCHEDULER_INTERVAL_MS);
    logger.info({ event: 'scheduler.started', intervalMinutes: SCHEDULER_INTERVAL_MINUTES });

    return {
        async stop() {
            clearInterval(timer);
            await current;
        },
        lastRunAt: () => lastRunAt,
    };
};

export const IDLE_SCHEDULER: Scheduler = {
    stop: () => Promise.resolve(),
    lastRunAt: () => null,
};

export const schedulerHealthy = (scheduler: Scheduler, at: number): boolean => {
    const last = scheduler.lastRunAt();
    return last !== null && at - last <= 2 * SCHEDULER_INTERVAL_MS;
};
