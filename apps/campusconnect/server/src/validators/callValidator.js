import { z } from 'zod';
import { CALL_TYPES } from '../models/callSessionModel.js';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

export const callIdParamSchema = z.object({
  params: z.object({
    id: objectIdSchema
  })
});

export const listCallsSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    conversationId: objectIdSchema.optional()
  })
});

export const createCallSchema = z.object({
  body: z.object({
    conversationId: objectIdSchema,
    callType: z.enum(CALL_TYPES).default('audio')
  })
});

export const endCallSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    reason: z.string().trim().max(120).optional().default('ended')
  }).optional().default({})
});
