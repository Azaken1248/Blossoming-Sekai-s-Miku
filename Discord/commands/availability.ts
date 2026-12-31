import { memberService } from '../../Services/index.ts';
import { logger } from '../../Runtime/logger.ts';
import { attachPager, type Page } from '../components/pager.ts';
import { type Answer, guarded } from '../guard.ts';
import type { AvatarUser, CommandInteraction } from '../ports.ts';
import * as view from '../views/availability.ts';
import { pagerRow } from '../views/history.ts';
import { isDomainError } from '../views/refusals.ts';

const checkMember = async (target: AvatarUser) =>
    view.memberAvailability(target, await memberService.availability(target.id));

const freePages =
    (everyone: readonly view.FreeMemberView[]) =>
    (requested: number): Promise<Page> => {
        const totalPages = Math.ceil(everyone.length / view.FREE_PAGE_SIZE);
        const page = Math.max(0, Math.min(requested, totalPages - 1));
        const rows = everyone.slice(page * view.FREE_PAGE_SIZE, (page + 1) * view.FREE_PAGE_SIZE);
        return Promise.resolve({
            embeds: [view.freePage({ rows, page, totalPages, total: everyone.length })],
            page,
            totalPages,
        });
    };

const checkEveryone = async (interaction: CommandInteraction): Promise<Answer | undefined> => {
    const { active, onHiatus } = await memberService.freeMembers();
    const everyone = [...active, ...onHiatus];
    if (everyone.length === 0) return view.everyoneBusy();
    const render = freePages(everyone);
    const first = await render(0);
    if (first.totalPages === 1) return { embeds: first.embeds };
    const reply = await interaction.editReply({
        embeds: first.embeds,
        components: [pagerRow({ previousDisabled: true }, view.FREE_PAGER)],
        fetchReply: true,
    });
    attachPager(reply, interaction.user.id, first, render, { prefix: view.FREE_PAGER, empty: view.everyoneBusy() });
    return undefined;
};

const checkFree = async (interaction: CommandInteraction, target: AvatarUser | null) => {
    try {
        return target ? await checkMember(target) : await checkEveryone(interaction);
    } catch (error) {
        if (target && isDomainError(error, 'MEMBER_NOT_FOUND')) return view.notFound(target.id);
        if (target && isDomainError(error, 'MEMBER_DEBOARDED')) return view.deboarded(target.id);
        logger.error({ event: 'checkfree.failed', err: error });
        return view.availabilityFailed();
    }
};

export const handleCheckFree = (interaction: CommandInteraction) =>
    guarded(interaction, 'checkfree', () => checkFree(interaction, interaction.options.getUser('user')));
