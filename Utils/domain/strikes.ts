export const shouldDemote = (strikeCount: number, limit: number): boolean => strikeCount >= limit;

export const isNearLimit = (strikeCount: number, limit: number): boolean => strikeCount >= Math.max(1, limit - 1);

export const formatStrikes = (strikeCount: number | null | undefined, limit: number): string =>
    `${String(strikeCount ?? 0)}/${String(limit)}`;
