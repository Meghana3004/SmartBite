import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { HttpError } from '../../lib/errors';
import { requireRole } from '../../middleware/auth';
import { beginCheckout, isPaymentConfigured, processWebhook, verifyCheckout } from './payment.service';

const id = z.number().int().positive();
const checkoutBody = z.object({
  shopId: id,
  paymentMethod: z.enum(['ONLINE', 'AT_PICKUP']).default('ONLINE'),
  items: z.array(z.object({
    menuItemId: id,
    quantity: z.number().int().min(1).max(20),
  })).min(1).max(20),
});

export const paymentsRouter = Router();
paymentsRouter.use(requireRole('EMPLOYEE'));
paymentsRouter.get('/config', (_req, res) => {
  res.json({ enabled: isPaymentConfigured() });
});
paymentsRouter.post(
  '/checkout',
  rateLimit({ windowMs: 60_000, limit: 10 }),
  async (req, res) => {
    const key = z.string().uuid().parse(req.headers['idempotency-key']);
    const { shopId, items, paymentMethod } = checkoutBody.parse(req.body);
    res.status(201).json(await beginCheckout(req.user!.id, shopId, items, key, paymentMethod));
  },
);

paymentsRouter.post(
  '/verify',
  rateLimit({ windowMs: 60_000, limit: 30 }),
  async (req, res) => {
    const body = z.object({
      orderId: id,
      razorpay_order_id: z.string().min(1).max(100),
      razorpay_payment_id: z.string().min(1).max(100),
      razorpay_signature: z.string().regex(/^[a-f\d]{64}$/i),
    }).parse(req.body);
    res.json(await verifyCheckout(
      req.user!.id,
      body.orderId,
      body.razorpay_order_id,
      body.razorpay_payment_id,
      body.razorpay_signature,
    ));
  },
);

export async function paymentWebhookHandler(req: Request, res: Response) {
  if (!Buffer.isBuffer(req.body)) throw new HttpError(400, 'Webhook body must be raw JSON.');
  const result = await processWebhook(
    req.body,
    req.header('x-razorpay-signature'),
    req.header('x-razorpay-event-id'),
  );
  res.json(result);
}
