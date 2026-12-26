import { accessOf, guildSettings } from '../Config/guildSettings.ts';
import { logger } from '../Runtime/logger.ts';
import { auditService, memberService } from '../Services/index.ts';
import { COOLDOWN_MS, createCooldowns, secondsLeft } from '../Utils/domain/cooldowns.ts';
import {
    APPROVAL_POLICY,
    COMMAND_POLICY,
    createPermissions,
    type Actor,
    type ApprovalAction,
    type CommandName,
    type CommandPolicy,
} from '../Utils/permissions.ts';
import type { Asker, CommandInteraction, GuildPort, InteractionMember, MemberPort, Payload } from './ports.ts';
import { answerPrivately, isPrivate } from './privateReplies.ts';
import { commandDenial, coolingDown, crewOnly, notOnboarded, type Reply, SERVER_ONLY } from './views/permissions.ts';
import { EPHEMERAL } from './views/private.ts';

export { EPHEMERAL };

export const cooldowns = createCooldowns(COOLDOWN_MS, () => Date.now());

const permissions = () => createPermissions(accessOf(guildSettings.current()));

export const roleIdsOf = (member: MemberPort): string[] => [...member.roles.cache.keys()];

const rolesOf = ({ roles }: InteractionMember): string[] => ('cache' in roles ? [...roles.cache.keys()] : [...roles]);

const actorOf = async ({ user, guild, member }: Asker): Promise<Actor> => ({
    id: user.id,
    roleIds: member ? rolesOf(member) : roleIdsOf(await guild.members.fetch(user.id)),
});

const recordOverride = (targetId: string, used: string): Promise<void> =>
    auditService.record({ action: 'admin.override', target: { discordId: targetId }, change: { used } });

export const turnAway = async (asker: Asker, command: CommandName, targetId: string): Promise<Reply | null> => {
    const place: { readonly guild: GuildPort | null } = asker;
    if (!place.guild) return SERVER_ONLY;
    const actor = await actorOf(asker);
    const granted = permissions();
    const policy: CommandPolicy = COMMAND_POLICY[command];
    if (!granted.hasPermission(actor, policy.permission, { actorId: asker.user.id, targetId })) {
        logger.info({ event: 'command.denied' });
        return commandDenial(command);
    }
    const staff = granted.isManagerOrOwner(actor);
    if (policy.crewOnly && !staff && !(await memberService.isOnboarded(asker.user.id))) {
        logger.info({ event: 'command.crew_only' });
        return crewOnly(command);
    }
    const wait = staff ? 0 : cooldowns.wait(asker.user.id, command);
    if (wait > 0) {
        logger.info({ event: 'command.cooling_down', waitMs: wait });
        return coolingDown(command, secondsLeft(wait));
    }
    return null;
};

export const noteOverride = async (asker: Asker, command: CommandName, targetId: string): Promise<void> => {
    const actor = await actorOf(asker);
    if (permissions().onlyAsAdmin(actor, COMMAND_POLICY[command].permission, { actorId: asker.user.id, targetId })) {
        await recordOverride(targetId, command);
    }
};

export const admit = async (asker: Asker, command: CommandName, targetId: string): Promise<Reply | null> => {
    const policy: CommandPolicy = COMMAND_POLICY[command];
    await noteOverride(asker, command, targetId);
    if (policy.requiresOnboarding && !(await memberService.isOnboarded(targetId))) {
        return notOnboarded(command, targetId === asker.user.id);
    }
    return null;
};

export type Answer = Payload | readonly Payload[];

const isList = (answer: Answer): answer is readonly Payload[] => Array.isArray(answer);

const messagesOf = (answer: Answer): readonly Payload[] => (isList(answer) ? answer : [answer]);

export const sendAnswer = async (interaction: CommandInteraction, answer: Answer): Promise<void> => {
    for (const [index, message] of messagesOf(answer).entries()) {
        if (isPrivate(message)) await answerPrivately(interaction, message);
        else await (index === 0 ? interaction.editReply(message) : interaction.followUp(message));
    }
};

export const guarded = async (
    interaction: CommandInteraction,
    command: CommandName,
    work: () => Promise<Answer | undefined>,
    targetId: string = interaction.user.id,
): Promise<void> => {
    const away = await turnAway(interaction, command, targetId);
    if (away) {
        await interaction.reply({ ...away, flags: EPHEMERAL });
        return;
    }
    await interaction.deferReply();
    const refusal = await admit(interaction, command, targetId);
    const answer = refusal ?? (await work());
    if (answer !== undefined) await sendAnswer(interaction, answer);
};

export const approvalAccess = async (asker: Asker) => {
    const actor = await actorOf(asker);
    const granted = permissions();
    return {
        allows: (action: ApprovalAction): boolean => granted.hasPermission(actor, APPROVAL_POLICY[action].permission),
        vouch: async (action: ApprovalAction, targetId: string): Promise<void> => {
            if (granted.onlyAsAdmin(actor, APPROVAL_POLICY[action].permission)) {
                await recordOverride(targetId, `${action} decision`);
            }
        },
    };
};

export type ApprovalAccess = Awaited<ReturnType<typeof approvalAccess>>;
