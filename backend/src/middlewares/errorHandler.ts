import { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { AppError } from '../utils/errors';
import { ZodError } from 'zod';
import logger from '../utils/logger';

const DB_CONNECTION_ERROR_CODES = new Set([
  'P1000', // Authentication failed
  'P1001', // Can't reach database server
  'P1002', // Database server timed out
  'P1008', // Operations timed out
  'P1017', // Server has closed the connection
  'P2024', // Timed out fetching a new connection from the connection pool
]);

const DB_UNAVAILABLE_PATTERNS = [
  /ENOTFOUND/i,
  /ECONNREFUSED/i,
  /ETIMEDOUT/i,
  /EHOSTUNREACH/i,
  /tenant\/user .* not found/i,
  /Can't reach database server/i,
  /Connection terminated unexpectedly/i,
  /Server has closed the connection/i,
  /Error querying the database/i,
];

export const isDatabaseUnavailableError = (err: unknown): boolean => {
  if (err instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    return DB_CONNECTION_ERROR_CODES.has(err.code);
  }

  const message = err instanceof Error ? err.message : '';
  if (
    err instanceof Prisma.PrismaClientUnknownRequestError ||
    err instanceof Prisma.PrismaClientRustPanicError ||
    /prisma\./i.test(message)
  ) {
    return DB_UNAVAILABLE_PATTERNS.some((pattern) => pattern.test(message));
  }

  return DB_UNAVAILABLE_PATTERNS.some((pattern) => pattern.test(message));
};

export const errorHandler = (
  err: Error,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (err instanceof AppError) {
    logger.warn(`AppError: ${err.message}`, { statusCode: err.statusCode });
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
    });
  }

  if (err instanceof ZodError) {
    logger.warn('Validation error', { issues: err.issues });
    return res.status(400).json({
      success: false,
      message: 'Validation error',
      errors: (err as ZodError<any>).issues,
    });
  }

  if (isDatabaseUnavailableError(err)) {
    logger.error('Database unavailable', {
      name: err.name,
      message: err.message,
      path: req.originalUrl,
    });
    return res.status(503).json({
      success: false,
      code: 'SERVICE_UNAVAILABLE',
      message: 'Database is temporarily unavailable. Please try again in a few moments.',
    });
  }

  logger.error('Unhandled Exception', { message: err.message, stack: err.stack });
  const isDev = process.env.NODE_ENV === 'development';
  return res.status(500).json({
    success: false,
    message: isDev ? (err.message || 'Internal server error') : 'Internal server error',
    stack: isDev ? err.stack : undefined,
  });
};
