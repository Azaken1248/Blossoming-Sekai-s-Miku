import express from 'express';
import {
    createAssignment,
    completeAssignment,
    extendAssignment,
    getPendingTask,
    getOverdueTasks,
} from '../controllers/assignmentController.ts';

import { readJson } from '../body.ts';
import { reads, requireWrite } from '../access/index.ts';

const keyedWrite = [requireWrite, readJson];

const router = express.Router();

router.post('/', keyedWrite, createAssignment);
router.post('/:taskId/complete', keyedWrite, completeAssignment);
router.post('/:taskId/extend', keyedWrite, extendAssignment);
router.get('/pending/:discordUserId', reads.everything, getPendingTask);
router.get('/overdue', reads.everything, getOverdueTasks);

export default router;
