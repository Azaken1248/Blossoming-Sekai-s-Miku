import type { Limits, ReminderThresholds, ReminderType, Task } from './model.ts';
import { dueReminder, thresholdFor } from './reminders.ts';

export const REMINDERS_PER_MESSAGE = 8;

export type DatedTask = Task & { readonly deadline: Date };

interface ReminderRules {
    readonly thresholds: ReminderThresholds;
    readonly limits: Pick<Limits, 'similarDeadlineMs' | 'lateReminderMs' | 'timeAfterLateReminderMs'>;
    readonly now: Date;
}

export interface PlannedReminder {
    readonly task: DatedTask;
    readonly postponedFrom: Date | null;
}

export interface ReminderGroup {
    readonly reminderType: ReminderType;
    readonly reminders: readonly PlannedReminder[];
}

interface Candidate extends PlannedReminder {
    readonly due: ReminderType | null;
    readonly soon: ReminderType | null;
}

const after = (date: Date, ms: number): Date => new Date(date.getTime() + ms);

const cameLate = (task: DatedTask, { thresholds, limits, now }: ReminderRules): boolean => {
    if (task.deadline <= now) return true;
    const { finalReminder } = thresholdFor(task, task.deadline, thresholds);
    const dueSince = Math.max(task.deadline.getTime() - finalReminder, task.assignedAt.getTime());
    return now.getTime() - dueSince > limits.lateReminderMs;
};

const typeAt = (task: Task, { thresholds }: ReminderRules, when: Date): ReminderType | null =>
    dueReminder(task, thresholds, when)?.reminderType ?? null;

const candidateFrom = (task: DatedTask, rules: ReminderRules): Candidate => {
    const { limits, now } = rules;
    const due = typeAt(task, rules, now);
    const soon = typeAt(task, rules, after(now, limits.similarDeadlineMs));
    const postponed = after(now, limits.timeAfterLateReminderMs);
    return postponed > task.deadline && cameLate(task, rules)
        ? { task: { ...task, deadline: postponed }, postponedFrom: task.deadline, due, soon }
        : { task, postponedFrom: null, due, soon };
};

const bySimilarDeadline = (candidates: readonly Candidate[], spanMs: number): Candidate[][] => {
    const groups: [Candidate, ...Candidate[]][] = [];
    for (const candidate of candidates) {
        const group = groups.at(-1);
        if (group && candidate.task.deadline <= after(group[0].task.deadline, spanMs)) group.push(candidate);
        else groups.push([candidate]);
    }
    return groups;
};

const intoMessages = (reminderType: ReminderType, group: readonly Candidate[]): ReminderGroup[] =>
    Array.from({ length: Math.ceil(group.length / REMINDERS_PER_MESSAGE) }, (_, page) => ({
        reminderType,
        reminders: group
            .slice(page * REMINDERS_PER_MESSAGE, (page + 1) * REMINDERS_PER_MESSAGE)
            .map(({ task, postponedFrom }) => ({ task, postponedFrom })),
    }));

export const planReminders = (tasks: readonly DatedTask[], rules: ReminderRules): ReminderGroup[] => {
    const candidates = tasks
        .map((task) => candidateFrom(task, rules))
        .sort((a, b) => a.task.deadline.getTime() - b.task.deadline.getTime());
    const groupsFor = (reminderType: ReminderType, eligible: readonly Candidate[]) =>
        bySimilarDeadline(eligible, rules.limits.similarDeadlineMs).filter((group) =>
            group.some(({ due }) => due === reminderType),
        );
    const finals = groupsFor(
        'final',
        candidates.filter(({ soon }) => soon === 'final'),
    );
    const settled = new Set(finals.flat());
    const firsts = groupsFor(
        'first',
        candidates.filter((candidate) => !settled.has(candidate) && (candidate.due ?? candidate.soon) === 'first'),
    );
    return [
        ...finals.flatMap((group) => intoMessages('final', group)),
        ...firsts.flatMap((group) => intoMessages('first', group)),
    ];
};
