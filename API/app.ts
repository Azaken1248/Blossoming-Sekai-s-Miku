import express from 'express';
import cors from 'cors';

import userRoutes from './routes/users.ts';
import assignmentRoutes from './routes/assignments.ts';
import { getProfileCardSvg, getSharePage } from './controllers/cardController.ts';
import { buildCorsOptions } from './corsPolicy.ts';
import { readVariable } from '../Config/variables.ts';
import { live, ready } from './health.ts';
import { deprecated } from './middleware/deprecated.ts';
import { problemHandler } from './v1/http.ts';
import { v1 } from './v1/routes.ts';
import { requestLog } from './middleware/requestLog.ts';
import { rateLimiters } from './rateLimits.ts';
import { LANDING_PAGE } from './views/landing.ts';

const app = express();

app.set('trust proxy', 'loopback');
app.set('query parser', 'extended');
app.get('/health/live', live);
app.get('/health/ready', ready());
app.use(requestLog);
app.use(cors(buildCorsOptions()));
app.use(rateLimiters({ reads: readVariable('RATE_LIMIT_READS'), writes: readVariable('RATE_LIMIT_WRITES') }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

app.use('/api/v1', v1, problemHandler);
app.use('/api/users', deprecated, userRoutes);
app.use('/api/assignments', deprecated, assignmentRoutes);

app.get('/share/user/:discordId/card.svg', getProfileCardSvg);
app.get('/share/user/:discordId', getSharePage);
app.get('/', (_req, res) => {
    res.send(LANDING_PAGE);
});

export default app;
