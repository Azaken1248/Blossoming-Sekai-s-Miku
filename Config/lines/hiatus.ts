import { customer, dev } from './line.ts';

export const HIATUS_LINES = {
    'hiatus.reasonMissing': customer(
        'Reply to /hiatus without a reason',
        '⚠️ Please provide a reason for the hiatus request.',
    ),
    'hiatus.sent': customer(
        'Reply to /hiatus',
        '✅ Your hiatus request has been sent for review! I hope everything is okay~ ♪',
    ),
    'hiatus.cardTitle': customer('Title of the hiatus card', '🏖️ Hiatus Request ♪'),
    'hiatus.cardText': customer(
        'Text of the hiatus card',
        '{member} needs to take a little break. Taking care of yourself is important! 💖',
    ),
    'hiatus.approved': customer(
        'To the member, hiatus approved',
        "🌸 {member} Your hiatus request has been approved! All your tasks are paused. Take care and come back when you're ready~ ♪",
    ),
    'hiatus.approvedLog': dev(
        'Log channel, hiatus approved',
        '🏖️ Hiatus approved for {member}. All {count} pending task(s) paused. Take the time you need!',
    ),
    'hiatus.denied': customer(
        'To the member, hiatus denied',
        '{member} Your hiatus request was not approved. Please reach out to staff if you have questions! 💖',
    ),
    'hiatus.granted': dev(
        'Reply to /hiatus for somebody else',
        '✅ Hiatus granted to {member}! All {count} pending task(s) have been paused.',
    ),
    'hiatus.grantedNotice': customer(
        'To the member, hiatus given by an owner',
        "🌸 {member} You've been granted hiatus! All your tasks are paused. Take the time you need and come back when you're ready~ ♪",
    ),
    'hiatus.grantedLog': dev(
        'Log channel, hiatus given by an owner',
        '🏖️ Hiatus granted directly to {member} by {author}. All {count} pending task(s) paused.',
    ),
    'hiatus.notFound': dev('Reply to /endhiatus, not a member', '❌ User not found.'),
    'hiatus.notOnHiatus': customer(
        'Reply to /endhiatus for somebody not on hiatus',
        '⚠️ {member} is not currently on hiatus, so there are no paused deadlines to restore.',
    ),
    'hiatus.ended': customer('Reply to /endhiatus', '✅ Hiatus ended for {member}.'),
    'hiatus.endedRestarted': customer(
        'Under that reply, tasks restarted',
        '⏰ Restarted {count} task(s) with their full time. Welcome back! ♪',
    ),
    'hiatus.endedSkipped': dev(
        'Under that reply, tasks that could not restart',
        '⚠️ These task(s) have no stored length and are still paused — please remove them and assign them again:',
    ),
    'hiatus.endedSkippedItem': dev('Each task in that list', '• **{task}**'),
    'hiatus.endedLog': dev('Log channel, hiatus ended', '🌸 Welcome back! Ended hiatus for {member}'),
    'hiatus.endedRestoredLog': dev(
        'Log channel, hiatus ended and tasks restarted',
        '🌸 Welcome back! Ended hiatus for {member} - restored {count} task(s)',
    ),
    'hiatus.endedSkippedLog': dev(
        'Log channel, some tasks could not restart',
        '🌸 Welcome back! Ended hiatus for {member} - restored {count} task(s), {skipped} still paused with no stored length',
    ),
};
