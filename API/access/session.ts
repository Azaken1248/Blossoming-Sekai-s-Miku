import { MongoStore } from 'connect-mongo';
import type { RequestHandler } from 'express';
import session from 'express-session';
import { connectedClient } from '../../DB/db.js';
import type { SessionRole } from '../../Utils/domain/access.ts';
import type { LoginSettings } from './settings.ts';

export interface SessionUser {
    id: string;
    username: string;
    avatarUrl?: string | null;
    role: SessionRole;
    loginAt: number;
    checkedAt: number;
}

declare module 'express-session' {
    interface SessionData {
        user: SessionUser;
        csrf: string;
        oauthState: string;
        returnTo: string;
    }
}

export const SESSION_COLLECTION = 'sessions';
export const SECURE_COOKIE = '__Host-sekai.sid';
export const PLAIN_COOKIE = 'sekai.sid';

export const cookieName = (settings: LoginSettings): string => (settings.secureCookie ? SECURE_COOKIE : PLAIN_COOKIE);

export const sessions = (settings: LoginSettings | null): RequestHandler => {
    if (!settings) {
        return (_req, _res, next) => {
            next();
        };
    }
    return session({
        name: cookieName(settings),
        secret: settings.sessionSecret,
        resave: false,
        saveUninitialized: false,
        rolling: false,
        unset: 'destroy',
        cookie: {
            httpOnly: true,
            secure: settings.secureCookie,
            sameSite: 'lax',
            path: '/',
            maxAge: settings.sessionMs,
        },
        store: MongoStore.create({
            clientPromise: connectedClient(),
            collectionName: SESSION_COLLECTION,
            ttl: Math.ceil(settings.sessionMs / 1000),
            autoRemove: 'native',
            stringify: false,
        }),
    });
};
