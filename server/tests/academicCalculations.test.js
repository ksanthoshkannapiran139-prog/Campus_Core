import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateSubjectResult,
  compileExamResult,
  formatTwoDecimals,
  resolvePaperCategory
} from '../src/utils/gradeCalculator.js';
import {
  assertValidXlsxBuffer,
  buildAssessmentTemplateBuffer,
  parseAssessmentWorkbook
} from '../src/utils/excelMarksUtils.js';

describe('Step 3 Utilities: Grade Calculator & Excel Marks Utils', () => {
  it('computes Theory paper decimal formulas without intermediate rounding', () => {
    assert.equal(resolvePaperCategory('theory'), 'theory');
    assert.equal(resolvePaperCategory('elective'), 'theory');
    assert.equal(resolvePaperCategory('practical'), 'practical');
    assert.equal(resolvePaperCategory('lab'), 'practical');

    const result = calculateSubjectResult({
      paperCategory: 'theory',
      credits: 4,
      assessments: {
        cia1: { marks: 55.5, isAbsent: false },
        cia2: { marks: 52.0, isAbsent: false },
        endSemester: { marks: 48.5, isAbsent: false }
      }
    });

    assert.equal(result.internalMarks, (107.5 / 150) * 25);
    assert.equal(result.externalMarks, 48.5);
    assert.equal(result.totalMarks, (107.5 / 150) * 25 + 48.5);
    assert.equal(formatTwoDecimals(result.internalMarks), '17.92');
    assert.equal(formatTwoDecimals(result.totalMarks), '66.42');
    assert.equal(result.grade, 'B+');
    assert.equal(result.gradePoint, 7);
    assert.equal(result.subjectStatus, 'pass');
  });

  it('computes Practical paper formulas and tracks internal assessment failure independently', () => {
    const withDefaultFlag = calculateSubjectResult({
      paperCategory: 'practical',
      credits: 2,
      assessments: {
        modelPractical: { marks: 29, isAbsent: false },
        mainPractical: { marks: 52.5, isAbsent: false }
      }
    });

    assert.equal(withDefaultFlag.assessments.modelPractical.assessmentStatus, 'fail');
    assert.equal(withDefaultFlag.assessments.mainPractical.assessmentStatus, 'pass');
    assert.equal(withDefaultFlag.subjectStatus, 'pass');
    assert.equal(formatTwoDecimals(withDefaultFlag.totalMarks), '62.17');

    const withStrictInternalFlag = calculateSubjectResult({
      paperCategory: 'practical',
      credits: 2,
      requireInternalAssessmentPass: true,
      assessments: {
        modelPractical: { marks: 29, isAbsent: false },
        mainPractical: { marks: 52.5, isAbsent: false }
      }
    });

    assert.equal(withStrictInternalFlag.subjectStatus, 'fail');
    assert.equal(withStrictInternalFlag.grade, 'F');
    assert.equal(withStrictInternalFlag.gradePoint, 0);
  });

  it('handles external pass threshold (30/75), absence (AB), and incomplete marks safely', () => {
    const externalFail = calculateSubjectResult({
      paperCategory: 'theory',
      credits: 4,
      assessments: {
        cia1: { marks: 75, isAbsent: false },
        cia2: { marks: 75, isAbsent: false },
        endSemester: { marks: 29.5, isAbsent: false }
      }
    });
    assert.equal(externalFail.totalMarks, 54.5);
    assert.equal(externalFail.subjectStatus, 'fail');
    assert.equal(externalFail.grade, 'F');

    const ciaAbsent = calculateSubjectResult({
      paperCategory: 'theory',
      credits: 4,
      assessments: {
        cia1: { isAbsent: true },
        cia2: { marks: 60, isAbsent: false },
        endSemester: { marks: 45, isAbsent: false }
      }
    });
    assert.equal(ciaAbsent.assessments.cia1.marks, 0);
    assert.equal(ciaAbsent.assessments.cia1.assessmentStatus, 'absent');
    assert.equal(ciaAbsent.internalMarks, 10);
    assert.equal(ciaAbsent.totalMarks, 55);
    assert.equal(ciaAbsent.subjectStatus, 'pass');

    const endSemAbsent = calculateSubjectResult({
      paperCategory: 'theory',
      credits: 4,
      assessments: {
        cia1: { marks: 60, isAbsent: false },
        cia2: { marks: 60, isAbsent: false },
        endSemester: { isAbsent: true }
      }
    });
    assert.equal(endSemAbsent.subjectStatus, 'absent');
    assert.equal(endSemAbsent.grade, 'AB');
    assert.equal(endSemAbsent.gradePoint, 0);

    const incomplete = calculateSubjectResult({
      paperCategory: 'theory',
      credits: 4,
      assessments: {
        cia1: { marks: 60, isAbsent: false }
      }
    });
    assert.equal(incomplete.subjectStatus, 'incomplete');
    assert.equal(incomplete.totalMarks, null);
  });

  it('compiles credit-weighted SGPA and incomplete/fail overall statuses', () => {
    const passSub1 = calculateSubjectResult({
      paperCategory: 'theory',
      credits: 4,
      assessments: {
        cia1: { marks: 70, isAbsent: false },
        cia2: { marks: 70, isAbsent: false },
        endSemester: { marks: 68, isAbsent: false }
      }
    }); // total ~91.33 -> O (10)
    const failSub2 = calculateSubjectResult({
      paperCategory: 'practical',
      credits: 2,
      assessments: {
        modelPractical: { marks: 50, isAbsent: false },
        mainPractical: { marks: 20, isAbsent: false }
      }
    }); // external fail -> F (0)

    const compiled = compileExamResult([passSub1, failSub2], 2);
    assert.equal(compiled.overallStatus, 'fail');
    assert.equal(compiled.overallGrade, 'F');
    assert.equal(formatTwoDecimals(compiled.sgpa), '6.67'); // (4*10 + 2*0)/6 = 6.6666...

    const partial = compileExamResult([passSub1], 2);
    assert.equal(partial.overallStatus, 'incomplete');
    assert.equal(partial.sgpa, null);
  });

  it('builds and parses .xlsx templates and rejects invalid file signatures', async () => {
    assert.throws(() => assertValidXlsxBuffer(Buffer.from('not-a-zip')), /Invalid \.xlsx file signature/);

    const buffer = await buildAssessmentTemplateBuffer({
      assessmentType: 'cia1',
      students: [{ rollNumber: 'CS2501', name: 'Aarav K' }]
    });
    assertValidXlsxBuffer(buffer);

    const parsed = await parseAssessmentWorkbook(buffer);
    assert.deepEqual(parsed.headers, ['rollNumber', 'studentName', 'marksObtained', 'isAbsent', 'remarks']);
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.rows[0].rollNumber, 'CS2501');
  });
});
