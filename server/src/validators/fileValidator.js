import { z } from 'zod';
import { FILE_CATEGORIES, FILE_OWNER_TYPES } from '../models/fileModel.js';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

export const fileIdParamSchema = z.object({
  params: z.object({
    id: objectIdSchema
  })
});

export const listFilesSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    search: z.string().trim().max(120).optional(),
    category: z.enum(FILE_CATEGORIES).optional(),
    ownerType: z.enum(FILE_OWNER_TYPES).optional(),
    student: objectIdSchema.optional(),
    staff: objectIdSchema.optional(),
    department: objectIdSchema.optional()
  })
});

export const uploadFileSchema = z.object({
  body: z.object({
    title: z.string().trim().min(2, 'Title must be at least 2 characters').max(160),
    description: z.string().trim().max(400).optional(),
    category: z.enum(FILE_CATEGORIES),
    ownerType: z.enum(FILE_OWNER_TYPES),
    student: objectIdSchema.optional(),
    staff: objectIdSchema.optional(),
    department: objectIdSchema.optional()
  })
});
