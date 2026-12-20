import { Examination } from '../models/examinationModel.js';
import { Batch } from '../models/batchModel.js';
import { Course } from '../models/courseModel.js';
import { Subject } from '../models/subjectModel.js';
import { Result } from '../models/resultModel.js';
import { AppError } from '../utils/appError.js';
import {
  getAllowedAssessments,
  resolvePaperCategory,
  SUBJECT_MAX_MARKS,
  SUBJECT_PASS_MARKS
} from '../utils/gradeCalculator.js';
import {
  applySearchFilter,
  emptyPaginated,
  findOrFail,
  listPaginated,
  rethrowDuplicateError
} from '../utils/mongooseUtils.js';
import { getAcademicScope, getHodDepartmentId } from '../utils/scopeUtils.js';

const EXAM_POPULATE = [
  { path: 'department', select: 'name code' },
  { path: 'course', select: 'name code totalSemesters' },
  { path: 'batch', select: 'name startYear endYear' },
  { path: 'schedules.subject', select: 'name code type credits maxMarks passMarks' },
  { path: 'createdBy', select: 'name email role' }
];

async function buildResolvedSchedules(rawSchedules, courseId, semester) {
  const seen = new Set();
  const subjectIds = [];
  for (const item of rawSchedules) {
    if (seen.has(item.subject)) {
      throw new AppError('Duplicate subject in examination schedules', 400, 'VALIDATION_ERROR');
    }
    seen.add(item.subject);
    subjectIds.push(item.subject);
  }

  const subjects = await Subject.find({ _id: { $in: subjectIds } }).lean();
  if (subjects.length !== subjectIds.length) {
    throw new AppError('One or more scheduled subjects do not exist', 400, 'VALIDATION_ERROR');
  }

  const subjectById = new Map(subjects.map((s) => [s._id.toString(), s]));

  return rawSchedules.map((item) => {
    const sub = subjectById.get(item.subject);
    if (sub.course.toString() !== courseId.toString() || sub.semester !== semester) {
      throw new AppError(
        `Subject ${sub.code} does not belong to the examination course and semester`,
        400,
        'VALIDATION_ERROR'
      );
    }

    const paperCategory = resolvePaperCategory(sub.type);
    return {
      subject: sub._id,
      paperCategory,
      allowedAssessments: getAllowedAssessments(paperCategory),
      examDate: item.examDate || null,
      startTime: item.startTime || '',
      endTime: item.endTime || '',
      room: item.room || '',
      maxMarks: sub.maxMarks || SUBJECT_MAX_MARKS,
      passMarks: sub.passMarks ?? SUBJECT_PASS_MARKS
    };
  });
}

export async function listExaminations(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return emptyPaginated(query);

  let filter = {};
  if (query.department) filter.department = query.department;
  if (query.course) filter.course = query.course;
  if (query.batch) filter.batch = query.batch;
  if (query.semester !== undefined) filter.semester = Number(query.semester);
  if (query.status) filter.status = query.status;
  if (query.examType) filter.examType = query.examType;

  if (scope.type === 'department' || scope.type === 'staff') {
    if (query.department && query.department !== scope.departmentId) return emptyPaginated(query);
    filter.department = scope.departmentId;
  } else if (scope.type === 'students') {
    filter.batch = { $in: scope.batchIds };
  }

  filter = applySearchFilter(filter, query.search, ['name', 'code']);

  return listPaginated(Examination, filter, query, {
    sort: { startDate: -1 },
    populate: EXAM_POPULATE
  });
}

export async function getExaminationById(id, user) {
  const exam = await Examination.findById(id).populate(EXAM_POPULATE);
  if (!exam) {
    throw new AppError('Examination not found', 404, 'NOT_FOUND');
  }

  const scope = await getAcademicScope(user);
  const deptId = exam.department?._id?.toString() || exam.department?.toString();
  const batchId = exam.batch?._id?.toString() || exam.batch?.toString();

  if (
    ((scope.type === 'department' || scope.type === 'staff') && deptId !== scope.departmentId) ||
    (scope.type === 'students' && !scope.batchIds.includes(batchId)) ||
    scope.type === 'empty'
  ) {
    throw new AppError('You do not have permission to view this examination', 403, 'FORBIDDEN');
  }

  return exam;
}

export async function createExamination(payload, user) {
  const batch = await findOrFail(Batch, payload.batch, 'Batch');
  const course = await findOrFail(Course, batch.course, 'Course');

  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (course.department.toString() !== hodDeptId) {
      throw new AppError('HOD can only create examinations within their assigned department', 403, 'FORBIDDEN');
    }
  }

  if (payload.semester > course.totalSemesters) {
    throw new AppError(
      `Semester cannot exceed course total semesters (${course.totalSemesters})`,
      400,
      'VALIDATION_ERROR'
    );
  }

  const schedules = await buildResolvedSchedules(payload.schedules, course._id, payload.semester);

  try {
    const created = await Examination.create({
      ...payload,
      code: payload.code.toUpperCase(),
      department: course.department,
      course: course._id,
      batch: batch._id,
      schedules,
      createdBy: user._id
    });

    return Examination.findById(created._id).populate(EXAM_POPULATE);
  } catch (error) {
    rethrowDuplicateError(error, 'An examination with this code already exists');
  }
}

export async function updateExamination(id, payload, user) {
  const exam = await findOrFail(Examination, id, 'Examination');

  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (exam.department.toString() !== hodDeptId) {
      throw new AppError('HOD can only update examinations within their assigned department', 403, 'FORBIDDEN');
    }
  }

  if (exam.status === 'published') {
    throw new AppError('Published examinations cannot be modified', 409, 'EXAM_PUBLISHED');
  }

  const nextStart = payload.startDate ?? exam.startDate;
  const nextEnd = payload.endDate ?? exam.endDate;
  if (nextEnd < nextStart) {
    throw new AppError('End date must be on or after start date', 400, 'VALIDATION_ERROR');
  }

  let nextSchedules;
  if (payload.schedules) {
    nextSchedules = await buildResolvedSchedules(payload.schedules, exam.course, exam.semester);
  }

  Object.assign(exam, payload);
  if (nextSchedules) {
    exam.schedules = nextSchedules;
  }

  await exam.save();
  return Examination.findById(exam._id).populate(EXAM_POPULATE);
}

export async function deleteExamination(id, user) {
  const exam = await findOrFail(Examination, id, 'Examination');

  if (user.role === 'hod') {
    const hodDeptId = await getHodDepartmentId(user);
    if (exam.department.toString() !== hodDeptId) {
      throw new AppError('HOD can only delete examinations within their assigned department', 403, 'FORBIDDEN');
    }
  }

  const hasResults = await Result.exists({ examination: id });
  if (hasResults) {
    throw new AppError('Cannot delete examination with recorded marks or results', 409, 'RESOURCE_IN_USE');
  }

  await exam.deleteOne();
}
