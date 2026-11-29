import express from 'express';

export const BODY_LIMIT = '64kb';

export const readJson = express.json({ limit: BODY_LIMIT });
