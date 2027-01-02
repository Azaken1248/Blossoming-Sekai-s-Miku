import { DAY, HOUR, WEEK } from '../Utils/domain/durations.ts';
import type { Limits, ReminderThresholds, RoleRule } from '../Utils/domain/model.ts';

export interface RoleDefaults extends RoleRule {
    readonly key: string;
    readonly crew: boolean;
}

export const ROLE_TABLE: readonly RoleDefaults[] = [
    {
        key: 'va',
        name: 'VA',
        crew: true,
        tasks: { skit: 2 * WEEK, story: 3 * WEEK, joke_cover: 3 * WEEK },
        extension: WEEK,
    },
    {
        key: 'sva',
        name: 'SVA',
        crew: true,
        tasks: { short_cover: 3 * WEEK, full_cover: 4 * WEEK, joke_cover: 3 * WEEK },
        extension: 2 * WEEK,
    },
    {
        key: 'translyricist',
        name: 'translyricist',
        crew: true,
        tasks: { short_cover: 2 * WEEK, full_cover: 3 * WEEK },
        extension: 2 * WEEK,
    },
    {
        key: 'lyricist',
        name: 'lyricist',
        crew: true,
        tasks: { short_song: 4 * WEEK, long_song: 5 * WEEK },
        extension: 2 * WEEK,
    },
    {
        key: 'composer',
        name: 'composer',
        crew: true,
        tasks: { short_song: 5 * WEEK, long_song: 7 * WEEK },
        extension: 3 * WEEK,
    },
    {
        key: 'editor',
        name: 'editor',
        crew: true,
        tasks: { skit: 2 * WEEK, story: 3 * WEEK, color_mv: 3 * WEEK, '2d_mv': 5 * WEEK },
        extension: 2 * WEEK,
        taskExtensions: { skit: WEEK, story: WEEK },
    },
    {
        key: 'mixer',
        name: 'mixer',
        crew: true,
        tasks: { short_cover: 3 * WEEK, full_cover: 4 * WEEK },
        extension: 2 * WEEK,
    },
    {
        key: 'artist',
        name: 'artist',
        crew: true,
        tasks: { custom_task: WEEK },
        extension: 2 * WEEK,
    },
    {
        key: 'skit_writer',
        name: 'skit_writer',
        crew: true,
        tasks: { custom_task: WEEK },
        extension: WEEK,
    },
    {
        key: 'bot_dev',
        name: 'BOT DEV',
        crew: true,
        tasks: { bot_feature: 7 * DAY, bug_fix: 3 * DAY },
        extension: 3 * DAY,
    },
];

export const LIMITS: Limits = {
    strikes: 3,
    extensionsPerTask: 2,
    requestLifetimeMs: 14 * DAY,
    timeAfterReviewMs: 2 * DAY,
    similarDeadlineMs: 12 * HOUR,
    lateReminderMs: 12 * HOUR,
    timeAfterLateReminderMs: DAY,
};

export const REMINDER_THRESHOLDS: ReminderThresholds = {
    SHORT_TASK: { duration: 7 * DAY, firstReminder: 2 * DAY, finalReminder: DAY },
    MEDIUM_TASK: { duration: 21 * DAY, firstReminder: 5 * DAY, finalReminder: DAY },
    LONG_TASK: { firstReminder: 7 * DAY, finalReminder: DAY },
};

export const SCHEDULER_INTERVAL_MINUTES = 60;

export const SCHEDULER_LEASE_MINUTES = 10;
export const BULK_ASSIGN_SESSION_MINUTES = 15;
