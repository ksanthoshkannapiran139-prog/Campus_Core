import { z } from 'zod';
import { ATTENDANCE_STATUSES } from '../models/attendanceModel.js';
import { CALENDAR_EVENT_TYPES } from '../models/academicEventModel.js';
import { EXAMINATION_STATUSES, EXAMINATION_TYPES } from '../models/examinationModel.js';
import { DAYS_OF_WEEK } from '../models/timetableModel.js';
import { USER_ROLES } from '../models/userModel.js';
import { ASSESSMENT_MAX_MARKS, ASSESSMENT_TYPES } from '../utils/gradeCalculator.js';

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');
const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const step3IdParamSchema = z.object({
  params: z.object({ id: objectId })
});

// Timetable
export const listTimetablesSchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    academicYear: z.string().trim().max(20).optional(),
    department: objectId.optional(),
    course: objectId.optional(),
    batch: objectId.optional(),
    section: objectId.optional(),
    faculty: objectId.optional(),
    dayOfWeek: z.enum(DAYS_OF_WEEK).optional(),
    isActive: z.enum(['true', 'false']).optional()
  })
});

export const createTimetableSchema = z.object({
  body: z.object({
    academicYear: z.string().trim().min(4).max(20),
    section: objectId,
    subject: objectId,
    faculty: objectId,
    dayOfWeek: z.enum(DAYS_OF_WEEK),
    periodNumber: z.coerce.number().int().min(1).max(12),
    startTime: z.string().regex(timeRegex, 'Start time must be HH:MM (24-hour)'),
    endTime: z.string().regex(timeRegex, 'End time must be HH:MM (24-hour)'),
    room: z.string().trim().max(50).optional(),
    isActive: z.boolean().optional()
  }).refine((data) => data.endTime > data.startTime, {
    message: 'End time must be after start time'
  })
});

export const updateTimetableSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    academicYear: z.string().trim().min(4).max(20).optional(),
    section: objectId.optional(),
    subject: objectId.optional(),
    faculty: objectId.optional(),
    dayOfWeek: z.enum(DAYS_OF_WEEK).optional(),
    periodNumber: z.coerce.number().int().min(1).max(12).optional(),
    startTime: z.string().regex(timeRegex, 'Start time must be HH:MM (24-hour)').optional(),
    endTime: z.string().regex(timeRegex, 'End time must be HH:MM (24-hour)').optional(),
    room: z.string().trim().max(50).optional(),
    isActive: z.boolean().optional()
  }).refine((data) => Object.keys(data).length > 0, 'At least one field is required')
});

// Attendance
export const listAttendanceSchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    department: objectId.optional(),
    section: objectId.optional(),
    subject: objectId.optional(),
    date: z.string().optional(),
    fromDate: z.string().optional(),
    toDate: z.string().optional(),
    isLocked: z.enum(['true', 'false']).optional()
  })
});

export const attendanceSummarySchema = z.object({
  query: z.object({
    student: objectId.optional(),
    section: objectId.optional(),
    subject: objectId.optional(),
    fromDate: z.string().optional(),
    toDate: z.string().optional()
  })
});

export const createAttendanceSchema = z.object({
  body: z.object({
    date: z.coerce.date(),
    section: objectId,
    subject: objectId,
    periodNumber: z.coerce.number().int().min(1).max(12),
    records: z.array(z.object({
      student: objectId,
      status: z.enum(ATTENDANCE_STATUSES),
      remarks: z.string().trim().max(200).optional()
    })).min(1, 'At least one student attendance record is required')
  })
});

export const updateAttendanceSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    records: z.array(z.object({
      student: objectId,
      status: z.enum(ATTENDANCE_STATUSES),
      remarks: z.string().trim().max(200).optional()
    })).min(1, 'At least one student attendance record is required')
  })
});

export const lockAttendanceSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    isLocked: z.boolean()
  })
});

// Examinations
export const listExaminationsSchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    search: z.string().trim().max(100).optional(),
    department: objectId.optional(),
    course: objectId.optional(),
    batch: objectId.optional(),
    semester: z.coerce.number().int().min(1).max(20).optional(),
    status: z.enum(EXAMINATION_STATUSES).optional(),
    examType: z.enum(EXAMINATION_TYPES).optional()
  })
});

export const createExaminationSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(150),
    code: z.string().trim().min(2).max(30),
    examType: z.enum(EXAMINATION_TYPES).default('semester_compiled'),
    academicYear: z.string().trim().min(4).max(20),
    batch: objectId,
    semester: z.coerce.number().int().min(1).max(20),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    status: z.enum(EXAMINATION_STATUSES).default('scheduled'),
    requireInternalAssessmentPass: z.boolean().default(false),
    schedules: z.array(z.object({
      subject: objectId,
      examDate: z.coerce.date().optional(),
      startTime: z.string().regex(timeRegex).optional(),
      endTime: z.string().regex(timeRegex).optional(),
      room: z.string().trim().max(50).optional()
    })).min(1, 'At least one subject schedule is required')
  }).refine((data) => data.endDate >= data.startDate, {
    message: 'End date must be on or after start date'
  })
});

export const updateExaminationSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    name: z.string().trim().min(2).max(150).optional(),
    status: z.enum(EXAMINATION_STATUSES).optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
    requireInternalAssessmentPass: z.boolean().optional(),
    schedules: z.array(z.object({
      subject: objectId,
      examDate: z.coerce.date().optional(),
      startTime: z.string().regex(timeRegex).optional(),
      endTime: z.string().regex(timeRegex).optional(),
      room: z.string().trim().max(50).optional()
    })).min(1).optional()
  }).refine((data) => Object.keys(data).length > 0, 'At least one field is required')
});

// Results & Marks (decimals allowed; max 75 per individual assessment)
export const listResultsSchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    examination: objectId.optional(),
    student: objectId.optional(),
    section: objectId.optional(),
    isPublished: z.enum(['true', 'false']).optional()
  })
});

const marksEntryItemSchema = z.object({
  student: objectId,
  marks: z.coerce.number().min(0).max(ASSESSMENT_MAX_MARKS).nullable().optional(),
  isAbsent: z.boolean().default(false)
}).refine((item) => item.isAbsent || (item.marks !== null && item.marks !== undefined), {
  message: 'Marks value is required when student is not marked absent'
});

export const manualMarksEntrySchema = z.object({
  body: z.object({
    examination: objectId,
    subject: objectId,
    section: objectId.optional(),
    assessmentType: z.enum(ASSESSMENT_TYPES),
    confirmOverwrite: z.boolean().default(false),
    entries: z.array(marksEntryItemSchema).min(1, 'At least one marks entry is required')
  })
});

export const marksTemplateQuerySchema = z.object({
  query: z.object({
    examinationId: objectId,
    subjectId: objectId,
    sectionId: objectId.optional(),
    assessmentType: z.enum(ASSESSMENT_TYPES)
  })
});

export const excelImportPreviewSchema = z.object({
  body: z.object({
    examinationId: objectId,
    subjectId: objectId,
    sectionId: objectId.optional(),
    assessmentType: z.enum(ASSESSMENT_TYPES)
  })
});

export const excelImportConfirmSchema = z.object({
  body: z.object({
    examinationId: objectId,
    subjectId: objectId,
    sectionId: objectId.optional(),
    assessmentType: z.enum(ASSESSMENT_TYPES),
    confirmOverwrite: z.preprocess(
      (val) => val === true || val === 'true',
      z.boolean().default(false)
    )
  })
});

export const publishExamResultsSchema = z.object({
  params: z.object({ examId: objectId })
});

// Academic Calendar
export const listCalendarSchema = z.object({
  query: z.object({
    page: z.string().optional(),
    limit: z.string().optional(),
    eventType: z.enum(CALENDAR_EVENT_TYPES).optional(),
    department: objectId.optional(),
    fromDate: z.string().optional(),
    toDate: z.string().optional(),
    academicYear: z.string().trim().max(20).optional()
  })
});

export const createCalendarSchema = z.object({
  body: z.object({
    title: z.string().trim().min(2).max(150),
    description: z.string().trim().max(1000).optional(),
    eventType: z.enum(CALENDAR_EVENT_TYPES),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    academicYear: z.string().trim().min(4).max(20),
    department: objectId.nullable().optional(),
    targetRoles: z.array(z.enum(USER_ROLES)).min(1).optional(),
    isAllDay: z.boolean().optional()
  }).refine((data) => data.endDate >= data.startDate, {
    message: 'End date must be on or after start date'
  })
});

export const updateCalendarSchema = z.object({
  params: z.object({ id: objectId }),
  body: z.object({
    title: z.string().trim().min(2).max(150).optional(),
    description: z.string().trim().max(1000).optional(),
    eventType: z.enum(CALENDAR_EVENT_TYPES).optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
    academicYear: z.string().trim().min(4).max(20).optional(),
    department: objectId.nullable().optional(),
    targetRoles: z.array(z.enum(USER_ROLES)).min(1).optional(),
    isAllDay: z.boolean().optional()
  }).refine((data) => Object.keys(data).length > 0, 'At least one field is required')
});
