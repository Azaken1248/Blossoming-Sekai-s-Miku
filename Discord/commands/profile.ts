import { crewRoleIdsOf, guildSettings, rulesOf } from '../../Config/guildSettings.ts';
import { logger } from '../../Runtime/logger.ts';
import { cardService, memberService } from '../../Services/index.ts';
import { crewRoleNames } from '../../Utils/domain/roles.ts';
import { guarded, roleIdsOf } from '../guard.ts';
import type { AvatarUser, CommandInteraction, GuildPort } from '../ports.ts';
import { CARD_FAILED, CARD_NOT_FOUND, deboardedCard, memberCard } from '../views/card.ts';
import { deboardedProfile, memberProfile, mikuProfile, PROFILE_REFUSALS } from '../views/profile.ts';
import { isDomainError, refusalFor } from '../views/refusals.ts';
import { activeTasks, tasksRefusals } from '../views/tasks.ts';

const targetOf = (interaction: CommandInteraction): AvatarUser =>
    interaction.options.getUser('user') || interaction.user;

const crewRolesOf = async (guild: GuildPort, discordId: string): Promise<string[]> => {
    const member = await guild.members.fetch(discordId).catch(() => null);
    if (!member) return [];
    const settings = guildSettings.current();
    return crewRoleNames(roleIdsOf(member), crewRoleIdsOf(settings), rulesOf(settings));
};

const profile = async (target: AvatarUser, guild: GuildPort, mikuId: string) => {
    if (target.id === mikuId) return mikuProfile(target);
    let summary;
    try {
        summary = await memberService.profile(target.id);
    } catch (error) {
        return refusalFor(error, PROFILE_REFUSALS);
    }
    if (summary.member.isDeboarded) return deboardedProfile(target, summary);
    return memberProfile(target, summary, await crewRolesOf(guild, target.id));
};

export const handleProfile = (interaction: CommandInteraction) =>
    guarded(interaction, 'profile', () =>
        profile(targetOf(interaction), interaction.guild, interaction.client.user.id),
    );

const card = async (target: AvatarUser) => {
    try {
        const found = await cardService.get(target.id);
        return found.kind === 'deboarded' ? deboardedCard(target, found.member) : memberCard(target, found.image);
    } catch (error) {
        if (isDomainError(error, 'CARD_NOT_FOUND')) return CARD_NOT_FOUND;
        logger.error({ event: 'card.failed', err: error });
        return CARD_FAILED;
    }
};

export const handleCard = (interaction: CommandInteraction) =>
    guarded(interaction, 'card', () => card(targetOf(interaction)));

const tasks = async (target: AvatarUser) => {
    try {
        const { member, tasks: open } = await memberService.activeTasks(target.id);
        return activeTasks(member, open);
    } catch (error) {
        return refusalFor(error, tasksRefusals(target.id));
    }
};

export const handleTasks = (interaction: CommandInteraction) =>
    guarded(interaction, 'tasks', () => tasks(targetOf(interaction)));
