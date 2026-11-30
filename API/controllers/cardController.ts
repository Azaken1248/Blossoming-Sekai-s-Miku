import type { Request, Response } from 'express';
import { logger } from '../../Runtime/logger.ts';
import { reportError } from '../../Runtime/report.ts';
import { renderCard, type RenderedCard } from '../../Cards/render.ts';
import { drawProfileCard, type ProfileCardUser } from '../cards/profileCard.ts';
import { privatePage, redirectPage, sharePage, type ShareUser } from '../cards/sharePages.ts';
import { pickStickers, stickerFile } from '../../Cards/stickers.ts';
import { CARD_SVG_POLICY, embeddable, sendPage } from '../security.ts';
import { reads } from '../access/index.ts';
import { frontendUrl } from '../access/settings.ts';
import { profileService } from '../services.ts';
import { discordIdParam } from './params.ts';

const PLACEHOLDER = stickerFile('PNG 1.png');

const drawCard = async (discordId: string | null): Promise<RenderedCard | null> => {
    const card = discordId ? await profileService.card(discordId) : null;
    return card ? renderCard(card) : null;
};

const sendPlaceholder = (res: Response, status: number): void => {
    embeddable(res);
    res.status(status).setHeader('Cache-Control', 'no-store');
    res.type('image/png').send(PLACEHOLDER);
};

const PRIVATE = 'private';
const SHARED_CACHE = 'public, max-age=300';
const PERSONAL_CACHE = 'private, no-store';

const unlessPrivate = async <T>(res: Response, discordId: string | null, work: () => Promise<T>) => {
    const access = discordId ? await reads.profileAccess(res, discordId) : 'shared';
    if (access === 'denied') return PRIVATE;
    res.locals['cache'] = access === 'personal' ? PERSONAL_CACHE : SHARED_CACHE;
    return work();
};

const cachePolicy = (res: Response): string => String(res.locals['cache']);

const keepPersonal = (res: Response): void => {
    if (cachePolicy(res) === PERSONAL_CACHE) res.setHeader('Cache-Control', PERSONAL_CACHE);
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
            res.setHeader('Cache-Control', cachePolicy(res));
            res.setHeader('ETag', card.etag);
            if (req.get('if-none-match') === card.etag) {
                res.status(304).end();
                return;
            }
            res.setHeader('Content-Type', 'image/png');
            res.send(card.png);
        },
        (error: unknown) => {
            logger.error({ event: 'api.failed', label: 'card image', err: error });
            reportError(error, { event: 'api.failed', label: 'card image' });
            sendPlaceholder(res, 500);
        },
    );
};

type ShareSubject = ProfileCardUser & ShareUser;

const shareSubject = async (discordId: string | null): Promise<ShareSubject | null> => {
    if (!discordId) return null;
    const summary = await profileService.summary(discordId).catch((error: unknown) => {
        logger.error({ event: 'api.failed', label: 'share summary', err: error });
        return null;
    });
    const subject = summary ?? (await profileService.storedMember(discordId));
    return subject as ShareSubject | null;
};

export const getProfileCardSvg = (req: Request, res: Response): void => {
    const discordId = discordIdParam(req);
    unlessPrivate(res, discordId, () => shareSubject(discordId)).then(
        (user) => {
            if (user === PRIVATE) return res.status(403).send('This profile is private');
            if (!user) return res.status(404).send('User not found');
            const metrics = { tasksCompleted: user.tasksCompleted, topTaskRoles: user.topTaskRoles };
            embeddable(res);
            res.setHeader('Content-Security-Policy', CARD_SVG_POLICY);
            res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
            res.setHeader('Cache-Control', cachePolicy(res));
            return res.send(drawProfileCard(user, metrics, pickStickers(2)));
        },
        () => res.status(500).send('Unable to render card'),
    );
};

const sendPrivate = (res: Response, discordId: string): void => {
    res.status(403);
    sendPage(res, (nonce) => privatePage(discordId, frontendUrl(), nonce));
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
            const baseUrl = `${req.protocol}://${String(req.get('host'))}`;
            keepPersonal(res);
            sendPage(res, (nonce) => sharePage(user, baseUrl, frontendUrl(), nonce));
        },
        () => res.status(500).send('<h1>Failed to load share page</h1>'),
    );
};

const recordOf = async (discordId: string | null) => (discordId ? profileService.record(discordId) : null);

export const getRedirectPage = (req: Request, res: Response): void => {
    const discordId = discordIdParam(req);
    unlessPrivate(res, discordId, () => recordOf(discordId)).then(
        (user) => {
            if (user === PRIVATE) {
                sendPrivate(res, String(discordId));
                return;
            }
            if (!user) {
                res.status(404).send('User not found');
                return;
            }
            keepPersonal(res);
            sendPage(res, (nonce) => redirectPage(user as ShareUser, frontendUrl(), nonce));
        },
        (error: unknown) => {
            logger.error({ event: 'api.failed', label: 'share page', err: error });
            reportError(error, { event: 'api.failed', label: 'share page' });
            res.status(500).send('Error generating card');
        },
    );
};
