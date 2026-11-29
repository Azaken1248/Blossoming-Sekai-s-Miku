import { AsyncLocalStorage } from 'node:async_hooks';

export type LogContext = Readonly<Record<string, string | undefined>>;

const store = new AsyncLocalStorage<LogContext>();

export const currentContext = (): LogContext => store.getStore() ?? {};

export const withContext = <T>(fields: LogContext, run: () => T): T =>
    store.run({ ...currentContext(), ...fields }, run);
