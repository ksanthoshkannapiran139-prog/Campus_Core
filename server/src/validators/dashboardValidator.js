import { z } from 'zod';

export const ANALYTICS_RANGES = ['7d', '30d', '90d', 'all'];

export const superAdminAnalyticsSchema = z.object({
  query: z.object({
    range: z.enum(ANALYTICS_RANGES).default('30d')
  })
});
