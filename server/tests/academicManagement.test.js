import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import ExcelJS from 'exceljs';
import mongoose from 'mongoose';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-key-for-unit-tests';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key-for-unit-tests';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/userModel.js');
const { Department } = await import('../src/models/departmentModel.js');
const { Section } = await import('../src/models/sectionModel.js');
const { Subject } = await import('../src/models/subjectModel.js');
const { Staff } = await import('../src/models/staffModel.js');
const { Student } = await import('../src/models/studentModel.js');
const { Parent } = await import('../src/models/parentModel.js');
const { Timetable } = await import('../src/models/timetableModel.js');
const { Attendance } = await import('../src/models/attendanceModel.js');
const { Examination } = await import('../src/models/examinationModel.js');
const { Result } = await import('../src/models/resultModel.js');
const { AcademicEvent } = await import('../src/models/academicEventModel.js');
const { createAccessToken } = await import('../src/utils/tokenUtils.js');

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function buildXlsxBuffer(rows) {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Marks');
  sheet.addRow(['rollNumber', 'studentName', 'marksObtained', 'isAbsent', 'remarks']);
  for (const r of rows) {
    sheet.addRow(r);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('Step 3 Academic Management APIs', () => {
  const stubs = [];

  function stubMethod(target, method, impl) {
    const original = target[method];
    target[method] = impl;
    stubs.push(() => {
      target[method] = original;
    });
  }

  function makeQueryChain(result) {
    const chain = {
      sort: () => chain,
      skip: () => chain,
      limit: () => chain,
      select: () => chain,
      populate: () => chain,
      lean: async () => result,
      then: (resolve, reject) => Promise.resolve(result).then(resolve, reject)
    };
    return chain;
  }

  afterEach(() => {
    while (stubs.length) {
      stubs.pop()();
    }
  });

  it('detects Timetable section, faculty, and room conflicts and enforces HOD/staff RBAC', async () => {
    const app = createApp();
    const deptId = new mongoose.Types.ObjectId();
    const otherDeptId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();
    const batchId = new mongoose.Types.ObjectId();
    const sectionAId = new mongoose.Types.ObjectId();
    const sectionBId = new mongoose.Types.ObjectId();
    const subjectId = new mongoose.Types.ObjectId();
    const faculty1Id = new mongoose.Types.ObjectId();
    const faculty2Id = new mongoose.Types.ObjectId();

    const hodUser = { _id: new mongoose.Types.ObjectId(), name: 'HOD', email: 'hod@campuscore.test', role: 'hod', isActive: true };
    const staffUser = { _id: new mongoose.Types.ObjectId(), name: 'Staff', email: 'staff@campuscore.test', role: 'staff', isActive: true };
    const users = new Map([
      [hodUser._id.toString(), hodUser],
      [staffUser._id.toString(), staffUser]
    ]);

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id) || null }));
    stubMethod(Staff, 'findOne', ({ user }) =>
      makeQueryChain(
        user.toString() === hodUser._id.toString()
          ? { _id: new mongoose.Types.ObjectId(), user: hodUser._id, department: deptId }
          : null
      )
    );
    stubMethod(Section, 'findById', async (id) => {
      if (id === sectionAId.toString()) {
        return { _id: sectionAId, department: deptId, course: courseId, batch: batchId, semester: 3, room: 'R101' };
      }
      if (id === sectionBId.toString()) {
        return { _id: sectionBId, department: deptId, course: courseId, batch: batchId, semester: 3, room: 'R102' };
      }
      return null;
    });
    stubMethod(Subject, 'findById', async () => ({ _id: subjectId, course: courseId, semester: 3 }));
    stubMethod(Staff, 'findById', async (id) => ({
      _id: id,
      employmentStatus: 'active'
    }));

    const timetables = [];
    stubMethod(Timetable, 'find', () => makeQueryChain(timetables));
    stubMethod(Timetable, 'create', async (payload) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...payload };
      timetables.push(doc);
      return doc;
    });
    stubMethod(Timetable, 'findById', (id) =>
      makeQueryChain(timetables.find((t) => t._id.toString() === id.toString()) || null)
    );

    const hodToken = createAccessToken(hodUser);
    const staffToken = createAccessToken(staffUser);

    await withServer(app, async (baseUrl) => {
      // Staff cannot create timetable -> 403
      const staffRes = await fetch(`${baseUrl}/api/timetables`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
        body: JSON.stringify({
          academicYear: '2025-2026',
          section: sectionAId.toString(),
          subject: subjectId.toString(),
          faculty: faculty1Id.toString(),
          dayOfWeek: 'monday',
          periodNumber: 1,
          startTime: '09:00',
          endTime: '09:50',
          room: 'LH-1'
        })
      });
      assert.equal(staffRes.status, 403);

      // HOD creates valid slot -> 201
      const okRes = await fetch(`${baseUrl}/api/timetables`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          academicYear: '2025-2026',
          section: sectionAId.toString(),
          subject: subjectId.toString(),
          faculty: faculty1Id.toString(),
          dayOfWeek: 'monday',
          periodNumber: 1,
          startTime: '09:00',
          endTime: '09:50',
          room: 'LH-1'
        })
      });
      assert.equal(okRes.status, 201);

      // Section conflict -> 409
      const secConflict = await fetch(`${baseUrl}/api/timetables`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          academicYear: '2025-2026',
          section: sectionAId.toString(),
          subject: subjectId.toString(),
          faculty: faculty2Id.toString(),
          dayOfWeek: 'monday',
          periodNumber: 2,
          startTime: '09:30',
          endTime: '10:20',
          room: 'LH-2'
        })
      });
      assert.equal(secConflict.status, 409);

      // Faculty conflict -> 409
      const facConflict = await fetch(`${baseUrl}/api/timetables`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          academicYear: '2025-2026',
          section: sectionBId.toString(),
          subject: subjectId.toString(),
          faculty: faculty1Id.toString(),
          dayOfWeek: 'monday',
          periodNumber: 1,
          startTime: '09:00',
          endTime: '09:50',
          room: 'LH-2'
        })
      });
      assert.equal(facConflict.status, 409);

      // Room conflict -> 409
      const roomConflict = await fetch(`${baseUrl}/api/timetables`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          academicYear: '2025-2026',
          section: sectionBId.toString(),
          subject: subjectId.toString(),
          faculty: faculty2Id.toString(),
          dayOfWeek: 'monday',
          periodNumber: 1,
          startTime: '09:00',
          endTime: '09:50',
          room: 'lh-1'
        })
      });
      assert.equal(roomConflict.status, 409);

      // Cross-department HOD blocked -> 403
      stubMethod(Section, 'findById', async () => ({
        _id: sectionAId,
        department: otherDeptId,
        course: courseId,
        batch: batchId,
        semester: 3
      }));
      const crossDept = await fetch(`${baseUrl}/api/timetables`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          academicYear: '2025-2026',
          section: sectionAId.toString(),
          subject: subjectId.toString(),
          faculty: faculty2Id.toString(),
          dayOfWeek: 'tuesday',
          periodNumber: 1,
          startTime: '09:00',
          endTime: '09:50'
        })
      });
      assert.equal(crossDept.status, 403);
    });
  });

  it('calculates attendance (Present+Late, Excused excluded, 75% shortage, 0 sessions null) and enforces lock', async () => {
    const app = createApp();
    const deptId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();
    const batchId = new mongoose.Types.ObjectId();
    const sectionId = new mongoose.Types.ObjectId();
    const subjectId = new mongoose.Types.ObjectId();
    const stu1Id = new mongoose.Types.ObjectId();
    const stu2Id = new mongoose.Types.ObjectId();

    const adminUser = { _id: new mongoose.Types.ObjectId(), name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const principalUser = { _id: new mongoose.Types.ObjectId(), name: 'Principal', email: 'principal@campuscore.test', role: 'principal', isActive: true };
    const staffUser = { _id: new mongoose.Types.ObjectId(), name: 'Staff', email: 'staff@campuscore.test', role: 'staff', isActive: true };
    const staffDoc = {
      _id: new mongoose.Types.ObjectId(),
      user: staffUser._id,
      department: deptId,
      assignedSubjects: [subjectId]
    };
    const users = new Map([
      [adminUser._id.toString(), adminUser],
      [principalUser._id.toString(), principalUser],
      [staffUser._id.toString(), staffUser]
    ]);

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id) || null }));
    stubMethod(Staff, 'findOne', () => makeQueryChain(staffDoc));
    stubMethod(Section, 'find', () => makeQueryChain([]));
    stubMethod(Section, 'findById', async () => ({
      _id: sectionId,
      department: deptId,
      course: courseId,
      batch: batchId,
      semester: 1
    }));
    stubMethod(Subject, 'findById', async () => ({
      _id: subjectId,
      course: courseId,
      semester: 1,
      code: 'CS101',
      name: 'Programming'
    }));
    stubMethod(Student, 'countDocuments', async () => 2);

    const attendanceSessions = [
      {
        _id: new mongoose.Types.ObjectId(),
        date: new Date('2026-12-01T00:00:00.000Z'),
        department: deptId,
        section: sectionId,
        subject: { _id: subjectId, name: 'Programming', code: 'CS101' },
        periodNumber: 1,
        isLocked: false,
        records: [
          { student: stu1Id, status: 'present' },
          { student: stu2Id, status: 'excused' }
        ]
      },
      {
        _id: new mongoose.Types.ObjectId(),
        date: new Date('2026-12-02T00:00:00.000Z'),
        department: deptId,
        section: sectionId,
        subject: { _id: subjectId, name: 'Programming', code: 'CS101' },
        periodNumber: 1,
        isLocked: false,
        records: [
          { student: stu1Id, status: 'late' },
          { student: stu2Id, status: 'excused' }
        ]
      },
      {
        _id: new mongoose.Types.ObjectId(),
        date: new Date('2026-12-03T00:00:00.000Z'),
        department: deptId,
        section: sectionId,
        subject: { _id: subjectId, name: 'Programming', code: 'CS101' },
        periodNumber: 1,
        isLocked: false,
        records: [
          { student: stu1Id, status: 'absent' }
        ]
      }
    ];
    // stu1: 1 present + 1 late + 1 absent = 2/3 = 66.67% (<75% -> hasShortage: true)
    // stu2: 2 excused only -> countedSessions = 0 -> percentage = null, hasShortage: false

    const attendanceDoc = {
      ...attendanceSessions[0],
      subject: subjectId,
      save: async function save() {
        attendanceSessions[0].isLocked = this.isLocked;
        return this;
      }
    };

    stubMethod(Attendance, 'find', () => makeQueryChain(attendanceSessions));
    stubMethod(Attendance, 'findById', (id) => {
      if (id.toString() === attendanceDoc._id.toString()) return makeQueryChain(attendanceDoc);
      return makeQueryChain(null);
    });

    const adminToken = createAccessToken(adminUser);
    const principalToken = createAccessToken(principalUser);
    const staffToken = createAccessToken(staffUser);

    await withServer(app, async (baseUrl) => {
      const sumRes = await fetch(`${baseUrl}/api/attendance/summary`, {
        headers: { Authorization: `Bearer ${staffToken}` }
      });
      assert.equal(sumRes.status, 200);
      const sumBody = await sumRes.json();
      const s1 = sumBody.data.students.find((s) => s.student === stu1Id.toString());
      const s2 = sumBody.data.students.find((s) => s.student === stu2Id.toString());
      assert.equal(s1.overall.attendedSessions, 2);
      assert.equal(s1.overall.countedSessions, 3);
      assert.equal(s1.overall.displayAttendancePercentage, '66.67');
      assert.equal(s1.overall.hasShortage, true);

      assert.equal(s2.overall.excused, 2);
      assert.equal(s2.overall.countedSessions, 0);
      assert.equal(s2.overall.attendancePercentage, null);
      assert.equal(s2.overall.hasShortage, false);

      // Staff cannot lock attendance -> 403
      const staffLock = await fetch(`${baseUrl}/api/attendance/${attendanceDoc._id}/lock`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
        body: JSON.stringify({ isLocked: true })
      });
      assert.equal(staffLock.status, 403);

      // Discontinued Principal token is rejected -> 403
      const principalLock = await fetch(`${baseUrl}/api/attendance/${attendanceDoc._id}/lock`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${principalToken}` },
        body: JSON.stringify({ isLocked: true })
      });
      assert.equal(principalLock.status, 403);

      // Admin locks attendance -> 200
      const adminLock = await fetch(`${baseUrl}/api/attendance/${attendanceDoc._id}/lock`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ isLocked: true })
      });
      assert.equal(adminLock.status, 200);
      assert.equal(attendanceDoc.isLocked, true);

      // Editing locked attendance fails -> 409
      const lockedEdit = await fetch(`${baseUrl}/api/attendance/${attendanceDoc._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
        body: JSON.stringify({ records: [{ student: stu1Id.toString(), status: 'present' }] })
      });
      assert.equal(lockedEdit.status, 409);
    });
  });

  it('enforces Excel .xlsx security, two-step preview/confirm, overwrite guard, audit history, and strict publish gate', async () => {
    const app = createApp();
    const deptId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();
    const batchId = new mongoose.Types.ObjectId();
    const sectionId = new mongoose.Types.ObjectId();
    const subjectId = new mongoose.Types.ObjectId();
    const examId = new mongoose.Types.ObjectId();

    const adminUser = { _id: new mongoose.Types.ObjectId(), name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const principalUser = { _id: new mongoose.Types.ObjectId(), name: 'Principal', email: 'principal@campuscore.test', role: 'principal', isActive: true };
    const hodUser = { _id: new mongoose.Types.ObjectId(), name: 'HOD', email: 'hod@campuscore.test', role: 'hod', isActive: true };
    const staffUser = { _id: new mongoose.Types.ObjectId(), name: 'Staff', email: 'staff@campuscore.test', role: 'staff', isActive: true };
    const stu1User = { _id: new mongoose.Types.ObjectId(), name: 'Student 1', email: 'stu1@campuscore.test', role: 'student', isActive: true };
    const stu2User = { _id: new mongoose.Types.ObjectId(), name: 'Student 2', email: 'stu2@campuscore.test', role: 'student', isActive: true };
    const parentUser = { _id: new mongoose.Types.ObjectId(), name: 'Parent 1', email: 'parent1@campuscore.test', role: 'parent', isActive: true };

    const users = new Map([
      [adminUser._id.toString(), adminUser],
      [principalUser._id.toString(), principalUser],
      [hodUser._id.toString(), hodUser],
      [staffUser._id.toString(), staffUser],
      [stu1User._id.toString(), stu1User],
      [stu2User._id.toString(), stu2User],
      [parentUser._id.toString(), parentUser]
    ]);

    const staffDoc = {
      _id: new mongoose.Types.ObjectId(),
      user: staffUser._id,
      department: deptId,
      assignedSubjects: [subjectId]
    };
    const hodStaffDoc = {
      _id: new mongoose.Types.ObjectId(),
      user: hodUser._id,
      department: deptId,
      assignedSubjects: [] // HOD does NOT have subjectId assigned -> can review dept, cannot edit/import!
    };

    const stu1 = {
      _id: new mongoose.Types.ObjectId(),
      user: { _id: stu1User._id, name: 'Student 1' },
      rollNumber: 'CS2501',
      department: deptId,
      course: courseId,
      batch: batchId,
      section: sectionId,
      academicStatus: 'active'
    };
    const stu2 = {
      _id: new mongoose.Types.ObjectId(),
      user: { _id: stu2User._id, name: 'Student 2' },
      rollNumber: 'CS2502',
      department: deptId,
      course: courseId,
      batch: batchId,
      section: sectionId,
      academicStatus: 'active'
    };

    const examDoc = {
      _id: examId,
      name: 'Sem 1 Exam',
      code: 'SEM1',
      department: deptId,
      course: courseId,
      batch: batchId,
      semester: 1,
      status: 'ongoing',
      requireInternalAssessmentPass: false,
      schedules: [
        {
          subject: subjectId,
          paperCategory: 'theory',
          allowedAssessments: ['cia1', 'cia2', 'endSemester'],
          maxMarks: 100,
          passMarks: 30
        }
      ],
      save: async function save() { return this; }
    };

    const resultDocs = [];

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id) || null }));
    stubMethod(Staff, 'findOne', ({ user }) => {
      if (user.toString() === staffUser._id.toString()) return makeQueryChain(staffDoc);
      if (user.toString() === hodUser._id.toString()) return makeQueryChain(hodStaffDoc);
      return makeQueryChain(null);
    });
    stubMethod(Examination, 'findById', async (id) => (id.toString() === examId.toString() ? examDoc : null));
    stubMethod(Subject, 'findById', async () => ({
      _id: subjectId,
      code: 'CS101',
      type: 'theory',
      credits: 4,
      maxMarks: 100,
      passMarks: 30
    }));
    stubMethod(Section, 'findById', async () => ({ _id: sectionId, name: 'A', department: deptId }));
    stubMethod(Student, 'find', () => makeQueryChain([stu1, stu2]));
    stubMethod(Student, 'findById', async (id) => {
      if (id.toString() === stu1._id.toString()) return stu1;
      if (id.toString() === stu2._id.toString()) return stu2;
      return null;
    });
    stubMethod(Student, 'findOne', ({ user }) => {
      if (user.toString() === stu1User._id.toString()) return makeQueryChain(stu1);
      return makeQueryChain(null);
    });
    stubMethod(Parent, 'findOne', () =>
      makeQueryChain({
        _id: new mongoose.Types.ObjectId(),
        user: parentUser._id,
        linkedStudents: [{ student: stu1._id, verificationStatus: 'verified' }]
      })
    );

    stubMethod(Result, 'find', (query = {}) => {
      let matched = resultDocs;
      if (query.isPublished !== undefined) {
        matched = matched.filter((r) => r.isPublished === query.isPublished);
      }
      if (query.student) {
        const allowed = Array.isArray(query.student.$in)
          ? query.student.$in.map((id) => id.toString())
          : [query.student.toString()];
        matched = matched.filter((r) => allowed.includes(r.student.toString()));
      }
      return makeQueryChain(matched);
    });
    stubMethod(Result, 'countDocuments', async (query = {}) => {
      let matched = resultDocs;
      if (query.isPublished !== undefined) {
        matched = matched.filter((r) => r.isPublished === query.isPublished);
      }
      if (query.student) {
        const allowed = Array.isArray(query.student.$in)
          ? query.student.$in.map((id) => id.toString())
          : [query.student.toString()];
        matched = matched.filter((r) => allowed.includes(r.student.toString()));
      }
      return matched.length;
    });
    stubMethod(Result, 'findOne', async ({ student }) =>
      resultDocs.find((r) => r.student.toString() === student.toString()) || null
    );
    stubMethod(Result, 'updateMany', async (_query, update) => {
      for (const doc of resultDocs) {
        Object.assign(doc, update.$set);
      }
    });

    // Intercept Result constructor via Result.prototype.save
    stubMethod(Result.prototype, 'save', async function save() {
      const existing = resultDocs.findIndex(
        (r) => r.student.toString() === this.student.toString()
      );
      if (existing === -1) {
        resultDocs.push(this);
      } else {
        resultDocs[existing] = this;
      }
      return this;
    });

    const adminToken = createAccessToken(adminUser);
    const principalToken = createAccessToken(principalUser);
    const hodToken = createAccessToken(hodUser);
    const staffToken = createAccessToken(staffUser);
    const stuToken = createAccessToken(stu1User);
    const parentToken = createAccessToken(parentUser);

    await withServer(app, async (baseUrl) => {
      // Principal is read-only on Exam CRUD & Marks -> 403
      const principalExam = await fetch(`${baseUrl}/api/examinations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${principalToken}` },
        body: JSON.stringify({
          name: 'Test',
          code: 'T1',
          academicYear: '2025-2026',
          batch: batchId.toString(),
          semester: 1,
          startDate: '2026-12-01',
          endDate: '2026-12-10',
          schedules: [{ subject: subjectId.toString() }]
        })
      });
      assert.equal(principalExam.status, 403);

      // HOD without subjectId in assignedSubjects cannot enter marks -> 403
      const hodEdit = await fetch(`${baseUrl}/api/results/marks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          examination: examId.toString(),
          subject: subjectId.toString(),
          assessmentType: 'cia1',
          entries: [{ student: stu1._id.toString(), marks: 55.5, isAbsent: false }]
        })
      });
      assert.equal(hodEdit.status, 403);

      // Reject non-xlsx spoofed file signature -> 400
      const fakeForm = new FormData();
      fakeForm.append('examinationId', examId.toString());
      fakeForm.append('subjectId', subjectId.toString());
      fakeForm.append('assessmentType', 'cia1');
      fakeForm.append(
        'file',
        new Blob([Buffer.from('not-a-zip')], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }),
        'spoof.xlsx'
      );
      const badUpload = await fetch(`${baseUrl}/api/results/marks/import/preview`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${staffToken}` },
        body: fakeForm
      });
      assert.equal(badUpload.status, 400);

      // Mismatched assessment type (modelPractical on theory paper) -> 400
      const validCia1Buf = await buildXlsxBuffer([
        ['CS2501', 'Student 1', 55.5, 'false', ''],
        ['CS2501', 'Duplicate', 60, 'false', ''],
        ['CS2502', 'Student 2', 80, 'false', 'exceeds 75'],
        ['CS9999', 'Missing', 50, 'false', 'unknown']
      ]);
      const mismatchForm = new FormData();
      mismatchForm.append('examinationId', examId.toString());
      mismatchForm.append('subjectId', subjectId.toString());
      mismatchForm.append('assessmentType', 'modelPractical');
      mismatchForm.append(
        'file',
        new Blob([validCia1Buf], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }),
        'cia1.xlsx'
      );
      const mismatchRes = await fetch(`${baseUrl}/api/results/marks/import/preview`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${staffToken}` },
        body: mismatchForm
      });
      assert.equal(mismatchRes.status, 400);

      // Step A: Preview partial success -> 1 valid, 3 errors, 0 DB writes
      const previewForm = new FormData();
      previewForm.append('examinationId', examId.toString());
      previewForm.append('subjectId', subjectId.toString());
      previewForm.append('sectionId', sectionId.toString());
      previewForm.append('assessmentType', 'cia1');
      previewForm.append(
        'file',
        new Blob([validCia1Buf], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }),
        'cia1.xlsx'
      );
      const previewRes = await fetch(`${baseUrl}/api/results/marks/import/preview`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${staffToken}` },
        body: previewForm
      });
      assert.equal(previewRes.status, 200);
      const previewBody = await previewRes.json();
      assert.equal(previewBody.data.validCount, 1);
      assert.equal(previewBody.data.errorCount, 3);
      assert.equal(resultDocs.length, 0);

      // Step B: Confirm import (partial success) -> 1 imported, 3 row errors
      const confirmForm = new FormData();
      confirmForm.append('examinationId', examId.toString());
      confirmForm.append('subjectId', subjectId.toString());
      confirmForm.append('sectionId', sectionId.toString());
      confirmForm.append('assessmentType', 'cia1');
      confirmForm.append(
        'file',
        new Blob([validCia1Buf], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }),
        'cia1.xlsx'
      );
      const confirmRes = await fetch(`${baseUrl}/api/results/marks/import/confirm`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${staffToken}` },
        body: confirmForm
      });
      assert.equal(confirmRes.status, 200);
      const confirmBody = await confirmRes.json();
      assert.equal(confirmBody.data.importedCount, 1);
      assert.equal(confirmBody.data.failedCount, 3);
      assert.equal(resultDocs[0].subjectResults[0].assessments.cia1.marks, 55.5);

      // Overwrite conflict blocked when confirmOverwrite=false
      const overwriteBuf = await buildXlsxBuffer([['CS2501', 'Student 1', 62.5, 'false', '']]);
      const noOverwriteForm = new FormData();
      noOverwriteForm.append('examinationId', examId.toString());
      noOverwriteForm.append('subjectId', subjectId.toString());
      noOverwriteForm.append('assessmentType', 'cia1');
      noOverwriteForm.append('confirmOverwrite', 'false');
      noOverwriteForm.append(
        'file',
        new Blob([overwriteBuf], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }),
        'cia1-update.xlsx'
      );
      const blockedOverwrite = await fetch(`${baseUrl}/api/results/marks/import/confirm`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${staffToken}` },
        body: noOverwriteForm
      });
      assert.equal(blockedOverwrite.status, 200);
      const blockedBody = await blockedOverwrite.json();
      assert.equal(blockedBody.data.importedCount, 0);
      assert.equal(blockedBody.data.failedCount, 1);
      assert.equal(resultDocs[0].subjectResults[0].assessments.cia1.marks, 55.5);

      // Explicit confirmOverwrite=true updates marks + records immutable audit history
      const yesOverwriteForm = new FormData();
      yesOverwriteForm.append('examinationId', examId.toString());
      yesOverwriteForm.append('subjectId', subjectId.toString());
      yesOverwriteForm.append('assessmentType', 'cia1');
      yesOverwriteForm.append('confirmOverwrite', 'true');
      yesOverwriteForm.append(
        'file',
        new Blob([overwriteBuf], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }),
        'cia1-update.xlsx'
      );
      const okOverwrite = await fetch(`${baseUrl}/api/results/marks/import/confirm`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${staffToken}` },
        body: yesOverwriteForm
      });
      assert.equal(okOverwrite.status, 200);
      const okOverwriteBody = await okOverwrite.json();
      assert.equal(okOverwriteBody.data.importedCount, 1);
      assert.equal(resultDocs[0].subjectResults[0].assessments.cia1.marks, 62.5);
      assert.equal(resultDocs[0].subjectResults[0].auditHistory.length, 2);
      assert.equal(resultDocs[0].subjectResults[0].auditHistory[1].previousMarks, 55.5);
      assert.equal(resultDocs[0].subjectResults[0].auditHistory[1].newMarks, 62.5);

      // Unpublished results invisible to Student & Parent
      const stuUnpub = await fetch(`${baseUrl}/api/results/me`, {
        headers: { Authorization: `Bearer ${stuToken}` }
      });
      assert.equal((await stuUnpub.json()).data.results.length, 0);

      // Strict Publish Gate: super_admin/admin CANNOT publish when stu1/stu2 missing required marks -> 409
      const blockedPublish = await fetch(`${baseUrl}/api/results/examinations/${examId}/publish`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(blockedPublish.status, 409);

      // Complete remaining assessments (cia2 + endSemester for stu1, and all 3 w/ AB for stu2)
      await fetch(`${baseUrl}/api/results/marks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
        body: JSON.stringify({
          examination: examId.toString(),
          subject: subjectId.toString(),
          assessmentType: 'cia2',
          entries: [
            { student: stu1._id.toString(), marks: 62.5, isAbsent: false },
            { student: stu2._id.toString(), marks: 45, isAbsent: false }
          ]
        })
      });
      await fetch(`${baseUrl}/api/results/marks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
        body: JSON.stringify({
          examination: examId.toString(),
          subject: subjectId.toString(),
          assessmentType: 'cia1',
          entries: [{ student: stu2._id.toString(), marks: 45, isAbsent: false }]
        })
      });
      await fetch(`${baseUrl}/api/results/marks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
        body: JSON.stringify({
          examination: examId.toString(),
          subject: subjectId.toString(),
          assessmentType: 'endSemester',
          entries: [
            { student: stu1._id.toString(), marks: 55, isAbsent: false },
            { student: stu2._id.toString(), isAbsent: true }
          ]
        })
      });

      // HOD cannot publish examination results -> 403
      const hodPublish = await fetch(`${baseUrl}/api/results/examinations/${examId}/publish`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${hodToken}` }
      });
      assert.equal(hodPublish.status, 403);

      // Admin publishes results -> 200
      const okPublish = await fetch(`${baseUrl}/api/results/examinations/${examId}/publish`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(okPublish.status, 200);
      assert.equal(examDoc.status, 'published');

      // Student & verified Parent now see published result with 2-decimal display
      const stuPub = await fetch(`${baseUrl}/api/results/me`, {
        headers: { Authorization: `Bearer ${stuToken}` }
      });
      const stuPubBody = await stuPub.json();
      assert.equal(stuPubBody.data.results.length, 1);
      assert.equal(stuPubBody.data.results[0].overallStatus, 'pass');
      assert.equal(stuPubBody.data.results[0].subjectResults[0].auditHistory, undefined);

      const parentPub = await fetch(`${baseUrl}/api/results/me`, {
        headers: { Authorization: `Bearer ${parentToken}` }
      });
      assert.equal((await parentPub.json()).data.results.length, 1);
    });
  });

  it('enforces Academic Calendar department vs college-wide permissions and returns Dashboard Summary', async () => {
    const app = createApp();
    const deptId = new mongoose.Types.ObjectId();
    const hodUser = { _id: new mongoose.Types.ObjectId(), name: 'HOD', email: 'hod@campuscore.test', role: 'hod', isActive: true };
    const principalUser = { _id: new mongoose.Types.ObjectId(), name: 'Principal', email: 'principal@campuscore.test', role: 'principal', isActive: true };
    const adminUser = { _id: new mongoose.Types.ObjectId(), name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const users = new Map([
      [hodUser._id.toString(), hodUser],
      [principalUser._id.toString(), principalUser],
      [adminUser._id.toString(), adminUser]
    ]);

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id) || null }));
    stubMethod(User, 'countDocuments', async () => 7);
    stubMethod(Department, 'countDocuments', async () => 3);
    stubMethod(Student, 'countDocuments', async () => 120);
    stubMethod(Staff, 'countDocuments', async () => 18);
    stubMethod(Staff, 'findOne', () =>
      makeQueryChain({ _id: new mongoose.Types.ObjectId(), user: hodUser._id, department: deptId })
    );
    stubMethod(Department, 'findById', async () => ({ _id: deptId, name: 'CSE' }));

    const events = [];
    stubMethod(AcademicEvent, 'create', async (p) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...p };
      events.push(doc);
      return doc;
    });
    stubMethod(AcademicEvent, 'findById', (id) =>
      makeQueryChain(events.find((e) => e._id.toString() === id.toString()) || null)
    );

    const hodToken = createAccessToken(hodUser);
    const principalToken = createAccessToken(principalUser);
    const adminToken = createAccessToken(adminUser);

    await withServer(app, async (baseUrl) => {
      // HOD cannot create college-wide or department calendar events -> 403
      const hodGlobal = await fetch(`${baseUrl}/api/calendar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          title: 'Annual Holiday',
          eventType: 'holiday',
          startDate: '2026-12-25',
          endDate: '2026-12-25',
          academicYear: '2026-2027',
          department: null
        })
      });
      assert.equal(hodGlobal.status, 403);

      const hodDept = await fetch(`${baseUrl}/api/calendar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          title: 'Dept Symposium',
          eventType: 'event',
          startDate: '2026-12-28',
          endDate: '2026-12-28',
          academicYear: '2026-2027',
          department: deptId.toString()
        })
      });
      assert.equal(hodDept.status, 403);

      // Discontinued Principal cannot manage calendar -> 403
      const prinBlocked = await fetch(`${baseUrl}/api/calendar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${principalToken}` },
        body: JSON.stringify({
          title: 'Semester Opening',
          eventType: 'academic',
          startDate: '2027-01-04',
          endDate: '2027-01-04',
          academicYear: '2026-2027',
          department: null
        })
      });
      assert.equal(prinBlocked.status, 403);

      // Admin creates college-wide event -> 201
      const adminGlobal = await fetch(`${baseUrl}/api/calendar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          title: 'Semester Opening',
          eventType: 'academic',
          startDate: '2027-01-04',
          endDate: '2027-01-04',
          academicYear: '2026-2027',
          department: null
        })
      });
      assert.equal(adminGlobal.status, 201);

      // Dashboard Summary
      const dashRes = await fetch(`${baseUrl}/api/dashboard/summary`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(dashRes.status, 200);
      const dashBody = await dashRes.json();
      assert.equal(dashBody.data.role, 'admin');
      assert.equal(dashBody.data.metrics.length, 4);
      assert.equal(dashBody.data.metrics[0].value, 3);
    });
  });

  it('returns zeroed dashboard metrics for unlinked HOD while enforcing strict 403 on HOD CRUD and scoping linked HOD', async () => {
    const app = createApp();
    const deptId = new mongoose.Types.ObjectId();
    const sectionId = new mongoose.Types.ObjectId();
    const subjectId = new mongoose.Types.ObjectId();
    const facultyId = new mongoose.Types.ObjectId();

    const unlinkedHod = { _id: new mongoose.Types.ObjectId(), name: 'Unlinked HOD', email: 'hod_unlinked@campuscore.test', role: 'hod', isActive: true };
    const linkedHod = { _id: new mongoose.Types.ObjectId(), name: 'Linked HOD', email: 'hod_linked@campuscore.test', role: 'hod', isActive: true };
    const users = new Map([
      [unlinkedHod._id.toString(), unlinkedHod],
      [linkedHod._id.toString(), linkedHod]
    ]);

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id) || null }));
    stubMethod(Staff, 'findOne', ({ user }) =>
      makeQueryChain(
        user?.toString() === linkedHod._id.toString()
          ? { _id: new mongoose.Types.ObjectId(), user: linkedHod._id, department: deptId }
          : null
      )
    );

    const capturedFilters = {};
    stubMethod(Student, 'countDocuments', async (filter) => {
      capturedFilters.student = filter;
      return 25;
    });
    stubMethod(Staff, 'countDocuments', async (filter) => {
      capturedFilters.staff = filter;
      return 6;
    });
    stubMethod(Attendance, 'countDocuments', async (filter) => {
      capturedFilters.attendance = filter;
      return 12;
    });
    stubMethod(Examination, 'countDocuments', async (filter) => {
      capturedFilters.exam = filter;
      return 3;
    });
    stubMethod(Section, 'findById', async () => ({ _id: sectionId, department: deptId }));
    stubMethod(Subject, 'findById', async () => ({ _id: subjectId, department: deptId }));
    stubMethod(Staff, 'findById', async () => ({ _id: facultyId, department: deptId }));
    stubMethod(Department, 'findById', async () => ({ _id: deptId, name: 'CSE' }));

    const unlinkedToken = createAccessToken(unlinkedHod);
    const linkedToken = createAccessToken(linkedHod);

    await withServer(app, async (baseUrl) => {
      // Unlinked HOD receives HTTP 200 with zero-valued metrics on dashboard
      const unlinkedDash = await fetch(`${baseUrl}/api/dashboard/summary`, {
        headers: { Authorization: `Bearer ${unlinkedToken}` }
      });
      assert.equal(unlinkedDash.status, 200);
      const unlinkedBody = await unlinkedDash.json();
      assert.equal(unlinkedBody.data.role, 'hod');
      assert.deepEqual(unlinkedBody.data.metrics, [
        { label: 'Department students', value: 0 },
        { label: 'Department faculty', value: 0 },
        { label: 'Attendance sessions', value: 0 },
        { label: 'Department exams', value: 0 }
      ]);

      // Unlinked HOD remains strictly blocked (403) on department-scoped academic CRUD
      const blockedTimetable = await fetch(`${baseUrl}/api/timetables`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${unlinkedToken}` },
        body: JSON.stringify({
          academicYear: '2026-2027',
          section: sectionId.toString(),
          subject: subjectId.toString(),
          faculty: facultyId.toString(),
          dayOfWeek: 'monday',
          periodNumber: 1,
          startTime: '09:00',
          endTime: '09:50'
        })
      });
      assert.equal(blockedTimetable.status, 403);

      const blockedCalendar = await fetch(`${baseUrl}/api/calendar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${unlinkedToken}` },
        body: JSON.stringify({
          title: 'Dept Seminar',
          eventType: 'event',
          startDate: '2026-12-28',
          endDate: '2026-12-28',
          academicYear: '2026-2027',
          department: deptId.toString()
        })
      });
      assert.equal(blockedCalendar.status, 403);

      // Linked HOD receives strictly department-scoped dashboard metrics
      const linkedDash = await fetch(`${baseUrl}/api/dashboard/summary`, {
        headers: { Authorization: `Bearer ${linkedToken}` }
      });
      assert.equal(linkedDash.status, 200);
      const linkedBody = await linkedDash.json();
      assert.equal(linkedBody.data.role, 'hod');
      assert.deepEqual(linkedBody.data.metrics, [
        { label: 'Department students', value: 25 },
        { label: 'Department faculty', value: 6 },
        { label: 'Attendance sessions', value: 12 },
        { label: 'Department exams', value: 3 }
      ]);
      assert.equal(capturedFilters.student.department.toString(), deptId.toString());
      assert.equal(capturedFilters.staff.department.toString(), deptId.toString());
      assert.equal(capturedFilters.attendance.department.toString(), deptId.toString());
      assert.equal(capturedFilters.exam.department.toString(), deptId.toString());
    });
  });

  it('preserves existing dashboard summary behavior for the 6 active roles and rejects principal', async () => {
    const app = createApp();
    const roleUsers = {
      super_admin: { _id: new mongoose.Types.ObjectId(), name: 'SA', email: 'sa@campuscore.test', role: 'super_admin', isActive: true },
      admin: { _id: new mongoose.Types.ObjectId(), name: 'Adm', email: 'adm@campuscore.test', role: 'admin', isActive: true },
      staff: { _id: new mongoose.Types.ObjectId(), name: 'Stf', email: 'stf@campuscore.test', role: 'staff', isActive: true },
      student: { _id: new mongoose.Types.ObjectId(), name: 'Stu', email: 'stu@campuscore.test', role: 'student', isActive: true },
      parent: { _id: new mongoose.Types.ObjectId(), name: 'Par', email: 'par@campuscore.test', role: 'parent', isActive: true }
    };
    const discontinuedPrincipal = { _id: new mongoose.Types.ObjectId(), name: 'Prin', email: 'prin@campuscore.test', role: 'principal', isActive: true };
    const users = new Map([...Object.values(roleUsers), discontinuedPrincipal].map((u) => [u._id.toString(), u]));

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id) || null }));
    stubMethod(User, 'countDocuments', async () => 7);
    stubMethod(Department, 'countDocuments', async () => 4);
    stubMethod(Student, 'countDocuments', async () => 80);
    stubMethod(Staff, 'countDocuments', async () => 15);
    stubMethod(Examination, 'countDocuments', async () => 2);
    stubMethod(AcademicEvent, 'countDocuments', async () => 5);
    stubMethod(Staff, 'findOne', () => makeQueryChain(null));
    stubMethod(Student, 'findOne', () => makeQueryChain(null));
    stubMethod(Parent, 'findOne', () => makeQueryChain(null));

    await withServer(app, async (baseUrl) => {
      for (const [role, u] of Object.entries(roleUsers)) {
        const res = await fetch(`${baseUrl}/api/dashboard/summary`, {
          headers: { Authorization: `Bearer ${createAccessToken(u)}` }
        });
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.data.role, role);
        assert.equal(body.data.metrics.length, 4);
      }

      const prinRes = await fetch(`${baseUrl}/api/dashboard/summary`, {
        headers: { Authorization: `Bearer ${createAccessToken(discontinuedPrincipal)}` }
      });
      assert.equal(prinRes.status, 403);
    });
  });
});
