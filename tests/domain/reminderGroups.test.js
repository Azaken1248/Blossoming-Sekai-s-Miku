import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, REMINDER_THRESHOLDS } from '../../Config/roleTable.ts';
import { DAY, HOUR } from '../../Utils/domain/durations.ts';
import { planReminders, REMINDERS_PER_MESSAGE } from '../../Utils/domain/reminderGroups.ts';

const NOW = new Date('2026-06-15T12:00:00.000Z');
const at = (offset) => new Date(NOW.getTime() + offset);
const task = (id, left, fields = {}) => ({
    id,
    assignedAt: at(-10 * DAY),
    durationMs: 14 * DAY,
    deadline: at(left),
    firstReminderSent: false,
    finalReminderSent: false,
    ...fields,
});
const plan = (tasks, limits = {}, thresholds = REMINDER_THRESHOLDS) =>
    planReminders(tasks, { thresholds, limits: { ...LIMITS, ...limits }, now: NOW });
const names = (groups) =>
    groups.map(({ reminderType, reminders }) => [reminderType, reminders.map((one) => one.task.id).join('+')]);
const moves = (groups) =>
    groups.flatMap(({ reminders }) =>
        reminders.map(({ task: { deadline }, postponedFrom }) => [
            deadline.getTime() - NOW.getTime(),
            postponedFrom && postponedFrom.getTime() - NOW.getTime(),
        ]),
    );

describe('grouping reminders by time', () => {
    test('puts tasks due within 12 hours of the soonest in one message, soonest first', () => {
        const due = [task('b', 32 * HOUR), task('a', 20 * HOUR), task('c', 32 * HOUR + 1)];
        assert.deepEqual(names(plan(due)), [
            ['final', 'a+b'],
            ['first', 'c'],
        ]);
    });

    test('measures from the soonest task, so a chain of tasks does not grow without end', () => {
        const due = [task('a', 2 * DAY), task('b', 2 * DAY + 8 * HOUR), task('c', 2 * DAY + 16 * HOUR)];
        assert.deepEqual(names(plan(due)), [
            ['first', 'a+b'],
            ['first', 'c'],
        ]);
    });

    test('sends nothing when no task is due yet, however similar the deadlines', () => {
        assert.deepEqual(plan([task('a', 5 * DAY + HOUR), task('b', 5 * DAY + 2 * HOUR)]), []);
        const waiting = { firstReminderSent: true };
        assert.deepEqual(plan([task('a', 25 * HOUR, waiting), task('b', 26 * HOUR, waiting)]), []);
        assert.deepEqual(plan([]), []);
    });

    test('takes along a first reminder that would be due within 12 hours', () => {
        const due = [
            task('a', 5 * DAY),
            task('b', 5 * DAY + 12 * HOUR),
            task('short', 5 * DAY, { durationMs: 7 * DAY }),
        ];
        assert.deepEqual(names(plan(due)), [['first', 'a+b']]);
    });

    test('does not repeat a first reminder that was sent', () => {
        const due = [task('a', 3 * DAY), task('b', 3 * DAY, { firstReminderSent: true })];
        assert.deepEqual(names(plan(due)), [['first', 'a']]);
    });

    test('leaves out a task whose final reminder was sent', () => {
        const due = [task('a', 20 * HOUR), task('sent', 20 * HOUR, { finalReminderSent: true })];
        assert.deepEqual(names(plan(due)), [['final', 'a']]);
    });

    test('starts a new message after eight tasks', () => {
        const due = Array.from({ length: REMINDERS_PER_MESSAGE + 1 }, (_, index) => task(String(index), 20 * HOUR));
        assert.deepEqual(names(plan(due)), [
            ['final', '0+1+2+3+4+5+6+7'],
            ['final', '8'],
        ]);
    });

    test('follows the setting', () => {
        const due = [task('a', 20 * HOUR), task('b', 21 * HOUR)];
        assert.deepEqual(names(plan(due, { similarDeadlineMs: 30 * 60_000 })), [
            ['final', 'a'],
            ['final', 'b'],
        ]);
    });
});

describe('a final reminder that went out late', () => {
    test('gives a day from now when the deadline has passed or under 12 hours are left', () => {
        assert.deepEqual(moves(plan([task('a', -3 * DAY)])), [[DAY, -3 * DAY]]);
        assert.deepEqual(moves(plan([task('a', 0)])), [[DAY, 0]]);
        assert.deepEqual(moves(plan([task('a', 12 * HOUR - 1)])), [[DAY, 12 * HOUR - 1]]);
        assert.deepEqual(moves(plan([task('a', 12 * HOUR)])), [[12 * HOUR, null]]);
    });

    test('groups by the new deadlines', () => {
        const groups = plan([task('old', -DAY), task('soon', 20 * HOUR), task('missed', HOUR)]);
        assert.deepEqual(names(groups), [['final', 'soon+old+missed']]);
        assert.deepEqual(moves(groups), [
            [20 * HOUR, null],
            [DAY, -DAY],
            [DAY, HOUR],
        ]);
    });

    test('is not assumed for a task that was given too recently to be warned earlier', () => {
        const given = (ago) => task('a', 6 * HOUR, { assignedAt: at(-ago), durationMs: 6 * HOUR + ago });
        assert.deepEqual(moves(plan([given(HOUR)])), [[6 * HOUR, null]]);
        assert.deepEqual(moves(plan([given(12 * HOUR)])), [[6 * HOUR, null]]);
        assert.deepEqual(moves(plan([given(12 * HOUR + 1)])), [[DAY, 6 * HOUR]]);
    });

    test('is assumed once the deadline has passed, however short the task was', () => {
        const short = (left) => task('a', left, { assignedAt: at(-HOUR), durationMs: HOUR + left });
        assert.deepEqual(moves(plan([short(0)])), [[DAY, 0]]);
        assert.deepEqual(moves(plan([short(-1)])), [[DAY, -1]]);
    });

    test('never brings a deadline forward', () => {
        const early = {
            ...REMINDER_THRESHOLDS,
            MEDIUM_TASK: { ...REMINDER_THRESHOLDS.MEDIUM_TASK, finalReminder: 3 * DAY },
        };
        assert.deepEqual(moves(plan([task('a', 30 * HOUR)], {}, early)), [[30 * HOUR, null]]);
        assert.deepEqual(moves(plan([task('a', DAY)], {}, early)), [[DAY, null]]);
    });

    test('does not apply to a first reminder', () => {
        assert.deepEqual(moves(plan([task('a', 25 * HOUR)])), [[25 * HOUR, null]]);
    });
});
