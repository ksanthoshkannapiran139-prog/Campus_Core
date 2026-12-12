import { z } from 'zod';

export const loginSchema = z.object({
  body: z.object({
    email: z.string().trim().email('A valid email address is required'),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128)
  })
});

export const refreshSchema = z.object({
  body: z.object({}).optional()
});
