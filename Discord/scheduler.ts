import { randomUUID } from 'node:crypto';
import { currentLimits, guildSettings } from '../Config/guildSettings.ts';
import { SCHEDULER_INTERVAL_MINUTES } from '../Config/roleTable.ts';
import { withContext } from '../Runtime/context.ts';
import { logger } from '../Runtime/logger.ts';
import { reportError } from '../Runtime/report.ts';
import { leaseService, reminderService, reviewService } from '../Services/index.ts';
import type { KeepGoing } from '../Services/leaseService.ts';
import type { LateNotice, OverdueSkip, ReminderGroup, ReminderSkip } from '../Services/reminderService.ts';
import type { Unanswered } from '../Services/reviewService.ts';
import { MINUTE } from '../Utils/domain/durations.ts';
import type { Task } from '../Utils/domain/model.ts';
import { checkDemotion, notifyLog, resolveChannel } from './notifier.ts';
import type { GuildPort, Payload } from './ports.ts';
import { closeCards } from './requestCards.ts';
import { unansweredCard, unansweredLog, unansweredNotice } from './views/approvals.ts';
import { rolesKeptRetrying } from './views/notifier.ts';
import { deadlineMissed, postponedLog, reminder } from './views/scheduler.ts';

export interface SchedulerClient {
    readonly guilds: { readonly cache: { get(id: string): GuildPort | undefined } };
}

export const SCHEDULER_INTERVAL_MS = SCHEDULER_INTERVAL_MINUTES * MINUTE;

export const SCHEDULER_LEASE = 'scheduler';

export interface RunTally {
    excused: number;
    unanswered: { closed: number; failed: number };
    reminders: { sent: number; postponed: number; skipped: Record<ReminderSkip, number>; failed: number };
    overdue: Record<OverdueSkip, number> & { struck: number };
    notices: { sent: number; failed: number };
    roleRemovals: { failed: number };
    finished: boolean;
}

const emptyTally = (): RunTally => ({
    excused: 0,
    unanswered: { closed: 0, failed: 0 },
    reminders: { sent: 0, postponed: 0, skipped: { hiatus: 0, review: 0 }, failed: 0 },
    overdue: { struck: 0, hiatus: 0, review: 0, orphaned: 0, changed: 0, noMemberRecord: 0 },
    notices: { sent: 0, failed: 0 },
    roleRemovals: { failed: 0 },
    finished: false,
});

type ChannelName = 'reminder' | 'log';

const post = async (guild: GuildPort, name: ChannelName, task: Task, payload: Payload): Promise<boolean> => {
    const channelId = guildSettings.current().channels[name];
    const channel = await resolveChannel(guild, channelId);
    if (!channel) {
        logger.warn({ event: 'scheduler.channel_missing', channel: name, channelId, taskId: task.id });
        return false;
    }
    try {
        await channel.send(payload);
        return true;
    } catch (err) {
        logger.warn({ event: 'scheduler.send_failed', channel: name, taskId: task.id, err });
        return false;
    }
};

const removeRoles = async (
    guild: GuildPort,
    { task, strikes, posted }: LateNotice,
    reported: Set<string>,
): Promise<boolean> => {
    const memberId = task.discordUserId;
    try {
        const { failed } = await checkDemotion(guild, memberId, strikes);
        if (failed && !posted && !reported.has(memberId)) {
            reported.add(memberId);
            await notifyLog(guild, rolesKeptRetrying(memberId, currentLimits().strikes));
        }
        return !failed;
    } catch (err) {
        logger.warn({ event: 'scheduler.demotion_failed', taskId: task.id, err });
        return false;
    }
};

const runExcused = (tally: RunTally, keepGoing: KeepGoing): Promise<boolean> =>
    reminderService.excuseDeboarded((task) => {
        tally.excused += 1;
        logger.debug({ event: 'scheduler.task_excused', taskId: task.id, memberId: task.discordUserId });
    }, keepGoing);

const tellUnanswered = async (guild: GuildPort, { request, task }: Unanswered, tally: RunTally): Promise<void> => {
    const { requestLifetimeMs } = currentLimits();
    await closeCards(guild, [request], unansweredCard(requestLifetimeMs));
    const told = await post(guild, 'reminder', task, unansweredNotice(request.kind, task, requestLifetimeMs));
    await post(guild, 'log', task, unansweredLog(request.kind, task, requestLifetimeMs));
    if (told) tally.unanswered.closed += 1;
    else tally.unanswered.failed += 1;
    logger.debug({ event: 'scheduler.request_unanswered', taskId: task.id, requestId: request.id });
};

const runUnanswered = (guild: GuildPort, tally: RunTally, keepGoing: KeepGoing): Promise<boolean> =>
    reviewService.closeUnanswered((closed) => tellUnanswered(guild, closed, tally), keepGoing);

const sendReminder = async (guild: GuildPort, group: ReminderGroup, tally: RunTally): Promise<boolean> => {
    const { reminderType, reminders } = group;
    const [{ task: first }] = reminders as readonly [ReminderGroup['reminders'][number]];
    const text = reminder(group, currentLimits().timeAfterLateReminderMs, Date.now());
    if (!(await post(guild, 'reminder', first, text))) {
        tally.reminders.failed += reminders.length;
        return false;
    }
    tally.reminders.sent += reminders.length;
    for (const { task } of reminders) {
        logger.debug({
            event: 'scheduler.reminder_sent',
            taskId: task.id,
            memberId: task.discordUserId,
            reminderType,
        });
    }
    return true;
};

const logPostponed = async (guild: GuildPort, postponed: readonly Task[]): Promise<void> => {
    const [first] = postponed;
    if (!first) return;
    for (const payload of postponedLog(postponed, currentLimits().timeAfterLateReminderMs)) {
        await post(guild, 'log', first, payload);
    }
};

const runReminders = async (guild: GuildPort, tally: RunTally, keepGoing: KeepGoing): Promise<boolean> => {
    const postponed: Task[] = [];
    try {
        const { finished } = await reminderService.sendReminders(
            {
                send: async (group) => {
                    const sent = await sendReminder(guild, group, tally);
                    if (sent) {
                        postponed.push(...group.reminders.filter((one) => one.postponedFrom).map(({ task }) => task));
                    }
                    return sent;
                },
                skip: (task, reason) => {
                    tally.reminders.skipped[reason] += 1;
                    logger.debug({ event: 'scheduler.reminder_skipped', taskId: task.id, reason });
                },
            },
            keepGoing,
        );
        return finished;
    } finally {
        tally.reminders.postponed = postponed.length;
        await logPostponed(guild, postponed);
    }
};

const SKIP_LEVEL: Readonly<Record<OverdueSkip, 'debug' | 'warn'>> = {
    hiatus: 'debug',
    review: 'debug',
    orphaned: 'warn',
    changed: 'debug',
    noMemberRecord: 'warn',
};

const runOverdue = async (tally: RunTally, keepGoing: KeepGoing): Promise<boolean> => {
    const summary = await reminderService.strikeOverdue(
        {
            struck: (task, strikes) => {
                tally.overdue.struck += 1;
                logger.debug({ event: 'scheduler.task_late', taskId: task.id, memberId: task.discordUserId, strikes });
            },
            skip: (task, reason) => {
                tally.overdue[reason] += 1;
                logger[SKIP_LEVEL[reason]]({ event: 'scheduler.overdue_skipped', taskId: task.id, reason });
            },
        },
        keepGoing,
    );
    return summary.finished;
};

const runNotices = async (guild: GuildPort, tally: RunTally, keepGoing: KeepGoing): Promise<boolean> => {
    const reported = new Set<string>();
    const summary = await reminderService.announceLate(
        {
            announce: async ({ task, strikes, added }) => {
                const sent = await post(
                    guild,
                    'log',
                    task,
                    deadlineMissed(task, strikes, added, currentLimits().strikes),
                );
                if (sent) {
                    tally.notices.sent += 1;
                    logger.debug({ event: 'scheduler.notice_sent', taskId: task.id, memberId: task.discordUserId });
                } else tally.notices.failed += 1;
                return sent;
            },
            removeRoles: async (notice) => {
                const removed = await removeRoles(guild, notice, reported);
                if (!removed) tally.roleRemovals.failed += 1;
                return removed;
            },
        },
        keepGoing,
    );
    return summary.finished;
};

const runAll = async (guild: GuildPort, keepGoing: KeepGoing): Promise<RunTally> => {
    const tally = emptyTally();
    tally.finished =
        (await runExcused(tally, keepGoing)) &&
        (await runUnanswered(guild, tally, keepGoing)) &&
        (await runReminders(guild, tally, keepGoing)) &&
        (await runOverdue(tally, keepGoing)) &&
        (await runNotices(guild, tally, keepGoing));
    return tally;
};

export const runScheduler = async (
    client: SchedulerClient,
    guildId: string,
    startup = false,
): Promise<RunTally | null> => {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) {
        logger.warn({ event: 'scheduler.no_guild', guildId });
        return null;
    }
    const startedAt = performance.now();
    const tally = await leaseService.hold(SCHEDULER_LEASE, (keepGoing) => runAll(guild, keepGoing));
    if (!tally) {
        logger.info({ event: 'scheduler.standby', startup });
        return null;
    }
    logger.info({ event: 'scheduler.run', startup, ...tally, ms: Math.round(performance.now() - startedAt) });
    return tally;
};

export interface Scheduler {
    stop(): Promise<void>;
    lastRunAt(): number | null;
}

export const startScheduler = async (
    client: SchedulerClient,
    guildId: string,
    now: () => number = Date.now,
): Promise<Scheduler> => {
    let current: Promise<void> | null = null;
    let lastRunAt: number | null = null;

    const tick = (startup: boolean): Promise<void> => {
        if (current) {
            logger.warn({ event: 'scheduler.overlap_skipped' });
            return current;
        }
        current = withContext({ runId: randomUUID() }, async () => {
            try {
                await runScheduler(client, guildId, startup);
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
