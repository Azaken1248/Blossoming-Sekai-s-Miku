import { dev } from './line.ts';

export const REFUSAL_LINES = {
    'refused.assign': dev(
        '/assign without permission',
        'Sorry, but only owners can assign tasks! If you need something assigned, reach out to them~ ♪',
    ),
    'refused.bulkassign': dev('/bulkassign without permission', 'Only owners can assign tasks! ♪'),
    'refused.strike': dev(
        '/strike without permission',
        "Strike management is handled by managers and owners! If there's an issue, please reach out to them~ ♪",
    ),
    'refused.onboard': dev(
        '/onboard without permission',
        'Only owners can onboard new users! If someone needs to join, ask an owner to help them get started~ ♪',
    ),
    'refused.deboard': dev(
        '/deboard without permission',
        'Only owners can deboard users. If someone needs to take a break, ask an owner to help~ ♪',
    ),
    'refused.removetask': dev(
        '/removetask without permission',
        'Only managers and owners can remove tasks! If a task needs to be removed, ask an owner or manager~ ♪',
    ),
    'refused.submit': dev(
        '/submit for somebody else',
        'I appreciate the help, but you can only submit your own tasks! ♪',
    ),
    'refused.extension': dev(
        '/extension for somebody else',
        'You can only request extensions for your own tasks! If someone else needs help, they should ask directly~ ♪',
    ),
    'refused.hiatus': dev(
        '/hiatus for somebody else',
        'Only owners can grant hiatus directly to other users! Normal users can request their own hiatus~ ♪',
    ),
    'refused.endhiatus': dev(
        '/endhiatus for somebody else',
        'You can only end your own hiatus! If someone else is ready to return, they should let us know themselves~ ♪',
    ),
    'refused.other': dev('Any other command without permission', "You don't have permission to do that."),
    'refused.serverOnly': dev('A command in a direct message', 'Please use my commands inside the server~ ♪'),
    'refused.coolingDown': dev(
        'A command used again too soon',
        '⏳ Give me a moment~ You can use `/{command}` again in {seconds}s. ♪',
    ),
    'refused.crewOnly': dev(
        'A crew command by somebody else',
        "Sorry, `/{command}` is just for onboarded Blossoming Sekai crew! If you'd like to join in, an owner can get you onboarded~ ♪",
    ),
    'refused.notOnboarded': dev(
        'A command about somebody not onboarded',
        'Looks like this user needs to be onboarded first! Ask an owner to help~ ♪',
    ),
    'refused.notOnboardedHiatus': dev(
        '/hiatus before being onboarded',
        'You need to be onboarded before requesting a hiatus! Talk to an owner to get started~ ♪',
    ),
    'refused.notOnboardedVisibility': dev(
        '/visibility before being onboarded',
        'You need to be onboarded before you have a website profile! Talk to an owner to get started~ ♪',
    ),
    'refused.approveSubmission': dev(
        'Approve on a submission without permission',
        'Thanks for checking, but only owners can approve submissions! ♪',
    ),
    'refused.denySubmission': dev(
        'Deny on a submission without permission',
        'Thanks for checking, but only owners can deny submissions! ♪',
    ),
    'refused.approveExtension': dev(
        'Approve on an extension without permission',
        'Extension approvals are handled by managers and owners! Thanks for checking though~ ♪',
    ),
    'refused.denyExtension': dev(
        'Deny on an extension without permission',
        'Extension decisions are handled by managers and owners! Thanks for checking though~ ♪',
    ),
    'refused.decideHiatus': dev(
        'A button on a hiatus request without permission',
        'Hiatus requests are handled by managers and owners! Thanks for looking out for everyone though~ ♪',
    ),
};
