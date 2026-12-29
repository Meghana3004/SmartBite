import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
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
  createPaidOrder(key, quantity);
const setStock = (stock: number) => pool.query('UPDATE menu_items SET stock = $1 WHERE id = $2', [stock, itemId]);
const getStock = async () => (await pool.query('SELECT stock FROM menu_items WHERE id = $1', [itemId])).rows[0].stock;

async function createPaidOrder(key: string, quantity: number) {
  const { rows: [menuItem] } = await pool.query(
    `UPDATE menu_items SET stock=stock-$1 WHERE id=$2 AND stock >= $1 RETURNING price_paise`,
    [quantity, itemId],
  );
  assert.ok(menuItem, 'test order fixture requires available stock');
  const pickupCode = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const { rows: [created] } = await pool.query(
    `INSERT INTO orders
       (user_id,shop_id,status,payment_method,payment_status,total_paise,pickup_code,idempotency_key)
     VALUES ((SELECT id FROM users WHERE email='employee@demo.test'),$1,'PLACED','ONLINE','PAID',$2,$3,$4)
     RETURNING id`,
    [shopId, menuItem.price_paise * quantity, pickupCode, key],
  );
  await pool.query(
    `INSERT INTO order_items (order_id,menu_item_id,quantity,price_paise) VALUES ($1,$2,$3,$4)`,
    [created.id, itemId, quantity, menuItem.price_paise],
  );
  const providerId = `fixture_order_${randomUUID()}`;
  await pool.query(
    `INSERT INTO payment_attempts
       (order_id,provider_order_id,provider_payment_id,amount_paise,status,expires_at,paid_at)
     VALUES ($1,$2,$3,$4,'PAID',now()+interval '10 minutes',now())`,
    [created.id, providerId, `fixture_payment_${randomUUID()}`, menuItem.price_paise * quantity],
  );
  const { body: orders } = await request(app).get('/api/orders').set('Authorization', employee);
  return { body: orders.find((candidate: { id: number }) => candidate.id === created.id) };
}

test('legacy order route cannot create an unpaid order', async () => {
  await setStock(1);
  const result = await request(app).post('/api/orders').set('Authorization', employee)
    .set('Idempotency-Key', randomUUID()).send({ shopId, items: [{ menuItemId: itemId, quantity: 1 }] });
  assert.equal(result.status, 410);
  assert.equal(await getStock(), 1);
});

test('paid orders cannot be cancelled without a refund', async () => {
  await setStock(5);
  const { body } = await order(randomUUID(), 2);
  const cancel = () => request(app).post(`/api/orders/${body.id}/cancel`).set('Authorization', employee);
  assert.equal(body.canCancel, false);
  assert.equal((await cancel()).status, 409);
  assert.equal((await cancel()).status, 409);
  assert.equal(await getStock(), 3);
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
