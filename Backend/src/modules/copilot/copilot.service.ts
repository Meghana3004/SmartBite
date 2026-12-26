import { z } from 'zod';
import { pool } from '../../lib/db';
import { chat, Message } from '../../lib/ollama';
import { HttpError } from '../../lib/errors';
import { listForVendor } from '../orders/orders.service';

/** Today's date in India, offset by some days, as YYYY-MM-DD. */
const day = (offset: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(Date.now() + offset * 86_400_000);

async function stock(ownerId: number): Promise<{ name: string; stock: number }[]> {
  const { rows } = await pool.query(
    `SELECT m.name, m.stock FROM menu_items m JOIN shops s ON s.id = m.shop_id
     WHERE s.owner_id = $1 ORDER BY m.name`,
    [ownerId],
  );
  return rows;
}

export async function forecast(ownerId: number, date = day(1)) {
  const items = await stock(ownerId);
  const query = new URLSearchParams({ date });
  for (const item of items) query.append('item', item.name);
  const res = await fetch(`${process.env.ML_URL ?? 'http://localhost:8000'}/forecast?${query}`, {
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res?.ok) throw new HttpError(503, 'The forecast service is unavailable');
  const predicted = (await res.json()) as Record<string, number>;
  return {
    date,
    items: items.map((i) => ({
      name: i.name,
      stock: i.stock,
      predicted: predicted[i.name] ?? null,
      shortfall: Math.max(0, (predicted[i.name] ?? 0) - i.stock),
    })),
  };
}

const tool = (name: string, description: string, properties: object = {}) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties } },
});

// All tools are read-only, and none accepts a vendor or shop id.
const tools = [
  tool('get_forecast', 'Predicted demand, current stock and shortfall per item. Use for preparation questions.', {
    daysAhead: { type: 'integer', description: '0 for today, 1 for tomorrow (default), up to 7' },
  }),
  tool('get_stock', 'Current stock per item.'),
  tool('get_open_orders', 'Orders not yet collected.'),
];

async function runTool(ownerId: number, name: string, args: unknown): Promise<unknown> {
  if (name === 'get_forecast') {
    const { daysAhead } = z.object({ daysAhead: z.coerce.number().int().min(0).max(7).catch(1) }).parse(args ?? {});
    return forecast(ownerId, day(daysAhead));
  }
  if (name === 'get_stock') return stock(ownerId);
  if (name === 'get_open_orders') {
    return (await listForVendor(ownerId)).map((o) => ({ id: o.id, status: o.status, items: o.items }));
  }
  return { error: 'Unknown tool' };
}

export async function ask(ownerId: number, question: string) {
  const messages: Message[] = [
    { role: 'system', content: `You help a cafeteria vendor. Today is ${day(0)}. Use the tools for every number; never estimate. Forecasts come from a model trained on synthetic data. Answer briefly.` },
    { role: 'user', content: question },
  ];
  const used: { tool: string; result: unknown }[] = [];

  for (let round = 0; round < 4; round++) {
    const reply = await chat(messages, { tools });
    messages.push(reply);
    if (!reply.tool_calls?.length) return { answer: reply.content, used };
    for (const { function: fn } of reply.tool_calls) {
      const result = await runTool(ownerId, fn.name, fn.arguments);
      used.push({ tool: fn.name, result });
      messages.push({ role: 'tool', tool_name: fn.name, content: JSON.stringify(result) });
    }
  }
  return { answer: 'I could not finish that. Try a narrower question.', used };
}
