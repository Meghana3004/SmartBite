import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireRole } from '../../middleware/auth';
import * as orders from './orders.service';

const id = z.coerce.number().int().positive();

export const ordersRouter = Router();
ordersRouter.use(requireRole('EMPLOYEE'));

const newOrder = z.object({
  shopId: z.number().int().positive(),
  items: z.array(z.object({ menuItemId: z.number().int().positive(), quantity: z.number().int().min(1).max(20) })).min(1).max(20),
});

ordersRouter.post('/', async (req, res) => {
  const key = z.string().uuid().parse(req.headers['idempotency-key']);
  const { shopId, items } = newOrder.parse(req.body);
  res.status(201).json(await orders.placeOrder(req.user!.id, shopId, items, key));
});
ordersRouter.get('/', async (req, res) => void res.json(await orders.listMine(req.user!.id)));
ordersRouter.post('/:id/cancel', async (req, res) => {
  await orders.cancelOrder(req.user!.id, id.parse(req.params.id));
  res.sendStatus(204);
});

export const vendorRouter = Router();
vendorRouter.use(requireRole('VENDOR'));

vendorRouter.get('/orders', async (req, res) => void res.json(await orders.listForVendor(req.user!.id)));
vendorRouter.patch('/orders/:id/status', async (req, res) => {
  const { status } = z.object({ status: z.enum(['PREPARING', 'READY']) }).parse(req.body);
  await orders.advanceOrder(req.user!.id, id.parse(req.params.id), status);
  res.sendStatus(204);
});
// Limits guessing of pickup codes.
const pickupLimit = rateLimit({ windowMs: 60_000, limit: 20 });
vendorRouter.post('/orders/:id/pickup', pickupLimit, async (req, res) => {
  const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  await orders.pickUp(req.user!.id, id.parse(req.params.id), code);
  res.sendStatus(204);
});
