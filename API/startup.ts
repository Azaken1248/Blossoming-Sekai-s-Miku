export interface Parent {
    readonly send?: ((message: string) => unknown) | undefined;
}

export const afterListening = (
    parent: Parent,
    first: boolean,
    report: () => Promise<unknown>,
    reportFailed: (error: unknown) => void,
): void => {
    parent.send?.('ready');
    if (first) report().catch(reportFailed);
};

const fail = (error: Error): never => {
    throw error;
};

export const listening =
    (ready: () => void, failed: (error: Error) => void = fail) =>
    (error?: Error): void => {
        if (error === undefined) ready();
        else failed(error);
    };
