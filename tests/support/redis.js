export const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) throw new Error('REDIS_TEST_URL must point at the CI Redis service');

export const needsRedis = REDIS_TEST_URL ? false : 'set REDIS_TEST_URL to a throwaway Redis to run these';
