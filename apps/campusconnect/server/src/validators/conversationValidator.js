import { z } from 'zod';
import { GROUP_CATEGORIES } from '../models/conversationModel.js';
import { USER_ROLES } from '../models/campusCoreModels.js';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

export const listConversationsSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(25),
    type: z.enum(['direct', 'group']).optional(),
    q: z.string().trim().max(100).optional()
  })
});

export const conversationIdParamSchema = z.object({
  params: z.object({
    id: objectIdSchema
  })
});

export const searchUsersSchema = z.object({
  query: z.object({
    q: z.string().trim().max(100).optional().default(''),
    role: z.enum(USER_ROLES).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20)
  })
});

export const createDirectConversationSchema = z.object({
  body: z.object({
    targetUserId: objectIdSchema
  })
});

export const createGroupConversationSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Group name must be at least 2 characters').max(120),
    description: z.string().trim().max(500).optional().default(''),
    groupCategory: z.enum(GROUP_CATEGORIES).default('custom'),
    department: objectIdSchema.optional().nullable(),
    section: objectIdSchema.optional().nullable(),
    batch: objectIdSchema.optional().nullable(),
    onlyAdminsCanPost: z.boolean().optional().default(false),
    memberIds: z.array(objectIdSchema).max(150).default([])
  })
});

export const updateGroupSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    onlyAdminsCanPost: z.boolean().optional(),
    avatarUrl: z.string().trim().max(300).optional()
  }).refine((v) => Object.keys(v).length > 0, { message: 'No updates provided' })
});

export const addGroupMembersSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    memberIds: z.array(objectIdSchema).min(1, 'Select at least one member').max(100)
  })
});

export const removeGroupMemberSchema = z.object({
  params: z.object({ id: objectIdSchema, userId: objectIdSchema })
});

export const updateMemberRoleSchema = z.object({
  params: z.object({ id: objectIdSchema, userId: objectIdSchema }),
  body: z.object({
    role: z.enum(['admin', 'member'])
  })
});

export const updateMemberSettingsSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    mutedUntil: z.string().datetime().nullable().optional(),
    isBlocked: z.boolean().optional()
  }).refine((v) => Object.keys(v).length > 0, { message: 'No member setting provided' })
});
