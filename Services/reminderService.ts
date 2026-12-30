import type { LateNotice, MemberRepository, TaskRepository } from '../Utils/DBUtils/types.ts';
import { type AuditTrail, strikeChange, taskTarget } from '../Utils/domain/audit.ts';
import type { Limits, Member, ReminderThresholds, ReminderType, Task } from '../Utils/domain/model.ts';
import { shouldDemote } from '../Utils/domain/strikes.ts';
import { type ExcusalStores, excuseTasks } from './excuseTasks.ts';
import type { KeepGoing } from './leaseService.ts';

interface Dependencies {
    readonly tasks: Pick<
        TaskRepository,
        | 'excuseOpen'
        | 'dueReminders'
        | 'markReminderSent'
        | 'overdue'
        | 'markLateAndStrike'
        | 'lateNotices'
        | 'markLateNoticePosted'
        | 'clearLateNotice'
    >;
    readonly requests: ExcusalStores['requests'];
    readonly members: Pick<MemberRepository, 'findByIds' | 'findByDiscordId' | 'listDeboardedWithOpenTasks'>;
    readonly thresholds: () => ReminderThresholds;
    readonly limits: () => Limits;
    readonly audit: AuditTrail;
}

export type OverdueSkip = 'hiatus' | 'orphaned' | 'changed' | 'noMemberRecord';

export interface ReminderHandlers {
    readonly send: (task: Task, reminderType: ReminderType) => Promise<boolean>;
    readonly skip: (task: Task) => void;
}

export interface OverdueHandlers {
    readonly struck: (task: Task, strikes: number) => void;
    readonly skip: (task: Task, reason: OverdueSkip) => void;
}

export type { LateNotice };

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

const drain = async <Item>(
    pages: AsyncIterable<readonly Item[]>,
    keepGoing: KeepGoing,
    work: (item: Item, owners: ReadonlyMap<string, Member>) => Promise<void>,
    ownersOf: (page: readonly Item[]) => Promise<ReadonlyMap<string, Member>>,
): Promise<boolean> => {
    for await (const page of pages) {
        const owners = await ownersOf(page);
        for (const item of page) await work(item, owners);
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

const sendReminders =
    ({ tasks, thresholds }: Dependencies, ownersOf: Owners) =>
    async ({ send, skip }: ReminderHandlers, keepGoing = KEEP_GOING): Promise<RunSummary> => {
        const summary = emptyCounts();
        const finished = await drain(
            tasks.dueReminders(thresholds()),
            keepGoing,
            async ({ task, reminderType }, owners) => {
                if (owners.get(task.memberId)?.isOnHiatus) {
                    skip(task);
                    summary.skipped++;
                } else if (await send(task, reminderType)) {
                    await tasks.markReminderSent(task.id, reminderType);
                    summary.done++;
                } else summary.failed++;
            },
            (page) => ownersOf(page.map(({ task }) => task)),
        );
        return { ...summary, finished };
    };

const overdueOutcome = (
    dependencies: Dependencies,
    task: Task,
    owner: Member | undefined,
): Promise<OverdueSkip | number> | OverdueSkip => {
    if (!owner) return 'orphaned';
    if (owner.isOnHiatus) return 'hiatus';
    return strikeLate(dependencies, task);
};

const strikeOverdue =
    (dependencies: Dependencies, ownersOf: Owners) =>
    async ({ struck, skip }: OverdueHandlers, keepGoing = KEEP_GOING): Promise<RunSummary> => {
        const summary = emptyCounts();
        const finished = await drain(
            dependencies.tasks.overdue(),
            keepGoing,
            async (task, owners) => {
                const outcome = await overdueOutcome(dependencies, task, owners.get(task.memberId));
                if (typeof outcome === 'string') {
                    skip(task, outcome);
                    summary.skipped++;
                    return;
                }
                struck(task, outcome);
                summary.done++;
            },
            ownersOf,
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
            async (notice, owners) => {
                if (await settleNotice(dependencies, handlers, notice, owners.get(notice.task.memberId)))
                    summary.done++;
                else summary.failed++;
            },
            (page) => ownersOf(page.map(({ task }) => task)),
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
