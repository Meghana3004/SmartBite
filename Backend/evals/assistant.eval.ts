import { recommend } from '../src/modules/assistant/assistant.service';
import { pool } from '../src/lib/db';

// Needs real Ollama, a seeded database and `npm run db:embed`. Add cases until you have 30 or more.
const cases = [
  { q: 'something light and vegetarian under 80', expect: ['Idli Sambar', 'Curd Rice'] },
  { q: 'I want chicken', expect: ['Chicken Sandwich'] },
  { q: 'something cooling for a hot day', expect: ['Curd Rice'] },
  { q: 'a crispy breakfast', expect: ['Masala Dosa'] },
  { q: 'egg wrap below 100', expect: ['Egg Roll'] },
  { q: 'paneer', expect: ['Paneer Roll'] },
];

async function main() {
  let hits = 0;
  let total = 0;
  for (const c of cases) {
    const start = Date.now();
    const { items } = await recommend(c.q);
    const hit = items.some((i) => c.expect.includes(i.name));
    const ms = Date.now() - start;
    total += ms;
    hits += Number(hit);
    console.log(`${hit ? 'PASS' : 'FAIL'} ${ms}ms  ${c.q} -> ${items.map((i) => i.name).join(', ')}`);
  }
  console.log(`\nHit rate ${hits}/${cases.length}, average ${Math.round(total / cases.length)}ms`);
}

main().finally(() => pool.end());
