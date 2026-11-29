import express from 'express';
import {
    createAssignment,
    completeAssignment,
    extendAssignment,
    getPendingTask,
    getOverdueTasks,
} from '../controllers/assignmentController.ts';

import { readJson } from '../body.ts';
import { requireApiKey } from '../middleware/requireApiKey.ts';

const keyedWrite = [requireApiKey, readJson];

const router = express.Router();

router.post('/', keyedWrite, createAssignment);
router.post('/:taskId/complete', keyedWrite, completeAssignment);
router.post('/:taskId/extend', keyedWrite, extendAssignment);
router.get('/pending/:discordUserId', getPendingTask);
router.get('/overdue', getOverdueTasks);

export default router;
