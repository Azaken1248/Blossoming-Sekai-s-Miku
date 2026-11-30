import { apiKeyService, visibilityService } from '../../Services/index.ts';
import { originChecker } from '../corsPolicy.ts';
import { createReadGuards, createSessionWriteGuard } from './guards.ts';
import { membershipOf } from './membership.ts';
import { loginSettings, readMode } from './settings.ts';
import { createIdentify } from './viewer.ts';

export const login = loginSettings();

export const identify = createIdentify({
    verifyKey: (token) => apiKeyService.verify(token),
    membership: membershipOf,
    now: () => Date.now(),
    lifetimeMs: login?.sessionMs ?? 0,
});

export const reads = createReadGuards({
    mode: () => readMode(),
    visibility: (discordId) => visibilityService.of(discordId),
});

export const sessionWrite = createSessionWriteGuard(originChecker());

export { requireWrite } from './guards.ts';
