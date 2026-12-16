import assert from 'node:assert/strict';

export interface Check {
    readonly name: string;
    readonly run: () => Promise<void>;
}

const firstLine = (error: unknown): string => (error as Error).message.split('\n')[0] as string;

export const expect = (actual: unknown, expected: unknown, what: string): void => {
    assert.deepEqual(actual, expected, `${what} is ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
};

export const runChecks = async (checks: readonly Check[], print: (line: string) => void): Promise<boolean> => {
    let passed = true;
    for (const { name, run } of checks) {
        try {
            await run();
            print(`ok    ${name}`);
        } catch (error) {
            passed = false;
            print(`FAIL  ${name}: ${firstLine(error)}`);
        }
    }
    return passed;
};
