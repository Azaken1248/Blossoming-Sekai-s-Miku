import { APPROVAL_POLICY, COMMAND_POLICY } from '../Utils/permissions.ts';
import { commandDefinitions } from '../Discord/definitions.ts';

const SUBCOMMAND = 1;
const USER = 6;

export const NOTES = {
    assign: 'Assign tasks to users',
    bulkassign: 'Assign one task to up to 25 users',
    removetask: 'Remove a task that is not completed',
    onboard: 'Onboard new users to the system',
    deboard: 'Deboard a user, keeping their work',
    'strike list': 'View list of users with strikes',
    'strike add': 'Add strikes to users',
    'strike remove': 'Remove strikes from users',
    submit: 'Submit completed tasks',
    extension: 'Request task extensions',
    hiatus: 'Request hiatus from tasks; owners grant it directly',
    endhiatus: 'End your own hiatus',
    profile: 'View user profiles (read-only)',
    card: "View a member's ID card",
    visibility: 'Make your website profile public or private',
    tasks: 'View user tasks (read-only)',
    history: 'View task history (read-only)',
    checkfree: 'See who has no active task',
    help: 'Display help information',
    ping: "Check the bot's response time",
    uptime: 'See how long the bot has been up',
};

export const APPROVALS = {
    submit: ['Submission Approval', 'Approve or deny task submissions'],
    extension: ['Extension Approval', 'Approve or deny extension requests'],
    hiatus: ['Hiatus Approval', 'Approve or deny hiatus requests'],
};

const WHO = {
    owner: 'Owners only',
    managerOrOwner: 'Managers & Owners',
    selfOrOwner: 'Onboarded Users',
};

const whoCanUse = (policy) => {
    if (policy.permission !== 'anyone') return WHO[policy.permission];
    if (policy.crewOnly) return 'Crew';
    return policy.requiresOnboarding ? 'Onboarded Users' : 'Everyone';
};

const canTarget = (policy, takesUser) => {
    if (policy.permission === 'selfOrOwner') return '❌ Self only (Owners: ✅)';
    if (takesUser) return '✅ Yes';
    return policy.requiresOnboarding ? '❌ No' : 'N/A';
};

export const PICKS_IN_A_MENU = new Set(['bulkassign']);

const takesUser = (options = []) => options.some((option) => option.type === USER);

const rowsOf = (definition, policy, notes) => {
    const subcommands = (definition.options ?? []).filter((option) => option.type === SUBCOMMAND);
    const entries =
        subcommands.length > 0
            ? subcommands.map((sub) => [`${definition.name} ${sub.name}`, takesUser(sub.options)])
            : [[definition.name, PICKS_IN_A_MENU.has(definition.name) || takesUser(definition.options)]];
    return entries.map(([name, user]) => {
        const note = notes[name];
        if (note === undefined) throw new Error(`PERMISSIONS.md has no note for /${name}`);
        return { name, who: whoCanUse(policy), target: canTarget(policy, user), note };
    });
};

const ORDER = ['owner', 'managerOrOwner', 'selfOrOwner', 'anyone'];

export const commandRows = (definitions = commandDefinitions(), policies = COMMAND_POLICY, notes = NOTES) => {
    const rows = definitions.flatMap((definition) => {
        const policy = policies[definition.name];
        if (policy === undefined) throw new Error(`/${definition.name} has no policy`);
        return rowsOf(definition, policy, notes).map((row) => ({ ...row, rank: ORDER.indexOf(policy.permission) }));
    });
    const unused = Object.keys(notes).filter((name) => !rows.some((row) => row.name === name));
    if (unused.length > 0) throw new Error(`PERMISSIONS.md notes for unknown commands: ${unused.join(', ')}`);
    return rows.sort((a, b) => a.rank - b.rank);
};

export const approvalRows = (policies = APPROVAL_POLICY) =>
    Object.entries(policies).map(([action, { permission }]) => {
        const [label, description] = APPROVALS[action] ?? [];
        if (label === undefined) throw new Error(`PERMISSIONS.md has no label for the ${action} approval`);
        return { label, who: WHO[permission], description };
    });

const table = (header, rows) =>
    [
        `| ${header.join(' | ')} |`,
        `| ${header.map(() => '---').join(' | ')} |`,
        ...rows.map((row) => `| ${row.join(' | ')} |`),
    ].join('\n');

const logic = (commands) => `## Permission Logic

### Self vs Others

- **Normal Users**: Can only use action commands (submit, extension, hiatus, endhiatus) for themselves
- **Owners**: Can use action commands on behalf of any user
- **Read-Only Commands**: Anyone can view tasks and history; profiles and cards are for the crew

### Onboarding Requirement

Users must be onboarded before they can use these commands: ${commands
    .filter((row) => row.who === 'Onboarded Users')
    .map((row) => `\`/${row.name}\``)
    .join(', ')}.

### Role Hierarchy

\`\`\`
Owner (highest)
  ├─ Can do everything
  └─ Can perform actions for others

Manager
  ├─ Manage strikes and remove tasks
  ├─ Approve/deny extensions
  └─ Approve/deny hiatus requests

Onboarded User
  ├─ Submit own tasks
  ├─ Request own extensions
  ├─ Request and end own hiatus
  └─ Set own profile visibility

Everyone (lowest)
  └─ View information only
\`\`\`

### Admins

User ids in \`ADMIN_USER_IDS\` count as both owner and manager everywhere. When an action is allowed only because of
that, it is written to the audit trail as \`admin.override\`.

${CONFIGURATION}`;

const CONFIGURATION = `## Configuration

Role and user IDs are set in the root \`.env\`:

\`\`\`dotenv
OWNER_ROLE_ID=123456789012345678
MANAGER_ROLE_IDS=123456789012345679,123456789012345680
ADMIN_USER_IDS=123456789012345681
\`\`\`

**Important**:

- \`MANAGER_ROLE_IDS\` and \`ADMIN_USER_IDS\` are comma-separated, so several manager roles or admins are supported.
- A malformed id stops the bot at start-up. Run \`npm run check:config\` to see every problem.

## Error Messages

The wording members see when a policy refuses them lives in \`Discord/views/permissions.ts\`; \`Utils/permissions.ts\`
returns only whether an action is allowed.
`;

export const renderPermissions = (
    commands = commandRows(),
    approvals = approvalRows(),
) => `# Bot Permissions Documentation

<!-- Generated by \`npm run docs:permissions\` from Utils/permissions.ts and Discord/definitions.ts. Do not edit by hand. -->

This document outlines the permission requirements for all bot commands and interactions.

## Permission Roles

- **Owner**: Highest level access, can perform all actions
- **Manager**: Can manage strikes and approve/deny hiatus and extension requests
- **Onboarded User**: User who has been onboarded to the system
- **Everyone**: Any user in the server
- **Crew**: Onboarded members, managers and owners; anyone else gets a polite note that the command is for the crew

## Command Permissions

${table(
    ['Command', 'Who Can Use', 'Can Target Others', 'Notes'],
    commands.map((row) => [`\`/${row.name}\``, row.who, row.target, row.note]),
)}

The table is enforced by \`COMMAND_POLICY\` and \`APPROVAL_POLICY\` in \`Utils/permissions.ts\`, applied in one place by
\`Discord/guard.ts\`. A test fails if a registered command has no policy or no handler, and CI fails if this file no
longer matches those tables.

## Button Interaction Permissions

${table(
    ['Action', 'Who Can Approve/Deny', 'Description'],
    approvals.map((row) => [row.label, row.who, row.description]),
)}

${logic(commands)}`;
