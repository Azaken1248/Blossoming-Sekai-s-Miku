import type { LeaseRepository } from '../Utils/DBUtils/leases.ts';

export type KeepGoing = () => Promise<boolean>;

interface Dependencies {
    readonly leases: LeaseRepository;
    readonly owner: string;
    readonly ttlMs: number;
}

export const createLeaseService = ({ leases, owner, ttlMs }: Dependencies) => ({
    hold: async <Result>(name: string, work: (keepGoing: KeepGoing) => Promise<Result>): Promise<Result | null> => {
        if (!(await leases.claim(name, owner, ttlMs))) return null;
        try {
            return await work(() => leases.claim(name, owner, ttlMs));
        } finally {
            await leases.release(name, owner);
        }
    },
});

export type LeaseService = ReturnType<typeof createLeaseService>;
