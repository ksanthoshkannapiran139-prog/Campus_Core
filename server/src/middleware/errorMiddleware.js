export function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    message: 'API route not found',
    code: 'NOT_FOUND'
  });
}

export function errorHandler(error, req, res, next) {
  const statusCode = error.statusCode || 500;
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    console.error(error);
  }

  res.status(statusCode).json({
    success: false,
    message: statusCode === 500 && isProduction ? 'An unexpected error occurred' : error.message,
    code: error.code || 'INTERNAL_ERROR'
  });
}
