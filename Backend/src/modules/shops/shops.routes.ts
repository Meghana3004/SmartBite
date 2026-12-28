import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../lib/db';
import { HttpError } from '../../lib/errors';

export const shopsRouter = Router();

shopsRouter.get('/', async (_req, res) => {
  const { rows } = await pool.query(`SELECT s.id, s.name, s.description, s.address, s.rating::float AS rating, s.image_url AS "imageUrl",
            round(avg(m.price_paise) / 100)::int AS "avgPrice"
     FROM shops s LEFT JOIN menu_items m ON m.shop_id = s.id GROUP BY s.id ORDER BY s.name`);
  res.json(rows);
});

shopsRouter.get('/:id', async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const shop = await pool.query(`SELECT s.id, s.name, s.description, s.address, s.rating::float AS rating,
            (SELECT round(avg(price_paise) / 100)::int FROM menu_items WHERE shop_id = s.id) AS "avgPrice"
     FROM shops s WHERE s.id = $1`, [id]);
  if (!shop.rows[0]) throw new HttpError(404, 'Shop not found');
  const items = await pool.query(
    `SELECT id, name, description, price_paise AS "pricePaise", is_veg AS "isVeg", stock,
            image_url AS "imageUrl", rating::float AS rating, review_count AS "reviewCount",
            customisable, is_available AS "isAvailable"
     FROM menu_items WHERE shop_id = $1 ORDER BY name`,
    [id],
  );
  res.json({ ...shop.rows[0], items: items.rows });
});
