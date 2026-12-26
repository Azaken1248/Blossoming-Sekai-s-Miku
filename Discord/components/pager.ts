import { logger } from '../../Runtime/logger.ts';
import type { PageClick, SentReply } from '../ports.ts';
import { NO_HISTORY, pagerRow } from '../views/history.ts';

const PAGER_LIFETIME_MS = 300000;

export interface Page {
    readonly embeds: readonly unknown[];
    readonly page: number;
    readonly totalPages: number;
}

export interface PagerOptions {
    readonly prefix?: string;
    readonly empty?: { readonly content: string };
}

const ended = (prefix: string) => pagerRow({ previousDisabled: true, nextDisabled: true }, prefix);

const shown = (page: Page, prefix: string, empty: { readonly content: string }) =>
    page.totalPages === 0
        ? { content: empty.content, embeds: [], components: [ended(prefix)] }
        : {
              embeds: page.embeds,
              components: [
                  pagerRow(
                      { previousDisabled: page.page === 0, nextDisabled: page.page >= page.totalPages - 1 },
                      prefix,
                  ),
              ],
          };

const pageAfter = (button: string, { page, totalPages }: Page): number => {
    if (button === 'first') return 0;
    if (button === 'last') return totalPages - 1;
    return button === 'next' ? page + 1 : page - 1;
};

export const attachPager = (
    reply: SentReply,
    ownerId: string,
    firstPage: Page,
    render: (page: number) => Promise<Page>,
    { prefix = 'history', empty = NO_HISTORY }: PagerOptions = {},
): void => {
    const collector = reply.createMessageComponentCollector({
        time: PAGER_LIFETIME_MS,
        filter: (click: PageClick) => click.user.id === ownerId,
    });
    let current = firstPage;

    collector.on('collect', async (click) => {
        await click.deferUpdate();
        const wanted = pageAfter(click.customId.slice(prefix.length + 1), current);
        current = await render(Math.max(0, Math.min(current.totalPages - 1, wanted)));
        await click.editReply(shown(current, prefix, empty));
    });

    collector.on('end', () => {
        reply.edit({ components: [ended(prefix)] }).catch((err: unknown) => {
            logger.debug({ event: 'pager.close_failed', err });
        });
    });
};
