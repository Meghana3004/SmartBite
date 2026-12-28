import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { app } from '../src/app';
import { pool } from '../src/lib/db';

// Uses the seeded demo data. Run `npm run db:seed` first, on a development database only.
const login = async (email: string) =>
  `Bearer ${(await request(app).post('/api/auth/login').send({ email, password: 'demo1234' })).body.token}`;

let employee: string, south: string, grill: string, shopId: number, itemId: number;

before(async () => {
  [employee, south, grill] = await Promise.all(['employee', 'south', 'grill'].map((u) => login(`${u}@demo.test`)));
  const { rows: [item] } = await pool.query("SELECT id, shop_id FROM menu_items WHERE name = 'Idli Sambar'");
  shopId = item.shop_id;
  itemId = item.id;
});
after(() => pool.end());

const order = (key: string = randomUUID(), quantity = 1) =>
  request(app).post('/api/orders').set('Authorization', employee).set('Idempotency-Key', key)
    .send({ shopId, items: [{ menuItemId: itemId, quantity }] });
const setStock = (stock: number) => pool.query('UPDATE menu_items SET stock = $1 WHERE id = $2', [stock, itemId]);
const getStock = async () => (await pool.query('SELECT stock FROM menu_items WHERE id = $1', [itemId])).rows[0].stock;

test('two orders for the last item: only one succeeds', async () => {
  await setStock(1);
  const results = await Promise.all([order(), order()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(await getStock(), 0);
});

test('a parallel retry with the same key creates one order', async () => {
  await setStock(1);
  const key = randomUUID();
  const [a, b] = await Promise.all([order(key), order(key)]);
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.equal(a.body.id, b.body.id);
});

test('cancelling restores stock once', async () => {
  await setStock(5);
  const { body } = await order(randomUUID(), 2);
  const cancel = () => request(app).post(`/api/orders/${body.id}/cancel`).set('Authorization', employee);
  assert.equal((await cancel()).status, 204);
  assert.equal((await cancel()).status, 409);
  assert.equal(await getStock(), 5);
});

test('vendor isolation and single-use pickup code', async () => {
  await setStock(5);
  const { body } = await order();
  const status = (who: string, s: string) =>
    request(app).patch(`/api/vendor/orders/${body.id}/status`).set('Authorization', who).send({ status: s });
  const pickup = (code: string) =>
    request(app).post(`/api/vendor/orders/${body.id}/pickup`).set('Authorization', south).send({ code });

  assert.equal((await status(grill, 'PREPARING')).status, 409);
  assert.equal((await status(employee, 'PREPARING')).status, 403);
  const list = await request(app).get('/api/vendor/orders').set('Authorization', south);
  assert.ok(list.body.every((o: object) => !('pickupCode' in o)));

  assert.equal((await status(south, 'PREPARING')).status, 204);
  assert.equal((await status(south, 'READY')).status, 204);
  const wrong = body.pickupCode === '000000' ? '111111' : '000000';
  assert.equal((await pickup(wrong)).status, 409);
  assert.equal((await pickup(body.pickupCode)).status, 204);
  assert.equal((await pickup(body.pickupCode)).status, 409);
  const { rows: [pickedUp] } = await pool.query('SELECT picked_up_at FROM orders WHERE id=$1', [body.id]);
  assert.ok(pickedUp.picked_up_at);
});
