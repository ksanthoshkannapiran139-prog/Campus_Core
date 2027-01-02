import crypto from 'crypto';
import { z } from 'zod';
import { Student, ACADEMIC_STATUSES, GENDERS } from '../models/studentModel.js';
import { Section } from '../models/sectionModel.js';
import { Course } from '../models/courseModel.js';
import { Department } from '../models/departmentModel.js';
import { Batch } from '../models/batchModel.js';
import { Timetable } from '../models/timetableModel.js';
import { User } from '../models/userModel.js';
import { AppError } from '../utils/appError.js';
import { parseCsv, serializeCsv } from '../utils/csvUtils.js';
import {
  buildStudentImportTemplateBuffer,
  parseStudentImportWorkbook
} from '../utils/peopleExcelUtils.js';
import { escapeRegex } from '../utils/pagination.js';
import {
  emptyPaginated,
  findOrFail,
  listPaginated,
  rethrowDuplicateError
} from '../utils/mongooseUtils.js';
import { getAcademicScope, getHodDepartmentId } from '../utils/scopeUtils.js';
import { recordAuditLog } from './auditService.js';
import { createUserWithProfile } from './userOnboardingService.js';
import { createStudentSchema } from '../validators/peopleValidator.js';

const STUDENT_POPULATE = [
  { path: 'user', select: 'name email role isActive lastLoginAt' },
  { path: 'department', select: 'name code' },
  { path: 'course', select: 'name code totalSemesters' },
  { path: 'batch', select: 'name startYear endYear' },
  { path: 'section', select: 'name semester room' }
];

async function resolveSectionHierarchy(sectionId, requestedSemester) {
  const section = await findOrFail(Section, sectionId, 'Section');
  const course = await findOrFail(Course, section.course, 'Course');

  const currentSemester = requestedSemester ?? section.semester;
  if (currentSemester > course.totalSemesters) {
    throw new AppError(
      `Current semester cannot exceed course total semesters (${course.totalSemesters})`,
      400,
      'VALIDATION_ERROR'
    );
  }

  return {
    section: section._id,
    batch: section.batch,
    course: section.course,
    department: section.department,
    currentSemester
  };
}

async function resolveStaffAllowedSectionIds(scope) {
  const allowedSectionIds = new Set(scope.advisedSectionIds || []);

  if (scope.staffId && scope.assignedSubjectIds?.length > 0) {
    const taughtEntries = await Timetable.find({
      faculty: scope.staffId,
      isActive: true,
      subject: { $in: scope.assignedSubjectIds }
    })
      .select('section')
      .lean();

    for (const entry of taughtEntries) {
      if (entry.section) {
        allowedSectionIds.add(entry.section.toString());
      }
    }
  }

  return [...allowedSectionIds];
}

async function resolveStaffStudentFilter(scope) {
  const allowedSectionIds = await resolveStaffAllowedSectionIds(scope);
  if (allowedSectionIds.length === 0) return null;
  return { section: { $in: allowedSectionIds } };
}

async function buildStudentFilter(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return null;

  const filter = {};
  if (query.department) filter.department = query.department;
  if (query.course) filter.course = query.course;
  if (query.batch) filter.batch = query.batch;
  if (query.section) filter.section = query.section;
  if (query.semester !== undefined) filter.currentSemester = Number(query.semester);
  if (query.academicStatus) filter.academicStatus = query.academicStatus;

  if (scope.type === 'department') {
    if (query.department && query.department !== scope.departmentId) {
      return null;
    }
    filter.department = scope.departmentId;
  } else if (scope.type === 'students') {
    filter._id = { $in: scope.studentIds };
  } else if (scope.type === 'staff') {
    const staffClause = await resolveStaffStudentFilter(scope);
    if (!staffClause) return null;
    Object.assign(filter, staffClause);
  }

  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    const matchedUsers = await User.find({
      role: 'student',
      $or: [{ name: regex }, { email: regex }]
    }).select('_id').lean();
    const searchCondition = {
      $or: [
        { rollNumber: regex },
        { admissionNumber: regex },
        { user: { $in: matchedUsers.map((u) => u._id) } }
      ]
    };

    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, searchCondition];
      delete filter.$or;
    } else {
      filter.$or = searchCondition.$or;
    }
  }

  return filter;
}

export async function listStudents(query, user) {
  const filter = await buildStudentFilter(query, user);
  if (!filter) return emptyPaginated(query);

  return listPaginated(Student, filter, query, {
    sort: { rollNumber: 1 },
    populate: STUDENT_POPULATE
  });
}

export async function getMyStudentProfile(user) {
  const student = await Student.findOne({ user: user._id }).populate(STUDENT_POPULATE);
  if (!student) {
    throw new AppError('Student profile not found for this account', 404, 'NOT_FOUND');
  }
  return student;
}

export async function getStudentById(id, user) {
  const student = await Student.findById(id).populate(STUDENT_POPULATE);
  if (!student) {
    throw new AppError('Student not found', 404, 'NOT_FOUND');
  }

  const scope = await getAcademicScope(user);
  const deptId = student.department?._id?.toString() || student.department?.toString();

  if (scope.type === 'empty') {
    throw new AppError('You do not have permission to view this student', 403, 'FORBIDDEN');
  }
  if (scope.type === 'department' && deptId !== scope.departmentId) {
    throw new AppError('You do not have permission to view this student', 403, 'FORBIDDEN');
  }
  if (scope.type === 'students' && !scope.studentIds.includes(id)) {
    throw new AppError('You do not have permission to view this student', 403, 'FORBIDDEN');
  }
  if (scope.type === 'staff') {
    const secId = student.section?._id?.toString() || student.section?.toString();
    const allowedSectionIds = await resolveStaffAllowedSectionIds(scope);
    if (!allowedSectionIds.includes(secId)) {
      throw new AppError('You do not have permission to view this student', 403, 'FORBIDDEN');
    }
  }

  return student;
}

export async function createStudent(payload) {
  const hierarchy = await resolveSectionHierarchy(payload.section, payload.currentSemester);
  const rollNumber = payload.rollNumber.toUpperCase();
  const admissionNumber = payload.admissionNumber.toUpperCase();

  const duplicate = await Student.exists({
    $or: [{ rollNumber }, { admissionNumber }]
  });
  if (duplicate) {
    throw new AppError('A student with this roll number or admission number already exists', 409, 'DUPLICATE_RESOURCE');
  }

  const { profile } = await createUserWithProfile(
    {
      name: payload.name,
      email: payload.email,
      password: payload.password,
      role: 'student'
    },
    async (user) => {
      try {
        return await Student.create({
          user: user._id,
          rollNumber,
          admissionNumber,
          ...hierarchy,
          dateOfBirth: payload.dateOfBirth || null,
          gender: payload.gender || '',
          phone: payload.phone || '',
          address: payload.address || '',
          admissionDate: payload.admissionDate || null,
          academicStatus: payload.academicStatus || 'active'
        });
      } catch (error) {
        rethrowDuplicateError(
          error,
          'A student with this roll number or admission number already exists'
        );
      }
    }
  );

  return Student.findById(profile._id).populate(STUDENT_POPULATE);
}

export async function attachStudentProfile(payload, actor = null, req = null) {
  const user = await findOrFail(User, payload.userId, 'User');
  if (user.role !== 'student') {
    throw new AppError(
      `Cannot attach a student profile to user with role '${user.role}'`,
      400,
      'VALIDATION_ERROR'
    );
  }

  const existingProfile = await Student.exists({ user: user._id });
  if (existingProfile) {
    throw new AppError('A student profile already exists for this user', 409, 'DUPLICATE_RESOURCE');
  }

  const hierarchy = await resolveSectionHierarchy(payload.section, payload.currentSemester);
  const rollNumber = payload.rollNumber.toUpperCase();
  const admissionNumber = payload.admissionNumber.toUpperCase();

  const duplicate = await Student.exists({
    $or: [{ rollNumber }, { admissionNumber }]
  });
  if (duplicate) {
    throw new AppError('A student with this roll number or admission number already exists', 409, 'DUPLICATE_RESOURCE');
  }

  let profile;
  try {
    profile = await Student.create({
      user: user._id,
      rollNumber,
      admissionNumber,
      ...hierarchy,
      dateOfBirth: payload.dateOfBirth || null,
      gender: payload.gender || '',
      phone: payload.phone || '',
      address: payload.address || '',
      admissionDate: payload.admissionDate || null,
      academicStatus: payload.academicStatus || 'active'
    });
  } catch (error) {
    rethrowDuplicateError(
      error,
      'A student profile already exists for this user, roll number, or admission number'
    );
  }

  await recordAuditLog({
    actor,
    action: 'student.profile_attach',
    entityType: 'Student',
    entityId: profile._id.toString(),
    summary: `Attached student profile ${rollNumber} to ${user.email}`,
    metadata: {
      userId: user._id.toString(),
      rollNumber,
      admissionNumber,
      sectionId: hierarchy.section.toString()
    },
    req
  });

  return Student.findById(profile._id).populate(STUDENT_POPULATE);
}

export async function updateStudent(id, payload, user) {
  const student = await findOrFail(Student, id, 'Student');

  if (user?.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (student.department.toString() !== hodDeptId) {
      throw new AppError('HOD can only update students within their assigned department', 403, 'FORBIDDEN');
    }
  }

  let hierarchy = {};
  if (payload.section || payload.currentSemester !== undefined) {
    hierarchy = await resolveSectionHierarchy(
      payload.section || student.section,
      payload.currentSemester ?? student.currentSemester
    );
    if (user?.role === 'hod') {
      const hodDeptId = await getHodDepartmentId(user);
      if (hierarchy.department.toString() !== hodDeptId) {
        throw new AppError('HOD cannot transfer a student to another department', 403, 'FORBIDDEN');
      }
    }
  }

  if (payload.name) {
    await User.updateOne({ _id: student.user }, { $set: { name: payload.name } });
  }

  const { name, ...profileUpdates } = payload;
  Object.assign(student, profileUpdates, hierarchy);
  await student.save();

  return Student.findById(student._id).populate(STUDENT_POPULATE);
}

export async function exportStudentsCsv(query, user) {
  const filter = await buildStudentFilter(query, user);
  const items = filter
    ? await Student.find(filter).sort({ rollNumber: 1 }).populate(STUDENT_POPULATE).lean()
    : [];

  const headers = [
    'rollNumber',
    'admissionNumber',
    'name',
    'email',
    'departmentCode',
    'courseCode',
    'batchName',
    'sectionName',
    'currentSemester',
    'phone',
    'academicStatus'
  ];

  const rows = items.map((item) => ({
    rollNumber: item.rollNumber,
    admissionNumber: item.admissionNumber,
    name: item.user?.name || '',
    email: item.user?.email || '',
    departmentCode: item.department?.code || '',
    courseCode: item.course?.code || '',
    batchName: item.batch?.name || '',
    sectionName: item.section?.name || '',
    currentSemester: item.currentSemester,
    phone: item.phone || '',
    academicStatus: item.academicStatus
  }));

  return serializeCsv(headers, rows);
}

export async function importStudentsCsv(csvText) {
  let parsed;
  try {
    parsed = parseCsv(csvText);
  } catch (error) {
    throw new AppError(error.message, 400, 'VALIDATION_ERROR');
  }

  const requiredHeaders = [
    'name',
    'email',
    'password',
    'rollNumber',
    'admissionNumber',
    'courseCode',
    'batchName',
    'sectionName',
    'semester'
  ];
  const missingHeaders = requiredHeaders.filter((h) => !parsed.headers.includes(h));
  if (missingHeaders.length > 0 || parsed.rows.length === 0) {
    throw new AppError(
      missingHeaders.length > 0
        ? `Missing required CSV headers: ${missingHeaders.join(', ')}`
        : 'CSV file contains no data rows',
      400,
      'VALIDATION_ERROR'
    );
  }

  const [courses, batches, sections] = await Promise.all([
    Course.find({}).select('_id code').lean(),
    Batch.find({}).select('_id course name').lean(),
    Section.find({}).select('_id batch semester name').lean()
  ]);

  const courseByCode = new Map(courses.map((c) => [c.code.toUpperCase(), c._id.toString()]));
  const batchByKey = new Map(
    batches.map((b) => [`${b.course.toString()}|${b.name.toLowerCase()}`, b._id.toString()])
  );
  const sectionByKey = new Map(
    sections.map((s) => [`${s.batch.toString()}|${s.semester}|${s.name.toUpperCase()}`, s._id.toString()])
  );

  const imported = [];
  const errors = [];

  for (let index = 0; index < parsed.rows.length; index += 1) {
    const rowNumber = index + 2;
    const raw = parsed.rows[index];
    const identifier = raw.rollNumber || raw.email || `row-${rowNumber}`;

    try {
      const courseId = courseByCode.get((raw.courseCode || '').toUpperCase());
      if (!courseId) {
        throw new Error(`Course code '${raw.courseCode || ''}' not found`);
      }

      const batchId = batchByKey.get(`${courseId}|${(raw.batchName || '').toLowerCase()}`);
      if (!batchId) {
        throw new Error(`Batch '${raw.batchName || ''}' not found for course '${raw.courseCode}'`);
      }

      const semesterNum = Number.parseInt(raw.semester, 10);
      const sectionId = sectionByKey.get(
        `${batchId}|${semesterNum}|${(raw.sectionName || '').toUpperCase()}`
      );
      if (!sectionId) {
        throw new Error(
          `Section '${raw.sectionName || ''}' (semester ${raw.semester}) not found for batch '${raw.batchName}'`
        );
      }

      const validated = createStudentSchema.safeParse({
        body: {
          name: raw.name,
          email: raw.email,
          password: raw.password,
          rollNumber: raw.rollNumber,
          admissionNumber: raw.admissionNumber,
          section: sectionId,
          currentSemester: semesterNum,
          gender: raw.gender || undefined,
          phone: raw.phone || undefined,
          address: raw.address || undefined,
          academicStatus: raw.academicStatus || 'active'
        }
      });

      if (!validated.success) {
        throw new Error(validated.error.issues.map((i) => i.message).join('; '));
      }

      const created = await createStudent(validated.data.body);
      imported.push({
        row: rowNumber,
        id: created._id,
        rollNumber: created.rollNumber,
        email: created.user?.email
      });
    } catch (error) {
      errors.push({
        row: rowNumber,
        identifier,
        message: error.message
      });
    }
  }

  return {
    totalRows: parsed.rows.length,
    importedCount: imported.length,
    failedCount: errors.length,
    imported,
    errors
  };
}

const studentExcelRowSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  email: z.string().trim().email('Valid email address is required').max(254),
  rollNumber: z.string().trim().min(2, 'Roll number is required').max(30),
  admissionNumber: z.string().trim().min(2, 'Admission number is required').max(30),
  departmentCode: z.string().trim().max(30).optional(),
  courseCode: z.string().trim().min(1, 'Course code is required').max(30),
  batchName: z.string().trim().min(1, 'Batch name is required').max(60),
  sectionName: z.string().trim().min(1, 'Section name is required').max(30),
  semester: z.coerce.number().int().min(1, 'Semester must be a positive integer').max(20),
  gender: z.enum(GENDERS).optional(),
  phone: z.string().trim().max(20).optional(),
  address: z.string().trim().max(300).optional(),
  academicStatus: z.enum(ACADEMIC_STATUSES).optional()
});

function generateInitialOnboardingPassword() {
  return `${crypto.randomBytes(24).toString('base64url')}Aa1`;
}

export async function generateStudentImportTemplate() {
  return buildStudentImportTemplateBuffer();
}

async function analyzeStudentExcelImport(buffer) {
  const { rows } = await parseStudentImportWorkbook(buffer);

  const [departments, courses, batches, sections] = await Promise.all([
    Department.find({}).select('_id code name').lean(),
    Course.find({}).select('_id code name department totalSemesters').lean(),
    Batch.find({}).select('_id course name').lean(),
    Section.find({}).select('_id batch semester name').lean()
  ]);

  const deptById = new Map(departments.map((d) => [d._id.toString(), d]));
  const courseByCode = new Map(courses.map((c) => [c.code.toUpperCase(), c]));
  const batchByKey = new Map(
    batches.map((b) => [`${b.course.toString()}|${b.name.toLowerCase()}`, b])
  );
  const sectionByKey = new Map(
    sections.map((s) => [`${s.batch.toString()}|${s.semester}|${s.name.toUpperCase()}`, s])
  );

  const candidateEmails = [...new Set(rows.map((r) => (r.email || '').trim().toLowerCase()).filter(Boolean))];
  const candidateRolls = [...new Set(rows.map((r) => (r.rollNumber || '').trim().toUpperCase()).filter(Boolean))];
  const candidateAdmissions = [
    ...new Set(rows.map((r) => (r.admissionNumber || '').trim().toUpperCase()).filter(Boolean))
  ];

  const [existingUsers, existingStudents] = await Promise.all([
    candidateEmails.length > 0
      ? User.find({ email: { $in: candidateEmails } }).select('email').lean()
      : [],
    candidateRolls.length > 0 || candidateAdmissions.length > 0
      ? Student.find({
          $or: [
            ...(candidateRolls.length > 0 ? [{ rollNumber: { $in: candidateRolls } }] : []),
            ...(candidateAdmissions.length > 0 ? [{ admissionNumber: { $in: candidateAdmissions } }] : [])
          ]
        })
          .select('rollNumber admissionNumber')
          .lean()
      : []
  ]);

  const existingEmailSet = new Set(existingUsers.map((u) => u.email.toLowerCase()));
  const existingRollSet = new Set(existingStudents.map((s) => s.rollNumber.toUpperCase()));
  const existingAdmSet = new Set(existingStudents.map((s) => s.admissionNumber.toUpperCase()));

  const seenEmailsInFile = new Set();
  const seenRollsInFile = new Set();
  const seenAdmsInFile = new Set();

  const validRows = [];
  const errors = [];

  for (const raw of rows) {
    const rowNum = raw.rowNumber;
    const rollUpper = (raw.rollNumber || '').trim().toUpperCase();
    const admUpper = (raw.admissionNumber || '').trim().toUpperCase();
    const emailLower = (raw.email || '').trim().toLowerCase();
    const identifier = rollUpper || emailLower || `row-${rowNum}`;

    const rowErrors = [];
    const parsed = studentExcelRowSchema.safeParse({
      name: raw.name,
      email: raw.email,
      rollNumber: raw.rollNumber,
      admissionNumber: raw.admissionNumber,
      departmentCode: raw.departmentCode || undefined,
      courseCode: raw.courseCode,
      batchName: raw.batchName,
      sectionName: raw.sectionName,
      semester: raw.semester,
      gender: raw.gender ? raw.gender.toLowerCase() : undefined,
      phone: raw.phone || undefined,
      address: raw.address || undefined,
      academicStatus: raw.academicStatus ? raw.academicStatus.toLowerCase() : undefined
    });

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        rowErrors.push(issue.message);
      }
    }

    if (emailLower) {
      if (seenEmailsInFile.has(emailLower)) {
        rowErrors.push(`Duplicate email '${emailLower}' inside uploaded file`);
      }
      if (existingEmailSet.has(emailLower)) {
        rowErrors.push(`Email '${emailLower}' is already registered`);
      }
    }

    if (rollUpper) {
      if (seenRollsInFile.has(rollUpper)) {
        rowErrors.push(`Duplicate roll number '${rollUpper}' inside uploaded file`);
      }
      if (existingRollSet.has(rollUpper)) {
        rowErrors.push(`Roll number '${rollUpper}' already exists`);
      }
    }

    if (admUpper) {
      if (seenAdmsInFile.has(admUpper)) {
        rowErrors.push(`Duplicate admission number '${admUpper}' inside uploaded file`);
      }
      if (existingAdmSet.has(admUpper)) {
        rowErrors.push(`Admission number '${admUpper}' already exists`);
      }
    }

    let resolvedSectionId = null;
    let resolvedCourse = null;
    let resolvedDepartment = null;
    const courseKey = (raw.courseCode || '').trim().toUpperCase();
    const course = courseByCode.get(courseKey);
    const semesterNum = parsed.success ? parsed.data.semester : Number.parseInt(raw.semester, 10);

    if (!course) {
      if (courseKey) rowErrors.push(`Course code '${courseKey}' not found`);
    } else {
      resolvedCourse = course;
      resolvedDepartment = deptById.get(course.department.toString()) || null;

      if (
        raw.departmentCode &&
        resolvedDepartment &&
        raw.departmentCode.trim().toUpperCase() !== resolvedDepartment.code.toUpperCase()
      ) {
        rowErrors.push(
          `Course '${course.code}' belongs to department '${resolvedDepartment.code}', not '${raw.departmentCode.trim().toUpperCase()}'`
        );
      }

      if (Number.isInteger(semesterNum) && semesterNum > course.totalSemesters) {
        rowErrors.push(`Semester ${semesterNum} exceeds course total semesters (${course.totalSemesters})`);
      }

      const batch = batchByKey.get(`${course._id.toString()}|${(raw.batchName || '').trim().toLowerCase()}`);
      if (!batch) {
        if (raw.batchName) {
          rowErrors.push(`Batch '${raw.batchName.trim()}' not found for course '${course.code}'`);
        }
      } else if (Number.isInteger(semesterNum)) {
        const section = sectionByKey.get(
          `${batch._id.toString()}|${semesterNum}|${(raw.sectionName || '').trim().toUpperCase()}`
        );
        if (!section) {
          rowErrors.push(
            `Section '${(raw.sectionName || '').trim()}' (semester ${semesterNum}) not found in batch '${batch.name}'`
          );
        } else {
          resolvedSectionId = section._id.toString();
        }
      }
    }

    if (emailLower) seenEmailsInFile.add(emailLower);
    if (rollUpper) seenRollsInFile.add(rollUpper);
    if (admUpper) seenAdmsInFile.add(admUpper);

    if (rowErrors.length > 0) {
      errors.push({
        row: rowNum,
        identifier,
        reasons: rowErrors,
        message: rowErrors.join('; ')
      });
    } else {
      validRows.push({
        row: rowNum,
        name: parsed.data.name,
        email: emailLower,
        rollNumber: rollUpper,
        admissionNumber: admUpper,
        departmentCode: resolvedDepartment?.code || '',
        courseCode: resolvedCourse?.code || courseKey,
        batchName: raw.batchName.trim(),
        sectionName: raw.sectionName.trim().toUpperCase(),
        semester: parsed.data.semester,
        sectionId: resolvedSectionId,
        gender: parsed.data.gender || undefined,
        phone: parsed.data.phone || undefined,
        address: parsed.data.address || undefined,
        academicStatus: parsed.data.academicStatus || 'active'
      });
    }
  }

  return {
    totalRows: rows.length,
    validCount: validRows.length,
    invalidCount: errors.length,
    validRows,
    errors
  };
}

export async function previewStudentExcelImport(buffer) {
  const analysis = await analyzeStudentExcelImport(buffer);
  return {
    totalRows: analysis.totalRows,
    validCount: analysis.validCount,
    invalidCount: analysis.invalidCount,
    validRows: analysis.validRows.map(({ sectionId, ...publicRow }) => publicRow),
    errors: analysis.errors
  };
}

export async function confirmStudentExcelImport(buffer, actor = null, req = null) {
  const analysis = await analyzeStudentExcelImport(buffer);

  if (analysis.validRows.length === 0) {
    throw new AppError(
      'No valid student rows available to import; please resolve validation errors first',
      400,
      'VALIDATION_ERROR'
    );
  }

  const imported = [];
  const runtimeErrors = [...analysis.errors];

  for (const row of analysis.validRows) {
    try {
      const created = await createStudent({
        name: row.name,
        email: row.email,
        password: generateInitialOnboardingPassword(),
        rollNumber: row.rollNumber,
        admissionNumber: row.admissionNumber,
        section: row.sectionId,
        currentSemester: row.semester,
        gender: row.gender,
        phone: row.phone,
        address: row.address,
        academicStatus: row.academicStatus
      });

      imported.push({
        row: row.row,
        id: created._id,
        rollNumber: created.rollNumber,
        email: created.user?.email
      });
    } catch (error) {
      runtimeErrors.push({
        row: row.row,
        identifier: row.rollNumber,
        reasons: [error.message],
        message: error.message
      });
    }
  }

  await recordAuditLog({
    actor,
    action: 'student.bulk_import',
    entityType: 'Student',
    entityId: '',
    summary: `Bulk imported ${imported.length} student record(s) from Excel (${runtimeErrors.length} failed)`,
    metadata: {
      totalRows: analysis.totalRows,
      importedCount: imported.length,
      failedCount: runtimeErrors.length,
      initialPasswordProvisioned: true
    },
    req
  });

  return {
    totalRows: analysis.totalRows,
    importedCount: imported.length,
    failedCount: runtimeErrors.length,
    initialPasswordProvisioned: true,
    imported,
    errors: runtimeErrors
  };
}
