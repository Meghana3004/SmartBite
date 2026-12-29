import { pool, transaction } from '../../lib/db';
import { HttpError } from '../../lib/errors';

export interface OrderLine { menuItemId: number; quantity: number }

// `where` is always a constant written in this file; user input goes through $ parameters.
async function findOrders(where: string, params: unknown[]) {
  const { rows } = await pool.query(
    `SELECT o.id, o.status,o.payment_method AS "paymentMethod",o.payment_status AS "paymentStatus",
            o.total_paise AS "totalPaise",o.pickup_code AS "pickupCode",
            o.created_at AS "createdAt", s.name AS "shopName", o.shop_id AS "shopId",
            (o.status = 'PLACED' AND o.payment_method='AT_PICKUP' AND o.payment_status='UNPAID')
              AND o.created_at > now() - interval '60 seconds' AS "canCancel",
            greatest(0, ceil(60 - extract(epoch FROM now() - o.created_at)))::int AS "cancelSeconds",
            (SELECT count(*)::int FROM orders q WHERE q.shop_id = o.shop_id
               AND (q.created_at, q.id) <= (o.created_at, o.id)
               AND q.status IN ('PLACED','PREPARING') AND q.created_at > now() - interval '1 day') AS "queuePosition",
            json_agg(json_build_object('name', m.name, 'quantity', i.quantity, 'pricePaise', i.price_paise)
                     ORDER BY i.id) AS items
     FROM orders o
     JOIN shops s ON s.id = o.shop_id
     JOIN order_items i ON i.order_id = o.id
     JOIN menu_items m ON m.id = i.menu_item_id
     WHERE ${where}
     GROUP BY o.id, s.name
     ORDER BY o.created_at DESC
     LIMIT 100`,
    params,
  );
  return rows;
}

export const listMine = (userId: number) => findOrders('o.user_id = $1', [userId]);

export async function cancelOrder(userId: number, id: number) {
  await transaction(async (db) => {
    const { rowCount } = await db.query(
      `UPDATE orders SET status = 'CANCELLED'
       WHERE id = $1 AND user_id = $2 AND status = 'PLACED'
         AND created_at > now() - interval '60 seconds'
         AND payment_method='AT_PICKUP' AND payment_status='UNPAID'`,
      [id, userId],
    );
    if (!rowCount) throw new HttpError(409, 'Order cannot be cancelled');
    const { rows } = await db.query(
      'SELECT menu_item_id, quantity FROM order_items WHERE order_id = $1 ORDER BY menu_item_id',
      [id],
    );
    for (const item of rows) {
      await db.query('UPDATE menu_items SET stock = stock + $1 WHERE id = $2', [item.quantity, item.menu_item_id]);
    }
  });
}

// Vendors never receive the pickup code: the customer has to show it.
export async function listForVendor(ownerId: number) {
  const orders = await findOrders(`s.owner_id = $1 AND o.status IN ('PLACED','PREPARING','READY')`, [ownerId]);
  return orders.reverse().map(({ pickupCode, ...order }) => order);
}

const OWNED = 'shop_id IN (SELECT id FROM shops WHERE owner_id = $2)';

export async function advanceOrder(ownerId: number, id: number, to: 'PREPARING' | 'READY') {
  const from = to === 'PREPARING' ? 'PLACED' : 'PREPARING';
  const { rowCount } = await pool.query(
    `UPDATE orders SET status = $3::text, ready_at = CASE WHEN $3::text = 'READY' THEN now() END WHERE id = $1 AND ${OWNED} AND status = $4`,
    [id, ownerId, to, from],
  );
  if (!rowCount) throw new HttpError(409, 'Order cannot move to that status');
}

export async function pickUp(ownerId: number, id: number, pickupCode: string) {
  const { rowCount } = await pool.query(
    `UPDATE orders SET status = 'PICKED_UP', picked_up_at = now(),
       payment_status=CASE WHEN payment_method='AT_PICKUP' THEN 'PAID' ELSE payment_status END
     WHERE id = $1 AND ${OWNED} AND pickup_code = $3 AND status = 'READY'`,
    [id, ownerId, pickupCode],
  );
  if (!rowCount) throw new HttpError(409, 'Wrong code, or order is not ready');
}
