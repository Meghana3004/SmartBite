import { createHmac, randomUUID } from 'node:crypto';
import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app';
import { pool } from '../src/lib/db';
import { processExpiredPayment } from '../src/modules/payments/payment.service';

const providerPayments = new Map<string, FakePayment>();
const paymentHistory = new Map<string, FakePayment[]>();
let employee: string;
let southVendor: string;
let shopId: number;
let itemId: number;
let checkoutRequestNumber = 0;
let providerOrderDelayMs = 0;
const keySecret = 'payment-test-secret';
const webhookSecret = 'webhook-test-secret';
const savedEnvironment = {
  keyId: process.env.RAZORPAY_KEY_ID,
  keySecret: process.env.RAZORPAY_KEY_SECRET,
  webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
  apiBase: process.env.RAZORPAY_API_BASE,
};

interface FakePayment {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  captured: boolean;
}

function sendJson(res: ServerResponse, body: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as { amount: number; currency: string };
}

const provider = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  if (req.headers.authorization !== `Basic ${Buffer.from(`rzp_test_smartbite:${keySecret}`).toString('base64')}`) {
    sendJson(res, { error: 'unauthorized' }, 401);
    return;
  }
  if (req.method === 'POST' && url.pathname === '/v1/orders') {
    const body = await readJson(req);
    if (providerOrderDelayMs) {
      await new Promise((resolve) => setTimeout(resolve, providerOrderDelayMs));
    }
    const id = `rzp_order_${randomUUID()}`;
    paymentHistory.set(id, []);
    sendJson(res, { id, amount: body.amount, currency: body.currency, status: 'created' });
    return;
  }
  const singlePayment = url.pathname.match(/^\/v1\/payments\/([^/]+)$/);
  if (req.method === 'GET' && singlePayment) {
    const payment = providerPayments.get(singlePayment[1]);
    sendJson(res, payment ?? { error: 'not found' }, payment ? 200 : 404);
    return;
  }
  const orderPayments = url.pathname.match(/^\/v1\/orders\/([^/]+)\/payments$/);
  if (req.method === 'GET' && orderPayments) {
    sendJson(res, { items: paymentHistory.get(orderPayments[1]) ?? [] });
    return;
  }
  sendJson(res, { error: 'not found' }, 404);
});

before(async () => {
  app.set('trust proxy', 1);
  process.env.RAZORPAY_KEY_ID = 'rzp_test_smartbite';
  process.env.RAZORPAY_KEY_SECRET = keySecret;
  process.env.RAZORPAY_WEBHOOK_SECRET = webhookSecret;
  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
  process.env.RAZORPAY_API_BASE = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`;
  const [employeeLogin, vendorLogin] = await Promise.all([
    request(app).post('/api/auth/login').send({ email: 'employee@demo.test', password: 'demo1234' }),
    request(app).post('/api/auth/login').send({ email: 'south@demo.test', password: 'demo1234' }),
  ]);
  employee = `Bearer ${employeeLogin.body.token}`;
  southVendor = `Bearer ${vendorLogin.body.token}`;
  const { rows: [item] } = await pool.query(
    `SELECT id,shop_id AS "shopId" FROM menu_items WHERE name='Idli Sambar'`,
  );
  shopId = item.shopId;
  itemId = item.id;
});

after(async () => {
  await new Promise<void>((resolve, reject) => provider.close((error) => error ? reject(error) : resolve()));
  await pool.end();
  for (const [key, value] of Object.entries(savedEnvironment)) {
    const envKey = {
      keyId: 'RAZORPAY_KEY_ID',
      keySecret: 'RAZORPAY_KEY_SECRET',
      webhookSecret: 'RAZORPAY_WEBHOOK_SECRET',
      apiBase: 'RAZORPAY_API_BASE',
    }[key];
    if (value === undefined) delete process.env[envKey];
    else process.env[envKey] = value;
  }
});

async function setStock(stock: number) {
  await pool.query('UPDATE menu_items SET stock=$1,is_available=true WHERE id=$2', [stock, itemId]);
}

async function startCheckout(key = randomUUID(), paymentMethod: 'ONLINE' | 'AT_PICKUP' = 'ONLINE') {
  checkoutRequestNumber += 1;
  return request(app).post('/api/payments/checkout')
    .set('Authorization', employee)
    .set('X-Forwarded-For', `198.51.100.${checkoutRequestNumber}`)
    .set('Idempotency-Key', key)
    .send({ shopId, paymentMethod, items: [{ menuItemId: itemId, quantity: 1 }] });
}

function signedPayment(orderId: string, amount: number): FakePayment {
  const payment: FakePayment = {
    id: `rzp_payment_${randomUUID()}`,
    order_id: orderId,
    amount,
    currency: 'INR',
    status: 'captured',
    captured: true,
  };
  providerPayments.set(payment.id, payment);
  paymentHistory.set(orderId, [...(paymentHistory.get(orderId) ?? []), payment]);
  return payment;
}

function callbackSignature(orderId: string, paymentId: string) {
  return createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
}

test('live Razorpay keys are rejected before reserving inventory', async () => {
  await setStock(2);
  const keyId = process.env.RAZORPAY_KEY_ID;
  process.env.RAZORPAY_KEY_ID = 'rzp_live_disabled';
  let result: Awaited<ReturnType<typeof startCheckout>>;
  try {
    result = await startCheckout();
  } finally {
    if (keyId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = keyId;
  }
  assert.equal(result.status, 503);
  assert.equal((await pool.query('SELECT stock FROM menu_items WHERE id=$1', [itemId])).rows[0].stock, 2);
});

test('checkout config reports disabled when test credentials are missing', async () => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_ID;
  try {
    const config = await request(app).get('/api/payments/config').set('Authorization', employee);
    assert.equal(config.status, 200);
    assert.deepEqual(config.body, { enabled: false });
  } finally {
    if (keyId !== undefined) process.env.RAZORPAY_KEY_ID = keyId;
  }
});

test('pay-at-pickup places order without Razorpay and records collection payment', async () => {
  await setStock(2);
  const keyId = process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_ID;
  let placed;
  try {
    placed = await startCheckout(randomUUID(), 'AT_PICKUP');
  } finally {
    if (keyId !== undefined) process.env.RAZORPAY_KEY_ID = keyId;
  }
  assert.equal(placed.status, 201);
  assert.equal(placed.body.status, 'PLACED');
  const orderId = placed.body.order.id;
  const { rows: [beforePickup] } = await pool.query(
    `SELECT payment_method AS "paymentMethod",payment_status AS "paymentStatus",status,pickup_code AS "pickupCode"
     FROM orders WHERE id=$1`,
    [orderId],
  );
  assert.equal(beforePickup.paymentMethod, 'AT_PICKUP');
  assert.equal(beforePickup.paymentStatus, 'UNPAID');
  assert.equal(beforePickup.status, 'PLACED');
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM payment_attempts WHERE order_id=$1', [orderId])).rows[0].count, 0);
  assert.equal((await pool.query('SELECT stock FROM menu_items WHERE id=$1', [itemId])).rows[0].stock, 1);

  assert.equal((await request(app).patch(`/api/vendor/orders/${orderId}/status`)
    .set('Authorization', southVendor).send({ status: 'PREPARING' })).status, 204);
  assert.equal((await request(app).patch(`/api/vendor/orders/${orderId}/status`)
    .set('Authorization', southVendor).send({ status: 'READY' })).status, 204);
  assert.equal((await request(app).post(`/api/vendor/orders/${orderId}/pickup`)
    .set('Authorization', southVendor).send({ code: beforePickup.pickupCode })).status, 204);
  const { rows: [afterPickup] } = await pool.query(
    `SELECT status,payment_status AS "paymentStatus" FROM orders WHERE id=$1`,
    [orderId],
  );
  assert.deepEqual(afterPickup, { status: 'PICKED_UP', paymentStatus: 'PAID' });
});

test('unpaid pay-at-pickup order can be cancelled once and stock is restored', async () => {
  await setStock(2);
  const placed = await startCheckout(randomUUID(), 'AT_PICKUP');
  assert.equal(placed.status, 201);
  assert.equal(placed.body.status, 'PLACED');
  const orderId = placed.body.order.id;
  const cancel = () => request(app).post(`/api/orders/${orderId}/cancel`).set('Authorization', employee);
  assert.equal((await cancel()).status, 204);
  assert.equal((await cancel()).status, 409);
  assert.equal((await pool.query('SELECT stock FROM menu_items WHERE id=$1', [itemId])).rows[0].stock, 2);
});

test('checkout reserves stock, verifies captured payment, and retries idempotently', async () => {
  await setStock(2);
  const key = randomUUID();
  const checkout = await startCheckout(key);
  assert.equal(checkout.status, 201);
  assert.equal(checkout.body.status, 'PENDING');
  assert.equal(await (async () =>
    (await pool.query('SELECT stock FROM menu_items WHERE id=$1', [itemId])).rows[0].stock)(), 1);
  const { rows: [attempt] } = await pool.query(
    `SELECT p.order_id AS "orderId",p.amount_paise AS "amountPaise"
     FROM payment_attempts p WHERE p.provider_order_id=$1`,
    [checkout.body.razorpayOrderId],
  );
  const payment = signedPayment(checkout.body.razorpayOrderId, attempt.amountPaise);
  const body = {
    orderId: attempt.orderId,
    razorpay_order_id: checkout.body.razorpayOrderId,
    razorpay_payment_id: payment.id,
  };
  const invalid = await request(app).post('/api/payments/verify').set('Authorization', employee).send({
    ...body, razorpay_signature: '0'.repeat(64),
  });
  assert.equal(invalid.status, 400);
  assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [attempt.orderId])).rows[0].status, 'AWAITING_PAYMENT');

  const verified = await request(app).post('/api/payments/verify').set('Authorization', employee).send({
    ...body, razorpay_signature: callbackSignature(body.razorpay_order_id, body.razorpay_payment_id),
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.status, 'PAID');
  assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [attempt.orderId])).rows[0].status, 'PLACED');
  assert.equal((await pool.query('SELECT status FROM payment_attempts WHERE order_id=$1', [attempt.orderId])).rows[0].status, 'PAID');

  const retry = await startCheckout(key);
  assert.equal(retry.status, 201);
  assert.equal(retry.body.status, 'PAID');
  assert.equal(retry.body.order.id, attempt.orderId);
  assert.equal((await pool.query('SELECT stock FROM menu_items WHERE id=$1', [itemId])).rows[0].stock, 1);
});

test('last-item checkout race has one winner and unpaid expiry restores stock', async () => {
  await setStock(1);
  const [first, second] = await Promise.all([startCheckout(), startCheckout()]);
  assert.deepEqual([first.status, second.status].sort(), [201, 409]);
  assert.equal((await pool.query('SELECT stock FROM menu_items WHERE id=$1', [itemId])).rows[0].stock, 0);
  const checkout = first.status === 201 ? first : second;
  const { rows: [attempt] } = await pool.query(
    `UPDATE payment_attempts SET expires_at=now()-interval '1 second'
     WHERE provider_order_id=$1 RETURNING order_id`,
    [checkout.body.razorpayOrderId],
  );
  await processExpiredPayment(attempt.order_id);
  assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [attempt.order_id])).rows[0].status, 'CANCELLED');
  assert.equal((await pool.query('SELECT status FROM payment_attempts WHERE order_id=$1', [attempt.order_id])).rows[0].status, 'EXPIRED');
  assert.equal((await pool.query('SELECT stock FROM menu_items WHERE id=$1', [itemId])).rows[0].stock, 1);
});

test('parallel idempotency retry reserves stock only once', async () => {
  await setStock(2);
  providerOrderDelayMs = 75;
  const key = randomUUID();
  const [first, retry] = await Promise.all([startCheckout(key), startCheckout(key)]);
  providerOrderDelayMs = 0;
  assert.deepEqual([first.status, retry.status].sort(), [201, 409]);
  const { rows } = await pool.query(
    `SELECT id FROM orders WHERE user_id=(SELECT id FROM users WHERE email='employee@demo.test')
     AND idempotency_key=$1`,
    [key],
  );
  assert.equal(rows.length, 1);
  assert.equal((await pool.query('SELECT stock FROM menu_items WHERE id=$1', [itemId])).rows[0].stock, 1);
});

test('checkout rejects a vendor-paused menu item', async () => {
  await setStock(1);
  await pool.query('UPDATE menu_items SET is_available=false WHERE id=$1', [itemId]);
  const result = await startCheckout();
  assert.equal(result.status, 409);
  assert.equal((await pool.query('SELECT stock FROM menu_items WHERE id=$1', [itemId])).rows[0].stock, 1);
  await pool.query('UPDATE menu_items SET is_available=true WHERE id=$1', [itemId]);
});

test('webhook deduplicates events and flags captured payments after released stock for refund review', async () => {
  await setStock(1);
  const checkout = await startCheckout();
  assert.equal(checkout.status, 201);
  const { rows: [attempt] } = await pool.query(
    `UPDATE payment_attempts SET expires_at=now()-interval '1 second'
     WHERE provider_order_id=$1 RETURNING order_id,amount_paise`,
    [checkout.body.razorpayOrderId],
  );
  await processExpiredPayment(attempt.order_id);
  const payment = signedPayment(checkout.body.razorpayOrderId, attempt.amount_paise);
  const rawBody = Buffer.from(JSON.stringify({
    event: 'payment.captured',
    payload: { payment: { entity: payment } },
  }));
  const signature = createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  const eventId = `evt_${randomUUID()}`;
  const sendEvent = () => request(app).post('/api/payments/webhook')
    .set('Content-Type', 'application/json')
    .set('x-razorpay-signature', signature)
    .set('x-razorpay-event-id', eventId)
    .send(rawBody.toString('utf8'));
  const first = await sendEvent();
  const duplicate = await sendEvent();
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(duplicate.body.duplicate, true);
  assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [attempt.order_id])).rows[0].status, 'CANCELLED');
  assert.equal((await pool.query('SELECT status FROM payment_attempts WHERE order_id=$1', [attempt.order_id])).rows[0].status, 'REFUND_REQUIRED');
  assert.equal((await pool.query('SELECT stock FROM menu_items WHERE id=$1', [itemId])).rows[0].stock, 1);
});
