export interface Lru<V> {
    readonly get: (key: string) => V | undefined;
    readonly set: (key: string, value: V) => void;
    readonly size: () => number;
}

export const createLru = <V>(limit: number): Lru<V> => {
    const entries = new Map<string, V>();
    return {
        get: (key) => {
            const value = entries.get(key);
            if (value === undefined) return undefined;
            entries.delete(key);
            entries.set(key, value);
            return value;
        },
        set: (key, value) => {
            entries.delete(key);
            entries.set(key, value);
            for (const oldest of entries.keys()) {
                if (entries.size <= limit) break;
                entries.delete(oldest);
            }
        },
        size: () => entries.size,
    };
};
