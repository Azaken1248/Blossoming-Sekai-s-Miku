import { assignmentService } from '../../Services/index.ts';
import { attachPager, type Page } from '../components/historyPager.ts';
import { EPHEMERAL, turnAway } from '../guard.ts';
import type { CommandInteraction } from '../ports.ts';
import { historyEmbed, NO_HISTORY, pagerRow } from '../views/history.ts';

const filtersOf = ({ options }: CommandInteraction) => {
    const user = options.getUser('user') || null;
    return {
        targetUser: user,
        discordUserId: user ? user.id : null,
        taskName: options.getString('task') || null,
        status: options.getString('status') || null,
        roleName: options.getString('role') || null,
    };
};

type Filters = ReturnType<typeof filtersOf>;

const historyPage = async (filters: Filters, page: number): Promise<Page> => {
    const found = await assignmentService.historyPage(filters, page);
    if (found.total === 0) return { embeds: [], page: 0, totalPages: 0 };
    return { embeds: [historyEmbed(filters, found)], page: found.page, totalPages: found.totalPages };
};

export const handleHistory = async (interaction: CommandInteraction) => {
    const away = await turnAway(interaction, 'history', interaction.user.id);
    if (away) return interaction.reply({ ...away, flags: EPHEMERAL });
    await interaction.deferReply();
    const filters = filtersOf(interaction);
    const first = await historyPage(filters, 0);
    if (first.totalPages === 0) return interaction.editReply(NO_HISTORY);
    if (first.totalPages === 1) return interaction.editReply({ embeds: first.embeds });

    const reply = await interaction.editReply({
        embeds: first.embeds,
        components: [pagerRow({ previousDisabled: true })],
        fetchReply: true,
    });
    attachPager(reply, interaction.user.id, first, (page) => historyPage(filters, page));
    return undefined;
};
