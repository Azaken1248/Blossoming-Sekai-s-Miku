import * as Sentry from '@sentry/node';
import type { ErrorEvent } from '@sentry/node';
import { readVariable } from '../Config/variables.ts';
import { logger } from './logger.ts';
import { VERSION } from './version.ts';

export type Service = 'bot' | 'api' | 'backup';

export interface ReportContext {
    readonly event: string;
    readonly [key: string]: string | number | boolean | undefined;
}

let enabled = false;

export const scrubEvent = (event: ErrorEvent): ErrorEvent => {
    const { request, user, breadcrumbs: _breadcrumbs, ...rest } = event;
    const url = request?.url?.split('?')[0];
    return {
        ...rest,
        ...(user?.id === undefined ? {} : { user: { id: user.id } }),
        ...(request === undefined
            ? {}
            : {
                  request: {
                      ...(request.method === undefined ? {} : { method: request.method }),
                      ...(url === undefined ? {} : { url }),
                  },
              }),
    };
};

export const startReporting = (service: Service, env?: NodeJS.ProcessEnv): boolean => {
    const dsn = readVariable('SENTRY_DSN', env);
    if (dsn === undefined) {
        enabled = false;
        return false;
    }
    Sentry.init({
        dsn,
        environment: readVariable('NODE_ENV', env),
        release: VERSION,
        serverName: service,
        initialScope: { tags: { service } },
        dataCollection: {
            userInfo: false,
            cookies: false,
            httpHeaders: false,
            httpBodies: [],
            urlQueryParams: false,
        },
        defaultIntegrations: false,
        integrations: [Sentry.linkedErrorsIntegration()],
        tracesSampleRate: 0,
        maxBreadcrumbs: 0,
        beforeSend: scrubEvent,
    });
    enabled = true;
    logger.info({ event: 'reporting.started' });
    return true;
};

export const reportError = (error: unknown, { event, ...tags }: ReportContext): void => {
    if (!enabled) return;
    Sentry.withScope((scope) => {
        scope.setTag('event', event);
        for (const [key, value] of Object.entries(tags)) if (value !== undefined) scope.setTag(key, String(value));
        Sentry.captureException(error);
    });
};

export const flushReports = async (timeoutMs: number): Promise<void> => {
    if (enabled) await Sentry.flush(timeoutMs);
};
