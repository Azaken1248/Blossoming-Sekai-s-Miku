import { timingSafeEqual } from 'node:crypto';
import type { ApiScope } from './apiKeys.ts';
import { MINUTE } from './durations.ts';

export const VISIBILITIES = ['public', 'private'] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const DEFAULT_VISIBILITY: Visibility = 'private';

export const READ_MODES = ['public', 'gated'] as const;
export type ReadMode = (typeof READ_MODES)[number];

export type SessionRole = 'member' | 'staff';

export type Viewer =
    | { readonly kind: 'anonymous' }
    | { readonly kind: 'session'; readonly id: string; readonly role: SessionRole }
    | { readonly kind: 'key'; readonly id: string; readonly name: string; readonly scopes: readonly ApiScope[] };

export const ANONYMOUS: Viewer = { kind: 'anonymous' };

export type Resource =
    | { readonly kind: 'everything' }
    | { readonly kind: 'profile'; readonly discordId: string; readonly visibility: Visibility };

export const EVERYTHING: Resource = { kind: 'everything' };

export type Verdict = 'allowed' | 'login' | 'forbidden';

export const RECHECK_MS = 10 * MINUTE;

export const visibilityOf = (stored: unknown): Visibility => (stored === 'public' ? 'public' : DEFAULT_VISIBILITY);

const refusalFor = (viewer: Viewer): Verdict => (viewer.kind === 'anonymous' ? 'login' : 'forbidden');

export const seesEverything = (viewer: Viewer): boolean => {
    switch (viewer.kind) {
        case 'key':
            return viewer.scopes.includes('read');
        case 'session':
            return viewer.role === 'staff';
        default:
            return false;
    }
};

interface ProfileFields {
    readonly kind: Resource['kind'];
    readonly discordId?: string;
    readonly visibility?: Visibility;
}

const ownsOrPublic = (viewer: Viewer, { visibility, discordId }: ProfileFields): boolean =>
    visibility === 'public' || (viewer.kind === 'session' && viewer.id === discordId);

export const readVerdict = (mode: ReadMode, viewer: Viewer, resource: Resource): Verdict => {
    if (mode === 'public' || seesEverything(viewer) || ownsOrPublic(viewer, resource)) return 'allowed';
    return refusalFor(viewer);
};

export const writeVerdict = (viewer: Viewer): Verdict => {
    if (viewer.kind !== 'key') return 'login';
    return viewer.scopes.includes('write') ? 'allowed' : 'forbidden';
};

export type RosterView = 'full' | 'search' | 'login' | 'forbidden';

export const rosterView = (mode: ReadMode, viewer: Viewer): RosterView => {
    if (mode === 'public' || seesEverything(viewer)) return 'full';
    if (viewer.kind === 'session') return 'search';
    return viewer.kind === 'anonymous' ? 'login' : 'forbidden';
};

export interface RosterRow {
    readonly discordId: string;
    readonly username?: unknown;
    readonly avatarUrl?: unknown;
    readonly profileVisibility?: unknown;
    readonly [field: string]: unknown;
}

export const rosterRow = (row: RosterRow, view: RosterView, viewer: Viewer): RosterRow => {
    const visibility = visibilityOf(row.profileVisibility);
    const own = viewer.kind === 'session' && viewer.id === row.discordId;
    if (view === 'full' || visibility === 'public' || own) return { ...row, profileVisibility: visibility };
    return {
        discordId: row.discordId,
        username: row.username,
        avatarUrl: row.avatarUrl,
        profileVisibility: visibility,
    };
};

export const seesReasons = (viewer: Viewer, discordId: string): boolean =>
    seesEverything(viewer) || (viewer.kind === 'session' && viewer.id === discordId);

export const withReasonsFor = <Row extends { readonly reason: string | null }>(
    rows: readonly Row[],
    viewer: Viewer,
    discordId: string,
): Row[] => (seesReasons(viewer, discordId) ? [...rows] : rows.map((row) => ({ ...row, reason: null })));

export const sessionRoleOf = ({
    isStaff,
    isOnboarded,
}: {
    readonly isStaff: boolean;
    readonly isOnboarded: boolean;
}): SessionRole | null => {
    if (isStaff) return 'staff';
    return isOnboarded ? 'member' : null;
};

export const needsRecheck = (checkedAt: number, now: number): boolean => now - checkedAt >= RECHECK_MS;

export const sessionExpired = (loginAt: number, now: number, lifetimeMs: number): boolean =>
    now - loginAt >= lifetimeMs;

const RETURN_PATH_MAX = 200;
const SAFE_PATH = /^\/(?![/\\])[\w\-./~%?=&#]*$/;

export const safeReturnPath = (raw: unknown): string =>
    typeof raw === 'string' && raw.length <= RETURN_PATH_MAX && SAFE_PATH.test(raw) ? raw : '/';

export const tokensMatch = (given: string, expected: string): boolean => {
    const presented = Buffer.from(given);
    const stored = Buffer.from(expected);
    return presented.length === stored.length && timingSafeEqual(presented, stored);
};
