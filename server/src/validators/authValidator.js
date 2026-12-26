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

export const updateProfileSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120)
  })
});

export const changePasswordSchema = z.object({
  body: z
    .object({
      currentPassword: z.string().min(8, 'Current password is required').max(128),
      newPassword: z
        .string()
        .min(8, 'New password must be at least 8 characters')
        .max(128)
        .regex(/[A-Za-z]/, 'New password must contain at least one letter')
        .regex(/[0-9]/, 'New password must contain at least one number')
    })
    .refine((data) => data.newPassword !== data.currentPassword, {
      message: 'New password must differ from current password',
      path: ['newPassword']
    })
});
