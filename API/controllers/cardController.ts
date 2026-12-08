import type { Request, Response } from 'express';
import { logger } from '../../Runtime/logger.ts';
import { reportError } from '../../Runtime/report.ts';
import { BusyError } from '../../Cards/limit.ts';
import { renderCard, type RenderedCard } from '../../Cards/render.ts';
import { privatePage, redirectPage, sharePage, type ShareUser } from '../cards/sharePages.ts';
import { shrunkSticker } from '../../Cards/stickers.ts';
import { NO_STORE, PERSONAL_CACHE, SHARED_CACHE } from '../cachePolicy.ts';
import { embeddable, sendPage } from '../security.ts';
import { reads } from '../access/index.ts';
import { frontendUrl } from '../access/settings.ts';
import { profileService } from '../services.ts';
import { discordIdParam } from './params.ts';

export const PLACEHOLDER_PIXELS = 870;
const PLACEHOLDER = await shrunkSticker('PNG 1.png', PLACEHOLDER_PIXELS);

const drawCard = async (discordId: string | null): Promise<RenderedCard | null> => {
    const card = discordId ? await profileService.card(discordId) : null;
    return card ? renderCard(card) : null;
};

const sendPlaceholder = (res: Response, status: number): void => {
    embeddable(res);
    res.status(status).setHeader('Cache-Control', NO_STORE);
    res.type('image/png').send(PLACEHOLDER);
};

const PRIVATE = 'private';

const unlessPrivate = async <T>(res: Response, discordId: string | null, work: () => Promise<T>) => {
    const access = discordId ? await reads.profileAccess(res, discordId) : 'shared';
    if (access === 'denied') return PRIVATE;
    res.locals['cache'] = access === 'personal' ? PERSONAL_CACHE : SHARED_CACHE;
    return work();
};

const cachePolicy = (res: Response): string => String(res.locals['cache']);

const applyPolicy = (res: Response): void => {
    res.setHeader('Cache-Control', cachePolicy(res));
};

export const getCardImage = (req: Request, res: Response): void => {
    const discordId = discordIdParam(req);
    unlessPrivate(res, discordId, () => drawCard(discordId)).then(
        (card) => {
            if (card === PRIVATE) {
                sendPlaceholder(res, 403);
                return;
            }
            if (!card) {
                sendPlaceholder(res, 404);
                return;
            }
            embeddable(res);
            applyPolicy(res);
            res.setHeader('ETag', card.etag);
            if (req.get('if-none-match') === card.etag) {
                res.status(304).end();
                return;
            }
            res.setHeader('Content-Type', 'image/png');
            res.send(card.png);
        },
        (error: unknown) => {
            if (error instanceof BusyError) {
                logger.warn({ event: 'card.busy' });
                res.setHeader('Retry-After', '1');
                sendPlaceholder(res, 503);
                return;
            }
            logger.error({ event: 'api.failed', label: 'card image', err: error });
            reportError(error, { event: 'api.failed', label: 'card image' });
            sendPlaceholder(res, 500);
        },
    );
};

const shareSubject = async (discordId: string | null): Promise<ShareUser | null> => {
    if (!discordId) return null;
    const summary = await profileService.summary(discordId).catch((error: unknown) => {
        logger.error({ event: 'api.failed', label: 'share summary', err: error });
        return null;
    });
    const subject = summary ?? (await profileService.storedMember(discordId));
    return subject as ShareUser | null;
};

const baseUrlOf = (req: Request): string => `${req.protocol}://${String(req.get('host'))}`;

const sendPrivate = (res: Response, discordId: string): void => {
    res.status(403);
    sendPage(res, privatePage(discordId, frontendUrl()));
};

export const getSharePage = (req: Request, res: Response): void => {
    const discordId = discordIdParam(req);
    unlessPrivate(res, discordId, () => shareSubject(discordId)).then(
        (user) => {
            if (user === PRIVATE) {
                sendPrivate(res, String(discordId));
                return;
            }
            if (!user) {
                res.status(404).send('<h1>User not found</h1>');
                return;
            }
            applyPolicy(res);
            sendPage(res, sharePage(user, baseUrlOf(req), frontendUrl()));
        },
        () => res.status(500).send('<h1>Failed to load share page</h1>'),
    );
};

export const getRedirectPage = (req: Request, res: Response): void => {
    const discordId = discordIdParam(req);
    unlessPrivate(res, discordId, () => shareSubject(discordId)).then(
        (user) => {
            if (user === PRIVATE) {
                sendPrivate(res, String(discordId));
                return;
            }
            if (!user) {
                res.status(404).send('User not found');
                return;
            }
            applyPolicy(res);
            sendPage(res, redirectPage(user, baseUrlOf(req), frontendUrl()));
        },
        (error: unknown) => {
            logger.error({ event: 'api.failed', label: 'share page', err: error });
            reportError(error, { event: 'api.failed', label: 'share page' });
            res.status(500).send('Error generating card');
        },
    );
};
