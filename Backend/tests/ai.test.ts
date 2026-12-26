import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import request from 'supertest';
import { app } from '../src/app';
import { pool } from '../src/lib/db';

// A stand-in for Ollama and the ML service. These test our guard rails, not model quality.
let server: Server;
let toolRound = 0;

before(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const send = (body: object) => res.end(JSON.stringify(body));
      if (req.url!.startsWith('/forecast')) return send({ 'Idli Sambar': 999 });
      const body = JSON.parse(raw);
      if (req.url === '/api/embed') return send({ embeddings: [Array(768).fill(0.1)] });
      if (body.tools) {
        const message = toolRound++ === 0
          // The model tries to pick another vendor. The argument must be ignored.
          ? { role: 'assistant', content: '', tool_calls: [{ function: { name: 'get_forecast', arguments: { daysAhead: 'x', ownerId: 1 } } }] }
          : { role: 'assistant', content: 'done' };
        return send({ message });
      }
      // A bad model: ignores the filters and invents an id.
      const content = 'vegOnly' in body.format.properties
        ? { vegOnly: false, maxPriceRupees: null }
        : { ids: [999999], reason: 'made up' };
      send({ message: { role: 'assistant', content: JSON.stringify(content) } });
    });
  }).listen(0);
  process.env.OLLAMA_URL = process.env.ML_URL = `http://localhost:${(server.address() as AddressInfo).port}`;
});
after(async () => { server.close(); await pool.end(); });

const login = async (who: string) =>
  `Bearer ${(await request(app).post('/api/auth/login').send({ email: `${who}@demo.test`, password: 'demo1234' })).body.token}`;

test('diet and budget hold even when the model misbehaves', async () => {
  const res = await request(app).post('/api/assistant').set('Authorization', await login('employee'))
    .send({ question: 'something vegetarian under 80' });
  assert.equal(res.status, 200);
  assert.ok(res.body.items.length > 0);
  assert.ok(res.body.items.every((i: { isVeg: boolean; pricePaise: number }) => i.isVeg && i.pricePaise <= 8000));
});

test('copilot only sees the logged-in vendor', async () => {
  const res = await request(app).post('/api/vendor/copilot').set('Authorization', await login('grill'))
    .send({ question: 'what should I prepare?' });
  assert.equal(res.status, 200);
  const names = res.body.used[0].result.items.map((i: { name: string }) => i.name);
  assert.deepEqual(names, ['Chicken Sandwich', 'Egg Roll', 'Paneer Roll']);
});

test('occupancy needs the device key', async () => {
  const post = (key: string) => request(app).post('/api/occupancy').set('X-Device-Key', key).send({ people: 7 });
  assert.equal((await post('wrong')).status, 401);
  assert.equal((await post(process.env.DEVICE_KEY!)).status, 204);
  const res = await request(app).get('/api/occupancy').set('Authorization', await login('employee'));
  assert.equal(res.body.people, 7);
});
