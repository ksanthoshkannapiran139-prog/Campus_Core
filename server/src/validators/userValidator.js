import { z } from 'zod';
import { USER_ROLES } from '../models/userModel.js';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

export const listUsersSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(120).optional(),
    role: z.enum(USER_ROLES).optional(),
    isActive: z.enum(['true', 'false']).optional()
  })
});

export const getUserByIdSchema = z.object({
  params: z.object({ id: objectIdSchema })
});

export const createUserSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
    email: z.string().trim().email('Valid email address is required'),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    role: z.enum(USER_ROLES),
    isActive: z.boolean().optional()
  })
});

export const updateUserSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z
    .object({
      name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120).optional(),
      role: z.enum(USER_ROLES).optional(),
      isActive: z.boolean().optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided to update'
    })
});

export const updateUserStatusSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    isActive: z.boolean()
  })
});
