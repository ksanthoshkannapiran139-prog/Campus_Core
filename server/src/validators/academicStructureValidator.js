import { z } from 'zod';
import { DEGREE_TYPES } from '../models/courseModel.js';
import { SUBJECT_TYPES } from '../models/subjectModel.js';

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

const baseListQuery = z.object({
  page: z.string().optional(),
  limit: z.string().optional(),
  search: z.string().trim().max(100).optional(),
  isActive: z.enum(['true', 'false']).optional()
});

export const idParamSchema = z.object({
  params: z.object({ id: objectId })
});

export const listDepartmentsSchema = z.object({
  query: baseListQuery
});

export const createDepartmentSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Department name must be at least 2 characters').max(150),
    code: z.string().trim().min(2, 'Department code must be at least 2 characters').max(20),
    description: z.string().trim().max(500).optional(),
    isActive: z.boolean().optional()
  })
});

export const updateDepartmentSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    name: z.string().trim().min(2).max(150).optional(),
    code: z.string().trim().min(2).max(20).optional(),
    hod: objectId.nullable().optional(),
    description: z.string().trim().max(500).optional(),
    isActive: z.boolean().optional()
  }).refine((data) => Object.keys(data).length > 0, 'At least one field is required')
});

export const listCoursesSchema = z.object({
  query: baseListQuery.extend({
    department: objectId.optional(),
    degreeType: z.enum(DEGREE_TYPES).optional()
  })
});

export const createCourseSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Course name must be at least 2 characters').max(150),
    code: z.string().trim().min(2, 'Course code must be at least 2 characters').max(20),
    department: objectId,
    degreeType: z.enum(DEGREE_TYPES).default('UG'),
    durationYears: z.coerce.number().int().min(1).max(10),
    totalSemesters: z.coerce.number().int().min(1).max(20),
    description: z.string().trim().max(500).optional(),
    isActive: z.boolean().optional()
  })
});

export const updateCourseSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    name: z.string().trim().min(2).max(150).optional(),
    code: z.string().trim().min(2).max(20).optional(),
    department: objectId.optional(),
    degreeType: z.enum(DEGREE_TYPES).optional(),
    durationYears: z.coerce.number().int().min(1).max(10).optional(),
    totalSemesters: z.coerce.number().int().min(1).max(20).optional(),
    description: z.string().trim().max(500).optional(),
    isActive: z.boolean().optional()
  }).refine((data) => Object.keys(data).length > 0, 'At least one field is required')
});

export const listBatchesSchema = z.object({
  query: baseListQuery.extend({
    course: objectId.optional(),
    startYear: z.coerce.number().int().min(1990).max(2100).optional()
  })
});

export const createBatchSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Batch name must be at least 2 characters').max(60),
    course: objectId,
    startYear: z.coerce.number().int().min(1990).max(2100),
    endYear: z.coerce.number().int().min(1990).max(2110),
    currentSemester: z.coerce.number().int().min(1).max(20).default(1),
    isActive: z.boolean().optional()
  }).refine((data) => data.endYear >= data.startYear, {
    message: 'End year must be greater than or equal to start year'
  })
});

export const updateBatchSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    name: z.string().trim().min(2).max(60).optional(),
    course: objectId.optional(),
    startYear: z.coerce.number().int().min(1990).max(2100).optional(),
    endYear: z.coerce.number().int().min(1990).max(2110).optional(),
    currentSemester: z.coerce.number().int().min(1).max(20).optional(),
    isActive: z.boolean().optional()
  }).refine((data) => Object.keys(data).length > 0, 'At least one field is required')
});

export const listSubjectsSchema = z.object({
  query: baseListQuery.extend({
    department: objectId.optional(),
    course: objectId.optional(),
    semester: z.coerce.number().int().min(1).max(20).optional(),
    type: z.enum(SUBJECT_TYPES).optional()
  })
});

export const createSubjectSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Subject name must be at least 2 characters').max(150),
    code: z.string().trim().min(2, 'Subject code must be at least 2 characters').max(20),
    department: objectId,
    course: objectId,
    semester: z.coerce.number().int().min(1).max(20),
    credits: z.coerce.number().min(0).max(20),
    type: z.enum(SUBJECT_TYPES).default('theory'),
    maxMarks: z.coerce.number().min(1).max(1000).default(100),
    passMarks: z.coerce.number().min(0).max(1000).default(30),
    isActive: z.boolean().optional()
  }).refine((data) => data.passMarks <= data.maxMarks, {
    message: 'Pass marks cannot exceed maximum marks'
  })
});

export const updateSubjectSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    name: z.string().trim().min(2).max(150).optional(),
    code: z.string().trim().min(2).max(20).optional(),
    department: objectId.optional(),
    course: objectId.optional(),
    semester: z.coerce.number().int().min(1).max(20).optional(),
    credits: z.coerce.number().min(0).max(20).optional(),
    type: z.enum(SUBJECT_TYPES).optional(),
    maxMarks: z.coerce.number().min(1).max(1000).optional(),
    passMarks: z.coerce.number().min(0).max(1000).optional(),
    isActive: z.boolean().optional()
  }).refine((data) => Object.keys(data).length > 0, 'At least one field is required')
});

export const listSectionsSchema = z.object({
  query: baseListQuery.extend({
    department: objectId.optional(),
    course: objectId.optional(),
    batch: objectId.optional(),
    semester: z.coerce.number().int().min(1).max(20).optional()
  })
});

export const createSectionSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Section name is required').max(30),
    batch: objectId,
    semester: z.coerce.number().int().min(1).max(20),
    classAdvisor: objectId.nullable().optional(),
    capacity: z.coerce.number().int().min(1).max(500).default(60),
    room: z.string().trim().max(50).optional(),
    isActive: z.boolean().optional()
  })
});

export const updateSectionSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    name: z.string().trim().min(1).max(30).optional(),
    batch: objectId.optional(),
    semester: z.coerce.number().int().min(1).max(20).optional(),
    classAdvisor: objectId.nullable().optional(),
    capacity: z.coerce.number().int().min(1).max(500).optional(),
    room: z.string().trim().max(50).optional(),
    isActive: z.boolean().optional()
  }).refine((data) => Object.keys(data).length > 0, 'At least one field is required')
});
