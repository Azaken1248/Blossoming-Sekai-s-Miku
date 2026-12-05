export const CLUSTER_MODE = 'cluster_mode';

export const isFirstWorker = (env: NodeJS.ProcessEnv = process.env): boolean => (env.NODE_APP_INSTANCE ?? '0') === '0';
