import { z } from 'zod';
import { ACADEMIC_STATUSES, GENDERS } from '../models/studentModel.js';
import { EMPLOYMENT_STATUSES } from '../models/staffModel.js';
import { PARENT_RELATIONSHIPS } from '../models/parentModel.js';

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');
const initialPasswordSchema = z.string().min(8, 'Password must be at least 8 characters').max(128);

export const peopleIdParamSchema = z.object({
  params: z.object({ id: objectId })
});

export const csvImportSchema = z.object({
  body: z.object({
    csv: z.string().min(1, 'CSV content is required').max(2_000_000)
  })
});

export const listStaffSchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    search: z.string().trim().max(100).optional(),
    department: objectId.optional(),
    employmentStatus: z.enum(EMPLOYMENT_STATUSES).optional()
  })
});

export const createStaffSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
    email: z.string().trim().email('A valid email address is required').max(254),
    password: initialPasswordSchema,
    role: z.enum(['staff', 'hod']).default('staff'),
    employeeId: z.string().trim().min(2, 'Employee ID is required').max(30),
    department: objectId,
    designation: z.string().trim().min(2, 'Designation is required').max(100),
    qualification: z.string().trim().max(150).optional(),
    specialization: z.string().trim().max(150).optional(),
    phone: z.string().trim().max(20).optional(),
    joiningDate: z.coerce.date().optional(),
    assignedSubjects: z.array(objectId).optional(),
    employmentStatus: z.enum(EMPLOYMENT_STATUSES).default('active')
  })
});

export const attachStaffProfileSchema = z.object({
  body: z.object({
    userId: objectId,
    employeeId: z.string().trim().min(2, 'Employee ID is required').max(30),
    department: objectId,
    designation: z.string().trim().min(2, 'Designation is required').max(100),
    qualification: z.string().trim().max(150).optional(),
    specialization: z.string().trim().max(150).optional(),
    phone: z.string().trim().max(20).optional(),
    joiningDate: z.coerce.date().optional(),
    assignedSubjects: z.array(objectId).optional(),
    employmentStatus: z.enum(EMPLOYMENT_STATUSES).default('active')
  })
});

export const updateStaffSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    name: z.string().trim().min(2).max(120).optional(),
    department: objectId.optional(),
    designation: z.string().trim().min(2).max(100).optional(),
    qualification: z.string().trim().max(150).optional(),
    specialization: z.string().trim().max(150).optional(),
    phone: z.string().trim().max(20).optional(),
    joiningDate: z.coerce.date().nullable().optional(),
    assignedSubjects: z.array(objectId).optional(),
    employmentStatus: z.enum(EMPLOYMENT_STATUSES).optional()
  }).refine((data) => Object.keys(data).length > 0, 'At least one field is required')
});

export const listStudentsSchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    search: z.string().trim().max(100).optional(),
    department: objectId.optional(),
    course: objectId.optional(),
    batch: objectId.optional(),
    section: objectId.optional(),
    semester: z.coerce.number().int().min(1).max(20).optional(),
    academicStatus: z.enum(ACADEMIC_STATUSES).optional()
  })
});

export const createStudentSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
    email: z.string().trim().email('A valid email address is required').max(254),
    password: initialPasswordSchema,
    rollNumber: z.string().trim().min(2, 'Roll number is required').max(30),
    admissionNumber: z.string().trim().min(2, 'Admission number is required').max(30),
    section: objectId,
    currentSemester: z.coerce.number().int().min(1).max(20).optional(),
    dateOfBirth: z.coerce.date().optional(),
    gender: z.enum(GENDERS).optional(),
    phone: z.string().trim().max(20).optional(),
    address: z.string().trim().max(300).optional(),
    admissionDate: z.coerce.date().optional(),
    academicStatus: z.enum(ACADEMIC_STATUSES).default('active')
  })
});

export const attachStudentProfileSchema = z.object({
  body: z.object({
    userId: objectId,
    rollNumber: z.string().trim().min(2, 'Roll number is required').max(30),
    admissionNumber: z.string().trim().min(2, 'Admission number is required').max(30),
    section: objectId,
    currentSemester: z.coerce.number().int().min(1).max(20).optional(),
    dateOfBirth: z.coerce.date().optional(),
    gender: z.enum(GENDERS).optional(),
    phone: z.string().trim().max(20).optional(),
    address: z.string().trim().max(300).optional(),
    admissionDate: z.coerce.date().optional(),
    academicStatus: z.enum(ACADEMIC_STATUSES).default('active')
  })
});

export const updateStudentSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    name: z.string().trim().min(2).max(120).optional(),
    section: objectId.optional(),
    currentSemester: z.coerce.number().int().min(1).max(20).optional(),
    dateOfBirth: z.coerce.date().nullable().optional(),
    gender: z.enum(GENDERS).optional(),
    phone: z.string().trim().max(20).optional(),
    address: z.string().trim().max(300).optional(),
    admissionDate: z.coerce.date().nullable().optional(),
    academicStatus: z.enum(ACADEMIC_STATUSES).optional()
  }).refine((data) => Object.keys(data).length > 0, 'At least one field is required')
});

export const listParentsSchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    search: z.string().trim().max(100).optional(),
    verificationStatus: z.enum(['pending', 'verified', 'rejected']).optional()
  })
});

export const createParentSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
    email: z.string().trim().email('A valid email address is required').max(254),
    password: initialPasswordSchema,
    phone: z.string().trim().max(20).optional(),
    alternatePhone: z.string().trim().max(20).optional(),
    occupation: z.string().trim().max(100).optional(),
    address: z.string().trim().max(300).optional(),
    mappings: z.array(z.object({
      student: objectId,
      relationship: z.enum(PARENT_RELATIONSHIPS),
      isPrimary: z.boolean().optional()
    })).optional()
  })
});

export const updateParentSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    name: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().max(20).optional(),
    alternatePhone: z.string().trim().max(20).optional(),
    occupation: z.string().trim().max(100).optional(),
    address: z.string().trim().max(300).optional()
  }).refine((data) => Object.keys(data).length > 0, 'At least one field is required')
});

export const addParentMappingSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    student: objectId,
    relationship: z.enum(PARENT_RELATIONSHIPS),
    isPrimary: z.boolean().optional()
  })
});

export const verifyParentMappingSchema = z.object({
  params: z.object({
    id: objectId,
    mappingId: objectId
  }),
  body: z.object({
    verificationStatus: z.enum(['verified', 'rejected']),
    remarks: z.string().trim().max(250).optional()
  })
});
