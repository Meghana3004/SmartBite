import { z } from 'zod';
import { pool } from '../../lib/db';
import { chat, embed } from '../../lib/ollama';

const filterSchema = z.object({
  vegOnly: z.boolean().catch(false),
  maxPriceRupees: z.number().positive().nullable().catch(null),
});

/** Rules the user states plainly are read with code, so a weak model cannot drop them. */
export async function extractFilters(question: string) {
  const reply = await chat(
    [
      { role: 'system', content: 'Extract food filters from the request. vegOnly is true only if vegetarian food is asked for. maxPriceRupees is null unless a budget is given.' },
      { role: 'user', content: question },
    ],
    {
      format: {
        type: 'object',
        properties: { vegOnly: { type: 'boolean' }, maxPriceRupees: { type: ['number', 'null'] } },
        required: ['vegOnly', 'maxPriceRupees'],
      },
    },
  );
  let parsed: unknown = {};
  try { parsed = JSON.parse(reply.content); } catch { /* fall back to the rules below */ }
  const filters = filterSchema.parse(parsed);

  const price = question.match(/(?:under|below|within|less than|max)\s*(?:₹|rs\.?|inr)?\s*(\d+)/i);
  if (price) filters.maxPriceRupees = Number(price[1]);
  if (/\b(veg|vegetarian)\b/i.test(question) && !/\bnon[- ]?veg/i.test(question)) filters.vegOnly = true;
  return filters;
}

export async function recommend(question: string) {
  const filters = await extractFilters(question);
  const vector = await embed(`search_query: ${question}`);

  // Hard rules are SQL. Similarity only orders the rows that already pass.
  const { rows } = await pool.query(
    `SELECT m.id, m.shop_id AS "shopId", s.name AS "shopName", m.name, m.description,
            m.price_paise AS "pricePaise", m.is_veg AS "isVeg"
     FROM menu_items m JOIN shops s ON s.id = m.shop_id
     WHERE m.stock > 0 AND m.is_available
       AND (NOT $1::boolean OR m.is_veg)
       AND ($2::numeric IS NULL OR m.price_paise <= $2 * 100)
     ORDER BY m.embedding <=> $3 NULLS LAST
     LIMIT 5`,
    [filters.vegOnly, filters.maxPriceRupees, vector],
  );
  if (!rows.length) return { answer: 'Nothing on the menu matches that.', items: [], filters };

  const reply = await chat(
    [
      { role: 'system', content: 'You recommend cafeteria food. Choose up to 3 items from the list that best fit the request. Use only listed ids. Give one short sentence of reasoning without prices.' },
      { role: 'user', content: `Request: ${question}\nItems: ${JSON.stringify(rows.map(({ id, name, description }) => ({ id, name, description })))}` },
    ],
    {
      format: {
        type: 'object',
        properties: { ids: { type: 'array', items: { type: 'integer' } }, reason: { type: 'string' } },
        required: ['ids', 'reason'],
      },
    },
  );
  let choice: { ids?: number[]; reason?: string } = {};
  try { choice = JSON.parse(reply.content); } catch { /* show the search results instead */ }

  // Ids the model made up are dropped. Names and prices always come from the database.
  const chosen = rows.filter((r) => choice.ids?.includes(r.id)).slice(0, 3);
  return {
    answer: chosen.length ? (choice.reason ?? '') : 'Closest matches:',
    items: chosen.length ? chosen : rows.slice(0, 3),
    filters,
  };
}
