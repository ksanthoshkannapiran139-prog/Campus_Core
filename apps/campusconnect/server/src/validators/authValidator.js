import { z } from 'zod';

export const exchangeTokenSchema = z.object({
  body: z.object({
    handoffCode: z.string().trim().min(10).max(256).optional()
  }).optional().default({})
});

export const updatePreferencesSchema = z.object({
  body: z.object({
    muteNotifications: z.boolean().optional(),
    showReadReceipts: z.boolean().optional(),
    showOnlineStatus: z.boolean().optional(),
    desktopAlerts: z.boolean().optional()
  }).refine((val) => Object.keys(val).length > 0, {
    message: 'At least one preference field is required'
  })
});
