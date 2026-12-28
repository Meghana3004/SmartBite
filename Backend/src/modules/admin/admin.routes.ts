import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../../lib/errors';
import { pool, transaction } from '../../lib/db';
import { requireRole } from '../../middleware/auth';

export const adminRouter = Router();
adminRouter.use(requireRole('ADMIN'));

const id = z.coerce.number().int().positive();
const roleSchema = z.enum(['EMPLOYEE', 'VENDOR', 'ADMIN']);

adminRouter.get('/summary', async (_req, res) => {
  const [users, shops, menu, openOrders, today, lowStock, latestReading, prep] = await Promise.all([
    pool.query(`SELECT role, count(*)::int AS count FROM users GROUP BY role ORDER BY role`),
    pool.query(`SELECT count(*)::int AS count FROM shops`),
    pool.query(`SELECT count(*)::int AS count FROM menu_items`),
    pool.query(`SELECT count(*)::int AS count FROM orders WHERE status IN ('PLACED','PREPARING','READY')`),
    pool.query(`SELECT count(*)::int AS orders, coalesce(sum(total_paise),0)::int AS revenue_paise
                FROM orders WHERE created_at >= date_trunc('day', now()) AND status != 'CANCELLED'`),
    pool.query(`SELECT count(*)::int AS count FROM menu_items WHERE stock < 10`),
    pool.query(`SELECT people, recorded_at FROM occupancy_readings ORDER BY id DESC LIMIT 1`),
    pool.query(`SELECT round(avg(extract(epoch FROM ready_at-created_at)/60),1)::float AS minutes
                FROM orders WHERE ready_at IS NOT NULL AND created_at > now()-interval '7 days'`),
  ]);
  res.json({
    usersByRole: users.rows,
    shops: shops.rows[0].count,
    menuItems: menu.rows[0].count,
    openOrders: openOrders.rows[0].count,
    today: today.rows[0],
    lowStockItems: lowStock.rows[0].count,
    latestOccupancy: latestReading.rows[0] ?? null,
    averagePrepMinutes: prep.rows[0].minutes ?? null,
  });
});

adminRouter.get('/users', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT id, email, name, role FROM users ORDER BY role, name`,
  );
  res.json(rows);
});

const newUser = z.object({
  email: z.string().email().toLowerCase(),
  name: z.string().trim().min(1).max(60),
  password: z.string().min(8).max(72),
  role: roleSchema,
});

adminRouter.post('/users', async (req, res) => {
  const body = newUser.parse(req.body);
  const { rows } = await pool.query(
    `INSERT INTO users (email, name, password_hash, role) VALUES ($1,$2,$3,$4)
     ON CONFLICT (email) DO NOTHING RETURNING id,email,name,role`,
    [body.email, body.name, await bcrypt.hash(body.password, 10), body.role],
  );
  if (!rows[0]) throw new HttpError(409, 'Email already registered');
  res.status(201).json(rows[0]);
});

adminRouter.patch('/users/:id', async (req, res) => {
  const userId = id.parse(req.params.id);
  const body = z.object({ name: z.string().trim().min(1).max(60).optional(), role: roleSchema.optional() })
    .refine((value) => value.name !== undefined || value.role !== undefined, 'No changes supplied')
    .parse(req.body);

  const current = await pool.query('SELECT id, role FROM users WHERE id=$1', [userId]);
  if (!current.rows[0]) throw new HttpError(404, 'User not found');
  if (body.role && current.rows[0].role === 'ADMIN' && body.role !== 'ADMIN') {
    const admins = await pool.query("SELECT count(*)::int AS count FROM users WHERE role='ADMIN'");
    if (admins.rows[0].count <= 1) throw new HttpError(409, 'At least one admin account is required');
  }
  const { rows } = await pool.query(
    `UPDATE users SET name=COALESCE($2,name), role=COALESCE($3,role)
     WHERE id=$1 RETURNING id,email,name,role`,
    [userId, body.name ?? null, body.role ?? null],
  );
  res.json(rows[0]);
});

adminRouter.get('/shops', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT s.id,s.name,s.description,s.address,s.rating::float AS rating,s.image_url AS "imageUrl",
            s.owner_id AS "ownerId",u.name AS "ownerName",
            count(DISTINCT m.id)::int AS "menuItemCount",
            count(DISTINCT o.id)::int AS "openOrderCount"
     FROM shops s
     JOIN users u ON u.id=s.owner_id
     LEFT JOIN menu_items m ON m.shop_id=s.id
     LEFT JOIN orders o ON o.shop_id=s.id AND o.status IN ('PLACED','PREPARING','READY')
     GROUP BY s.id,u.name ORDER BY s.name`,
  );
  res.json(rows);
});

const shopBody = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(500),
  address: z.string().trim().max(200).optional().default(''),
  ownerId: z.number().int().positive(),
  rating: z.number().min(0).max(5).optional().default(0),
});

async function ensureVendor(ownerId: number) {
  const { rows } = await pool.query("SELECT id FROM users WHERE id=$1 AND role='VENDOR'", [ownerId]);
  if (!rows[0]) throw new HttpError(409, 'Owner must be an existing vendor');
}

adminRouter.post('/shops', async (req, res) => {
  const body = shopBody.parse(req.body);
  await ensureVendor(body.ownerId);
  const { rows } = await pool.query(
    `INSERT INTO shops (name,description,address,rating,owner_id)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (name) DO NOTHING
     RETURNING id,name,description,address,rating::float AS rating,owner_id AS "ownerId"`,
    [body.name, body.description, body.address, body.rating, body.ownerId],
  );
  if (!rows[0]) throw new HttpError(409, 'A shop with that name already exists');
  res.status(201).json(rows[0]);
});

adminRouter.patch('/shops/:id', async (req, res) => {
  const shopId = id.parse(req.params.id);
  const body = shopBody.partial().refine((value) => Object.keys(value).length > 0, 'No changes supplied').parse(req.body);
  if (body.ownerId !== undefined) await ensureVendor(body.ownerId);
  const { rows } = await pool.query(
    `UPDATE shops SET
       name=COALESCE($2,name), description=COALESCE($3,description),
       address=COALESCE($4,address), rating=COALESCE($5,rating), owner_id=COALESCE($6,owner_id)
     WHERE id=$1
     RETURNING id,name,description,address,rating::float AS rating,owner_id AS "ownerId"`,
    [shopId, body.name ?? null, body.description ?? null, body.address ?? null,
     body.rating ?? null, body.ownerId ?? null],
  );
  if (!rows[0]) throw new HttpError(404, 'Shop not found');
  res.json(rows[0]);
});

adminRouter.get('/menu', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT m.id,m.shop_id AS "shopId",s.name AS "shopName",m.name,m.description,
            m.price_paise AS "pricePaise",m.is_veg AS "isVeg",m.stock,
            m.rating::float AS rating,m.review_count AS "reviewCount",m.customisable
     FROM menu_items m JOIN shops s ON s.id=m.shop_id ORDER BY s.name,m.name`,
  );
  res.json(rows);
});

const menuBody = z.object({
  shopId: z.number().int().positive(),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).default(''),
  pricePaise: z.number().int().positive(),
  isVeg: z.boolean(),
  stock: z.number().int().min(0),
  rating: z.number().min(0).max(5).optional().default(0),
  reviewCount: z.number().int().min(0).optional().default(0),
  customisable: z.boolean().optional().default(false),
});

adminRouter.post('/menu', async (req, res) => {
  const body = menuBody.parse(req.body);
  const shop = await pool.query('SELECT id FROM shops WHERE id=$1', [body.shopId]);
  if (!shop.rows[0]) throw new HttpError(404, 'Shop not found');
  const { rows } = await pool.query(
    `INSERT INTO menu_items
       (shop_id,name,description,price_paise,is_veg,stock,rating,review_count,customisable)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (shop_id,name) DO NOTHING
     RETURNING id,shop_id AS "shopId",name,description,price_paise AS "pricePaise",
               is_veg AS "isVeg",stock,rating::float AS rating,
               review_count AS "reviewCount",customisable`,
  [body.shopId,body.name,body.description,body.pricePaise,body.isVeg,body.stock,
   body.rating,body.reviewCount,body.customisable]);
  if (!rows[0]) throw new HttpError(409, 'That item already exists in this shop');
  res.status(201).json(rows[0]);
});

adminRouter.patch('/menu/:id', async (req, res) => {
  const itemId = id.parse(req.params.id);
  const body = menuBody.partial().refine((value) => Object.keys(value).length > 0, 'No changes supplied').parse(req.body);
  if (body.shopId !== undefined) {
    const shop = await pool.query('SELECT id FROM shops WHERE id=$1', [body.shopId]);
    if (!shop.rows[0]) throw new HttpError(404, 'Shop not found');
  }
  const { rows } = await pool.query(
    `UPDATE menu_items SET
       shop_id=COALESCE($2,shop_id),name=COALESCE($3,name),description=COALESCE($4,description),
       price_paise=COALESCE($5,price_paise),is_veg=COALESCE($6,is_veg),stock=COALESCE($7,stock),
       rating=COALESCE($8,rating),review_count=COALESCE($9,review_count),
       customisable=COALESCE($10,customisable)
     WHERE id=$1
     RETURNING id,shop_id AS "shopId",name,description,price_paise AS "pricePaise",
               is_veg AS "isVeg",stock,rating::float AS rating,
               review_count AS "reviewCount",customisable`,
    [itemId,body.shopId ?? null,body.name ?? null,body.description ?? null,
     body.pricePaise ?? null,body.isVeg ?? null,body.stock ?? null,
     body.rating ?? null,body.reviewCount ?? null,body.customisable ?? null],
  );
  if (!rows[0]) throw new HttpError(404, 'Menu item not found');
  res.json(rows[0]);
});

adminRouter.get('/orders', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT o.id,o.status,o.total_paise AS "totalPaise",o.pickup_code AS "pickupCode",
            o.created_at AS "createdAt",o.ready_at AS "readyAt",
            o.shop_id AS "shopId",s.name AS "shopName",
            u.id AS "userId",u.name AS "userName",u.email AS "userEmail",
            json_agg(json_build_object('name',m.name,'quantity',i.quantity,'pricePaise',i.price_paise)
                     ORDER BY i.id) AS items
     FROM orders o
     JOIN shops s ON s.id=o.shop_id JOIN users u ON u.id=o.user_id
     JOIN order_items i ON i.order_id=o.id JOIN menu_items m ON m.id=i.menu_item_id
     GROUP BY o.id,s.name,u.id ORDER BY o.created_at DESC LIMIT 500`,
  );
  res.json(rows);
});

adminRouter.patch('/orders/:id/status', async (req, res) => {
  const orderId = id.parse(req.params.id);
  const body = z.object({
    status: z.enum(['PLACED','PREPARING','READY','PICKED_UP','CANCELLED']),
  }).parse(req.body);

  await transaction(async (db) => {
    const current = await db.query('SELECT status FROM orders WHERE id=$1', [orderId]);
    if (!current.rows[0]) throw new HttpError(404, 'Order not found');
    if (current.rows[0].status === 'CANCELLED' && body.status !== 'CANCELLED')
      throw new HttpError(409, 'A cancelled order cannot be reactivated');
    if (current.rows[0].status === 'PICKED_UP' && body.status === 'CANCELLED')
      throw new HttpError(409, 'A picked-up order cannot be cancelled');
    if (current.rows[0].status === 'PICKED_UP' && body.status !== 'PICKED_UP')
      throw new HttpError(409, 'A picked-up order cannot change status');

    if (body.status === 'CANCELLED' && current.rows[0].status !== 'CANCELLED') {
      const items = await db.query(
        'SELECT menu_item_id, quantity FROM order_items WHERE order_id=$1 ORDER BY menu_item_id',
        [orderId],
      );
      for (const item of items.rows)
        await db.query('UPDATE menu_items SET stock=stock+$1 WHERE id=$2',
          [item.quantity,item.menu_item_id]);
    }

    await db.query(
      `UPDATE orders SET status=$2,
       ready_at=CASE WHEN $2='READY' THEN coalesce(ready_at,now())
                     WHEN $2='PLACED' OR $2='PREPARING' OR $2='CANCELLED' THEN NULL
                     ELSE ready_at END
       WHERE id=$1`,
      [orderId, body.status],
    );
  });
  res.sendStatus(204);
});
