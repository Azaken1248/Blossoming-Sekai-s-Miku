import { customer, dev } from './line.ts';

export const REQUEST_LINES = {
    'approval.approve': dev('Button on a request card', 'Approve'),
    'approval.deny': dev('Button on a request card', 'Deny'),
    'approval.expired': dev(
        'A button on an old request is pressed',
        '⌛ This request is more than {days} days old, so its buttons have expired. Please ask for a fresh request~ ♪',
    ),
    'approval.taskGone': dev('Card of a task that was deleted', '⚠️ That task no longer exists.'),
    'approval.requestClosed': dev('Card of a request that was closed', '⚠️ That request is closed.'),
    'approval.taskResolved': dev('Card of a task that is finished', '⚠️ That task has already been resolved.'),
    'approval.taskPaused': dev(
        'Extension approved for a paused task',
        '⚠️ That task is paused for a hiatus, so it has no deadline to extend.',
    ),
    'approval.extensionsUsed': dev(
        'Extension approved for a task with none left',
        '⚠️ That task has already used all of its extensions.',
    ),
    'approval.hiatusDecided': dev(
        'Card of a hiatus request that was answered',
        '⚠️ That hiatus request has already been decided.',
    ),
    'approval.hiatusGone': dev('Card of a hiatus request that was deleted', '⚠️ That hiatus request no longer exists.'),
    'approval.submissionApproved': dev('Card after the answer', '✅ Submission approved by {decider}'),
    'approval.submissionDenied': dev('Card after the answer', '❌ Submission denied by {decider}'),
    'approval.extensionApproved': dev('Card after the answer', '✅ Extension approved by {decider}'),
    'approval.extensionDenied': dev('Card after the answer', '❌ Extension denied by {decider}'),
    'approval.hiatusApproved': dev('Card after the answer', '✅ Hiatus approved by {decider}'),
    'approval.hiatusDenied': dev('Card after the answer', '❌ Hiatus denied by {decider}'),
    'approval.unanswered': dev('Card of a request nobody answered', '⌛ Closed: nobody answered within {days} days.'),
    'approval.taskRemoved': dev('Card of a task that is removed', '🗑️ Closed: {decider} removed the task.'),
    'approval.memberDeboarded': dev('Card of a member who is deboarded', '👋 Closed: {decider} deboarded the member.'),
    'approval.unreachable': dev(
        'The approval channel cannot be reached',
        "⚠️ I couldn't reach the approval channel, so your request was not sent. Please try again in a little while, or let a manager know~",
    ),

    'submission.approved': customer(
        'To the member, submission approved',
        '✨ Congratulations {member}! Your submission for **{task}** has been approved! Amazing work~ ♪',
    ),
    'submission.denied': customer(
        'To the member, submission denied',
        '{member} Your submission for **{task}** was not approved. Please check with staff for feedback! 💖',
    ),
    'submission.unanswered': customer(
        'Reminder channel, submission nobody answered',
        "⌛ {member} Nobody got to your submission for **{task}** in {days} days. I'm so sorry for the wait! Please send it again with `/submit`~ ♪",
    ),
    'submission.unansweredLog': dev(
        'Log channel, submission nobody answered',
        '⌛ The submission for **{task}** by {member} was closed: nobody answered within {days} days.',
    ),
    'submission.approvedLog': dev(
        'Log channel, submission approved',
        '✅ **{task}** completed by {member}! Amazing work~ Strikes: {strikes} ♪',
    ),
    'submission.approvedForgivenLog': dev(
        'Log channel, submission approved and a strike removed',
        '✅ **{task}** completed by {member}! Amazing work~ Strike removed. Current: {strikes} ♪',
    ),
    'submission.sent': customer(
        'Reply to /submit',
        '✅ Yay! Your submission for **{task}** has been sent for review! Keep up the amazing work~ ♪',
    ),
    'submission.waiting': customer(
        'Reply to /submit for a task already sent',
        "⏳ **{task}** is already waiting for review, so I didn't send it again. Hang tight~ ♪",
    ),
    'submission.picksSent': customer(
        'Reply to the task menu',
        '✅ Successfully sent {count} task(s) for review! Keep up the amazing work~ ♪',
    ),
    'submission.picksWaiting': customer(
        'Reply to the task menu, tasks already sent',
        "⏳ {count} task(s) already waiting for review, so I didn't send them again~",
    ),
    'submission.picksUnreachable': dev(
        'Reply to the task menu, approval channel unreachable',
        '⚠️ {count} could not reach the approval channel and were not sent. Please try those again in a little while.',
    ),
    'submission.pick': customer('Above the task menus', '✨ Please select the task(s) you want to submit:'),
    'submission.pickManyMenus': customer(
        'Above the task menus, more than one menu',
        'Each menu sends its tasks as soon as you pick. Use `/submit` again for tasks in another menu.',
    ),
    'submission.pickCut': customer(
        'Above the task menus, some tasks do not fit',
        'Showing {shown} of {total} tasks. For any other, use `/submit task:<task_name>`.',
    ),
    'submission.menu': dev('Hint in the task menu', 'Select task(s) to submit...'),
    'submission.menuRange': dev(
        'Hint in the task menu, more than one menu',
        'Tasks {first} to {last}: select task(s) to submit...',
    ),
    'submission.menuTask': dev('Under each task in the menu', 'Role: {role} | Due: {due}'),
    'submission.menuPaused': dev('Due date of a paused task in the menu', 'Paused'),
    'submission.noTasks': customer('Reply to /submit, no open tasks', '⚠️ No pending assignments found for this user.'),
    'submission.taskGone': customer(
        'Reply to /submit, the task is gone',
        '⚠️ Task not found. It might have been already submitted or removed.',
    ),
    'submission.taskUnknown': customer(
        'Reply to /submit, no task with that name',
        "⚠️ Task '{name}' not found. Use `/tasks` to see available tasks.",
    ),
    'submission.cardTitle': customer('Title of the review card', '✨ Submission Ready for Review! ♪'),
    'submission.cardTitleLate': customer(
        'Title of the review card, late task',
        '⚠️ Late Submission Ready for Review! ♪',
    ),
    'submission.cardText': customer(
        'Text of the review card',
        "Yay! {member} has finished their task and it's ready to shine! Let's take a look at this amazing work~ 🎉",
    ),
    'submission.cardTextLate': customer(
        'Text of the review card, late task',
        "{member} has finished their task, although it was submitted after the deadline. Let's take a look~ 🎉",
    ),
    'submission.cardDeadline': dev('Field on the review card, late task', '⏰ Original Deadline'),

    'extension.approved': customer(
        'To the member, extension approved',
        '✨ Good news {member}! Your extension request for **{task}** has been approved! New deadline: {deadline} ♪',
    ),
    'extension.denied': customer(
        'To the member, extension denied',
        '{member} Your extension request for **{task}** was not approved. Please check with staff for feedback! 💖',
    ),
    'extension.unanswered': customer(
        'Reminder channel, extension request nobody answered',
        "⌛ {member} Nobody got to your extension request for **{task}** in {days} days. I'm so sorry for the wait! Please ask again with `/extension`~ ♪",
    ),
    'extension.unansweredLog': dev(
        'Log channel, extension request nobody answered',
        '⌛ The extension request for **{task}** by {member} was closed: nobody answered within {days} days.',
    ),
    'extension.deadlinePassed': customer(
        'Reply to /extension after the deadline',
        "⚠️ The deadline for **{task}** has passed, so it can't be extended anymore. You can still send it with `/submit`, and finishing late still counts~ ♪",
    ),
    'review.newDeadline': customer(
        'Under an answer that moved the deadline',
        '📅 You have until {deadline} ({remaining})~',
    ),
    'extension.approvedLog': dev(
        'Log channel, extension approved',
        '⏰ Extension granted for {member} - **{task}**! New deadline: {deadline} ♪',
    ),
    'extension.sent': customer(
        'Reply to /extension',
        "✅ Extension request sent for **{task}**! Don't worry, everyone needs extra time sometimes~ ♪",
    ),
    'extension.waiting': customer(
        'Reply to /extension for a task already asked about',
        '⏳ An extension for **{task}** is already waiting for an answer, so I kept your first request. Hang tight~ ♪',
    ),
    'extension.used': customer(
        'Reply to /extension, no extensions left',
        '⚠️ This task has already been extended the maximum number of times ({limit}).',
    ),
    'extension.noTasks': customer('Reply to /extension, no open tasks', '⚠️ No pending assignments found.'),
    'extension.reasonMissing': customer(
        'Reply to /extension without a reason',
        '⚠️ Please provide a reason for the extension request.',
    ),
    'extension.whichTask': customer(
        'Reply to /extension, several tasks match',
        '⚠️ Please specify which task:\n{tasks}\n\nUse: `/extension task:<task_name> reason:<reason>`',
    ),
    'extension.whichTaskItem': dev('Each task in that list', '• **{task}** ({role})'),
    'extension.taskUnknown': customer('Reply to /extension, no task with that name', "⚠️ Task '{name}' not found."),
    'extension.paused': customer(
        'Reply to /extension for a paused task',
        '⚠️ This task is paused while you are on hiatus, so it has no deadline to extend. Its full time restarts when you return~ ♪',
    ),
    'extension.cardTitle': customer('Title of the extension card', '🌸 Extension Request ♪'),
    'extension.cardText': customer(
        'Text of the extension card',
        '{member} needs a bit more time to make something truly special! Everyone deserves the time to do their best~ ✨',
    ),
    'extension.cardLength': dev('Field on the extension card', 'Extension'),
    'extension.cardDays': dev('Extension length on the card', '{days} days'),
    'extension.cardDeadline': dev('Field on the extension card', 'Current Deadline'),
};
