import { randomBytes } from 'node:crypto';
import express, { type Request, type RequestHandler, type Response } from 'express';
import type { Session, SessionData } from 'express-session';
import { logger } from '../../Runtime/logger.ts';
import { safeReturnPath, tokensMatch, type SessionRole, type Visibility } from '../../Utils/domain/access.ts';
import type { Membership } from '../access/membership.ts';
import { refuse, REFUSALS } from '../access/refusals.ts';
import { cookieName } from '../access/session.ts';
import type { LoginSettings } from '../access/settings.ts';
import { endSession, sessionOf, viewerOf } from '../access/viewer.ts';
import { problemHandler, sendData, unknownRoute } from '../v1/http.ts';
import { authorizeUrl, type DiscordIdentity, type DiscordOAuth } from './discordOAuth.ts';

type LiveSession = Session & Partial<SessionData>;

export interface AuthDependencies {
    readonly settings: LoginSettings | null;
    readonly oauth: DiscordOAuth;
    readonly membership: (discordId: string) => Promise<Membership>;
    readonly visibility: (discordId: string) => Promise<Visibility | null>;
    readonly sessionWrite: RequestHandler;
    readonly now: () => number;
}

const TOKEN_BYTES = 32;

export const newToken = (): string => randomBytes(TOKEN_BYTES).toString('base64url');

const saved = (live: LiveSession): Promise<void> =>
    new Promise((resolve, reject) => {
        live.save((error?: Error) => {
            if (error) reject(error);
            else resolve();
        });
    });

const regenerated = (req: Request): Promise<LiveSession> =>
    new Promise((resolve, reject) => {
        const live = sessionOf(req) as LiveSession;
        live.regenerate((error?: Error) => {
            if (error) reject(error);
            else resolve(sessionOf(req) as LiveSession);
        });
    });

const textQuery = (req: Request, name: string): string => {
    const value = req.query[name];
    return typeof value === 'string' ? value : '';
};

const noStore: RequestHandler = (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
};

interface FlowParts {
    readonly deps: AuthDependencies;
    readonly settings: LoginSettings;
    readonly backTo: (res: Response, outcome: string) => void;
    readonly failed: (res: Response, reason: string) => void;
}

const startSession = async (req: Request, deps: AuthDependencies, identity: DiscordIdentity, role: SessionRole) => {
    const live = await regenerated(req);
    const now = deps.now();
    live.user = {
        id: identity.id,
        username: identity.username,
        avatarUrl: identity.avatarUrl,
        role,
        loginAt: now,
        checkedAt: now,
    };
    live.csrf = newToken();
    await saved(live);
    logger.info({ event: 'auth.login', userId: identity.id, role });
};

const createSignIn =
    ({ deps, settings, backTo, failed }: FlowParts) =>
    async (req: Request, res: Response, code: string, returnTo: string): Promise<void> => {
        const identity = await deps.oauth.identify(settings, code).catch((error: unknown) => {
            logger.warn({ event: 'auth.discord_unavailable', err: error });
            return null;
        });
        if (!identity) {
            failed(res, 'identity');
            return;
        }
        const membership = await deps.membership(identity.id);
        if (membership === 'unknown' || membership === 'refused') {
            if (membership === 'refused') logger.info({ event: 'auth.login_denied', userId: identity.id });
            backTo(res, membership === 'refused' ? 'denied' : 'unavailable');
            return;
        }
        await startSession(req, deps, identity, membership);
        res.redirect(302, `${settings.frontendUrl}${returnTo}`);
    };

const createLoginFlow = (deps: AuthDependencies, settings: LoginSettings) => {
    const backTo = (res: Response, outcome: string): void => {
        res.redirect(302, `${settings.frontendUrl}/?login=${outcome}`);
    };

    const failed = (res: Response, reason: string): void => {
        logger.warn({ event: 'auth.login_failed', reason });
        backTo(res, 'failed');
    };

    const signIn = createSignIn({ deps, settings, backTo, failed });

    const begin: RequestHandler = async (req, res) => {
        const live = sessionOf(req) as LiveSession;
        const state = newToken();
        Object.assign(live, { oauthState: state, returnTo: safeReturnPath(req.query['return']) });
        await saved(live);
        res.redirect(302, authorizeUrl(settings, state));
    };

    const callback: RequestHandler = async (req, res) => {
        const live = sessionOf(req) as LiveSession;
        const { oauthState, returnTo } = live;
        delete live.oauthState;
        delete live.returnTo;
        const state = textQuery(req, 'state');
        const code = textQuery(req, 'code');
        if (textQuery(req, 'error')) backTo(res, 'cancelled');
        else if (!oauthState || !state || !tokensMatch(state, oauthState)) failed(res, 'state');
        else if (!code) failed(res, 'code');
        else await signIn(req, res, code, safeReturnPath(returnTo));
    };

    return { begin, callback };
};

const createAccountRoutes = (deps: AuthDependencies, settings: LoginSettings) => {
    const me: RequestHandler = async (req, res) => {
        const viewer = viewerOf(res);
        const user = sessionOf(req)?.user;
        if (viewer.kind !== 'session' || !user) {
            refuse(req, res, REFUSALS.login);
            return;
        }
        sendData(res, {
            id: viewer.id,
            username: user.username,
            avatarUrl: user.avatarUrl ?? null,
            role: viewer.role,
            csrfToken: sessionOf(req)?.csrf,
            visibility: await deps.visibility(viewer.id),
        });
    };

    const logout: RequestHandler = async (req, res) => {
        await endSession(sessionOf(req) as LiveSession);
        res.clearCookie(cookieName(settings), {
            path: '/',
            httpOnly: true,
            secure: settings.secureCookie,
            sameSite: 'lax',
        });
        logger.info({ event: 'auth.logout' });
        res.status(204).end();
    };

    return { me, logout };
};

export const createAuthRoutes = (deps: AuthDependencies): express.Router => {
    const router = express.Router();
    router.use(noStore);
    const { settings } = deps;
    if (!settings) {
        router.use((req, res) => {
            refuse(req, res, REFUSALS.loginDisabled);
        });
        return router;
    }
    const flow = createLoginFlow(deps, settings);
    const account = createAccountRoutes(deps, settings);
    router.get('/discord/login', flow.begin);
    router.get('/discord/callback', flow.callback);
    router.get('/me', account.me);
    router.post('/logout', deps.sessionWrite, account.logout);
    router.use(unknownRoute);
    router.use(problemHandler);
    return router;
};
