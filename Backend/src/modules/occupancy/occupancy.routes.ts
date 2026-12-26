import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../lib/db';
import { HttpError } from '../../lib/errors';
import { requireRole } from '../../middleware/auth';

export const occupancyRouter = Router();

function validDeviceKey(given: string) {
  const expected = Buffer.from(process.env.DEVICE_KEY ?? '');
  const actual = Buffer.from(given);
  return expected.length > 0 && expected.length === actual.length && timingSafeEqual(expected, actual);
}

// Only a count is received. Video never leaves the camera machine.
occupancyRouter.post('/', async (req, res) => {
  if (!validDeviceKey(String(req.headers['x-device-key'] ?? ''))) throw new HttpError(401, 'Unknown device');
  const { people } = z.object({ people: z.number().int().min(0).max(1000) }).parse(req.body);
  await pool.query('INSERT INTO occupancy_readings (people) VALUES ($1)', [people]);
  res.sendStatus(204);
});

occupancyRouter.get('/', requireRole('EMPLOYEE', 'VENDOR', 'ADMIN'), async (_req, res) => {
  const { rows: [latest] } = await pool.query(
    `SELECT people, recorded_at > now() - interval '1 minute' AS live
     FROM occupancy_readings ORDER BY id DESC LIMIT 1`,
  );
  const capacity = Number(process.env.CAFETERIA_CAPACITY ?? 40);
  res.json(latest?.live ? { live: true, people: latest.people, capacity } : { live: false, capacity });
});
