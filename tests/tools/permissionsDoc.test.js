import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as prettier from 'prettier';
import { approvalRows, commandRows, NOTES, renderPermissions } from '../../tools/permissionsDoc.js';

const USER = { type: 6, name: 'user' };

test('the committed PERMISSIONS.md matches the permission tables', async () => {
    const options = { ...(await prettier.resolveConfig('PERMISSIONS.md')), filepath: 'PERMISSIONS.md' };
    assert.equal(await readFile('PERMISSIONS.md', 'utf8'), await prettier.format(renderPermissions(), options));
});

test('every row comes from a policy, owners first, with subcommands on their own rows', () => {
    const rows = commandRows(
        [
            { name: 'tasks', options: [USER] },
            { name: 'help' },
            {
                name: 'strike',
                options: [
                    { type: 1, name: 'list' },
                    { type: 1, name: 'add', options: [USER] },
                ],
            },
            { name: 'submit', options: [USER] },
            { name: 'bulkassign', options: [] },
            { name: 'visibility', options: [] },
            { name: 'profile', options: [USER] },
        ],
        {
            tasks: { permission: 'anyone' },
            help: { permission: 'anyone' },
            strike: { permission: 'managerOrOwner' },
            submit: { permission: 'selfOrOwner', requiresOnboarding: true },
            bulkassign: { permission: 'owner' },
            visibility: { permission: 'anyone', requiresOnboarding: true },
            profile: { permission: 'anyone', crewOnly: true },
        },
        { ...pick(['tasks', 'help', 'strike list', 'strike add', 'submit', 'bulkassign', 'visibility', 'profile']) },
    );
    assert.deepEqual(
        rows.map(({ name, who, target }) => [name, who, target]),
        [
            ['bulkassign', 'Owners only', '✅ Yes'],
            ['strike list', 'Managers & Owners', 'N/A'],
            ['strike add', 'Managers & Owners', '✅ Yes'],
            ['submit', 'Onboarded Users', '❌ Self only (Owners: ✅)'],
            ['tasks', 'Everyone', '✅ Yes'],
            ['help', 'Everyone', 'N/A'],
            ['visibility', 'Onboarded Users', '❌ No'],
            ['profile', 'Crew', '✅ Yes'],
        ],
    );
});

test('a command without a policy, without a note, or a note without a command stops the build', () => {
    assert.throws(() => commandRows([{ name: 'nope' }], {}, {}), /\/nope has no policy/);
    assert.throws(() => commandRows([{ name: 'help' }], { help: { permission: 'anyone' } }, {}), /no note for \/help/);
    assert.throws(
        () => commandRows([{ name: 'help' }], { help: { permission: 'anyone' } }, pick(['help', 'gone'])),
        /notes for unknown commands: gone/,
    );
});

test('approvals need a label, and name who decides them', () => {
    assert.deepEqual(approvalRows({ hiatus: { permission: 'managerOrOwner' } }), [
        { label: 'Hiatus Approval', who: 'Managers & Owners', description: 'Approve or deny hiatus requests' },
    ]);
    assert.throws(() => approvalRows({ nope: { permission: 'owner' } }), /no label for the nope approval/);
});

function pick(names) {
    return Object.fromEntries(names.map((name) => [name, NOTES[name] ?? name]));
}
