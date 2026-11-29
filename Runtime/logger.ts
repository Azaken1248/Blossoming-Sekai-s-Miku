import { pino, stdTimeFunctions, type Logger } from 'pino';
import { readVariable } from '../Config/variables.ts';
import { currentContext } from './context.ts';

export type { Logger };

export interface LogSink {
    write(line: string): void;
}

export const logSink: LogSink = {
    write(line) {
        process.stdout.write(line);
    },
};

export const REDACTED = '[redacted]';

export const REDACT_PATHS = [
    'token',
    '*.token',
    'apiKey',
    '*.apiKey',
    'authorization',
    '*.authorization',
    'mongoUri',
    '*.mongoUri',
    'body',
    '*.body',
    'requestBody',
    '*.requestBody',
    'headers',
    '*.headers',
];

const MAX_CAUSE_DEPTH = 3;

interface SerializedError {
    readonly type: string;
    readonly message: string;
    readonly code?: string | number;
    readonly status?: number;
    readonly stack?: string;
    readonly cause?: SerializedError;
}

const fieldOf = (value: Error, key: string): unknown => (value as unknown as Record<string, unknown>)[key];

export const serializeError = (value: unknown, depth = 0): SerializedError => {
    if (!(value instanceof Error)) return { type: typeof value, message: String(value) };
    const code = fieldOf(value, 'code');
    const status = fieldOf(value, 'status');
    const cause =
        depth < MAX_CAUSE_DEPTH && value.cause !== undefined ? serializeError(value.cause, depth + 1) : undefined;
    return {
        type: value.name,
        message: value.message,
        ...(typeof code === 'string' || typeof code === 'number' ? { code } : {}),
        ...(typeof status === 'number' ? { status } : {}),
        ...(value.stack === undefined ? {} : { stack: value.stack }),
        ...(cause === undefined ? {} : { cause }),
    };
};

export const levelOf = (env?: NodeJS.ProcessEnv): string => {
    try {
        return readVariable('LOG_LEVEL', env);
    } catch {
        return 'info';
    }
};

export const createLogger = (level: string = levelOf(), sink: LogSink = logSink): Logger =>
    pino(
        {
            level,
            base: { service: 'miku' },
            mixin: () => ({ ...currentContext() }),
            timestamp: stdTimeFunctions.isoTime,
            formatters: { level: (label) => ({ level: label }) },
            serializers: { err: serializeError, error: serializeError },
            redact: { paths: REDACT_PATHS, censor: REDACTED },
        },
        {
            write: (line: string) => {
                sink.write(line);
            },
        },
    );

export const logger: Logger = createLogger();

export const nameService = (service: 'bot' | 'api' | 'backup'): void => {
    logger.setBindings({ service });
};
