import { z } from 'zod';
import { INVOICE_STATUSES } from '../models/feeInvoiceModel.js';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

export const idParamSchema = z.object({
  params: z.object({ id: objectIdSchema })
});

export const listFeeCategoriesSchema = z.object({
  query: z.object({
    isActive: z.enum(['true', 'false']).optional()
  })
});

export const feeSummaryQuerySchema = z.object({
  query: z.object({
    department: objectIdSchema.optional(),
    course: objectIdSchema.optional(),
    academicYear: z.string().trim().max(20).optional()
  })
});

export const createFeeCategorySchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100),
    code: z.string().trim().min(2).max(20),
    description: z.string().trim().max(300).optional(),
    isActive: z.boolean().optional()
  })
});

export const updateFeeCategorySchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z
    .object({
      name: z.string().trim().min(2).max(100).optional(),
      description: z.string().trim().max(300).optional(),
      isActive: z.boolean().optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided'
    })
});

const structureItemSchema = z.object({
  category: objectIdSchema,
  amount: z.coerce.number().min(0, 'Amount must be 0 or greater'),
  description: z.string().trim().max(200).optional()
});

export const listFeeStructuresSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(100).optional(),
    course: objectIdSchema.optional(),
    department: objectIdSchema.optional(),
    academicYear: z.string().trim().max(20).optional(),
    isActive: z.enum(['true', 'false']).optional()
  })
});

export const createFeeStructureSchema = z.object({
  body: z.object({
    code: z.string().trim().min(2).max(30),
    name: z.string().trim().min(2).max(140),
    academicYear: z.string().trim().min(4).max(20),
    course: objectIdSchema,
    batch: objectIdSchema.optional().nullable(),
    semester: z.coerce.number().int().min(1).max(20).optional().nullable(),
    defaultDueDate: z.string().trim().optional().nullable(),
    items: z.array(structureItemSchema).min(1, 'At least one fee item is required'),
    isActive: z.boolean().optional()
  })
});

export const updateFeeStructureSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z
    .object({
      name: z.string().trim().min(2).max(140).optional(),
      academicYear: z.string().trim().min(4).max(20).optional(),
      semester: z.coerce.number().int().min(1).max(20).optional().nullable(),
      defaultDueDate: z.string().trim().optional().nullable(),
      items: z.array(structureItemSchema).min(1).optional(),
      isActive: z.boolean().optional()
    })
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided'
    })
});

const customLineItemSchema = z.object({
  category: objectIdSchema.optional().nullable(),
  label: z.string().trim().min(2).max(120),
  amount: z.coerce.number().min(0)
});

export const createInvoiceSchema = z.object({
  body: z
    .object({
      student: objectIdSchema,
      feeStructure: objectIdSchema.optional(),
      academicYear: z.string().trim().min(4).max(20).optional(),
      semester: z.coerce.number().int().min(1).max(20).optional(),
      dueDate: z.string().trim().min(4, 'Due date is required'),
      lineItems: z.array(customLineItemSchema).min(1).optional(),
      notes: z.string().trim().max(400).optional()
    })
    .refine((data) => Boolean(data.feeStructure) || (data.lineItems && data.lineItems.length > 0), {
      message: 'Either a fee structure or custom line items must be provided'
    })
});

export const bulkCreateInvoicesSchema = z.object({
  body: z.object({
    feeStructure: objectIdSchema,
    batch: objectIdSchema,
    section: objectIdSchema.optional(),
    semester: z.coerce.number().int().min(1).max(20).optional(),
    dueDate: z.string().trim().min(4, 'Due date is required'),
    notes: z.string().trim().max(400).optional()
  })
});

export const applyWaiverSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    amount: z.coerce.number().positive('Waiver amount must be greater than 0'),
    reason: z.string().trim().min(3, 'Waiver reason is required').max(300)
  })
});

export const cancelInvoiceSchema = z.object({
  params: z.object({ id: objectIdSchema }),
  body: z.object({
    reason: z.string().trim().max(300).optional()
  })
});

export const listInvoicesSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().trim().max(100).optional(),
    student: objectIdSchema.optional(),
    department: objectIdSchema.optional(),
    course: objectIdSchema.optional(),
    batch: objectIdSchema.optional(),
    academicYear: z.string().trim().max(20).optional(),
    status: z.enum(INVOICE_STATUSES).optional(),
    overdueOnly: z.enum(['true', 'false']).optional()
  })
});
