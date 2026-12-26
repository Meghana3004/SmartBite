import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../lib/db';
import { HttpError } from '../../lib/errors';

export const shopsRouter = Router();

shopsRouter.get('/', async (_req, res) => {
  const { rows } = await pool.query('SELECT id, name, description FROM shops ORDER BY name');
  res.json(rows);
});

shopsRouter.get('/:id', async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const shop = await pool.query('SELECT id, name, description FROM shops WHERE id = $1', [id]);
  if (!shop.rows[0]) throw new HttpError(404, 'Shop not found');
  const items = await pool.query(
    `SELECT id, name, description, price_paise AS "pricePaise", is_veg AS "isVeg", stock
     FROM menu_items WHERE shop_id = $1 ORDER BY name`,
    [id],
  );
  res.json({ ...shop.rows[0], items: items.rows });
});
