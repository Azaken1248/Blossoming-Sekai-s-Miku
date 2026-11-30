import express from 'express';
import { getCardImage, getRedirectPage } from '../controllers/cardController.ts';
import { addStrike, createUser, removeStrike } from '../controllers/memberWrites.ts';
import { getUser, getUserSummary, listUsers } from '../controllers/userController.ts';
import { readJson } from '../body.ts';
import { reads, requireWrite } from '../access/index.ts';

const keyedWrite = [requireWrite, readJson];

const router = express.Router();

router.get('/', reads.everything, listUsers);
router.post('/', keyedWrite, createUser);

router.get('/share/:discordId', getRedirectPage);
router.get('/:discordId/card.png', getCardImage);

router.get('/:discordId/summary', reads.everything, getUserSummary);
router.get('/:discordId', reads.everything, getUser);
router.post('/:discordId/strikes/add', keyedWrite, addStrike);
router.post('/:discordId/strikes/remove', keyedWrite, removeStrike);

export default router;
