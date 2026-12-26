import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../../config';
import { pool } from '../../lib/db';
import { Role } from '../../lib/types';
import { HttpError } from '../../lib/errors';

export const authRouter = Router();
authRouter.use(rateLimit({ windowMs: 15 * 60_000, limit: 100 }));

const credentials = z.object({ email: z.string().email().toLowerCase(), password: z.string().min(8).max(72) });

interface User { id: number; name: string; role: Role }

function session(user: User) {
  const token = jwt.sign({ id: user.id, role: user.role }, config.jwtSecret, { expiresIn: '8h' });
  return { token, user: { id: user.id, name: user.name, role: user.role } };
}

// Self-registration always creates an EMPLOYEE. The role is never read from the request.
authRouter.post('/register', async (req, res) => {
  const { email, password, name } = credentials.extend({ name: z.string().trim().min(1).max(60) }).parse(req.body);
  const { rows } = await pool.query(
    `INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3)
     ON CONFLICT (email) DO NOTHING RETURNING id, name, role`,
    [email, name, await bcrypt.hash(password, 10)],
  );
  if (!rows[0]) throw new HttpError(409, 'Email already registered');
  res.status(201).json(session(rows[0]));
});

authRouter.post('/login', async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const { rows } = await pool.query('SELECT id, name, role, password_hash FROM users WHERE email = $1', [email]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) throw new HttpError(401, 'Wrong email or password');
  res.json(session(user));
});
