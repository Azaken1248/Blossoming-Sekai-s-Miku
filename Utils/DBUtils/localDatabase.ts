const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export interface LocalRule {
    readonly allowed: (name: string) => boolean;
    readonly tools: string;
    readonly rule: string;
}

const parse = (uri: string): URL => {
    try {
        return new URL(uri);
    } catch {
        throw new Error('refusing: --uri is not a single-host mongodb:// address');
    }
};

export const localDatabase = (uri: string, { allowed, tools, rule }: LocalRule): string => {
    const url = parse(uri);
    if (url.protocol !== 'mongodb:')
        throw new Error(`refusing ${url.protocol}// addresses: use mongodb:// on this machine`);
    if (!LOCAL_HOSTS.has(url.hostname)) {
        throw new Error(`refusing host ${url.hostname}: ${tools} only write to a MongoDB on this machine`);
    }
    const name = url.pathname.slice(1);
    if (!allowed(name)) throw new Error(`refusing database "${name}": ${rule}`);
    return name;
};
