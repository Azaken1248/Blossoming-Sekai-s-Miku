import { accessOf, guildSettings } from '../Config/guildSettings.ts';
import { auditService, memberService } from '../Services/index.ts';
import {
    APPROVAL_POLICY,
    COMMAND_POLICY,
    createPermissions,
    type Actor,
    type ApprovalAction,
    type CommandName,
    type CommandPolicy,
    type PermissionLevel,
} from '../Utils/permissions.ts';
import type { Asker, MemberPort } from './ports.ts';
import { commandDenial, notOnboarded, type Reply } from './views/permissions.ts';

const permissions = () => createPermissions(accessOf(guildSettings.current()));

export const roleIdsOf = (member: MemberPort): string[] => [...member.roles.cache.keys()];

const actorOf = async ({ user, guild }: Asker): Promise<Actor> => {
    const member = await guild.members.fetch(user.id);
    return { id: member.id, roleIds: roleIdsOf(member) };
};

const recordOverride = (targetId: string, used: string): Promise<void> =>
    auditService.record({ action: 'admin.override', target: { discordId: targetId }, change: { used } });

const permits = async (asker: Asker, level: PermissionLevel, targetId: string, used: string): Promise<boolean> => {
    const actor = await actorOf(asker);
    const context = { actorId: asker.user.id, targetId };
    const granted = permissions();
    if (!granted.hasPermission(actor, level, context)) return false;
    if (granted.onlyAsAdmin(actor, level, context)) await recordOverride(targetId, used);
    return true;
};

export const guardCommand = async (
    asker: Asker,
    command: CommandName,
    targetId: string = asker.user.id,
): Promise<Reply | null> => {
    const policy: CommandPolicy = COMMAND_POLICY[command];
    if (policy.permission !== 'anyone' && !(await permits(asker, policy.permission, targetId, command))) {
        return commandDenial(command);
    }
    if (policy.requiresOnboarding && !(await memberService.isOnboarded(targetId))) {
        return notOnboarded(command, targetId === asker.user.id);
    }
    return null;
};

export const guardTaskPick = async (asker: Asker, targetId: string): Promise<Reply | null> =>
    (await permits(asker, COMMAND_POLICY.submit.permission, targetId, 'submit')) ? null : commandDenial('submit');

export type Allows = (action: ApprovalAction, targetId: string) => Promise<boolean>;

export const approvalAccess = async (asker: Asker): Promise<Allows> => {
    const actor = await actorOf(asker);
    const granted = permissions();
    return async (action, targetId) => {
        const level = APPROVAL_POLICY[action].permission;
        if (!granted.hasPermission(actor, level)) return false;
        if (granted.onlyAsAdmin(actor, level)) await recordOverride(targetId, `${action} decision`);
        return true;
    };
};
