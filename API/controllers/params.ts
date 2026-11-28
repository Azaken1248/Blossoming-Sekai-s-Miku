import type { Request } from 'express';
import { isSnowflake } from '../../Utils/domain/ids.ts';

export const discordIdParam = (req: Request): string | null => {
    const value = String(req.params['discordId']);
    return isSnowflake(value) ? value : null;
};
