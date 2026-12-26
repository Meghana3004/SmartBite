import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pool } from '../src/lib/db';

pool.query(readFileSync(join(__dirname, 'schema.sql'), 'utf8'))
  .then(() => console.log('Schema applied'))
  .finally(() => pool.end());
