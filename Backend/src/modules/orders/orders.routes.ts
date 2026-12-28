import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { pool } from '../../lib/db';
import { HttpError } from '../../lib/errors';
import { requireRole } from '../../middleware/auth';
import * as orders from './orders.service';

const id = z.coerce.number().int().positive();

export const ordersRouter = Router();
ordersRouter.use(requireRole('EMPLOYEE'));

const newOrder = z.object({
  shopId: z.number().int().positive(),
  items: z.array(z.object({ menuItemId: z.number().int().positive(), quantity: z.number().int().min(1).max(20) })).min(1).max(20),
});

ordersRouter.post('/', async (req, res) => {
  const key = z.string().uuid().parse(req.headers['idempotency-key']);
  const { shopId, items } = newOrder.parse(req.body);
  res.status(201).json(await orders.placeOrder(req.user!.id, shopId, items, key));
});
ordersRouter.get('/', async (req, res) => void res.json(await orders.listMine(req.user!.id)));
ordersRouter.post('/:id/cancel', async (req, res) => {
  await orders.cancelOrder(req.user!.id, id.parse(req.params.id));
  res.sendStatus(204);
});

export const vendorRouter = Router();
vendorRouter.use(requireRole('VENDOR'));

vendorRouter.get('/orders', async (req, res) => void res.json(await orders.listForVendor(req.user!.id)));
vendorRouter.get('/menu', async (req, res) => {
  const [shops, items] = await Promise.all([
    pool.query(`SELECT id,name FROM shops WHERE owner_id=$1 ORDER BY name`, [req.user!.id]),
    pool.query(
    `SELECT m.id,m.shop_id AS "shopId",s.name AS "shopName",m.name,m.description,
            m.price_paise AS "pricePaise",m.is_veg AS "isVeg",m.stock,
            m.is_available AS "isAvailable",m.customisable
     FROM menu_items m JOIN shops s ON s.id=m.shop_id
     WHERE s.owner_id=$1 ORDER BY s.name,m.name`,
    [req.user!.id],
    ),
  ]);
  res.json({ shops: shops.rows, items: items.rows });
});

const vendorMenuItem = z.object({
  shopId: z.number().int().positive(),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).default(''),
  pricePaise: z.number().int().positive(),
  isVeg: z.boolean(),
  stock: z.number().int().min(0),
  isAvailable: z.boolean().optional().default(true),
  customisable: z.boolean().optional().default(false),
});

vendorRouter.post('/menu', async (req, res) => {
  const body = vendorMenuItem.parse(req.body);
  const { rows } = await pool.query(
    `INSERT INTO menu_items
       (shop_id,name,description,price_paise,is_veg,stock,is_available,customisable)
     SELECT s.id,$3,$4,$5,$6,$7,$8,$9 FROM shops s
     WHERE s.id=$1 AND s.owner_id=$2
     ON CONFLICT (shop_id,name) DO NOTHING
     RETURNING id,shop_id AS "shopId",name,description,price_paise AS "pricePaise",
               is_veg AS "isVeg",stock,is_available AS "isAvailable",customisable`,
    [body.shopId, req.user!.id, body.name, body.description, body.pricePaise,
      body.isVeg, body.stock, body.isAvailable, body.customisable],
  );
  if (!rows[0]) {
    const shop = await pool.query(
      'SELECT id FROM shops WHERE id=$1 AND owner_id=$2', [body.shopId, req.user!.id],
    );
    if (!shop.rows[0]) throw new HttpError(404, 'Shop not found');
    throw new HttpError(409, 'That item already exists in this shop');
  }
  res.status(201).json(rows[0]);
});

const vendorMenuPatch = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  pricePaise: z.number().int().positive().optional(),
  isVeg: z.boolean().optional(),
  stock: z.number().int().min(0).optional(),
  isAvailable: z.boolean().optional(),
  customisable: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, 'No changes supplied');

interface VendorMenuItem {
  id: number;
  shopId: number;
  shopName: string;
  name: string;
  description: string;
  pricePaise: number;
  isVeg: boolean;
  stock: number;
  isAvailable: boolean;
  customisable: boolean;
}

vendorRouter.patch('/menu/:id', async (req, res) => {
  const itemId = id.parse(req.params.id);
  const body = vendorMenuPatch.parse(req.body);
  let updatedRows: VendorMenuItem[];
  try {
    const result = await pool.query<VendorMenuItem>(
      `UPDATE menu_items m SET
         name=COALESCE($3,m.name),description=COALESCE($4,m.description),
         price_paise=COALESCE($5,m.price_paise),is_veg=COALESCE($6,m.is_veg),
         stock=COALESCE($7,m.stock),is_available=COALESCE($8,m.is_available),
         customisable=COALESCE($9,m.customisable)
       FROM shops s WHERE m.id=$1 AND m.shop_id=s.id AND s.owner_id=$2
       RETURNING m.id,m.shop_id AS "shopId",s.name AS "shopName",m.name,m.description,
                 m.price_paise AS "pricePaise",m.is_veg AS "isVeg",m.stock,
                 m.is_available AS "isAvailable",m.customisable`,
      [itemId,req.user!.id,body.name ?? null,body.description ?? null,body.pricePaise ?? null,
        body.isVeg ?? null,body.stock ?? null,body.isAvailable ?? null,body.customisable ?? null],
    );
    updatedRows = result.rows;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === '23505')
      throw new HttpError(409, 'That item already exists in this shop');
    throw error;
  }
  if (!updatedRows[0]) throw new HttpError(404, 'Menu item not found');
  res.json(updatedRows[0]);
});

vendorRouter.patch('/orders/:id/status', async (req, res) => {
  const { status } = z.object({ status: z.enum(['PREPARING', 'READY']) }).parse(req.body);
  await orders.advanceOrder(req.user!.id, id.parse(req.params.id), status);
  res.sendStatus(204);
});
// Limits guessing of pickup codes.
const pickupLimit = rateLimit({ windowMs: 60_000, limit: 20 });
vendorRouter.post('/orders/:id/pickup', pickupLimit, async (req, res) => {
  const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  await orders.pickUp(req.user!.id, id.parse(req.params.id), code);
  res.sendStatus(204);
});
