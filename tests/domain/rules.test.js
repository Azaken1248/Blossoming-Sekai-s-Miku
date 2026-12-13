import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    isCompleted,
    isLate,
    isOpen,
    isPending,
    planAssignment,
    plannedDuration,
    storedRoleName,
    taskTitle,
} from '../../Utils/domain/assignments.ts';
import { DAY, HOUR, MINUTE, WEEK } from '../../Utils/domain/durations.ts';
import { DomainError } from '../../Utils/domain/errors.ts';
import { ConfigError } from '../../Utils/domain/extensions.ts';
import { TASK_STATUS } from '../../Utils/domain/model.ts';
import { dueReminder, reminderWindow } from '../../Utils/domain/reminders.ts';
import { crewRoleNames, heldCrewRoles, heldRoleNames } from '../../Utils/domain/roles.ts';

const NOW = new Date('2026-06-15T12:00:00.000Z');
const at = (offset) => new Date(NOW.getTime() + offset);
const RULES = {
    va1: { name: 'VA', tasks: { skit: 2 * WEEK } },
    va2: { name: 'VA', tasks: { skit: WEEK, story: 3 * WEEK } },
    ed: { name: 'Editor', tasks: { mv: 8 * WEEK, zero: 0 } },
};

describe('durations', () => {
    test('are in milliseconds', () => {
        assert.deepEqual([MINUTE, HOUR, DAY, WEEK], [60_000, 3_600_000, 86_400_000, 604_800_000]);
    });
});

describe('errors', () => {
    test('carry a code, and details when the code has them', () => {
        const missing = new DomainError('ROLE_MISSING', { roleName: 'VA' });
        assert.deepEqual(
            [missing.name, missing.message, missing.code, missing.details],
            ['DomainError', 'ROLE_MISSING', 'ROLE_MISSING', { roleName: 'VA' }],
        );
        assert.equal(new DomainError('TASK_NOT_FOUND').details, undefined);
    });

    test('a configuration error keeps its own message', () => {
        const error = new ConfigError('Role category 1 is not present');
        assert.ok(error instanceof DomainError);
        assert.deepEqual(
            [error.name, error.code, error.message],
            ['ConfigError', 'CONFIG_MISSING_ROLE', 'Role category 1 is not present'],
        );
    });
});

describe('task status', () => {
    test('is pending, late, completed or neither; open means pending or late', () => {
        const table = Object.values(TASK_STATUS).map((status) =>
            [isPending, isLate, isCompleted, isOpen].map((check) => check({ status })),
        );
        assert.deepEqual(table, [
            [true, false, false, true],
            [false, false, true, false],
            [false, true, false, true],
            [false, false, false, false],
        ]);
    });

    test('a task is titled by its name, or its type', () => {
        assert.equal(taskTitle({ taskName: 'Intro', taskType: 'skit' }), 'Intro');
        assert.equal(taskTitle({ taskName: '', taskType: 'skit' }), 'skit');
    });
});

describe('planning an assignment', () => {
    const plan = (request) => planAssignment({ roleName: 'VA', roleIds: ['va1', 'va2'], ...request }, RULES);
    const refuses = (request, code, details) =>
        assert.throws(
            () => plan(request),
            (error) => {
                assert.ok(error instanceof DomainError);
                assert.deepEqual([error.code, error.details], [code, details]);
                return true;
            },
        );

    test('a standard task uses the first held role that has it', () => {
        assert.deepEqual(plan({ taskType: 'skit' }), {
            roleCategoryId: 'va1',
            roleName: 'VA',
            durationMs: 2 * WEEK,
            customExtension: null,
        });
        assert.equal(plan({ taskType: 'story' }).roleCategoryId, 'va2');
        assert.equal(plan({ taskType: 'skit', roleIds: ['va2'] }).durationMs, WEEK);
    });

    test('a custom task uses its own length and optional extension', () => {
        assert.deepEqual(plan({ taskType: 'custom', durationDays: 10, extensionDays: 4 }), {
            roleCategoryId: 'va1',
            roleName: 'VA',
            durationMs: 10 * DAY,
            customExtension: 4 * DAY,
        });
        assert.equal(plan({ taskType: 'custom', durationDays: 0.5 }).customExtension, null);
        assert.equal(plan({ taskType: 'custom', durationDays: 1, extensionDays: 0 }).customExtension, null);
    });

    test('a custom task needs a positive length', () => {
        for (const durationDays of [undefined, null, 0, -1, Number.NaN]) {
            refuses({ taskType: 'custom', durationDays }, 'CUSTOM_DURATION_REQUIRED', undefined);
        }
    });

    test('a task type with no length in the rule is not offered', () => {
        refuses({ taskType: 'zero', roleName: 'Editor', roleIds: ['ed'] }, 'TASK_TYPE_INVALID', {
            taskType: 'zero',
            roleName: 'Editor',
            validTasks: ['mv', 'zero'],
        });
    });

    test('a standard task takes no length or extension', () => {
        refuses({ taskType: 'skit', durationDays: 1 }, 'CUSTOM_FIELDS_NOT_ALLOWED', undefined);
        refuses({ taskType: 'skit', extensionDays: 1 }, 'CUSTOM_FIELDS_NOT_ALLOWED', undefined);
    });

    test('the member must hold a role with that name', () => {
        refuses({ taskType: 'skit', roleIds: ['ed'] }, 'ROLE_MISSING', { roleName: 'VA' });
        refuses({ taskType: 'custom', durationDays: 1, roleIds: [] }, 'ROLE_MISSING', { roleName: 'VA' });
    });

    test('a role name typed instead of picked must exist', () => {
        refuses({ taskType: 'skit', roleName: 'Nope' }, 'ROLE_NAME_UNKNOWN', { roleName: 'Nope' });
        refuses({ taskType: 'skit', roleName: 'va' }, 'ROLE_NAME_UNKNOWN', { roleName: 'va' });
    });

    test('the role must have that task type; the valid ones come from the first role of that name', () => {
        refuses({ taskType: 'story', roleIds: ['va1'] }, 'TASK_TYPE_INVALID', {
            taskType: 'story',
            roleName: 'VA',
            validTasks: ['skit'],
        });
        refuses({ taskType: 'mv', roleIds: ['va2'] }, 'TASK_TYPE_INVALID', {
            taskType: 'mv',
            roleName: 'VA',
            validTasks: ['skit'],
        });
        refuses({ taskType: 'toString' }, 'TASK_TYPE_INVALID', {
            taskType: 'toString',
            roleName: 'VA',
            validTasks: ['skit'],
        });
    });
});

describe('reminders', () => {
    const THRESHOLDS = {
        SHORT_TASK: { duration: 7 * DAY, firstReminder: 2 * DAY, finalReminder: 12 * HOUR },
        MEDIUM_TASK: { duration: 14 * DAY, firstReminder: 4 * DAY, finalReminder: DAY },
        LONG_TASK: { firstReminder: 7 * DAY, finalReminder: 3 * DAY },
    };

    for (const [label, duration, remaining, sent, expected] of [
        ['short at its longest, at the first threshold', 7 * DAY, 2 * DAY, {}, 'first'],
        ['short, just before it', 7 * DAY, 2 * DAY + 1, {}, null],
        ['medium by one millisecond', 7 * DAY + 1, 4 * DAY, {}, 'first'],
        ['medium at its longest', 14 * DAY, 4 * DAY + 1, {}, null],
        ['long', 14 * DAY + 1, 7 * DAY, {}, 'first'],
        ['long, final', 14 * DAY + 1, 3 * DAY, { firstReminderSent: true }, 'final'],
        ['both due sends only the final', 7 * DAY, HOUR, {}, 'final'],
        ['final at its threshold with the first unsent', 7 * DAY, 12 * HOUR, {}, 'final'],
        ['first just before the final threshold', 7 * DAY, 12 * HOUR + 1, {}, 'first'],
        ['a final already sent ends reminders', 7 * DAY, HOUR, { finalReminderSent: true }, null],
        ['final at its threshold', 7 * DAY, 12 * HOUR, { firstReminderSent: true }, 'final'],
        ['before final', 7 * DAY, 12 * HOUR + 1, { firstReminderSent: true }, null],
        ['both sent', 7 * DAY, HOUR, { firstReminderSent: true, finalReminderSent: true }, null],
    ]) {
        test(label, () => {
            const deadline = at(remaining);
            const task = { deadline, assignedAt: new Date(deadline.getTime() - duration), ...sent };
            assert.equal(dueReminder(task, THRESHOLDS, NOW)?.reminderType ?? null, expected);
        });
    }

    test('the stored length picks the thresholds, so an extension keeps them', () => {
        const extended = { deadline: at(4 * DAY), assignedAt: at(-30 * DAY), durationMs: 7 * DAY };
        assert.equal(dueReminder(extended, THRESHOLDS, NOW), null);
        assert.equal(dueReminder({ ...extended, deadline: at(2 * DAY) }, THRESHOLDS, NOW)?.reminderType, 'first');
        assert.equal(dueReminder({ ...extended, durationMs: null }, THRESHOLDS, NOW)?.reminderType, 'first');
    });

    test('a paused task, with no deadline, is never reminded', () => {
        assert.equal(dueReminder({ deadline: null, assignedAt: at(-DAY), durationMs: DAY }, THRESHOLDS, NOW), null);
    });

    test('the window covers the earliest reminder of any task length', () => {
        assert.equal(reminderWindow(THRESHOLDS), 7 * DAY);
        const finalLongest = {
            ...THRESHOLDS,
            SHORT_TASK: { duration: DAY, firstReminder: HOUR, finalReminder: 9 * DAY },
        };
        assert.equal(reminderWindow(finalLongest), 9 * DAY);
        const mediumLongest = {
            ...THRESHOLDS,
            MEDIUM_TASK: { duration: DAY, firstReminder: 8 * DAY, finalReminder: HOUR },
        };
        assert.equal(reminderWindow(mediumLongest), 8 * DAY);
    });
});

describe('crew roles', () => {
    const CREW = ['va1', 'ed', 'nameless', 'unknown'];
    const rules = { ...RULES, nameless: { name: '', tasks: {} } };

    test('are the held ones, in configured order', () => {
        assert.deepEqual(heldCrewRoles(['ed', 'other', 'va1'], CREW), ['va1', 'ed']);
        assert.deepEqual(heldCrewRoles([], CREW), []);
    });

    test('are named when the rule has a name', () => {
        assert.deepEqual(crewRoleNames(['unknown', 'nameless', 'ed', 'va1'], CREW, rules), ['VA', 'Editor']);
    });
});

describe('held roles', () => {
    test('are every named role in the table the member holds, crew or not', () => {
        const rules = {
            va: { name: 'VA', tasks: {} },
            bot: { name: 'BOT DEV', tasks: {} },
            nameless: { name: '', tasks: {} },
        };
        assert.deepEqual(heldRoleNames(['bot', 'other', 'nameless', 'va'], rules), ['VA', 'BOT DEV']);
        assert.deepEqual(heldRoleNames([], rules), []);
    });
});

describe('plannedDuration', () => {
    const rules = { 10: { name: 'VA', tasks: { skit: 1000 }, extension: 0 } };
    const plan = (changes) =>
        plannedDuration({ roleCategoryId: '10', taskType: 'skit', duration: null, ...changes }, rules);

    test('uses the role rule unless a duration is given', () => {
        assert.equal(plan({}), 1000);
        assert.equal(plan({ duration: 7 }), 7);
        assert.equal(plan({ taskType: 'custom', duration: 9 }), 9);
    });

    test('refuses an unknown role, an unknown task and a custom task with no duration', () => {
        assert.throws(() => plan({ roleCategoryId: '11' }), {
            code: 'ROLE_UNKNOWN',
            details: { roleCategoryId: '11' },
        });
        assert.throws(() => plan({ roleCategoryId: 'toString' }), { code: 'ROLE_UNKNOWN' });
        assert.throws(() => plan({ taskType: 'nope', duration: 5 }), {
            code: 'TASK_TYPE_INVALID',
            details: { taskType: 'nope', roleName: 'VA', validTasks: ['skit'] },
        });
        assert.throws(() => plan({ taskType: 'custom' }), { code: 'CUSTOM_DURATION_REQUIRED' });
    });
});

describe('storedRoleName', () => {
    const rule = { name: 'BOT DEV', tasks: {}, extension: 0 };

    test('takes the role name from the role, whatever case or spacing was sent', () => {
        assert.equal(storedRoleName(undefined, rule), 'BOT DEV');
        assert.equal(storedRoleName('', rule), 'BOT DEV');
        assert.equal(storedRoleName('  ', rule), 'BOT DEV');
        assert.equal(storedRoleName(' bot dev ', rule), 'BOT DEV');
    });

    test('refuses a name that is another role', () => {
        assert.throws(() => storedRoleName('BOT', rule), {
            code: 'ROLE_NAME_MISMATCH',
            details: { roleName: 'BOT', expected: 'BOT DEV' },
        });
    });
});
