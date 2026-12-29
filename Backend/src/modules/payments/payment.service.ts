import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { PoolClient } from 'pg';
import { z } from 'zod';
import { pool, transaction } from '../../lib/db';
import { HttpError } from '../../lib/errors';
import { OrderLine } from '../orders/orders.service';

const checkoutWindowMs = 10 * 60 * 1000;
const paymentSchema = z.object({
  id: z.string(),
  order_id: z.string(),
  amount: z.number().int(),
  currency: z.string(),
  status: z.string(),
  captured: z.boolean().optional(),
});
const paymentWebhookSchema = z.object({
  event: z.enum(['payment.captured', 'payment.failed']),
  payload: z.object({ payment: z.object({ entity: paymentSchema }) }),
});

type ProviderPayment = z.infer<typeof paymentSchema>;
type ProviderOrder = { id: string; amount: number; currency: string };
type Reservation = {
  orderId: number;
  amountPaise: number;
  expiresAt: Date;
  providerOrderId: string | null;
  paymentStatus: string;
  paymentMethod: 'ONLINE' | 'AT_PICKUP';
};

function paymentConfig() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new HttpError(503, 'Online payments are not configured. Add Razorpay test credentials to the backend environment.');
  }
  if (!keyId.startsWith('rzp_test_')) {
    throw new HttpError(503, 'Only Razorpay test keys are enabled for this project.');
  }
  let apiBase: URL;
  try {
    apiBase = new URL(process.env.RAZORPAY_API_BASE ?? 'https://api.razorpay.com/v1');
  } catch {
    throw new HttpError(503, 'Payment provider URL is invalid.');
  }
  if (apiBase.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(apiBase.hostname)) {
    throw new HttpError(503, 'Payment provider URL must use HTTPS.');
  }
  return {
    keyId,
    keySecret,
    apiBase: apiBase.toString().replace(/\/+$/, ''),
  };
}

export function isPaymentConfigured() {
  return Boolean(
    process.env.RAZORPAY_KEY_ID?.startsWith('rzp_test_') && process.env.RAZORPAY_KEY_SECRET,
  );
}

async function providerRequest(path: string, method: 'GET' | 'POST', body?: object): Promise<unknown> {
  const config = paymentConfig();
  let response: Response;
  try {
    response = await fetch(`${config.apiBase}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64')}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error('Razorpay request failed', error);
    throw new HttpError(503, 'Payment provider is temporarily unavailable. Please try again.');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new HttpError(503, 'Payment provider returned an invalid response.');
  }
  if (!response.ok) {
    console.error(`Razorpay request failed with HTTP ${response.status}`);
    throw new HttpError(503, 'Payment provider could not process the request. Please try again.');
  }
  return payload;
}

function safeProviderOrder(value: unknown): ProviderOrder {
  const parsed = z.object({
    id: z.string(),
    amount: z.number().int(),
    currency: z.string(),
  }).safeParse(value);
  if (!parsed.success) throw new HttpError(503, 'Payment provider returned an invalid order.');
  return parsed.data;
}

function safeProviderPayment(value: unknown): ProviderPayment {
  const parsed = paymentSchema.safeParse(value);
  if (!parsed.success) throw new HttpError(503, 'Payment provider returned an invalid payment.');
  return parsed.data;
}

function validSignature(expected: string, actual: string | undefined) {
  if (!actual || !/^[a-f\d]{64}$/i.test(actual)) return false;
  const expectedBytes = Buffer.from(expected, 'hex');
  const actualBytes = Buffer.from(actual, 'hex');
  return expectedBytes.length === actualBytes.length && timingSafeEqual(expectedBytes, actualBytes);
}

async function reserveStock(
  db: PoolClient,
  userId: number,
  shopId: number,
  lines: OrderLine[],
  idempotencyKey: string,
  paymentMethod: 'ONLINE' | 'AT_PICKUP',
): Promise<Reservation> {
  await db.query(
    `SELECT pg_advisory_xact_lock($1::int,hashtext($2::text))`,
    [userId, idempotencyKey],
  );
  const { rows: existingOrders } = await db.query(
    `SELECT id,status,total_paise AS "amountPaise",payment_method AS "paymentMethod",
            payment_status AS "paymentStatus"
     FROM orders WHERE user_id=$1 AND idempotency_key=$2 FOR UPDATE`,
    [userId, idempotencyKey],
  );
  const existing = existingOrders[0];
  if (existing) {
    if (existing.paymentMethod !== paymentMethod) {
      throw new HttpError(409, 'An order already exists with a different payment option.');
    }
    if (paymentMethod === 'AT_PICKUP') {
      if (existing.status === 'CANCELLED') {
        throw new HttpError(409, 'This order was cancelled. Refresh the cart and try again.');
      }
      return {
        orderId: existing.id,
        amountPaise: existing.amountPaise,
        expiresAt: new Date(),
        providerOrderId: null,
        paymentStatus: existing.paymentStatus,
        paymentMethod,
      };
    }
    const { rows: [attempt] } = await db.query(
      `SELECT provider_order_id AS "providerOrderId",amount_paise AS "amountPaise",
              expires_at AS "expiresAt",status
       FROM payment_attempts WHERE order_id=$1 FOR UPDATE`,
      [existing.id],
    );
    if (!attempt) throw new HttpError(409, 'This order predates online checkout. Please refresh your cart and try again.');
    if (attempt.status === 'PAID') {
      return {
        orderId: existing.id, amountPaise: attempt.amountPaise,
        expiresAt: attempt.expiresAt, providerOrderId: attempt.providerOrderId,
        paymentStatus: attempt.status, paymentMethod,
      };
    }
    if (existing.status !== 'AWAITING_PAYMENT' || new Date(attempt.expiresAt).getTime() <= Date.now()) {
      throw new HttpError(409, 'This checkout expired. Start checkout again to create a new order.');
    }
    if (attempt.status === 'CREATING' && !attempt.providerOrderId) {
      throw new HttpError(409, 'Checkout is being prepared. Please retry in a moment.');
    }
    if (attempt.status === 'REFUND_REQUIRED' || attempt.status === 'EXPIRED') {
      throw new HttpError(409, 'This checkout has expired. Start checkout again to create a new order.');
    }
    if (attempt.status === 'FAILED') {
      await db.query(`UPDATE payment_attempts SET status='PENDING',failure_reason=NULL WHERE order_id=$1`, [existing.id]);
      attempt.status = 'PENDING';
    }
    return {
      orderId: existing.id, amountPaise: attempt.amountPaise,
      expiresAt: attempt.expiresAt, providerOrderId: attempt.providerOrderId,
      paymentStatus: attempt.status, paymentMethod,
    };
  }

  const quantities = new Map<number, number>();
  for (const line of lines) {
    const quantity = (quantities.get(line.menuItemId) ?? 0) + line.quantity;
    if (quantity > 20) throw new HttpError(400, 'An item quantity cannot exceed 20.');
    quantities.set(line.menuItemId, quantity);
  }

  const priced: [number, number, number][] = [];
  for (const [menuItemId, quantity] of [...quantities].sort(([a], [b]) => a - b)) {
    const { rows } = await db.query(
      `UPDATE menu_items SET stock=stock-$1
       WHERE id=$2 AND shop_id=$3 AND stock >= $1 AND is_available
       RETURNING price_paise`,
      [quantity, menuItemId, shopId],
    );
    if (!rows[0]) throw new HttpError(409, 'An item is unavailable or out of stock');
    priced.push([menuItemId, quantity, rows[0].price_paise]);
  }
  const amountPaise = priced.reduce((sum, [, quantity, price]) => sum + quantity * price, 0);
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > 2_147_483_647) {
    throw new HttpError(400, 'Order total is outside the supported payment range.');
  }

  const pickupCode = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const { rows: [order] } = await db.query(
    `INSERT INTO orders
       (user_id,shop_id,status,payment_method,payment_status,total_paise,pickup_code,idempotency_key)
     VALUES ($1,$2,$3,$4,'UNPAID',$5,$6,$7) RETURNING id`,
    [userId, shopId, paymentMethod === 'ONLINE' ? 'AWAITING_PAYMENT' : 'PLACED',
      paymentMethod, amountPaise, pickupCode, idempotencyKey],
  );
  for (const [menuItemId, quantity, price] of priced) {
    await db.query(
      `INSERT INTO order_items (order_id,menu_item_id,quantity,price_paise) VALUES ($1,$2,$3,$4)`,
      [order.id, menuItemId, quantity, price],
    );
  }
  const expiresAt = new Date(Date.now() + checkoutWindowMs);
  if (paymentMethod === 'ONLINE') {
    await db.query(
      `INSERT INTO payment_attempts (order_id,amount_paise,expires_at,status)
       VALUES ($1,$2,$3,'CREATING')`,
      [order.id, amountPaise, expiresAt],
    );
  }
  return {
    orderId: order.id, amountPaise, expiresAt,
    providerOrderId: null,
    paymentStatus: paymentMethod === 'ONLINE' ? 'CREATING' : 'UNPAID',
    paymentMethod,
  };
}

async function restoreReservation(db: PoolClient, orderId: number) {
  const { rows } = await db.query(
    `SELECT menu_item_id AS "menuItemId",quantity
     FROM order_items WHERE order_id=$1 ORDER BY menu_item_id`,
    [orderId],
  );
  for (const item of rows) {
    await db.query(`UPDATE menu_items SET stock=stock+$1 WHERE id=$2`, [item.quantity, item.menuItemId]);
  }
}

async function cancelFailedCheckout(orderId: number, reason: string) {
  await transaction(async (db) => {
    const { rowCount } = await db.query(
      `UPDATE orders SET status='CANCELLED' WHERE id=$1 AND status='AWAITING_PAYMENT'`,
      [orderId],
    );
    if (!rowCount) return;
    await db.query(
      `UPDATE payment_attempts SET status='FAILED',failure_reason=$2 WHERE order_id=$1`,
      [orderId, reason],
    );
    await restoreReservation(db, orderId);
  });
}

async function getOrderForResponse(orderId: number, userId: number) {
  const { rows } = await pool.query(
    `SELECT o.id,o.shop_id AS "shopId",s.name AS "shopName"
     FROM orders o JOIN shops s ON s.id=o.shop_id WHERE o.id=$1 AND o.user_id=$2`,
    [orderId, userId],
  );
  return rows[0];
}

export async function beginCheckout(
  userId: number,
  shopId: number,
  lines: OrderLine[],
  idempotencyKey: string,
  paymentMethod: 'ONLINE' | 'AT_PICKUP',
) {
  const config = paymentMethod === 'ONLINE' ? paymentConfig() : null;
  const reservation = await transaction((db) =>
    reserveStock(db, userId, shopId, lines, idempotencyKey, paymentMethod),
  );
  if (paymentMethod === 'AT_PICKUP') {
    return {
      status: reservation.paymentStatus === 'PAID' ? 'PAID' as const : 'PLACED' as const,
      order: await getOrderForResponse(reservation.orderId, userId),
    };
  }
  if (reservation.paymentStatus === 'PAID') {
    return {
      status: 'PAID' as const,
      order: await getOrderForResponse(reservation.orderId, userId),
    };
  }

  let providerOrderId = reservation.providerOrderId;
  if (!providerOrderId) {
    let providerOrder: ProviderOrder;
    try {
      providerOrder = safeProviderOrder(await providerRequest('/orders', 'POST', {
        amount: reservation.amountPaise,
        currency: 'INR',
        receipt: `smartbite-${reservation.orderId}-${randomUUID().slice(0, 8)}`,
      }));
      if (providerOrder.amount !== reservation.amountPaise || providerOrder.currency !== 'INR') {
        throw new HttpError(503, 'Payment provider created an order with unexpected details.');
      }
    } catch (error) {
      await cancelFailedCheckout(reservation.orderId, 'Payment provider order creation failed');
      throw error;
    }
    const { rows } = await pool.query(
      `UPDATE payment_attempts SET provider_order_id=$2,status='PENDING'
       WHERE order_id=$1 AND status='CREATING'
       RETURNING provider_order_id`,
      [reservation.orderId, providerOrder.id],
    );
    if (!rows[0]) throw new HttpError(409, 'Checkout expired while it was being prepared. Please try again.');
    providerOrderId = rows[0].provider_order_id;
  }

  return {
    status: 'PENDING' as const,
    orderId: reservation.orderId,
    amountPaise: reservation.amountPaise,
    currency: 'INR' as const,
    keyId: config!.keyId,
    razorpayOrderId: providerOrderId,
    expiresAt: reservation.expiresAt,
  };
}

async function applyCapturedPayment(db: PoolClient, payment: ProviderPayment) {
  const { rows: [attempt] } = await db.query(
    `SELECT p.order_id AS "orderId",p.amount_paise AS "amountPaise",p.status AS "paymentStatus",
            p.provider_payment_id AS "providerPaymentId",o.status AS "orderStatus"
     FROM payment_attempts p JOIN orders o ON o.id=p.order_id
     WHERE p.provider_order_id=$1 FOR UPDATE OF p,o`,
    [payment.order_id],
  );
  if (!attempt) throw new HttpError(404, 'Payment checkout not found');
  if (payment.amount !== attempt.amountPaise || payment.currency !== 'INR') {
    throw new HttpError(409, 'Payment amount or currency does not match the order.');
  }
  if (attempt.paymentStatus === 'PAID' && attempt.providerPaymentId === payment.id) return 'PAID';

  if (attempt.orderStatus === 'AWAITING_PAYMENT') {
    await db.query(
      `UPDATE payment_attempts SET status='PAID',provider_payment_id=$2,paid_at=now(),failure_reason=NULL
       WHERE order_id=$1`,
      [attempt.orderId, payment.id],
    );
    await db.query(
      `UPDATE orders SET status='PLACED',payment_status='PAID' WHERE id=$1`,
      [attempt.orderId],
    );
    return 'PAID';
  }

  await db.query(
    `UPDATE payment_attempts
     SET status='REFUND_REQUIRED',provider_payment_id=$2,paid_at=now(),
         failure_reason='Captured payment arrived after the reservation was released'
     WHERE order_id=$1`,
    [attempt.orderId, payment.id],
  );
  return 'REFUND_REQUIRED';
}

async function recordCapturedPayment(payment: ProviderPayment) {
  return transaction((db) => applyCapturedPayment(db, payment));
}

export async function verifyCheckout(
  userId: number,
  orderId: number,
  providerOrderId: string,
  paymentId: string,
  signature: string,
) {
  const { keySecret } = paymentConfig();
  const expected = createHmac('sha256', keySecret).update(`${providerOrderId}|${paymentId}`).digest('hex');
  if (!validSignature(expected, signature)) throw new HttpError(400, 'Payment signature is invalid.');

  const { rows: [ownedAttempt] } = await pool.query(
    `SELECT p.provider_order_id AS "providerOrderId"
     FROM payment_attempts p JOIN orders o ON o.id=p.order_id
     WHERE p.order_id=$1 AND o.user_id=$2`,
    [orderId, userId],
  );
  if (!ownedAttempt || ownedAttempt.providerOrderId !== providerOrderId) {
    throw new HttpError(404, 'Payment checkout not found');
  }

  const payment = safeProviderPayment(await providerRequest(`/payments/${encodeURIComponent(paymentId)}`, 'GET'));
  if (payment.order_id !== providerOrderId) throw new HttpError(409, 'Payment does not belong to this order.');
  if (payment.status !== 'captured' && payment.captured !== true) {
    throw new HttpError(409, 'Payment is not captured yet. Please wait for confirmation or retry.');
  }
  const status = await recordCapturedPayment(payment);
  if (status === 'REFUND_REQUIRED') {
    throw new HttpError(409, 'Payment was received after the reservation expired. Contact support for a refund.');
  }
  return { status: 'PAID' as const, order: await getOrderForResponse(orderId, userId) };
}

async function applyFailedPayment(db: PoolClient, payment: ProviderPayment, reason: string) {
  const { rows: [attempt] } = await db.query(
    `SELECT p.order_id AS "orderId",p.status AS "paymentStatus",o.status AS "orderStatus"
     FROM payment_attempts p JOIN orders o ON o.id=p.order_id
     WHERE p.provider_order_id=$1 FOR UPDATE OF p,o`,
    [payment.order_id],
  );
  if (!attempt || attempt.orderStatus !== 'AWAITING_PAYMENT' || attempt.paymentStatus !== 'PENDING') return;
  await db.query(
    `UPDATE payment_attempts SET status='FAILED',failure_reason=$2 WHERE order_id=$1`,
    [attempt.orderId, reason.slice(0, 500)],
  );
}

export async function processWebhook(rawBody: Buffer, signature: string | undefined, eventId: string | undefined) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) throw new HttpError(503, 'Payment webhooks are not configured.');
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  if (!validSignature(expected, signature)) throw new HttpError(400, 'Webhook signature is invalid.');
  if (!eventId || eventId.length > 200) throw new HttpError(400, 'Webhook event ID is missing or invalid.');

  let body: unknown;
  try {
    body = JSON.parse(rawBody.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Webhook body is invalid JSON.');
  }
  const event = z.object({ event: z.string().min(1) }).safeParse(body);
  if (!event.success) throw new HttpError(400, 'Webhook event is invalid.');

  let parsedEvent: z.infer<typeof paymentWebhookSchema> | undefined;
  let payment: ProviderPayment | undefined;
  if (event.data.event === 'payment.captured' || event.data.event === 'payment.failed') {
    const parsed = paymentWebhookSchema.safeParse(body);
    if (!parsed.success) throw new HttpError(400, 'Webhook payment data is invalid.');
    if (parsed.data.event === 'payment.captured'
      && parsed.data.payload.payment.entity.status !== 'captured'
      && parsed.data.payload.payment.entity.captured !== true) {
      throw new HttpError(400, 'Webhook does not contain a captured payment.');
    }
    parsedEvent = parsed.data;
    payment = parsed.data.payload.payment.entity;
  }

  return transaction(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO payment_webhook_events (event_id,event_type) VALUES ($1,$2)
       ON CONFLICT (event_id) DO NOTHING RETURNING event_id`,
      [eventId, event.data.event],
    );
    if (!rows[0]) return { duplicate: true };
    if (parsedEvent && payment) {
      if (event.data.event === 'payment.captured') await applyCapturedPayment(db, payment);
      else await applyFailedPayment(db, payment, 'Payment failed at provider');
    }
    return { duplicate: false };
  });
}

async function expireReservation(orderId: number) {
  await transaction(async (db) => {
    const { rows: [attempt] } = await db.query(
      `SELECT p.status AS "paymentStatus",o.status AS "orderStatus"
       FROM payment_attempts p JOIN orders o ON o.id=p.order_id
       WHERE p.order_id=$1 FOR UPDATE OF p,o`,
      [orderId],
    );
    if (!attempt || attempt.orderStatus !== 'AWAITING_PAYMENT') return;
    const { rowCount } = await db.query(
      `UPDATE orders SET status='CANCELLED' WHERE id=$1 AND status='AWAITING_PAYMENT'`,
      [orderId],
    );
    if (!rowCount) return;
    await db.query(
      `UPDATE payment_attempts SET status='EXPIRED',failure_reason='Checkout expired before payment capture'
       WHERE order_id=$1`,
      [orderId],
    );
    await restoreReservation(db, orderId);
  });
}

let sweepRunning = false;
export async function processExpiredPayment(orderId: number) {
  const { rows: [attempt] } = await pool.query(
    `SELECT p.provider_order_id AS "providerOrderId"
     FROM payment_attempts p JOIN orders o ON o.id=p.order_id
     WHERE p.order_id=$1 AND o.status='AWAITING_PAYMENT' AND p.expires_at <= now()
       AND p.status IN ('CREATING','PENDING','FAILED')`,
    [orderId],
  );
  if (!attempt) return;
  if (attempt.providerOrderId) {
    const response = await providerRequest(
      `/orders/${encodeURIComponent(attempt.providerOrderId)}/payments`,
      'GET',
    );
    const parsed = z.object({ items: z.array(paymentSchema) }).safeParse(response);
    if (!parsed.success) throw new HttpError(503, 'Payment provider returned invalid payment history.');
    const captured = parsed.data.items.find((payment) =>
      payment.status === 'captured' || payment.captured === true,
    );
    if (captured) {
      await recordCapturedPayment(captured);
      return;
    }
  }
  await expireReservation(orderId);
}

export async function processExpiredPayments() {
  if (!isPaymentConfigured() || sweepRunning) return;
  sweepRunning = true;
  try {
    const { rows } = await pool.query(
      `SELECT p.order_id AS "orderId"
       FROM payment_attempts p JOIN orders o ON o.id=p.order_id
       WHERE o.status='AWAITING_PAYMENT' AND p.expires_at <= now()
         AND p.status IN ('CREATING','PENDING','FAILED')
       ORDER BY p.expires_at LIMIT 25`,
    );
    for (const attempt of rows) {
      await processExpiredPayment(attempt.orderId);
    }
  } finally {
    sweepRunning = false;
  }
}

export function startPaymentExpiryWorker() {
  if (!isPaymentConfigured()) return;
  const run = () => {
    void processExpiredPayments().catch((error) => console.error('Payment expiration sweep failed', error));
  };
  run();
  const timer = setInterval(run, 15_000);
  timer.unref();
}
