import { Router } from 'express';
import { pool } from '../../lib/db';
import { requireRole } from '../../middleware/auth';

export const insightsRouter = Router();
insightsRouter.use(requireRole('EMPLOYEE', 'VENDOR', 'ADMIN'));

const date = (offset: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(Date.now() + offset * 86_400_000);

/** Predicted units per item for one day, or null if the forecast service is down. */
async function predict(day: string, names: string[]): Promise<Record<string, number> | null> {
  const query = new URLSearchParams({ date: day });
  for (const name of names) query.append('item', name);
  const res = await fetch(`${process.env.ML_URL ?? 'http://localhost:8000'}/forecast?${query}`, {
    signal: AbortSignal.timeout(3_000),
  }).catch(() => null);
  return res?.ok ? ((await res.json()) as Record<string, number>) : null;
}

insightsRouter.get('/', async (_req, res) => {
  const { rows: items } = await pool.query(
    'SELECT m.name, s.name AS shop FROM menu_items m JOIN shops s ON s.id = m.shop_id ORDER BY s.name',
  );
  const names: string[] = items.map((i) => i.name);
  const days = [0, 1, 2, 3, 4, 5, 6].map(date);
  const forecasts = await Promise.all(days.map((d) => predict(d, names)));
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

  const byShop = new Map<string, number>();
  const tomorrow = forecasts[1];
  if (tomorrow) for (const i of items) byShop.set(i.shop, (byShop.get(i.shop) ?? 0) + (tomorrow[i.name] ?? 0));

  const [prep, hourly] = await Promise.all([
    pool.query(
      `SELECT s.name AS shop, round(avg(extract(epoch FROM o.ready_at - o.created_at)) / 60, 1)::float AS minutes
       FROM orders o JOIN shops s ON s.id = o.shop_id
       WHERE o.ready_at IS NOT NULL AND o.created_at > now() - interval '7 days'
       GROUP BY s.name ORDER BY s.name`,
    ),
    pool.query(
      `SELECT extract(hour FROM recorded_at AT TIME ZONE 'Asia/Kolkata')::int AS hour, round(avg(people))::int AS people
       FROM occupancy_readings
       WHERE (recorded_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date
       GROUP BY 1 ORDER BY 1`,
    ),
  ]);

  res.json({
    demand: days.flatMap((d, i) => (forecasts[i] ? [{ date: d, units: sum(Object.values(forecasts[i]!)) }] : [])),
    byShop: [...byShop].map(([shop, units]) => ({ shop, units })),
    prepTime: prep.rows,
    occupancy: hourly.rows,
    capacity: Number(process.env.CAFETERIA_CAPACITY ?? 40),
  });
});
