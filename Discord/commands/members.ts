import { currentLimits } from '../../Config/guildSettings.ts';
import { memberService, strikeService } from '../../Services/index.ts';
import { cleanText, TEXT_LIMITS } from '../../Utils/domain/text.ts';
import { attachPager, type Page } from '../components/pager.ts';
import { type Answer, guarded } from '../guard.ts';
import { checkDemotion, logAction, notifyLog } from '../notifier.ts';
import type { CommandInteraction } from '../ports.ts';
import { closeCards } from '../requestCards.ts';
import { memberDeboarded } from '../views/approvals.ts';
import { pagerRow } from '../views/history.ts';
import * as membership from '../views/members.ts';
import { rolesKept } from '../views/notifier.ts';
import type { Reply } from '../views/permissions.ts';
import { refusalFor } from '../views/refusals.ts';
import * as strikes from '../views/strikes.ts';

const onboard = async (interaction: CommandInteraction) => {
    const target = interaction.options.getUser('user', true);
    const { status, strikes: count } = await memberService.onboard(target.id, target.username);
    const { strikes: limit } = currentLimits();
    if (status === 'existing') return membership.alreadyOnboarded(target.id, count, limit);
    const restored = status === 'restored';
    const log = restored ? membership.restoredLog(target.id) : membership.welcomedLog(target.id);
    await logAction(interaction.guild, log, interaction.user);
    return restored ? membership.restored(target.id, count, limit) : membership.welcomed(target.id, count, limit);
};

export const handleOnboard = (interaction: CommandInteraction) =>
    guarded(interaction, 'onboard', () => onboard(interaction));

const deboard = async (interaction: CommandInteraction) => {
    const target = interaction.options.getUser('user', true);
    let result;
    try {
        result = await memberService.deboard(
            target.id,
            cleanText(interaction.options.getString('message'), TEXT_LIMITS.deboardMessage),
        );
    } catch (error) {
        return refusalFor(error, membership.deboardRefusals(target.id));
    }
    await closeCards(interaction.guild, result.closed, memberDeboarded(interaction.user.id));
    await logAction(interaction.guild, membership.deboardedLog(target.id, result.excused), interaction.user);
    return membership.deboarded(target.id, result.statusMessage, result.excused);
};

export const handleDeboard = (interaction: CommandInteraction) =>
    guarded(interaction, 'deboard', () => deboard(interaction));

const addStrike = async (interaction: CommandInteraction) => {
    const target = interaction.options.getUser('user', true);
    const reason = cleanText(interaction.options.getString('reason'), TEXT_LIMITS.reason);
    const result = await strikeService.add(target.id, reason);
    if (result.changed) {
        await logAction(interaction.guild, strikes.strikeAddedLog(target.id, reason), interaction.user);
    }
    const { strikes: limit } = currentLimits();
    const demotion = await checkDemotion(interaction.guild, target.id, result.strikes);
    if (demotion.failed) await notifyLog(interaction.guild, rolesKept(target.id, limit));
    return strikes.strikeAdded(target.id, reason, result, demotion, limit);
};

const removeStrike = async (interaction: CommandInteraction) => {
    const target = interaction.options.getUser('user', true);
    const result = await strikeService.remove(target.id);
    if (result.changed) await logAction(interaction.guild, strikes.strikeRemovedLog(target.id), interaction.user);
    return strikes.strikeRemoved(target.id, result, currentLimits().strikes);
};

const strikesPage = async (requested: number): Promise<Page> => {
    const found = await strikeService.listPage(requested);
    return {
        embeds: found.total === 0 ? [] : [strikes.strikePage(found)],
        page: found.page,
        totalPages: found.totalPages,
    };
};

const listStrikes = async (interaction: CommandInteraction): Promise<Answer | undefined> => {
    const first = await strikesPage(0);
    if (first.totalPages === 0) return strikes.noStrikes();
    if (first.totalPages === 1) return { embeds: first.embeds };
    const reply = await interaction.editReply({
        embeds: first.embeds,
        components: [pagerRow({ previousDisabled: true }, strikes.STRIKES_PAGER)],
        fetchReply: true,
    });
    attachPager(reply, interaction.user.id, first, strikesPage, {
        prefix: strikes.STRIKES_PAGER,
        empty: strikes.noStrikes(),
    });
    return undefined;
};

const STRIKE_ACTIONS: Partial<Record<string, (interaction: CommandInteraction) => Promise<Reply>>> = {
    add: addStrike,
    remove: removeStrike,
};

const changeStrikes = async (interaction: CommandInteraction, subcommand: string) => {
    const change = Object.hasOwn(STRIKE_ACTIONS, subcommand) ? STRIKE_ACTIONS[subcommand] : undefined;
    if (!change) return strikes.unknownStrikeAction();
    try {
        return await change(interaction);
    } catch (error) {
        return refusalFor(error, strikes.strikeRefusals(interaction.options.getUser('user', true).id));
    }
};

export const handleStrike = (interaction: CommandInteraction) =>
    guarded(interaction, 'strike', () => {
        const subcommand = interaction.options.getSubcommand();
        return subcommand === 'list' ? listStrikes(interaction) : changeStrikes(interaction, subcommand);
    });
