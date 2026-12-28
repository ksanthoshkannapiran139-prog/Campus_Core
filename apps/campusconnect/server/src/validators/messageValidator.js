import { z } from 'zod';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

export const listMessagesSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(30),
    before: objectIdSchema.optional()
  })
});

export const sendMessageSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    text: z.string().trim().max(4000).optional().default(''),
    attachmentIds: z.array(objectIdSchema).max(5).optional().default([]),
    replyTo: objectIdSchema.optional().nullable(),
    clientMessageId: z.string().trim().max(80).optional()
  }).refine((val) => Boolean(val.text) || (val.attachmentIds && val.attachmentIds.length > 0), {
    message: 'Message text or at least one attachment is required'
  })
});

export const messageIdParamSchema = z.object({
  params: z.object({ id: objectIdSchema })
});

export const editMessageSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    text: z.string().trim().min(1, 'Message text cannot be empty').max(4000)
  })
});

export const markReadSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    lastReadMessageId: objectIdSchema.optional()
  }).optional().default({})
});
