import { crewRoleIdsOf, currentLimits, guildSettings, roleNamesOf, rulesOf } from '../../Config/guildSettings.ts';
import { logger } from '../../Runtime/logger.ts';
import { bindProfileService, cardService, memberService } from '../../Services/index.ts';
import { describeMember } from '../../Utils/domain/description.ts';
import { crewRoleNames } from '../../Utils/domain/roles.ts';
import { guarded, roleIdsOf } from '../guard.ts';
import { guildLookupOf } from '../guildLookup.ts';
import type { AvatarUser, CommandInteraction, GuildPort } from '../ports.ts';
import { CARD_FAILED, CARD_NOT_FOUND, deboardedCard, memberCard } from '../views/card.ts';
import { deboardedProfile, memberProfile, mikuProfile, PROFILE_REFUSALS } from '../views/profile.ts';
import { isDomainError, refusalFor } from '../views/refusals.ts';
import { activeTasks, noActiveTasks, noTasks, TASKS_REFUSALS } from '../views/tasks.ts';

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
    return memberProfile(target, summary, await crewRolesOf(guild, target.id), currentLimits().strikes);
};

export const handleProfile = (interaction: CommandInteraction) =>
    guarded(interaction, 'profile', () =>
        profile(targetOf(interaction), interaction.guild, interaction.client.user.id),
    );

const factsIn = (guild: GuildPort) =>
    bindProfileService({
        guild: guildLookupOf(guild),
        roleName: (stored) => roleNamesOf(guildSettings.current()).get(stored),
        describe: (facts) => describeMember(facts, currentLimits().strikes),
    }).card;

const card = async (target: AvatarUser, guild: GuildPort) => {
    try {
        const found = await cardService.get(target.id, factsIn(guild));
        return found.kind === 'deboarded' ? deboardedCard(target, found.member) : memberCard(target, found.image);
    } catch (error) {
        if (isDomainError(error, 'CARD_NOT_FOUND')) return CARD_NOT_FOUND;
        logger.error({ event: 'card.failed', err: error });
        return CARD_FAILED;
    }
};

export const handleCard = (interaction: CommandInteraction) =>
    guarded(interaction, 'card', () => card(targetOf(interaction), interaction.guild));

const tasks = async (target: AvatarUser) => {
    try {
        const { member, tasks: open } = await memberService.activeTasks(target.id);
        return activeTasks(member, open);
    } catch (error) {
        if (isDomainError(error, 'NO_TASKS')) return noTasks(target.id);
        if (isDomainError(error, 'NO_ACTIVE_TASKS')) return noActiveTasks(target.id);
        return refusalFor(error, TASKS_REFUSALS);
    }
};

export const handleTasks = (interaction: CommandInteraction) =>
    guarded(interaction, 'tasks', () => tasks(targetOf(interaction)));
