import type { Request, RequestHandler, Response } from 'express';
import type { Session, SessionData } from 'express-session';
import { withContext } from '../../Runtime/context.ts';
import { logger } from '../../Runtime/logger.ts';
import type { VerifiedKey } from '../../Services/apiKeyService.ts';
import { ANONYMOUS, needsRecheck, sessionExpired, type Viewer } from '../../Utils/domain/access.ts';
import type { Membership } from './membership.ts';
import { refuse, REFUSALS } from './refusals.ts';

type LiveSession = Session & Partial<SessionData>;

export interface IdentifyDependencies {
    readonly verifyKey: (token: string) => Promise<VerifiedKey | null>;
    readonly membership: (discordId: string) => Promise<Membership>;
    readonly now: () => number;
    readonly lifetimeMs: number;
}

export const viewerOf = (res: Response): Viewer => res.locals['viewer'] as Viewer;

export const sessionOf = (req: Request): LiveSession | undefined =>
    (req as Request & { session?: LiveSession }).session;

export const endSession = (live: LiveSession): Promise<void> =>
    new Promise((resolve, reject) => {
        live.destroy((error?: Error) => {
            if (error) reject(error);
            else resolve();
        });
    });

const ended = async (live: LiveSession, reason: string): Promise<Viewer> => {
    await endSession(live);
    logger.info({ event: 'auth.session_ended', reason });
    return ANONYMOUS;
};

const sessionViewer = async (req: Request, deps: IdentifyDependencies): Promise<Viewer> => {
    const live = sessionOf(req);
    const user = live?.user;
    if (!live || !user) return ANONYMOUS;
    const now = deps.now();
    if (sessionExpired(user.loginAt, now, deps.lifetimeMs)) return ended(live, 'expired');
    if (needsRecheck(user.checkedAt, now)) {
        const membership = await deps.membership(user.id);
        if (membership === 'refused') return ended(live, 'membership');
        if (membership === 'unknown') logger.warn({ event: 'auth.recheck_deferred' });
        else Object.assign(user, { role: membership, checkedAt: now });
    }
    return { kind: 'session', id: user.id, role: user.role };
};

const cleanLine = (text: string) => text.replace(/\n|\r/g, '');

export const createIdentify =
    (deps: IdentifyDependencies): RequestHandler =>
    async (req, res, next) => {
        const presented = req.get('x-api-key');
        if (presented === undefined) {
            res.locals['viewer'] = await sessionViewer(req, deps);
            next();
            return;
        }
        const key = await deps.verifyKey(presented);
        if (!key) {
            logger.warn({
                event: 'auth.rejected',
                reason: 'bad_key',
                method: cleanLine(req.method),
                path: cleanLine(req.originalUrl.split('?', 1).join('')),
            });
            refuse(req, res, REFUSALS.badKey);
            return;
        }
        res.locals['viewer'] = { kind: 'key', ...key } satisfies Viewer;
        withContext({ keyId: key.id, keyName: key.name }, next);
    };
