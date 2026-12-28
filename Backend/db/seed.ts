import bcrypt from 'bcryptjs';
import { pool } from '../src/lib/db';

// Demo accounts only. All use the password "demo1234".
async function user(email: string, name: string, role: string): Promise<number> {
  const { rows } = await pool.query(
    `INSERT INTO users (email, name, role, password_hash) VALUES ($1,$2,$3,$4)
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    [email, name, role, await bcrypt.hash('demo1234', 10)],
  );
  return rows[0].id;
}

type Item = [name: string, description: string, rupees: number, isVeg: boolean, stock: number];

async function shop(ownerId: number, name: string, description: string, items: Item[]) {
  const { rows } = await pool.query(
    `INSERT INTO shops (owner_id, name, description) VALUES ($1,$2,$3)
     ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description RETURNING id`,
    [ownerId, name, description],
  );
  for (const [itemName, desc, rupees, isVeg, stock] of items) {
    await pool.query(
      `INSERT INTO menu_items (shop_id, name, description, price_paise, is_veg, stock) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (shop_id, name) DO UPDATE SET stock = EXCLUDED.stock`,
      [rows[0].id, itemName, desc, rupees * 100, isVeg, stock],
    );
  }
}

async function main() {
  await user('employee@demo.test', 'Demo Employee', 'EMPLOYEE');
  await user('admin@demo.test', 'Demo Admin', 'ADMIN');
  const south = await user('south@demo.test', 'South Counter', 'VENDOR');
  const grill = await user('grill@demo.test', 'Grill Counter', 'VENDOR');

  await shop(south, 'South Counter', 'South Indian breakfast and meals', [
    ['Idli Sambar', 'Light steamed rice cakes with lentil stew', 40, true, 50],
    ['Masala Dosa', 'Crisp dosa with spiced potato filling', 70, true, 40],
    ['Curd Rice', 'Cooling rice with yoghurt and tempering', 60, true, 30],
  ]);
  await shop(grill, 'Grill Counter', 'Rolls, sandwiches and grills', [
    ['Paneer Roll', 'Grilled paneer wrapped with onions and chutney', 90, true, 25],
    ['Chicken Sandwich', 'Grilled chicken with lettuce and mayo', 110, false, 20],
    ['Egg Roll', 'Paratha roll with egg and peppers', 75, false, 25],
  ]);
  // Made-up demo values.
  for (const [name, address, rating] of [['South Counter', 'Block A, ground floor', 4.5], ['Grill Counter', 'Block B, ground floor', 4.2]]) {
    await pool.query('UPDATE shops SET address = $2, rating = $3 WHERE name = $1', [name, address, rating]);
  }
  const ratings: [string, number, number, boolean][] = [
    ['Idli Sambar', 4.4, 120, false], ['Masala Dosa', 4.6, 210, true], ['Curd Rice', 4.0, 64, false],
    ['Paneer Roll', 4.3, 98, true], ['Chicken Sandwich', 4.1, 75, true], ['Egg Roll', 3.9, 51, false],
  ];
  for (const [name, rating, reviews, customisable] of ratings) {
    await pool.query('UPDATE menu_items SET rating = $2, review_count = $3, customisable = $4 WHERE name = $1',
      [name, rating, reviews, customisable]);
  }
  console.log('Seeded');
}

main().finally(() => pool.end());
