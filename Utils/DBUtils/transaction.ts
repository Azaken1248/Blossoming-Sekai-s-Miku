import type { AsyncLocalStorage } from 'node:async_hooks';
import type { ClientSession, Connection } from 'mongoose';

export type RunTransaction = <Result>(work: (session: ClientSession) => Promise<Result>) => Promise<Result>;

type SessionStore = AsyncLocalStorage<{ readonly session: ClientSession }>;

const OPTIONS = { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } } as const;

const storeOf = (connection: Connection): SessionStore => {
    connection.base.set('transactionAsyncLocalStorage', true);
    return (connection.base as unknown as { readonly transactionAsyncLocalStorage: SessionStore })
        .transactionAsyncLocalStorage;
};

export const createTransactionRunner = (connection: Connection): RunTransaction => {
    const store = storeOf(connection);
    return async (work) => {
        const joined = store.getStore()?.session;
        if (joined) return work(joined);
        const session = await connection.startSession();
        try {
            return await session.withTransaction(() => store.run({ session }, () => work(session)), OPTIONS);
        } finally {
            await session.endSession();
        }
    };
};
