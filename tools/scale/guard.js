export const SCRATCH_PREFIX = 'sekai_scale';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

const parse = (uri) => {
    try {
        return new URL(uri);
    } catch {
        throw new Error('refusing: --uri is not a single-host mongodb:// address');
    }
};

export const scratchDatabase = (uri) => {
    const url = parse(uri);
    if (url.protocol !== 'mongodb:')
        throw new Error(`refusing ${url.protocol}// addresses: use mongodb:// on this machine`);
    if (!LOCAL_HOSTS.has(url.hostname)) {
        throw new Error(`refusing host ${url.hostname}: the scale tools only write to a MongoDB on this machine`);
    }
    const name = url.pathname.slice(1);
    if (!name.startsWith(SCRATCH_PREFIX)) {
        throw new Error(`refusing database "${name}": its name must start with ${SCRATCH_PREFIX}`);
    }
    return name;
};
