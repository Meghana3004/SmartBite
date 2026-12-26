import { pool } from '../src/lib/db';
import { embed } from '../src/lib/ollama';

// Run after seeding, and again if you change descriptions or the embedding model.
async function main() {
  const { rows } = await pool.query('SELECT id, name, description FROM menu_items');
  for (const item of rows) {
    const vector = await embed(`search_document: ${item.name}. ${item.description}`);
    await pool.query('UPDATE menu_items SET embedding = $1 WHERE id = $2', [vector, item.id]);
  }
  console.log(`Embedded ${rows.length} items`);
}

main().finally(() => pool.end());
