import { z } from 'zod';
import { USER_ROLES } from '../models/userModel.js';

export const listAuditLogsSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(120).optional(),
    action: z.string().trim().max(80).optional(),
    entityType: z.string().trim().max(60).optional(),
    actorRole: z.enum([...USER_ROLES, 'system', 'anonymous']).optional(),
    status: z.enum(['success', 'failure']).optional(),
    fromDate: z.string().trim().optional(),
    toDate: z.string().trim().optional()
  })
});
