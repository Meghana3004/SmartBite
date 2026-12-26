import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireRole } from '../../middleware/auth';
import { recommend } from './assistant.service';

export const assistantRouter = Router();
assistantRouter.use(requireRole('EMPLOYEE'), rateLimit({ windowMs: 60_000, limit: 15 }));

assistantRouter.post('/', async (req, res) => {
  const { question } = z.object({ question: z.string().trim().min(3).max(200) }).parse(req.body);
  res.json(await recommend(question));
});
