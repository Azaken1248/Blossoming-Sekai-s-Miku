import type { Request, Response } from 'express';
import sharp from 'sharp';
import { readVariable } from '../../Config/variables.ts';
import { logger } from '../../Runtime/logger.ts';
import { reportError } from '../../Runtime/report.ts';
import { drawIdCard } from '../cards/idCard.ts';
import { loadImage } from '../cards/images.ts';
import { drawProfileCard, type ProfileCardUser } from '../cards/profileCard.ts';
import { redirectPage, sharePage, type ShareUser } from '../cards/sharePages.ts';
import { pickStickers } from '../cards/stickers.ts';
import { profileService } from '../services.ts';
import { discordIdParam } from './params.ts';

const DEFAULT_PICTURE = 'https://sekai.azaken.com/assets/PNG%201.png';
const CARD_DECORATION = 'https://sekai.azaken.com/assets/PNG%202.png';
const DEFAULT_FRONTEND = 'https://sekai.azaken.com';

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
    const decorB64 = await loadImage(CARD_DECORATION);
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
        decorB64,
    });
    return sharp(Buffer.from(svg)).png({ force: true, quality: 100 }).toBuffer();
};

let placeholder: Promise<string> | null = null;

const placeholderImage = async (): Promise<string> => {
    placeholder ??= loadImage(DEFAULT_PICTURE);
    const dataUri = await placeholder;
    if (!dataUri) placeholder = null;
    return dataUri;
};

const sendPlaceholder = async (res: Response, status: number): Promise<void> => {
    const dataUri = await placeholderImage();
    const [header = '', encoded = ''] = dataUri.split(',', 2);
    res.status(status).setHeader('Cache-Control', 'no-store');
    if (!encoded) {
        res.end();
        return;
    }
    res.type(header.slice('data:'.length).split(';', 1).join('')).send(Buffer.from(encoded, 'base64'));
};

export const getCardImage = (req: Request, res: Response): void => {
    renderIdCard(discordIdParam(req)).then(
        async (png) => {
            if (!png) {
                await sendPlaceholder(res, 404);
                return;
            }
            res.setHeader('Content-Type', 'image/png');
            res.setHeader('Cache-Control', 'public, max-age=300');
            res.send(png);
        },
        async (error: unknown) => {
            logger.error({ event: 'api.failed', label: 'card image', err: error });
            reportError(error, { event: 'api.failed', label: 'card image' });
            await sendPlaceholder(res, 500);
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
            if (!user) return res.status(404).send('<h1>User not found</h1>');
            const baseUrl = `${req.protocol}://${String(req.get('host'))}`;
            return res.send(sharePage(user, baseUrl));
        },
        () => res.status(500).send('<h1>Failed to load share page</h1>'),
    );
};

const recordOf = async (discordId: string | null) => (discordId ? profileService.record(discordId) : null);

export const getRedirectPage = (req: Request, res: Response): void => {
    recordOf(discordIdParam(req)).then(
        (user) => {
            if (!user) return res.status(404).send('User not found');
            const frontendUrl = readVariable('FRONTEND_URL') ?? DEFAULT_FRONTEND;
            return res.send(redirectPage(user as ShareUser, frontendUrl));
        },
        (error: unknown) => {
            logger.error({ event: 'api.failed', label: 'share page', err: error });
            reportError(error, { event: 'api.failed', label: 'share page' });
            res.status(500).send('Error generating card');
        },
    );
};
