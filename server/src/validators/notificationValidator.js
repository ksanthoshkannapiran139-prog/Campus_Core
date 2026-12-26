import { z } from 'zod';
import { NOTIFICATION_TYPES } from '../models/notificationModel.js';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

export const listNotificationsSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(15),
    unreadOnly: z.enum(['true', 'false']).optional(),
    type: z.enum(NOTIFICATION_TYPES).optional()
  })
});

export const notificationIdParamSchema = z.object({
  params: z.object({
    id: objectIdSchema
  })
});
