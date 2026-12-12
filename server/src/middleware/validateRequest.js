import { AppError } from '../utils/appError.js';

export function validateRequest(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse({
      body: req.body,
      params: req.params,
      query: req.query
    });

    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => issue.message).join(', ');
      return next(new AppError(message, 400, 'VALIDATION_ERROR'));
    }

    req.validated = parsed.data;
    next();
  };
}
