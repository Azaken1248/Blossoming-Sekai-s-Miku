import { customer, dev } from './line.ts';

export const MEMBER_LINES = {
    'member.welcomed': customer(
        'Reply to /onboard for somebody new',
        "🎉 Welcome to our SEKAI, {member}! I'm so excited to create amazing things with you~ ♪\nStrikes: **{strikes}**",
    ),
    'member.welcomedLog': dev('Log channel, member onboarded', '🎉 Welcomed {member} to our SEKAI!'),
    'member.restored': customer(
        'Reply to /onboard for somebody who comes back',
        '🌸 Welcome back to our SEKAI, {member}! Your record has been restored~ ♪\nStrikes: **{strikes}**',
    ),
    'member.restoredLog': dev('Log channel, member came back', '🌸 Re-onboarded {member} - welcome back!'),
    'member.alreadyOnboarded': customer(
        'Reply to /onboard for a current member',
        '✨ {member} is already part of our SEKAI!\nStrikes: **{strikes}**',
    ),
    'member.farewell': customer(
        'Farewell on the profile when /deboard has no message',
        '✨ ~Scouted in a different SEKAI~ ✨',
    ),
    'member.deboarded': customer(
        'Reply to /deboard',
        '👋 {member} has been safely deboarded. Their completed tasks will remain in our records as a memory of their time with us~ ✨\n✨ Status: {farewell}',
    ),
    'member.deboardedLog': dev(
        'Log channel, member deboarded',
        "👋 {member} has been deboarded. All their work remains in the SEKAI's memory.",
    ),
    'member.tasksClosed': dev('Under both, tasks that were open', '📋 Open tasks closed: {tasks}'),
    'member.tasksClosedMore': dev(
        'Under both, more open tasks than shown',
        '📋 Open tasks closed: {tasks} and {count} more',
    ),
    'member.notInDatabase': dev('Reply to /deboard, not a member', 'User not found in the database.'),
    'member.alreadyDeboarded': dev('Reply to /deboard, already gone', '{member} has already been deboarded.'),

    'strike.added': customer(
        'Reply to /strike add',
        '⛔ Strike added to {member}.\nReason: **{reason}**\nTotal: **{strikes}**',
    ),
    'strike.addedLog': dev('Log channel, strike added', '⚡ Added strike to {member}. Reason: {reason}'),
    'strike.atLimit': dev(
        'Reply to /strike add, already at the limit',
        'ℹ️ {member} is already at the maximum of {limit} strikes, so nothing was added.',
    ),
    'strike.removed': customer('Reply to /strike remove', '✅ Strike removed for {member}.\nTotal: **{strikes}**'),
    'strike.removedLog': dev('Log channel, strike removed', '✨ Removed strike from {member} - Great improvement!'),
    'strike.none': dev(
        'Reply to /strike remove, no strikes',
        'ℹ️ {member} has no strikes, so there was nothing to remove.',
    ),
    'strike.notOnboarded': dev(
        'Reply to /strike, not a member',
        "❌ {member} isn't onboarded yet, so their strikes can't change. An owner can add them with `/onboard`~",
    ),
    'strike.unknownAction': dev(
        'Reply to an unknown /strike command',
        '⚠️ Unknown strike action. Use `add`, `remove` or `list`.',
    ),
    'strike.dmFailed': dev(
        'Under /strike add, the message did not arrive',
        "📭 I couldn't DM {member} about losing their crew roles.",
    ),
    'strike.rolesRemoved': customer(
        'To the member, roles removed at the strike limit',
        "🚨 **Important Notice:** You've reached {limit} strikes and your crew roles have been removed. Don't give up though - you can always make a comeback! ♪",
    ),
    'strike.rolesRemovedLog': dev(
        'Log channel, roles removed at the strike limit',
        '🚨 **Demotion Notice** - {member} has reached {limit} strikes and crew roles have been removed.',
    ),
    'strike.addedRolesKept': dev('Under /strike add, roles could not be removed', '⚠️ {advice}'),
    'strike.limitReached': dev(
        'Log channel, roles could not be removed',
        '⚠️ {member} has reached {limit} strikes. {advice}',
    ),
    'strike.rolesKept': dev(
        'The advice in both',
        "I couldn't remove their crew roles. Please check that I can manage roles and that my role is above their crew roles, then use `/strike add` again or remove the roles by hand.",
    ),
    'strike.rolesKeptRetrying': dev(
        'Log channel, roles could not be removed in the hourly run',
        "⚠️ {member} has reached {limit} strikes, but I couldn't remove their crew roles. I'll try again every hour. Please check that I can manage roles and that my role is above their crew roles.",
    ),
    'strike.listEmpty': customer(
        'Reply to /strike list, nobody has any',
        '✨ Wonderful news! No one currently has any strikes. Everyone is doing amazing work! ♪',
    ),
    'strike.listTitle': customer('Title of /strike list', '⚠️ active Strikes List'),
    'strike.listText': customer(
        'Text of /strike list',
        "Here is the list of users with active strikes.\nLet's do our best to clear them!",
    ),
    'strike.listFooter': customer(
        'Footer of /strike list',
        'Page {page}/{pages} | {total} member(s) with strikes | Keep doing your best everyone! ♪',
    ),
    'strike.listMembers': dev('Field of /strike list', 'Members'),
    'strike.listMember': dev('Each member in /strike list', '• {member}: **{count}** strike(s)'),

    'visibility.public': customer(
        'Reply to /visibility, public profile',
        'Your profile is **public**: anyone with the link can see it on the website. Use `/visibility setting:Private` to hide it again. ♪',
    ),
    'visibility.private': customer(
        'Reply to /visibility, private profile',
        'Your profile is **private**: only you, managers and owners can see it on the website. Use `/visibility setting:Public` to share it with everyone. ♪',
    ),
    'visibility.madePublic': customer(
        'Reply to /visibility after the change',
        'Done! Your profile is now **public**: anyone with the link can see it on the website. ♪',
    ),
    'visibility.madePrivate': customer(
        'Reply to /visibility after the change',
        'Done! Your profile is now **private**: only you, managers and owners can see it on the website. ♪',
    ),
};
