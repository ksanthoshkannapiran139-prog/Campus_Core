import { AppError } from '../utils/appError.js';

export function validateRequest(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse({
      body: req.body,
      query: req.query,
      params: req.params
    });

    if (!parsed.success) {
      const firstIssue = parsed.error.issues?.[0];
      const msg = firstIssue?.message || 'Validation error';
      return next(
        new AppError(msg, 400, 'VALIDATION_ERROR', parsed.error.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message
        })))
      );
    }

    req.validated = parsed.data;
    return next();
  };
}
