import { logger } from '../../Runtime/logger.ts';
import { apiKeyService } from '../../Services/index.ts';
import { login } from './index.ts';
import { readMode } from './settings.ts';

export const reportAccess = async (): Promise<void> => {
    const keys = await apiKeyService.list();
    const active = keys.filter((key) => !key.revokedAt).length;
    const details = { event: 'auth.status', activeKeys: active, readAccess: readMode(), login: login !== null };
    if (active === 0)
        logger.warn(details, 'No active API keys: every write returns 401. Create one with npm run keys -- create');
    else logger.info(details);
};
