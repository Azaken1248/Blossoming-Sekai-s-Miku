# Roles and permissions

Miku has four levels of access, set by Discord roles and ids in `.env`:

| Level          | Who                                             | In short                                                                                        |
| -------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Owner          | Holders of `OWNER_ROLE_ID`                      | Everything: assigns, onboards, deboards, grants hiatus, approves every request, acts for others |
| Manager        | Holders of any role in `MANAGER_ROLE_IDS`       | Strikes, removing tasks, approving extensions and hiatus requests                               |
| Onboarded user | Members onboarded by an owner and not deboarded | Their own submissions, extensions, hiatus and profile visibility                                |
| Everyone       | Anyone in the server                            | Read-only commands                                                                              |

Crew-only commands (`/profile`, `/card`) are for onboarded members, managers and owners; anyone else gets a polite note
that they are for the crew.

Admins (`ADMIN_USER_IDS`) count as owner and manager everywhere. Whenever an action is allowed only because the person
is an admin, Miku writes an `admin.override` row to the [audit trail](../architecture/audit.md).

Work roles (VA, mixer and so on) are separate from these levels: they decide which tasks a member can be given, not what
they may do. See the [role table](./role-table.md).

The tables below are generated from the permission policies in the code.

<!--@include: ../../PERMISSIONS.md{15,}-->
