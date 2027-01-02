import type { DueReminder, Member, ReminderThresholds, ReminderType, Task } from '../domain/model.ts';
import type { StatusCounts } from '../domain/taskGroups.ts';

export interface MemberProfile extends Member {
    readonly counts: StatusCounts;
    readonly open: readonly Task[];
    readonly recentCompleted: readonly Task[];
}

export interface TaskWithMember extends Task {
    readonly member: Member | null;
}

export interface NewTask {
    readonly memberId: string;
    readonly discordUserId: string;
    readonly roleCategoryId: string;
    readonly roleName: string;
    readonly taskType: string;
    readonly taskName?: string;
    readonly description?: string;
    readonly durationMs: number;
    readonly customExtension?: number | null;
    readonly sourceId?: string | undefined;
    readonly sourceHash?: string | undefined;
}

export interface HistoryFilters {
    readonly discordUserId?: string | null;
    readonly taskName?: string | null;
    readonly status?: string | null;
    readonly roleName?: string | null;
}

export interface FreeMember {
    readonly discordId: string;
    readonly username: string | null;
    readonly isOnHiatus: boolean;
    readonly lastTask: Task | null;
}

export interface Availability extends FreeMember {
    readonly isDeboarded: boolean;
    readonly isFree: boolean;
    readonly activeTask: Task | null;
}

export interface StrikeMove {
    readonly from: number;
    readonly to: number;
}

export type MarkLateResult =
    { readonly outcome: 'skipped' } | { readonly outcome: 'late'; readonly change: StrikeMove | null };

export interface LateNotice {
    readonly task: Task;
    readonly strikes: number;
    readonly added: boolean;
    readonly posted: boolean;
}

export type RemoveResult = 'removed' | 'completed' | 'missing';

export interface CompletedTask {
    readonly task: Task;
    readonly strikes: number | null;
}

export interface HiatusEnd {
    readonly restored: readonly Task[];
    readonly skipped: readonly Task[];
}

export interface DeadlineMove {
    readonly from: Date;
    readonly to: Date;
}

export type SeenTask = Pick<Task, 'deadline' | 'extensionCount'>;

export type ScheduledTask = Task & { readonly deadline: Date };

export interface Clock {
    now(): Date;
}

export interface TaskRepository {
    create(task: NewTask): Promise<Task>;
    findBySource(sourceId: string): Promise<{ readonly value: Task; readonly hash: string | null } | null>;
    findById(id: string): Promise<TaskWithMember | null>;
    findByIdentifier(discordUserId: string, identifier: string): Promise<Task | null>;
    listOpen(discordUserId: string): Promise<Task[]>;
    dueReminders(thresholds: ReminderThresholds, pageSize?: number): AsyncIterable<readonly DueReminder[]>;
    remindable(discordUserIds: readonly string[], until: Date): Promise<ScheduledTask[]>;
    overdue(pageSize?: number): AsyncIterable<readonly Task[]>;
    lateNotices(pageSize?: number): AsyncIterable<readonly LateNotice[]>;
    countHistory(filters: HistoryFilters): Promise<number>;
    pageHistory(filters: HistoryFilters, skip: number, limit: number): Promise<TaskWithMember[]>;
    markReminderSent(id: string, reminderType: ReminderType, deadline: Date): Promise<void>;
    postpone(id: string, move: DeadlineMove): Promise<boolean>;
    markLateNoticePosted(id: string): Promise<void>;
    clearLateNotice(id: string): Promise<void>;
    setSubmissionChannel(id: string, channelId: string): Promise<void>;
    complete(id: string): Promise<Task | null>;
    completeAndForgive(id: string): Promise<CompletedTask | null>;
    extend(id: string, extensionMs: number, seen?: SeenTask): Promise<ScheduledTask>;
    resumeAfterReview(id: string, requestedAt: Date): Promise<DeadlineMove | null>;
    excuseOpen(discordUserId: string): Promise<Task[]>;
    markLateAndStrike(id: string): Promise<MarkLateResult>;
    remove(id: string): Promise<RemoveResult>;
}

export interface MemberRepository {
    findOrCreate(discordId: string, username: string): Promise<{ member: Member; created: boolean }>;
    findByDiscordId(discordId: string): Promise<Member | null>;
    findByIds(ids: readonly string[]): Promise<Member[]>;
    findProfile(discordId: string): Promise<MemberProfile | null>;
    isActive(discordId: string): Promise<boolean>;
    reactivate(discordId: string, username?: string): Promise<Member | null>;
    deboard(discordId: string, message: string): Promise<Member | null>;
    listDeboardedWithOpenTasks(): Promise<string[]>;
    addStrike(discordId: string): Promise<number | null>;
    removeStrike(discordId: string): Promise<number | null>;
    countWithStrikes(): Promise<number>;
    pageWithStrikes(skip: number, limit: number): Promise<Member[]>;
    listFree(): Promise<FreeMember[]>;
    findAvailability(discordId: string): Promise<Availability | null>;
    startHiatus(discordId: string): Promise<number>;
    endHiatus(discordId: string): Promise<HiatusEnd | null>;
}
