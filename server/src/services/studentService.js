import { Student } from '../models/studentModel.js';
import { Section } from '../models/sectionModel.js';
import { Course } from '../models/courseModel.js';
import { Department } from '../models/departmentModel.js';
import { Batch } from '../models/batchModel.js';
import { Subject } from '../models/subjectModel.js';
import { User } from '../models/userModel.js';
import { AppError } from '../utils/appError.js';
import { parseCsv, serializeCsv } from '../utils/csvUtils.js';
import { escapeRegex } from '../utils/pagination.js';
import {
  emptyPaginated,
  findOrFail,
  listPaginated,
  rethrowDuplicateError
} from '../utils/mongooseUtils.js';
import { getAcademicScope, getHodDepartmentId } from '../utils/scopeUtils.js';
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

async function resolveStaffStudentFilter(scope) {
  const conditions = [];
  if (scope.advisedSectionIds.length > 0) {
    conditions.push({ section: { $in: scope.advisedSectionIds } });
  }
  if (scope.assignedSubjectIds.length > 0) {
    const subjects = await Subject.find({ _id: { $in: scope.assignedSubjectIds } })
      .select('course semester')
      .lean();
    for (const sub of subjects) {
      conditions.push({ course: sub.course, currentSemester: sub.semester });
    }
  }
  if (conditions.length === 0) return null;
  return { $or: conditions };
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
    const isAdvisor = scope.advisedSectionIds.includes(secId);
    let teachesSubject = false;
    if (!isAdvisor && scope.assignedSubjectIds.length > 0) {
      const courseId = student.course?._id?.toString() || student.course?.toString();
      teachesSubject = Boolean(
        await Subject.exists({
          _id: { $in: scope.assignedSubjectIds },
          course: courseId,
          semester: student.currentSemester
        })
      );
    }
    if (!isAdvisor && !teachesSubject) {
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
