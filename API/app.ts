import express from 'express';
import cors from 'cors';

import userRoutes from './routes/users.ts';
import assignmentRoutes from './routes/assignments.ts';
import { identify, login, sessionWrite } from './access/index.ts';
import { visibilityService } from '../Services/index.ts';
import { membershipOf } from './access/membership.ts';
import { sessions } from './access/session.ts';
import { discordOAuth } from './auth/discordOAuth.ts';
import { createAuthRoutes } from './auth/routes.ts';
import { getSharePage } from './controllers/cardController.ts';
import { LANDING_CACHE, noStoreByDefault } from './cachePolicy.ts';
import { buildCorsOptions } from './corsPolicy.ts';
import { createDrain } from './drain.ts';
import { readVariable } from '../Config/variables.ts';
import { live, ready } from './health.ts';
import { deprecated } from './middleware/deprecated.ts';
import { problemHandler } from './v1/http.ts';
import { v1 } from './v1/routes.ts';
import { requestLog } from './middleware/requestLog.ts';
import { rateLimiters } from './rateLimits.ts';
import { rateStoreFor } from './rateStore.ts';
import { logger } from '../Runtime/logger.ts';
import { securityHeaders, sendPage } from './security.ts';
import { landingPage } from './views/landing.ts';

export const rateStore = rateStoreFor(readVariable('REDIS_URL'), logger);
export const drain = createDrain();

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 'loopback');
app.set('query parser', 'extended');
app.use(drain.middleware);
app.use(securityHeaders);
app.use(noStoreByDefault);
app.get('/health/live', live);
app.get('/health/ready', ready(undefined, rateStore.state));
app.use(requestLog);
app.use(cors(buildCorsOptions()));
app.use(
    rateLimiters({ reads: readVariable('RATE_LIMIT_READS'), writes: readVariable('RATE_LIMIT_WRITES') }, rateStore),
);
app.use(sessions(login));
app.use(identify);

app.use(
    '/auth',
    createAuthRoutes({
        settings: login,
        oauth: discordOAuth,
        membership: membershipOf,
        visibility: (discordId) => visibilityService.of(discordId),
        sessionWrite,
        now: () => Date.now(),
    }),
);

app.use('/api/v1', v1, problemHandler);
app.use('/api/users', deprecated, userRoutes);
app.use('/api/assignments', deprecated, assignmentRoutes);

app.get('/share/user/:discordId', getSharePage);
app.get('/', (_req, res) => {
    res.setHeader('Cache-Control', LANDING_CACHE);
    sendPage(res, landingPage());
});

export default app;
