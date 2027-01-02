import { customer, dev } from './line.ts';

export const TASK_LINES = {
    'assign.done': customer(
        'Reply to /assign',
        "✨ Assigned **{type}** to {member}! Let's create something wonderful together!\n📅 Deadline: {deadline}",
    ),
    'assign.log': dev(
        'Log channel, task assigned',
        "✨ Assigned **{type}** to {member} - Let's create something wonderful!",
    ),
    'assign.durationMissing': dev(
        'Custom task without a length',
        '❌ For custom tasks, you must specify duration_days (greater than 0).',
    ),
    'assign.customOnly': dev(
        'A length given for a standard task',
        '❌ duration_days and extension_days are only for Custom tasks. For standard tasks, duration is automatically set based on the task type.',
    ),
    'assign.notInServer': dev('Assigning to somebody who left', '❌ User not found in server.'),
    'assign.notOnboarded': dev(
        'Assigning to somebody not onboarded',
        "❌ User isn't onboarded yet. Use `/onboard` first, then assign the task again~",
    ),
    'assign.deboarded': dev(
        'Assigning to somebody deboarded',
        '❌ User has been deboarded. Use `/onboard` to bring them back first~',
    ),
    'assign.roleMissing': dev('The member lacks the role', "❌ User doesn't have the '{role}' role."),
    'assign.roleUnknown': dev(
        'A role that does not exist',
        "❌ There is no role called '{role}'. Start typing in the role option and pick one from the list~",
    ),
    'assign.typeInvalid': dev(
        'A task type the role does not have',
        "❌ Task type '{type}' is not valid for role '{role}'.\nValid tasks: {tasks}\nPick the role first, then the task list shows only that role's tasks~",
    ),

    'bulk.pick': dev(
        'Above the member menu of /bulkassign',
        '✨ **Bulk Assigning: {type} ({role})**\nPlease select up to 25 users to assign this task to:',
    ),
    'bulk.menu': dev('Hint in the member menu', 'Select users to assign this task to...'),
    'bulk.expired': dev('The menu is too old', '⚠️ This bulk assign session has expired. Please try again.'),
    'bulk.notYours': dev("Somebody else's menu", 'You cannot use this menu.'),
    'bulk.nonePicked': dev('Nobody was picked', 'No users selected.'),
    'bulk.dm': customer(
        'Direct message for a bulk task, first lines',
        "✨ **You've been assigned a new task!**\n**Type:** {type}\n**Role:** {role}",
    ),
    'bulk.dmName': dev('Direct message for a bulk task, its name', '**Name:** {name}'),
    'bulk.dmEnd': customer('Direct message for a bulk task, last line', "Let's do our best! ♪"),
    'bulk.log': dev('Log channel, bulk task assigned', '✨ **Bulk Assigned {type} ({role})** to: {members}'),
    'bulk.done': dev(
        'Result of /bulkassign',
        '✅ **Bulk Assign Complete!**\n\nSuccessfully assigned to {count} user(s).',
    ),
    'bulk.undelivered': dev('Result, messages that did not arrive', '📭 Could not DM {count} of them: {members}'),
    'bulk.failed': dev('Result, members who were skipped', '⚠️ **Failed for {count} user(s):**'),
    'bulk.failedItem': dev('Each member in that list', '• {member}: {reason}'),

    'remove.done': customer(
        'Reply to /removetask',
        '✅ Task **{task}** has been removed for {member}. Their work remains in the archives~ 🌸',
    ),
    'remove.log': dev('Log channel, task removed', '🗑️ Removed task **{task}** from {member}'),
    'remove.notFound': dev(
        'Reply to /removetask, no such task',
        '❌ Task not found for {member}. Use `/tasks @user` to see available tasks.',
    ),
    'remove.permanent': dev(
        'Reply to /removetask for a completed task',
        '❌ Cannot delete **{task}** - this task has been completed and is now part of the permanent record! Their work will be remembered~ 🌸',
    ),

    'reminder.first': customer(
        'First reminder before a deadline',
        '⏰ **Friendly Reminder**\n{member} Your task **{task}** ({role}) is due in **{days} day(s)**!\nKeep up the great work! ♪\n📅 Deadline: {deadline} ({remaining})',
    ),
    'reminder.final': customer(
        'Final reminder before a deadline',
        "🚨 **FINAL REMINDER**\n{member} Your task **{task}** ({role}) is due in **{days} day(s)**!\nYou can do this! The deadline is almost here, so let's give it our all~ ♪\n📅 Deadline: {deadline} ({remaining})",
    ),
    'reminder.firstMany': customer(
        'First reminder for several tasks due around the same time',
        '⏰ **Friendly Reminder**\n{member} You have **{count} tasks** due around the same time!\n{tasks}\nKeep up the great work! ♪',
    ),
    'reminder.finalMany': customer(
        'Final reminder for several tasks due around the same time',
        "🚨 **FINAL REMINDER**\n{member} You have **{count} tasks** due very soon!\n{tasks}\nYou can do this! The deadlines are almost here, so let's give it our all~ ♪",
    ),
    'reminder.item': dev('Each task in those reminders', '• **{task}** ({role}): {deadline} ({remaining})'),
    'reminder.itemPostponed': dev(
        'Each task in those reminders whose deadline moved',
        '• **{task}** ({role}): {deadline} ({remaining}) 🕐',
    ),
    'reminder.postponed': customer(
        'Under a final reminder that Miku sent late',
        "🕐 Sorry, this reminder is late, and that's on me! You have **{hours} hours** from now, with no strike~",
    ),
    'reminder.postponedMany': customer(
        'Under a final reminder for several tasks, sent late for some',
        "🕐 Sorry, this reminder is late, and that's on me! Tasks with a 🕐 have **{hours} hours** from now, with no strike~",
    ),
    'reminder.postponedLog': dev(
        'Log channel, final reminders that Miku sent late',
        '🕐 **Late reminders**\nI was offline or could not post, so these final reminders went out late. Each task now has {hours} hours from the reminder, with no strike:',
    ),
    'reminder.postponedItem': dev('Each task in that log message', '• {member} **{task}** ({role}): {deadline}'),
    'reminder.missed': customer(
        'Deadline missed, strike added',
        "💔 **Oh no... Deadline Missed**\n{member} The deadline for **{task}** has passed...\nStrike added. Total: {strikes}\nLet's work together to stay on track next time, okay? ♪",
    ),
    'reminder.missedAtLimit': customer(
        'Deadline missed, already at the strike limit',
        "💔 **Oh no... Deadline Missed**\n{member} The deadline for **{task}** has passed...\nNo strike added, already at the maximum: {strikes}\nLet's work together to stay on track next time, okay? ♪",
    ),

    'tasks.title': customer('Title of /tasks', "🎶 {username}'s Active Tasks ♪"),
    'tasks.text': customer(
        'Text of /tasks',
        "Here are all the wonderful things you're working on! Keep up the great work~ ✨",
    ),
    'tasks.details': dev('Each task in /tasks', '**Type:** {type}\n**Role:** {role}\n**Deadline:** {deadline}'),
    'tasks.late': dev('After the deadline of a late task', '⚠️ [LATE]'),
    'tasks.noRole': dev('A task with no role', 'N/A'),
    'tasks.none': dev('Reply to /tasks, never had one', '{member} has no tasks.'),
    'tasks.noneActive': dev('Reply to /tasks, none open', '{member} has no active tasks.'),
    'tasks.notFound': dev('Reply to /tasks, not a member', 'User not found.'),
    'tasks.deboarded': customer(
        'Reply to /tasks for somebody deboarded',
        'This member has been deboarded and is no longer part of the active SEKAI. Their completed tasks are archived for remembrance~ ✨',
    ),

    'history.title': customer('Title of /history', '📚 Task History ♪'),
    'history.footer': customer('Footer of /history', '🎵 Page {page}/{pages} | Total: {total} amazing task(s)!'),
    'history.empty': dev('Reply to /history, nothing matches', 'No tasks found matching the criteria.'),
    'history.byUser': dev('Active filter of /history', 'User: **{value}**'),
    'history.byTask': dev('Active filter of /history', 'Task: **{value}**'),
    'history.byStatus': dev('Active filter of /history', 'Status: **{value}**'),
    'history.byRole': dev('Active filter of /history', 'Role: **{value}**'),
    'history.details': dev(
        'Each task in /history',
        '**User:** {username}\n**Role:** {role}\n**Type:** {type}\n**Status:** {status}\n**Assigned:** {assigned}\n**Deadline:** {deadline}',
    ),
    'history.iconPending': dev('Before a pending task in /history', '🗒️'),
    'history.iconCompleted': dev('Before a completed task in /history', '✅'),
    'history.iconLate': dev('Before a late task in /history', '❌'),
    'history.iconOther': dev('Before any other task in /history', 'ℹ️'),
    'history.unknownUser': dev('A task whose member is gone', 'Unknown'),
};
