import { AppError } from '../utils/appError.js';

export function notFoundHandler(req, res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND'));
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  let statusCode = err.statusCode || 500;
  let code = err.code || 'INTERNAL_ERROR';
  let message = err.isOperational ? err.message : 'An unexpected error occurred';

  if (err?.name === 'CastError') {
    statusCode = 400;
    code = 'INVALID_ID';
    message = 'Invalid identifier format';
  } else if (err?.code === 11000) {
    statusCode = 409;
    code = 'DUPLICATE_RECORD';
    message = 'A duplicate record already exists';
  }

  if (!err.isOperational && process.env.NODE_ENV !== 'test') {
    console.error('[CampusConnect Error]', err);
  }

  return res.status(statusCode).json({
    success: false,
    message,
    code,
    ...(err.details ? { details: err.details } : {})
  });
}
