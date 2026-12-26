import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { vendorRouter } from '../orders/orders.routes';
import { ask, forecast } from './copilot.service';

// Added to the vendor router, so the VENDOR role check already applies.
vendorRouter.get('/forecast', async (req, res) => void res.json(await forecast(req.user!.id)));

vendorRouter.post('/copilot', rateLimit({ windowMs: 60_000, limit: 15 }), async (req, res) => {
  const { question } = z.object({ question: z.string().trim().min(3).max(300) }).parse(req.body);
  res.json(await ask(req.user!.id, question));
});
