export const ASSESSMENT_TYPES = [
  'cia1',
  'cia2',
  'modelPractical',
  'mainPractical',
  'endSemester'
];

export const THEORY_ASSESSMENTS = ['cia1', 'cia2', 'endSemester'];
export const PRACTICAL_ASSESSMENTS = ['modelPractical', 'mainPractical'];

export const ASSESSMENT_MAX_MARKS = 75;
export const ASSESSMENT_PASS_MARKS = 30;
export const SUBJECT_MAX_MARKS = 100;
export const SUBJECT_PASS_MARKS = 30;

// Proposed O-AB grading scale (configurable; pending final college academic sign-off)
export const DEFAULT_GRADING_SCALE = [
  { grade: 'O', minPercentage: 90, gradePoint: 10 },
  { grade: 'A+', minPercentage: 80, gradePoint: 9 },
  { grade: 'A', minPercentage: 70, gradePoint: 8 },
  { grade: 'B+', minPercentage: 60, gradePoint: 7 },
  { grade: 'B', minPercentage: 55, gradePoint: 6 },
  { grade: 'C', minPercentage: 50, gradePoint: 5 },
  { grade: 'P', minPercentage: 30, gradePoint: 4 }
];

export function resolvePaperCategory(subjectType) {
  if (subjectType === 'practical' || subjectType === 'lab') {
    return 'practical';
  }
  return 'theory';
}

export function getAllowedAssessments(paperCategory) {
  return paperCategory === 'practical' ? PRACTICAL_ASSESSMENTS : THEORY_ASSESSMENTS;
}

export function formatTwoDecimals(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return null;
  }
  return Number(value).toFixed(2);
}

export function evaluateSingleAssessment(entry) {
  if (!entry || ((entry.marks === null || entry.marks === undefined) && !entry.isAbsent)) {
    return {
      marks: null,
      maxMarks: ASSESSMENT_MAX_MARKS,
      passMark: ASSESSMENT_PASS_MARKS,
      isAbsent: false,
      assessmentStatus: 'pending',
      enteredBy: entry?.enteredBy || null,
      updatedAt: entry?.updatedAt || null
    };
  }

  if (entry.isAbsent) {
    return {
      marks: 0,
      maxMarks: ASSESSMENT_MAX_MARKS,
      passMark: ASSESSMENT_PASS_MARKS,
      isAbsent: true,
      assessmentStatus: 'absent',
      enteredBy: entry.enteredBy || null,
      updatedAt: entry.updatedAt || null
    };
  }

  const numericMarks = Number(entry.marks);
  return {
    marks: numericMarks,
    maxMarks: ASSESSMENT_MAX_MARKS,
    passMark: ASSESSMENT_PASS_MARKS,
    isAbsent: false,
    assessmentStatus: numericMarks >= ASSESSMENT_PASS_MARKS ? 'pass' : 'fail',
    enteredBy: entry.enteredBy || null,
    updatedAt: entry.updatedAt || null
  };
}

export function lookupGrade(percentage, gradingScale = DEFAULT_GRADING_SCALE) {
  for (const band of gradingScale) {
    if (percentage >= band.minPercentage) {
      return { grade: band.grade, gradePoint: band.gradePoint };
    }
  }
  return { grade: 'F', gradePoint: 0 };
}

export function calculateSubjectResult({
  paperCategory,
  credits = 0,
  maxMarks = SUBJECT_MAX_MARKS,
  passMarks = SUBJECT_PASS_MARKS,
  assessments = {},
  requireInternalAssessmentPass = false,
  gradingScale = DEFAULT_GRADING_SCALE
}) {
  const cia1 = evaluateSingleAssessment(assessments.cia1);
  const cia2 = evaluateSingleAssessment(assessments.cia2);
  const endSemester = evaluateSingleAssessment(assessments.endSemester);
  const modelPractical = evaluateSingleAssessment(assessments.modelPractical);
  const mainPractical = evaluateSingleAssessment(assessments.mainPractical);

  const normalizedAssessments = {
    cia1,
    cia2,
    endSemester,
    modelPractical,
    mainPractical
  };

  let internalMarks = null;
  let externalMarks = null;
  let allEntered = false;
  let externalAbsent = false;
  let externalPassed = false;
  let internalAssessmentsPassed = false;

  if (paperCategory === 'practical') {
    if (modelPractical.assessmentStatus !== 'pending') {
      internalMarks = (modelPractical.marks / ASSESSMENT_MAX_MARKS) * 25;
    }
    if (mainPractical.assessmentStatus !== 'pending') {
      externalMarks = mainPractical.marks;
    }

    allEntered =
      modelPractical.assessmentStatus !== 'pending' &&
      mainPractical.assessmentStatus !== 'pending';
    externalAbsent = mainPractical.isAbsent;
    externalPassed = !mainPractical.isAbsent && mainPractical.marks >= ASSESSMENT_PASS_MARKS;
    internalAssessmentsPassed = modelPractical.assessmentStatus === 'pass';
  } else {
    if (cia1.assessmentStatus !== 'pending' && cia2.assessmentStatus !== 'pending') {
      internalMarks = ((cia1.marks + cia2.marks) / (ASSESSMENT_MAX_MARKS * 2)) * 25;
    }
    if (endSemester.assessmentStatus !== 'pending') {
      externalMarks = endSemester.marks;
    }

    allEntered =
      cia1.assessmentStatus !== 'pending' &&
      cia2.assessmentStatus !== 'pending' &&
      endSemester.assessmentStatus !== 'pending';
    externalAbsent = endSemester.isAbsent;
    externalPassed = !endSemester.isAbsent && endSemester.marks >= ASSESSMENT_PASS_MARKS;
    internalAssessmentsPassed =
      cia1.assessmentStatus === 'pass' && cia2.assessmentStatus === 'pass';
  }

  if (!allEntered) {
    return {
      paperCategory,
      credits,
      maxMarks,
      passMarks,
      assessments: normalizedAssessments,
      internalMarks,
      externalMarks,
      totalMarks: null,
      percentage: null,
      grade: null,
      gradePoint: null,
      subjectStatus: 'incomplete'
    };
  }

  const totalMarks = internalMarks + externalMarks;
  const percentage = maxMarks > 0 ? (totalMarks / maxMarks) * 100 : 0;

  if (externalAbsent) {
    return {
      paperCategory,
      credits,
      maxMarks,
      passMarks,
      assessments: normalizedAssessments,
      internalMarks,
      externalMarks,
      totalMarks,
      percentage,
      grade: 'AB',
      gradePoint: 0,
      subjectStatus: 'absent'
    };
  }

  const passed =
    totalMarks >= passMarks &&
    externalPassed &&
    (!requireInternalAssessmentPass || internalAssessmentsPassed);

  if (!passed) {
    return {
      paperCategory,
      credits,
      maxMarks,
      passMarks,
      assessments: normalizedAssessments,
      internalMarks,
      externalMarks,
      totalMarks,
      percentage,
      grade: 'F',
      gradePoint: 0,
      subjectStatus: 'fail'
    };
  }

  const { grade, gradePoint } = lookupGrade(percentage, gradingScale);
  return {
    paperCategory,
    credits,
    maxMarks,
    passMarks,
    assessments: normalizedAssessments,
    internalMarks,
    externalMarks,
    totalMarks,
    percentage,
    grade,
    gradePoint,
    subjectStatus: 'pass'
  };
}

export function compileExamResult(
  subjectResults,
  scheduledSubjectCount,
  gradingScale = DEFAULT_GRADING_SCALE
) {
  const isComplete =
    scheduledSubjectCount > 0 &&
    subjectResults.length >= scheduledSubjectCount &&
    subjectResults.every((item) => item.subjectStatus !== 'incomplete');

  if (!isComplete) {
    return {
      totalObtained: null,
      totalMaxMarks: null,
      aggregatePercentage: null,
      sgpa: null,
      overallGrade: null,
      overallStatus: 'incomplete'
    };
  }

  let totalObtained = 0;
  let totalMaxMarks = 0;
  let totalCredits = 0;
  let weightedPoints = 0;

  for (const item of subjectResults) {
    totalObtained += item.totalMarks;
    totalMaxMarks += item.maxMarks;
    const credits = Number(item.credits) || 0;
    totalCredits += credits;
    weightedPoints += credits * (item.gradePoint || 0);
  }

  const aggregatePercentage = totalMaxMarks > 0 ? (totalObtained / totalMaxMarks) * 100 : 0;
  const sgpa = totalCredits > 0 ? weightedPoints / totalCredits : 0;

  const allPassed = subjectResults.every((item) => item.subjectStatus === 'pass');
  const allAbsent = subjectResults.every((item) => item.subjectStatus === 'absent');

  let overallStatus = 'fail';
  let overallGrade = allAbsent ? 'AB' : 'F';

  if (allPassed) {
    overallStatus = 'pass';
    overallGrade = lookupGrade(aggregatePercentage, gradingScale).grade;
  }

  return {
    totalObtained,
    totalMaxMarks,
    aggregatePercentage,
    sgpa,
    overallGrade,
    overallStatus
  };
}

export function formatResultForDisplay(resultDoc) {
  const plain = typeof resultDoc?.toObject === 'function' ? resultDoc.toObject() : resultDoc;
  if (!plain) return null;

  return {
    ...plain,
    display: {
      totalObtained: formatTwoDecimals(plain.totalObtained),
      aggregatePercentage: formatTwoDecimals(plain.aggregatePercentage),
      sgpa: formatTwoDecimals(plain.sgpa)
    },
    subjectResults: (plain.subjectResults || []).map((sub) => ({
      ...sub,
      display: {
        internalMarks: formatTwoDecimals(sub.internalMarks),
        externalMarks: formatTwoDecimals(sub.externalMarks),
        totalMarks: formatTwoDecimals(sub.totalMarks),
        percentage: formatTwoDecimals(sub.percentage)
      }
    }))
  };
}
