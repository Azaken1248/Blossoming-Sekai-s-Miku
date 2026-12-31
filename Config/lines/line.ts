export type LineSide = 'customer' | 'dev';

export interface Line<Text extends string = string> {
    readonly side: LineSide;
    readonly when: string;
    readonly text: Text;
}

const lineFor =
    (side: LineSide) =>
    <const Text extends string>(when: string, text: Text): Line<Text> => ({ side, when, text });

export const customer = lineFor('customer');
export const dev = lineFor('dev');
