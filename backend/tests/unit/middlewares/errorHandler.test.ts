import { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { errorHandler, isDatabaseUnavailableError } from '../../../src/middlewares/errorHandler';
import { AppError } from '../../../src/utils/errors';

jest.mock('../../../src/utils/logger', () => ({
  __esModule: true,
  default: {
    warn: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  },
}));

const createMockResponse = () => {
  const res = {} as Response;
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe('errorHandler', () => {
  const req = { originalUrl: '/api/auth/login' } as Request;
  const next = jest.fn() as NextFunction;

  it('returns 503 SERVICE_UNAVAILABLE for PrismaClientInitializationError', () => {
    const res = createMockResponse();
    const err = new Prisma.PrismaClientInitializationError(
      'Invalid prisma.user.findUnique() invocation: Error querying the database: FATAL: (ENOTFOUND) tenant/user postgxxxxxxxxxxxxx not found',
      '5.22.0'
    );

    errorHandler(err, req, res, next);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      code: 'SERVICE_UNAVAILABLE',
      message: 'Database is temporarily unavailable. Please try again in a few moments.',
    });
  });

  it('returns 503 SERVICE_UNAVAILABLE for Prisma P1001 known request error', () => {
    const res = createMockResponse();
    const err = new Prisma.PrismaClientKnownRequestError("Can't reach database server", {
      code: 'P1001',
      clientVersion: '5.22.0',
    });

    errorHandler(err, req, res, next);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        code: 'SERVICE_UNAVAILABLE',
      })
    );
  });

  it('detects ENOTFOUND tenant/user errors wrapped in generic Error', () => {
    const err = new Error(
      'Invalid prisma.user.findUnique() invocation: Error querying the database: FATAL: (ENOTFOUND) tenant/user postgxxxxxxxxxxxxx not found'
    );
    expect(isDatabaseUnavailableError(err)).toBe(true);
  });

  it('preserves AppError status and message', () => {
    const res = createMockResponse();
    const err = new AppError(401, 'Invalid credentials');

    errorHandler(err, req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: 'Invalid credentials',
    });
  });
});
