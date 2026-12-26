import { z } from 'zod';

export const SEARCHABLE_ENTITY_TYPES = ['students', 'staff', 'departments', 'courses', 'subjects'];

export const globalSearchSchema = z.object({
  query: z.object({
    q: z
      .string({ required_error: 'Search query (q) is required' })
      .trim()
      .min(2, 'Search query must be at least 2 characters')
      .max(100, 'Search query cannot exceed 100 characters'),
    types: z
      .string()
      .trim()
      .optional()
      .refine(
        (value) => {
          if (!value) return true;
          const requested = value
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);
          return requested.length > 0 && requested.every((t) => SEARCHABLE_ENTITY_TYPES.includes(t));
        },
        {
          message: `types must be a comma-separated subset of: ${SEARCHABLE_ENTITY_TYPES.join(', ')}`
        }
      ),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(20).default(5)
  })
});
