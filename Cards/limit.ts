export class BusyError extends Error {
    override readonly name = 'BusyError';
}

export type Limit = <T>(work: () => Promise<T>) => Promise<T>;

export const createLimit = (atOnce: number, waiting: number): Limit => {
    let running = 0;
    const queue: (() => void)[] = [];
    const release = () => {
        const wake = queue.shift();
        if (wake) wake();
        else running -= 1;
    };
    return async (work) => {
        if (running < atOnce) running += 1;
        else if (queue.length >= waiting) throw new BusyError('too many cards are being drawn; try again shortly');
        else await new Promise<void>((resolve) => queue.push(resolve));
        return work().then(
            (value) => {
                release();
                return value;
            },
            (error: unknown) => {
                release();
                throw error;
            },
        );
    };
};
