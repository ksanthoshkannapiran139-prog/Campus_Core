import { z } from 'zod';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

export const attachmentIdParamSchema = z.object({
  params: z.object({
    id: objectIdSchema
  })
});

export const listConversationAttachmentsSchema = z.object({
  params: z.object({
    id: objectIdSchema
  }),
  query: z.object({
    kind: z.enum(['all', 'image', 'pdf', 'document', 'audio']).default('all'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(24)
  })
});
