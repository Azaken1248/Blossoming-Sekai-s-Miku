import type { TaskRequest, TaskRequestRepository } from '../Utils/DBUtils/taskRequests.ts';
import type { Clock, LateNotice, MemberRepository, TaskRepository } from '../Utils/DBUtils/types.ts';
import { type AuditTrail, strikeChange, taskTarget } from '../Utils/domain/audit.ts';
import type { DueReminder, Limits, Member, ReminderThresholds, ReminderType, Task } from '../Utils/domain/model.ts';
import {
    type DatedTask,
    type PlannedReminder,
    planReminders,
    type ReminderGroup,
} from '../Utils/domain/reminderGroups.ts';
import { dueReminder, reminderWindow } from '../Utils/domain/reminders.ts';
import { onHold } from '../Utils/domain/reviews.ts';
import { shouldDemote } from '../Utils/domain/strikes.ts';
import { type ExcusalStores, excuseTasks } from './excuseTasks.ts';
import type { KeepGoing } from './leaseService.ts';

interface Dependencies {
    readonly tasks: Pick<
        TaskRepository,
        | 'excuseOpen'
        | 'dueReminders'
        | 'remindable'
        | 'markReminderSent'
        | 'postpone'
        | 'overdue'
        | 'markLateAndStrike'
        | 'lateNotices'
        | 'markLateNoticePosted'
        | 'clearLateNotice'
    >;
    readonly requests: ExcusalStores['requests'] & Pick<TaskRequestRepository, 'waitingFor'>;
    readonly members: Pick<MemberRepository, 'findByIds' | 'findByDiscordId' | 'listDeboardedWithOpenTasks'>;
    readonly thresholds: () => ReminderThresholds;
    readonly limits: () => Limits;
    readonly audit: AuditTrail;
    readonly clock: Clock;
}

export type ReminderSkip = 'hiatus' | 'review';

export type OverdueSkip = ReminderSkip | 'orphaned' | 'changed' | 'noMemberRecord';

export interface ReminderHandlers {
    readonly send: (group: ReminderGroup) => Promise<boolean>;
    readonly skip: (task: Task, reason: ReminderSkip) => void;
}

export interface OverdueHandlers {
    readonly struck: (task: Task, strikes: number) => void;
    readonly skip: (task: Task, reason: OverdueSkip) => void;
}

export type { LateNotice, ReminderGroup };

export interface NoticeHandlers {
    readonly announce: (notice: LateNotice) => Promise<boolean>;
    readonly removeRoles: (notice: LateNotice) => Promise<boolean>;
}

interface Counts {
    done: number;
    skipped: number;
    failed: number;
}

export interface RunSummary extends Counts {
    readonly finished: boolean;
}

const KEEP_GOING: KeepGoing = () => Promise.resolve(true);

const drain = async <Item, Facts>(
    pages: AsyncIterable<readonly Item[]>,
    keepGoing: KeepGoing,
    factsOf: (page: readonly Item[]) => Promise<Facts>,
    work: (item: Item, facts: Facts) => Promise<void>,
): Promise<boolean> => {
    for await (const page of pages) {
        const facts = await factsOf(page);
        for (const item of page) await work(item, facts);
        if (!(await keepGoing())) return false;
    }
    return true;
};

const emptyCounts = (): Counts => ({ done: 0, skipped: 0, failed: 0 });

const strikeLate = ({ tasks, audit }: Dependencies, task: Task): Promise<OverdueSkip | number> =>
    audit.within(async (note) => {
        const result = await tasks.markLateAndStrike(task.id);
        if (result.outcome === 'skipped') return 'changed';
        if (!result.change) return 'noMemberRecord';
        const change = strikeChange(result.change.from, result.change.to);
        if (change) note({ action: 'strike.added', target: taskTarget(task), reason: 'Missed the deadline', change });
        return result.change.to;
    });

type Owners = (page: readonly Task[]) => Promise<ReadonlyMap<string, Member>>;

interface Facts {
    readonly owners: ReadonlyMap<string, Member>;
    readonly waiting: readonly TaskRequest[];
}

const factsWith =
    ({ requests }: Dependencies, ownersOf: Owners) =>
    async (page: readonly Task[]): Promise<Facts> => ({
        owners: await ownersOf(page),
        waiting: await requests.waitingFor(page.map(({ id }) => id)),
    });

const pausedBy = (task: Task, { owners, waiting }: Facts): ReminderSkip | null => {
    if (owners.get(task.memberId)?.isOnHiatus) return 'hiatus';
    return onHold(task, waiting) ? 'review' : null;
};

const saveReminder = async (
    { tasks, audit }: Dependencies,
    reminderType: ReminderType,
    { task, postponedFrom }: PlannedReminder,
): Promise<void> => {
    if (!postponedFrom) {
        await tasks.markReminderSent(task.id, reminderType, task.deadline);
        return;
    }
    const deadline = { from: postponedFrom, to: task.deadline };
    await audit.within(async (note) => {
        if (await tasks.postpone(task.id, deadline)) {
            note({
                action: 'task.postponed',
                target: taskTarget(task),
                reason: 'The final reminder went out late',
                change: { deadline },
            });
        }
    });
};

interface ReminderFacts extends Facts {
    readonly now: Date;
    readonly tasks: readonly DatedTask[];
}

const remindMember = async (
    dependencies: Dependencies,
    { send, skip }: ReminderHandlers,
    discordId: string,
    facts: ReminderFacts,
    summary: Counts,
): Promise<void> => {
    const { now } = facts;
    const rules = { thresholds: dependencies.thresholds(), limits: dependencies.limits(), now };
    const ready: DatedTask[] = [];
    for (const task of facts.tasks.filter(({ discordUserId }) => discordUserId === discordId)) {
        const paused = pausedBy(task, facts);
        if (!paused) ready.push(task);
        else if (dueReminder(task, rules.thresholds, now)) {
            skip(task, paused);
            summary.skipped++;
        }
    }
    for (const group of planReminders(ready, rules)) {
        if (await send(group)) {
            for (const reminder of group.reminders) await saveReminder(dependencies, group.reminderType, reminder);
            summary.done += group.reminders.length;
        } else summary.failed += group.reminders.length;
    }
};

const sendReminders =
    (dependencies: Dependencies, ownersOf: Owners) =>
    async (handlers: ReminderHandlers, keepGoing = KEEP_GOING): Promise<RunSummary> => {
        const { tasks, thresholds, limits, clock } = dependencies;
        const factsOf = factsWith(dependencies, ownersOf);
        const summary = emptyCounts();
        const handled = new Set<string>();
        const finished = await drain(
            tasks.dueReminders(thresholds()),
            keepGoing,
            async (page: readonly DueReminder[]): Promise<ReminderFacts> => {
                const now = clock.now();
                const until = new Date(now.getTime() + reminderWindow(thresholds()) + limits().similarDeadlineMs);
                const members = new Set(page.map(({ task }) => task.discordUserId));
                const found = await tasks.remindable(
                    [...members].filter((id) => !handled.has(id)),
                    until,
                );
                return { now, tasks: found, ...(await factsOf(found)) };
            },
            async ({ task: { discordUserId } }, facts) => {
                if (handled.has(discordUserId)) return;
                handled.add(discordUserId);
                await remindMember(dependencies, handlers, discordUserId, facts, summary);
            },
        );
        return { ...summary, finished };
    };

const overdueOutcome = (
    dependencies: Dependencies,
    task: Task,
    facts: Facts,
): Promise<OverdueSkip | number> | OverdueSkip => {
    if (!facts.owners.has(task.memberId)) return 'orphaned';
    return pausedBy(task, facts) ?? strikeLate(dependencies, task);
};

const strikeOverdue =
    (dependencies: Dependencies, ownersOf: Owners) =>
    async ({ struck, skip }: OverdueHandlers, keepGoing = KEEP_GOING): Promise<RunSummary> => {
        const summary = emptyCounts();
        const finished = await drain(
            dependencies.tasks.overdue(),
            keepGoing,
            factsWith(dependencies, ownersOf),
            async (task, facts) => {
                const outcome = await overdueOutcome(dependencies, task, facts);
                if (typeof outcome === 'string') {
                    skip(task, outcome);
                    summary.skipped++;
                    return;
                }
                struck(task, outcome);
                summary.done++;
            },
        );
        return { ...summary, finished };
    };

const settleNotice = async (
    { tasks, limits }: Dependencies,
    { announce, removeRoles }: NoticeHandlers,
    notice: LateNotice,
    owner: Member | undefined,
): Promise<boolean> => {
    const { task, strikes, posted } = notice;
    if (!posted && !(await announce(notice))) return false;
    const { strikes: limit } = limits();
    if (shouldDemote(strikes, limit) && shouldDemote(owner?.strikes ?? 0, limit)) {
        if (!posted) await tasks.markLateNoticePosted(task.id);
        if (!(await removeRoles(notice))) return false;
    }
    await tasks.clearLateNotice(task.id);
    return true;
};

const announceLate =
    (dependencies: Dependencies, ownersOf: Owners) =>
    async (handlers: NoticeHandlers, keepGoing = KEEP_GOING): Promise<RunSummary> => {
        const summary = emptyCounts();
        const finished = await drain(
            dependencies.tasks.lateNotices(),
            keepGoing,
            (page) => ownersOf(page.map(({ task }) => task)),
            async (notice, owners) => {
                if (await settleNotice(dependencies, handlers, notice, owners.get(notice.task.memberId)))
                    summary.done++;
                else summary.failed++;
            },
        );
        return { ...summary, finished };
    };

const excuseDeboarded =
    ({ tasks, requests, members, audit }: Dependencies) =>
    async (excused: (task: Task) => void, keepGoing = KEEP_GOING): Promise<boolean> => {
        for (const discordId of await members.listDeboardedWithOpenTasks()) {
            const closed = await audit.within(async (note) => {
                const member = await members.findByDiscordId(discordId);
                return member?.isDeboarded ? (await excuseTasks({ tasks, requests }, discordId, note)).excused : [];
            });
            closed.forEach(excused);
            if (!(await keepGoing())) return false;
        }
        return true;
    };

export const createReminderService = (dependencies: Dependencies) => {
    const ownersOf: Owners = async (page) => {
        const found = await dependencies.members.findByIds([...new Set(page.map(({ memberId }) => memberId))]);
        return new Map(found.map((member) => [member.id, member]));
    };
    return {
        excuseDeboarded: excuseDeboarded(dependencies),
        sendReminders: sendReminders(dependencies, ownersOf),
        strikeOverdue: strikeOverdue(dependencies, ownersOf),
        announceLate: announceLate(dependencies, ownersOf),
    };
};

export type ReminderService = ReturnType<typeof createReminderService>;
