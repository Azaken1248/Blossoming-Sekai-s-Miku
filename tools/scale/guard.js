import { localDatabase } from '../../Utils/DBUtils/localDatabase.ts';

export const SCRATCH_PREFIX = 'sekai_scale';

export const scratchDatabase = (uri) =>
    localDatabase(uri, {
        allowed: (name) => name.startsWith(SCRATCH_PREFIX),
        tools: 'the scale tools',
        rule: `its name must start with ${SCRATCH_PREFIX}`,
    });
