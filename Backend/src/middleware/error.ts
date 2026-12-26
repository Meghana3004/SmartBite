import { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { HttpError } from '../lib/errors';

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) return void res.status(400).json({ error: 'Invalid input', details: err.issues });
  if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
  if (err.status >= 400 && err.status < 500) return void res.status(err.status).json({ error: 'Bad request' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
};
