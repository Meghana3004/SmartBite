import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../src/app';
import { pool } from '../src/lib/db';

const login = async (who: string) =>
  `Bearer ${(await request(app).post('/api/auth/login').send({ email: `${who}@demo.test`, password: 'demo1234' })).body.token}`;

let admin: string;
let employee: string;

before(async () => {
  [admin, employee] = await Promise.all([login('admin'), login('employee')]);
});
after(() => pool.end());

test('admin summary is role protected', async () => {
  const denied = await request(app).get('/api/admin/summary').set('Authorization', employee);
  assert.equal(denied.status, 403);

  const allowed = await request(app).get('/api/admin/summary').set('Authorization', admin);
  assert.equal(allowed.status, 200);
  assert.equal(typeof allowed.body.shops, 'number');
  assert.equal(typeof allowed.body.openOrders, 'number');
});

test('admin can create an account and change a role', async () => {
  const created = await request(app).post('/api/admin/users').set('Authorization', admin).send({
    email: 'managed-vendor@demo.test',
    name: 'Managed Vendor',
    password: 'demo1234',
    role: 'VENDOR',
  });
  assert.equal(created.status, 201);

  const updated = await request(app).patch(`/api/admin/users/${created.body.id}`).set('Authorization', admin).send({
    name: 'Managed Vendor Updated',
    role: 'EMPLOYEE',
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.role, 'EMPLOYEE');
});

test('admin cannot demote the final admin', async () => {
  const { rows: [onlyAdmin] } = await pool.query("SELECT id FROM users WHERE role='ADMIN' LIMIT 1");
  const result = await request(app).patch(`/api/admin/users/${onlyAdmin.id}`).set('Authorization', admin).send({
    role: 'EMPLOYEE',
  });
  assert.equal(result.status, 409);
});

test('admin can update a menu item', async () => {
  const { rows: [item] } = await pool.query("SELECT id FROM menu_items WHERE name='Idli Sambar'");
  const result = await request(app).patch(`/api/admin/menu/${item.id}`).set('Authorization', admin).send({
    stock: 17,
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.stock, 17);
});
