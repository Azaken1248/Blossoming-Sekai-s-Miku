import type { Request, RequestHandler, Response } from 'express';
import { logger } from '../../Runtime/logger.ts';
import {
    EVERYTHING,
    readVerdict,
    tokensMatch,
    writeVerdict,
    type ReadMode,
    type Resource,
    type Verdict,
    type Viewer,
    type Visibility,
} from '../../Utils/domain/access.ts';
import type { Problem } from '../v1/problem.ts';
import { refuse, REFUSALS } from './refusals.ts';
import { sessionOf, viewerOf } from './viewer.ts';

export type ProfileAccess = 'denied' | 'shared' | 'personal';

interface ReadDependencies {
    readonly mode: () => ReadMode;
    readonly visibility: (discordId: string) => Promise<Visibility | null>;
}

const readRefusal = (viewer: Viewer, resource: Resource, verdict: Verdict): Problem => {
    if (verdict === 'login') return REFUSALS.login;
    if (viewer.kind === 'key') return REFUSALS.readScope;
    return resource.kind === 'profile' ? REFUSALS.profilePrivate : REFUSALS.staffOnly;
};

export const createReadGuards = ({ mode, visibility }: ReadDependencies) => {
    const profileOf = async (discordId: string): Promise<Resource> => ({
        kind: 'profile',
        discordId,
        visibility: (await visibility(discordId)) ?? 'private',
    });

    const verdictFor = async (res: Response, resourceOf: () => Promise<Resource>) => {
        const current = mode();
        if (current === 'public') return { verdict: 'allowed', resource: EVERYTHING } as const;
        const resource = await resourceOf();
        return { verdict: readVerdict(current, viewerOf(res), resource), resource };
    };

    const guard =
        (resourceOf: (req: Request) => Promise<Resource>): RequestHandler =>
        async (req, res, next) => {
            const { verdict, resource } = await verdictFor(res, () => resourceOf(req));
            if (verdict === 'allowed') next();
            else refuse(req, res, readRefusal(viewerOf(res), resource, verdict));
        };

    return {
        everything: guard(() => Promise.resolve(EVERYTHING)),
        profile: (param: string) => guard((req) => profileOf(String(req.params[param]))),
        profileAccess: async (res: Response, discordId: string): Promise<ProfileAccess> => {
            const { verdict, resource } = await verdictFor(res, () => profileOf(discordId));
            if (verdict !== 'allowed') return 'denied';
            return resource.kind === 'profile' && resource.visibility === 'private' ? 'personal' : 'shared';
        },
    };
};

export type ReadGuards = ReturnType<typeof createReadGuards>;

export const requireWrite: RequestHandler = (req, res, next) => {
    const verdict = writeVerdict(viewerOf(res));
    if (verdict === 'allowed') next();
    else refuse(req, res, verdict === 'login' ? REFUSALS.noKey : REFUSALS.writeScope);
};

export const createSessionWriteGuard =
    (originAllowed: (origin: string) => boolean): RequestHandler =>
    (req, res, next) => {
        if (viewerOf(res).kind !== 'session') {
            refuse(req, res, REFUSALS.login);
            return;
        }
        const origin = req.get('origin');
        const token = req.get('x-csrf-token');
        const expected = sessionOf(req)?.csrf;
        if (!origin || !originAllowed(origin) || !token || !expected || !tokensMatch(token, expected)) {
            logger.warn({ event: 'auth.csrf_failed', origin: origin ? 'present' : 'missing' });
            refuse(req, res, REFUSALS.csrf);
            return;
        }
        next();
    };
