import { logger } from '../../Runtime/logger.ts';
import type { PageClick, SentReply } from '../ports.ts';
import { NO_HISTORY, pagerRow } from '../views/history.ts';

const PAGER_LIFETIME_MS = 300000;

export interface Page {
    readonly embeds: readonly unknown[];
    readonly page: number;
    readonly totalPages: number;
}

const ENDED = pagerRow({ previousDisabled: true, nextDisabled: true });

const shown = (page: Page) =>
    page.totalPages === 0
        ? { content: NO_HISTORY.content, embeds: [], components: [ENDED] }
        : {
              embeds: page.embeds,
              components: [
                  pagerRow({ previousDisabled: page.page === 0, nextDisabled: page.page >= page.totalPages - 1 }),
              ],
          };

export const attachPager = (
    reply: SentReply,
    ownerId: string,
    firstPage: Page,
    render: (page: number) => Promise<Page>,
): void => {
    const collector = reply.createMessageComponentCollector({
        time: PAGER_LIFETIME_MS,
        filter: (click: PageClick) => click.user.id === ownerId,
    });
    let current = firstPage;

    collector.on('collect', async (click) => {
        await click.deferUpdate();
        const step = click.customId === 'history_next' ? 1 : -1;
        current = await render(Math.max(0, Math.min(current.totalPages - 1, current.page + step)));
        await click.editReply(shown(current));
    });

    collector.on('end', () => {
        reply.edit({ components: [ENDED] }).catch((err: unknown) => {
            logger.debug({ event: 'pager.close_failed', err });
        });
    });
};
