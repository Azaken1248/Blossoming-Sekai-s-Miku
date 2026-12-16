import { localDatabase } from '../Utils/DBUtils/localDatabase.ts';

export const STAGING_DATABASE = 'sekai_staging';

export const stagingDatabase = (uri: string): string =>
    localDatabase(uri, {
        allowed: (name) => name === STAGING_DATABASE,
        tools: 'the staging commands',
        rule: `it must be ${STAGING_DATABASE}`,
    });
