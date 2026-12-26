import { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { Role } from '../lib/types';
import { config } from '../config';
import { HttpError } from '../lib/errors';

export interface AuthUser { id: number; role: Role }

declare global {
  namespace Express {
    interface Request { user?: AuthUser }
  }
}

export const requireRole = (...roles: Role[]): RequestHandler => (req, _res, next) => {
  const token = req.headers.authorization?.replace(/^Bearer /, '');
  if (!token) throw new HttpError(401, 'Login required');
  try {
    const { id, role } = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as AuthUser;
    req.user = { id, role };
  } catch {
    throw new HttpError(401, 'Invalid or expired token');
  }
  if (!roles.includes(req.user.role)) throw new HttpError(403, 'Not allowed');
  next();
};
