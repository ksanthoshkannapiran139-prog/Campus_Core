import { Result } from '../models/resultModel.js';
import { Examination } from '../models/examinationModel.js';
import { Student } from '../models/studentModel.js';
import { Subject } from '../models/subjectModel.js';
import { Section } from '../models/sectionModel.js';
import { AppError } from '../utils/appError.js';
import {
  ASSESSMENT_MAX_MARKS,
  calculateSubjectResult,
  compileExamResult,
  formatResultForDisplay,
  getAllowedAssessments,
  resolvePaperCategory
} from '../utils/gradeCalculator.js';
import { buildAssessmentTemplateBuffer, parseAssessmentWorkbook } from '../utils/excelMarksUtils.js';
import { emptyPaginated, findOrFail, listPaginated } from '../utils/mongooseUtils.js';
import { getAcademicScope, getHodDepartmentId, getStaffProfileForUser } from '../utils/scopeUtils.js';
import { recordAuditLog } from './auditService.js';
import { notifyResultPublished } from './notificationService.js';

const RESULT_POPULATE = [
  { path: 'examination', select: 'name code examType academicYear semester status' },
  {
    path: 'student',
    select: 'rollNumber admissionNumber currentSemester user',
    populate: { path: 'user', select: 'name email' }
  },
  { path: 'section', select: 'name semester' },
  { path: 'subjectResults.subject', select: 'name code type credits' },
  { path: 'publishedBy', select: 'name email role' }
];

async function assertCanEditSubjectMarks(user, exam, subjectId) {
  if (['super_admin', 'admin'].includes(user.role)) {
    return;
  }

  const staff = await getStaffProfileForUser(user._id);
  if (!staff) {
    throw new AppError('Staff profile is not configured for this account', 403, 'FORBIDDEN');
  }

  const isAssignedSubject = (staff.assignedSubjects || []).some(
    (id) => id.toString() === subjectId.toString()
  );

  if (user.role === 'hod') {
    if (staff.department.toString() !== exam.department.toString()) {
      throw new AppError('HOD can only manage marks within their assigned department', 403, 'FORBIDDEN');
    }
    if (!isAssignedSubject) {
      throw new AppError('HOD can only enter or edit marks for subjects assigned to them', 403, 'FORBIDDEN');
    }
    return;
  }

  if (user.role === 'staff') {
    if (!isAssignedSubject) {
      throw new AppError('Staff can only enter or edit marks for subjects assigned to them', 403, 'FORBIDDEN');
    }
    return;
  }

  throw new AppError('You do not have permission to enter or edit marks', 403, 'FORBIDDEN');
}

function getExamScheduleForSubject(exam, subjectId, assessmentType) {
  const schedule = (exam.schedules || []).find(
    (s) => s.subject.toString() === subjectId.toString()
  );
  if (!schedule) {
    throw new AppError('Subject is not scheduled in this examination', 400, 'VALIDATION_ERROR');
  }

  const allowed = schedule.allowedAssessments?.length
    ? schedule.allowedAssessments
    : getAllowedAssessments(schedule.paperCategory);
  if (!allowed.includes(assessmentType)) {
    throw new AppError(
      `Assessment '${assessmentType}' is not valid for a ${schedule.paperCategory} paper`,
      400,
      'VALIDATION_ERROR'
    );
  }

  return schedule;
}

async function applyAssessmentMarksToStudent({
  exam,
  schedule,
  subjectDoc,
  student,
  assessmentType,
  marks,
  isAbsent,
  confirmOverwrite,
  source,
  fileName,
  actorId
}) {
  let resultDoc = await Result.findOne({ examination: exam._id, student: student._id });
  if (!resultDoc) {
    resultDoc = new Result({
      examination: exam._id,
      student: student._id,
      department: student.department,
      course: student.course,
      batch: student.batch,
      section: student.section,
      semester: exam.semester,
      subjectResults: []
    });
  }

  if (resultDoc.isPublished) {
    throw new AppError('Published results cannot be modified', 409, 'RESULT_PUBLISHED');
  }

  const paperCategory = schedule.paperCategory || resolvePaperCategory(subjectDoc.type);
  let subIndex = resultDoc.subjectResults.findIndex(
    (sr) => sr.subject.toString() === subjectDoc._id.toString()
  );

  if (subIndex === -1) {
    resultDoc.subjectResults.push({
      subject: subjectDoc._id,
      paperCategory,
      credits: subjectDoc.credits,
      maxMarks: schedule.maxMarks || subjectDoc.maxMarks || 100,
      passMarks: schedule.passMarks ?? subjectDoc.passMarks ?? 30,
      assessments: {},
      auditHistory: []
    });
    subIndex = resultDoc.subjectResults.length - 1;
  }

  const subEntry = resultDoc.subjectResults[subIndex];
  const existingEntry = subEntry.assessments?.[assessmentType];
  const hasExisting = existingEntry && existingEntry.assessmentStatus !== 'pending';

  if (hasExisting && !confirmOverwrite) {
    return { conflict: true, existingEntry };
  }

  const previousMarks = hasExisting ? existingEntry.marks : null;
  const previousAbsent = hasExisting ? Boolean(existingEntry.isAbsent) : false;

  const updatedAssessments = {
    cia1: subEntry.assessments?.cia1,
    cia2: subEntry.assessments?.cia2,
    endSemester: subEntry.assessments?.endSemester,
    modelPractical: subEntry.assessments?.modelPractical,
    mainPractical: subEntry.assessments?.mainPractical,
    [assessmentType]: {
      marks: isAbsent ? 0 : Number(marks),
      isAbsent: Boolean(isAbsent),
      enteredBy: actorId,
      updatedAt: new Date()
    }
  };

  const calculated = calculateSubjectResult({
    paperCategory,
    credits: subEntry.credits,
    maxMarks: subEntry.maxMarks,
    passMarks: subEntry.passMarks,
    assessments: updatedAssessments,
    requireInternalAssessmentPass: Boolean(exam.requireInternalAssessmentPass)
  });

  subEntry.assessments = calculated.assessments;
  subEntry.internalMarks = calculated.internalMarks;
  subEntry.externalMarks = calculated.externalMarks;
  subEntry.totalMarks = calculated.totalMarks;
  subEntry.percentage = calculated.percentage;
  subEntry.grade = calculated.grade;
  subEntry.gradePoint = calculated.gradePoint;
  subEntry.subjectStatus = calculated.subjectStatus;

  subEntry.auditHistory.push({
    action: hasExisting ? 'update' : (source === 'excel_import' ? 'import' : 'create'),
    assessmentType,
    previousMarks,
    newMarks: isAbsent ? 0 : Number(marks),
    previousAbsent,
    newAbsent: Boolean(isAbsent),
    source,
    fileName: fileName || '',
    performedBy: actorId,
    performedAt: new Date()
  });

  const compiled = compileExamResult(
    resultDoc.subjectResults,
    exam.schedules.length
  );
  Object.assign(resultDoc, compiled);
  await resultDoc.save();

  return { conflict: false, resultDoc, calculated };
}

export async function listResults(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type === 'empty') return emptyPaginated(query);

  const filter = {};
  if (query.examination) filter.examination = query.examination;
  if (query.student) filter.student = query.student;
  if (query.section) filter.section = query.section;
  if (query.isPublished !== undefined) filter.isPublished = query.isPublished === 'true';

  if (scope.type === 'department') {
    filter.department = scope.departmentId;
  } else if (scope.type === 'staff') {
    if (scope.assignedSubjectIds.length === 0) return emptyPaginated(query);
    filter['subjectResults.subject'] = { $in: scope.assignedSubjectIds };
  } else if (scope.type === 'students') {
    if (query.student && !scope.studentIds.includes(query.student)) {
      return emptyPaginated(query);
    }
    filter.student = query.student || { $in: scope.studentIds };
    filter.isPublished = true;
  }

  const result = await listPaginated(Result, filter, query, {
    sort: { updatedAt: -1 },
    populate: RESULT_POPULATE
  });

  if (scope.type === 'students') {
    result.items = result.items.map((item) => ({
      ...formatResultForDisplay(item),
      subjectResults: (formatResultForDisplay(item).subjectResults || []).map(
        ({ auditHistory, ...publicSubject }) => publicSubject
      )
    }));
  } else if (scope.type === 'staff') {
    const allowedSub = new Set(scope.assignedSubjectIds);
    result.items = result.items.map((item) => {
      const formatted = formatResultForDisplay(item);
      return {
        ...formatted,
        subjectResults: (formatted.subjectResults || []).filter((sr) => {
          const sid = sr.subject?._id?.toString() || sr.subject?.toString();
          return allowedSub.has(sid);
        })
      };
    });
  } else {
    result.items = result.items.map((item) => formatResultForDisplay(item));
  }

  return result;
}

export async function getMyResults(query, user) {
  const scope = await getAcademicScope(user);
  if (scope.type !== 'students') {
    return emptyPaginated(query);
  }

  const filter = {
    student: { $in: scope.studentIds },
    isPublished: true
  };
  if (query.examination) filter.examination = query.examination;

  const result = await listPaginated(Result, filter, query, {
    sort: { publishedAt: -1 },
    populate: RESULT_POPULATE
  });

  result.items = result.items.map((item) => {
    const formatted = formatResultForDisplay(item);
    return {
      ...formatted,
      subjectResults: (formatted.subjectResults || []).map(
        ({ auditHistory, ...publicSubject }) => publicSubject
      )
    };
  });

  return result;
}

export async function enterMarksManual(payload, user) {
  const exam = await findOrFail(Examination, payload.examination, 'Examination');
  if (exam.status === 'published') {
    throw new AppError('Published examination marks cannot be edited', 409, 'RESULT_PUBLISHED');
  }

  const subjectDoc = await findOrFail(Subject, payload.subject, 'Subject');
  const schedule = getExamScheduleForSubject(exam, subjectDoc._id, payload.assessmentType);
  await assertCanEditSubjectMarks(user, exam, subjectDoc._id);

  const updated = [];
  const conflicts = [];

  for (const entry of payload.entries) {
    const student = await findOrFail(Student, entry.student, 'Student');
    if (student.batch.toString() !== exam.batch.toString()) {
      throw new AppError(
        `Student ${student.rollNumber} does not belong to the examination batch`,
        400,
        'VALIDATION_ERROR'
      );
    }
    if (payload.section && student.section.toString() !== payload.section) {
      throw new AppError(
        `Student ${student.rollNumber} does not belong to the selected section`,
        400,
        'VALIDATION_ERROR'
      );
    }

    const outcome = await applyAssessmentMarksToStudent({
      exam,
      schedule,
      subjectDoc,
      student,
      assessmentType: payload.assessmentType,
      marks: entry.marks,
      isAbsent: entry.isAbsent,
      confirmOverwrite: payload.confirmOverwrite,
      source: 'manual',
      actorId: user._id
    });

    if (outcome.conflict) {
      conflicts.push({
        student: student._id,
        rollNumber: student.rollNumber,
        existingMarks: outcome.existingEntry.marks,
        existingAbsent: outcome.existingEntry.isAbsent
      });
    } else {
      updated.push(formatResultForDisplay(outcome.resultDoc));
    }
  }

  if (conflicts.length > 0 && updated.length === 0) {
    throw new AppError(
      'Existing marks detected. Explicit overwrite confirmation is required.',
      409,
      'OVERWRITE_CONFIRMATION_REQUIRED'
    );
  }

  return {
    updatedCount: updated.length,
    conflictCount: conflicts.length,
    conflicts,
    results: updated
  };
}

export async function generateMarksTemplate(query, user) {
  const exam = await findOrFail(Examination, query.examinationId, 'Examination');
  const subjectDoc = await findOrFail(Subject, query.subjectId, 'Subject');
  getExamScheduleForSubject(exam, subjectDoc._id, query.assessmentType);
  await assertCanEditSubjectMarks(user, exam, subjectDoc._id);

  const studentFilter = { batch: exam.batch, academicStatus: 'active' };
  let sectionName = '';
  if (query.sectionId) {
    const section = await findOrFail(Section, query.sectionId, 'Section');
    studentFilter.section = section._id;
    sectionName = section.name;
  }

  const students = await Student.find(studentFilter)
    .sort({ rollNumber: 1 })
    .populate('user', 'name')
    .lean();

  return buildAssessmentTemplateBuffer({
    assessmentType: query.assessmentType,
    subjectCode: subjectDoc.code,
    sectionName,
    students: students.map((s) => ({
      rollNumber: s.rollNumber,
      name: s.user?.name || ''
    }))
  });
}

function parseBooleanCell(raw) {
  const lower = (raw || '').trim().toLowerCase();
  if (['true', 'yes', '1', 'ab', 'absent'].includes(lower)) return { valid: true, value: true };
  if (['false', 'no', '0', ''].includes(lower)) return { valid: true, value: false };
  return { valid: false, value: false };
}

async function analyzeExcelImport({ fileBuffer, payload, user }) {
  const exam = await findOrFail(Examination, payload.examinationId, 'Examination');
  if (exam.status === 'published') {
    throw new AppError('Published examination marks cannot be imported', 409, 'RESULT_PUBLISHED');
  }

  const subjectDoc = await findOrFail(Subject, payload.subjectId, 'Subject');
  const schedule = getExamScheduleForSubject(exam, subjectDoc._id, payload.assessmentType);
  await assertCanEditSubjectMarks(user, exam, subjectDoc._id);

  const { rows } = await parseAssessmentWorkbook(fileBuffer);

  const studentFilter = { batch: exam.batch };
  if (payload.sectionId) {
    await findOrFail(Section, payload.sectionId, 'Section');
    studentFilter.section = payload.sectionId;
  }

  const eligibleStudents = await Student.find(studentFilter)
    .populate('user', 'name')
    .lean();
  const studentByRoll = new Map(
    eligibleStudents.map((s) => [s.rollNumber.toUpperCase(), s])
  );

  const existingResults = await Result.find({
    examination: exam._id,
    student: { $in: eligibleStudents.map((s) => s._id) }
  }).lean();
  const resultByStudent = new Map(
    existingResults.map((r) => [r.student.toString(), r])
  );

  const seenRolls = new Set();
  const validRows = [];
  const conflictRows = [];
  const errorRows = [];

  for (const row of rows) {
    if (!row.rollNumber) {
      errorRows.push({ row: row.rowNumber, rollNumber: '', reason: 'Missing rollNumber' });
      continue;
    }

    if (seenRolls.has(row.rollNumber)) {
      errorRows.push({
        row: row.rowNumber,
        rollNumber: row.rollNumber,
        reason: 'Duplicate rollNumber within Excel sheet'
      });
      continue;
    }
    seenRolls.add(row.rollNumber);

    const student = studentByRoll.get(row.rollNumber);
    if (!student) {
      errorRows.push({
        row: row.rowNumber,
        rollNumber: row.rollNumber,
        reason: 'Student not found in target examination batch/section'
      });
      continue;
    }

    const absentParsed = parseBooleanCell(row.absentRaw);
    if (!absentParsed.valid) {
      errorRows.push({
        row: row.rowNumber,
        rollNumber: row.rollNumber,
        reason: `Invalid isAbsent value '${row.absentRaw}'`
      });
      continue;
    }

    const isAbsent = absentParsed.value || row.marksRaw.toUpperCase() === 'AB';
    let marks = 0;

    if (!isAbsent) {
      if (row.marksRaw === '') {
        errorRows.push({
          row: row.rowNumber,
          rollNumber: row.rollNumber,
          reason: 'Missing marksObtained value'
        });
        continue;
      }
      marks = Number(row.marksRaw);
      if (!Number.isFinite(marks) || marks < 0 || marks > ASSESSMENT_MAX_MARKS) {
        errorRows.push({
          row: row.rowNumber,
          rollNumber: row.rollNumber,
          reason: `marksObtained must be a number between 0 and ${ASSESSMENT_MAX_MARKS}`
        });
        continue;
      }
    }

    const existingResult = resultByStudent.get(student._id.toString());
    const existingSubject = existingResult?.subjectResults?.find(
      (sr) => sr.subject.toString() === subjectDoc._id.toString()
    );
    const existingAssessment = existingSubject?.assessments?.[payload.assessmentType];
    const hasExisting = existingAssessment && existingAssessment.assessmentStatus !== 'pending';

    const previewAssessments = {
      ...(existingSubject?.assessments || {}),
      [payload.assessmentType]: { marks: isAbsent ? 0 : marks, isAbsent }
    };
    const previewCalc = calculateSubjectResult({
      paperCategory: schedule.paperCategory,
      credits: subjectDoc.credits,
      maxMarks: schedule.maxMarks || 100,
      passMarks: schedule.passMarks ?? 30,
      assessments: previewAssessments,
      requireInternalAssessmentPass: Boolean(exam.requireInternalAssessmentPass)
    });

    const rowSummary = {
      row: row.rowNumber,
      student: student._id,
      rollNumber: student.rollNumber,
      studentName: student.user?.name || row.studentName,
      marks: isAbsent ? 0 : marks,
      isAbsent,
      assessmentStatus: isAbsent ? 'absent' : (marks >= 30 ? 'pass' : 'fail'),
      previewInternalMarks: previewCalc.internalMarks,
      previewTotalMarks: previewCalc.totalMarks,
      previewSubjectStatus: previewCalc.subjectStatus
    };

    if (hasExisting) {
      conflictRows.push({
        ...rowSummary,
        existingMarks: existingAssessment.marks,
        existingAbsent: existingAssessment.isAbsent
      });
    } else {
      validRows.push(rowSummary);
    }
  }

  return {
    exam,
    schedule,
    subjectDoc,
    totalRows: rows.length,
    validRows,
    conflictRows,
    errorRows
  };
}

export async function previewMarksImport({ fileBuffer, payload, user }) {
  const analysis = await analyzeExcelImport({ fileBuffer, payload, user });

  return {
    totalRows: analysis.totalRows,
    validCount: analysis.validRows.length,
    conflictCount: analysis.conflictRows.length,
    errorCount: analysis.errorRows.length,
    validRows: analysis.validRows,
    conflictRows: analysis.conflictRows,
    errorRows: analysis.errorRows
  };
}

export async function confirmMarksImport({ fileBuffer, fileName, payload, user }) {
  const analysis = await analyzeExcelImport({ fileBuffer, payload, user });
  const confirmOverwrite = Boolean(payload.confirmOverwrite);

  const imported = [];
  const errors = [...analysis.errorRows];

  const rowsToProcess = confirmOverwrite
    ? [...analysis.validRows, ...analysis.conflictRows]
    : analysis.validRows;

  if (!confirmOverwrite) {
    for (const conflict of analysis.conflictRows) {
      errors.push({
        row: conflict.row,
        rollNumber: conflict.rollNumber,
        reason: 'Existing marks found; overwrite confirmation required'
      });
    }
  }

  for (const row of rowsToProcess) {
    const student = await findOrFail(Student, row.student, 'Student');
    const outcome = await applyAssessmentMarksToStudent({
      exam: analysis.exam,
      schedule: analysis.schedule,
      subjectDoc: analysis.subjectDoc,
      student,
      assessmentType: payload.assessmentType,
      marks: row.marks,
      isAbsent: row.isAbsent,
      confirmOverwrite,
      source: 'excel_import',
      fileName: fileName || 'marks.xlsx',
      actorId: user._id
    });

    if (outcome.conflict) {
      errors.push({
        row: row.row,
        rollNumber: row.rollNumber,
        reason: 'Existing marks found; overwrite confirmation required'
      });
    } else {
      imported.push({
        row: row.row,
        rollNumber: row.rollNumber,
        marks: row.marks,
        isAbsent: row.isAbsent,
        assessmentStatus: row.assessmentStatus
      });
    }
  }

  return {
    totalRows: analysis.totalRows,
    importedCount: imported.length,
    failedCount: errors.length,
    imported,
    errors
  };
}

export async function publishExamResults(examId, user) {
  if (!['super_admin', 'admin'].includes(user?.role)) {
    throw new AppError('Only College Administrators or Super Administrators can publish examination results', 403, 'FORBIDDEN');
  }
  const exam = await findOrFail(Examination, examId, 'Examination');

  const eligibleStudents = await Student.find({
    batch: exam.batch,
    academicStatus: 'active'
  }).select('_id rollNumber').lean();

  if (eligibleStudents.length === 0) {
    throw new AppError('No eligible active students found in the examination batch', 400, 'VALIDATION_ERROR');
  }

  const results = await Result.find({
    examination: exam._id,
    student: { $in: eligibleStudents.map((s) => s._id) }
  });
  const resultByStudent = new Map(results.map((r) => [r.student.toString(), r]));

  const incompleteRolls = [];
  for (const stu of eligibleStudents) {
    const resDoc = resultByStudent.get(stu._id.toString());
    if (!resDoc || resDoc.overallStatus === 'incomplete') {
      incompleteRolls.push(stu.rollNumber);
    }
  }

  if (incompleteRolls.length > 0) {
    throw new AppError(
      `Cannot publish results: missing required marks for ${incompleteRolls.length} student(s) (e.g., ${incompleteRolls.slice(0, 5).join(', ')})`,
      409,
      'INCOMPLETE_RESULTS'
    );
  }

  const publishedAt = new Date();
  await Result.updateMany(
    { examination: exam._id, student: { $in: eligibleStudents.map((s) => s._id) } },
    { $set: { isPublished: true, publishedAt, publishedBy: user._id } }
  );

  exam.status = 'published';
  await exam.save();

  await recordAuditLog({
    actor: user,
    action: 'result.publish',
    entityType: 'Examination',
    entityId: exam._id.toString(),
    summary: `Published results for examination ${exam.code || exam._id} (${eligibleStudents.length} students)`,
    metadata: {
      examinationCode: exam.code,
      examinationName: exam.name,
      publishedCount: eligibleStudents.length
    }
  });

  await notifyResultPublished({
    exam,
    studentIds: eligibleStudents.map((s) => s._id)
  });

  return {
    examinationId: exam._id,
    publishedCount: eligibleStudents.length,
    publishedAt,
    publishedBy: user._id
  };
}
