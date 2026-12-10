import { DomainError } from '../Utils/domain/errors.ts';

export interface TaskSource {
    readonly id: string;
    readonly hash?: string | undefined;
}

export interface SourcedRecord<T> {
    readonly value: T;
    readonly hash: string | null;
}

export interface Once<T> {
    readonly value: T;
    readonly replayed: boolean;
}

const isSourceTaken = (error: unknown): boolean => error instanceof DomainError && error.code === 'TASK_SOURCE_TAKEN';

export const createOnce = async <T>(
    source: TaskSource | undefined,
    find: (id: string) => Promise<SourcedRecord<T> | null>,
    create: () => Promise<T>,
): Promise<Once<T>> => {
    if (!source) return { value: await create(), replayed: false };
    const replay = async (): Promise<Once<T> | null> => {
        const found = await find(source.id);
        if (!found) return null;
        if (found.hash !== (source.hash ?? null)) throw new DomainError('IDEMPOTENCY_KEY_REUSED');
        return { value: found.value, replayed: true };
    };
    const earlier = await replay();
    if (earlier) return earlier;
    try {
        return { value: await create(), replayed: false };
    } catch (error) {
        if (!isSourceTaken(error)) throw error;
        const winner = await replay();
        if (!winner) throw error;
        return winner;
    }
};
