export const WORKER_VARIABLE = 'MIKU_API_WORKER';

export const isFirstWorker = (env: NodeJS.ProcessEnv = process.env): boolean => (env[WORKER_VARIABLE] ?? '0') === '0';
