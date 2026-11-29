import type { Request, Response } from 'express';
import sharp from 'sharp';
import { readVariable } from '../../Config/variables.ts';
import { logger } from '../../Runtime/logger.ts';
import { reportError } from '../../Runtime/report.ts';
import { drawIdCard } from '../cards/idCard.ts';
import { loadImage } from '../cards/images.ts';
import { drawProfileCard, type ProfileCardUser } from '../cards/profileCard.ts';
import { redirectPage, sharePage, type ShareUser } from '../cards/sharePages.ts';
import { pickStickers, stickerFile, stickerImage } from '../cards/stickers.ts';
import { CARD_SVG_POLICY, embeddable, sendPage } from '../security.ts';
import { profileService } from '../services.ts';
import { discordIdParam } from './params.ts';

const PLACEHOLDER = stickerFile('PNG 1.png');
const CARD_DECORATION = stickerImage('PNG 2.png');
const DEFAULT_FRONTEND = 'https://sekai.azaken.com';

const frontendUrl = () => readVariable('FRONTEND_URL') ?? DEFAULT_FRONTEND;

const initialsAvatar = (username: string) =>
    `https://api.dicebear.com/9.x/initials/png?seed=${encodeURIComponent(username)}&backgroundColor=313244&textColor=94e2d5`;

const joinedText = (joinedAt: unknown) =>
    joinedAt ? new Date(joinedAt as string | number | Date).toLocaleDateString('en-US') : 'Unknown';

const renderIdCard = async (discordId: string | null): Promise<Buffer | null> => {
    const card = discordId ? await profileService.card(discordId) : null;
    if (!card) return null;
    const { strikes } = card.member;
    const rawAvatarUrl = card.avatarUrl || initialsAvatar(card.username);
    const avatarB64 = await loadImage(rawAvatarUrl);
    const svg = drawIdCard({
        discordId: card.member.discordId,
        rawUsername: card.username,
        isOnHiatus: Boolean(card.member.isOnHiatus),
        rawStrikesVal: strikes ? `${String(strikes)} Strikes` : 'Clean Record',
        rawJoinedAt: joinedText(card.member['joinedAt']),
        rawMikuDescription: card.description,
        serverRoles: card.serverRoles,
        workRoles: card.workRoles,
        tasksCompleted: card.tasksCompleted,
        avatarB64,
        decorB64: CARD_DECORATION,
    });
    return sharp(Buffer.from(svg)).png({ force: true, quality: 100 }).toBuffer();
};

const sendPlaceholder = (res: Response, status: number): void => {
    embeddable(res);
    res.status(status).setHeader('Cache-Control', 'no-store');
    res.type('image/png').send(PLACEHOLDER);
};

export const getCardImage = (req: Request, res: Response): void => {
    renderIdCard(discordIdParam(req)).then(
        (png) => {
            if (!png) {
                sendPlaceholder(res, 404);
                return;
            }
            embeddable(res);
            res.setHeader('Content-Type', 'image/png');
            res.setHeader('Cache-Control', 'public, max-age=300');
            res.send(png);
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
    shareSubject(discordIdParam(req)).then(
        (user) => {
            if (!user) return res.status(404).send('User not found');
            const metrics = { tasksCompleted: user.tasksCompleted, topTaskRoles: user.topTaskRoles };
            embeddable(res);
            res.setHeader('Content-Security-Policy', CARD_SVG_POLICY);
            res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
            res.setHeader('Cache-Control', 'public, max-age=300');
            return res.send(drawProfileCard(user, metrics, pickStickers(2)));
        },
        () => res.status(500).send('Unable to render card'),
    );
};

export const getSharePage = (req: Request, res: Response): void => {
    shareSubject(discordIdParam(req)).then(
        (user) => {
            if (!user) {
                res.status(404).send('<h1>User not found</h1>');
                return;
            }
            const baseUrl = `${req.protocol}://${String(req.get('host'))}`;
            sendPage(res, (nonce) => sharePage(user, baseUrl, frontendUrl(), nonce));
        },
        () => res.status(500).send('<h1>Failed to load share page</h1>'),
    );
};

const recordOf = async (discordId: string | null) => (discordId ? profileService.record(discordId) : null);

export const getRedirectPage = (req: Request, res: Response): void => {
    recordOf(discordIdParam(req)).then(
        (user) => {
            if (!user) {
                res.status(404).send('User not found');
                return;
            }
            sendPage(res, (nonce) => redirectPage(user as ShareUser, frontendUrl(), nonce));
        },
        (error: unknown) => {
            logger.error({ event: 'api.failed', label: 'share page', err: error });
            reportError(error, { event: 'api.failed', label: 'share page' });
            res.status(500).send('Error generating card');
        },
    );
};
