import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { app } from '../src/app';
import { pool } from '../src/lib/db';

const login = async (who: string) =>
  `Bearer ${(await request(app).post('/api/auth/login').send({ email: `${who}@demo.test`, password: 'demo1234' })).body.token}`;

let south: string;
let grill: string;
let employee: string;
let shopId: number;
let itemId: number;

before(async () => {
  [south, grill, employee] = await Promise.all(['south', 'grill', 'employee'].map(login));
  const { rows: [item] } = await pool.query(
    `SELECT m.id,m.shop_id FROM menu_items m JOIN shops s ON s.id=m.shop_id
     WHERE m.name='Idli Sambar' AND s.name='South Counter'`,
  );
  itemId = item.id;
  shopId = item.shop_id;
});

after(async () => {
  await pool.query("DELETE FROM menu_items WHERE name='Vendor Menu API Test'");
  await pool.end();
});

test('vendors can edit only their own menu and pause an item', async () => {
  const ownMenu = await request(app).get('/api/vendor/menu').set('Authorization', south);
  assert.equal(ownMenu.status, 200);
  assert.ok(ownMenu.body.items.some((item: { id: number }) => item.id === itemId));

  const otherMenu = await request(app).get('/api/vendor/menu').set('Authorization', grill);
  assert.equal(otherMenu.status, 200);
  assert.ok(otherMenu.body.items.every((item: { id: number }) => item.id !== itemId));

  const denied = await request(app).patch(`/api/vendor/menu/${itemId}`).set('Authorization', grill).send({ stock: 3 });
  assert.equal(denied.status, 404);

  const updated = await request(app).patch(`/api/vendor/menu/${itemId}`).set('Authorization', south)
    .send({ stock: 17, isAvailable: false });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.stock, 17);
  assert.equal(updated.body.isAvailable, false);

  const unavailableOrder = await request(app).post('/api/orders')
    .set('Authorization', employee)
    .set('Idempotency-Key', randomUUID())
    .send({ shopId, items: [{ menuItemId: itemId, quantity: 1 }] });
  assert.equal(unavailableOrder.status, 410);

  await pool.query('UPDATE menu_items SET stock=50,is_available=true WHERE id=$1', [itemId]);
});

test('vendors can add items only to their own shop', async () => {
  const created = await request(app).post('/api/vendor/menu').set('Authorization', south).send({
    shopId,
    name: 'Vendor Menu API Test',
    description: 'Test-only item',
    pricePaise: 1234,
    isVeg: true,
    stock: 8,
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.shopId, shopId);
  assert.equal(created.body.isAvailable, true);

  const grillTry = await request(app).post('/api/vendor/menu').set('Authorization', grill).send({
    shopId,
    name: 'Unauthorized Menu API Test',
    description: '',
    pricePaise: 100,
    isVeg: true,
    stock: 1,
  });
  assert.equal(grillTry.status, 404);

  const employeeTry = await request(app).post('/api/vendor/menu').set('Authorization', employee).send({
    shopId,
    name: 'Employee Menu API Test',
    description: '',
    pricePaise: 100,
    isVeg: true,
    stock: 1,
  });
  assert.equal(employeeTry.status, 403);
});
