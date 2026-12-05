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
