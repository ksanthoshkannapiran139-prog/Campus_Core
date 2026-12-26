import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import mongoose from 'mongoose';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-key-for-unit-tests';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key-for-unit-tests';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';

const { createApp } = await import('../src/app.js');
const { AcademicEvent } = await import('../src/models/academicEventModel.js');
const { Attendance } = await import('../src/models/attendanceModel.js');
const { AuditLog } = await import('../src/models/auditLogModel.js');
const { Batch } = await import('../src/models/batchModel.js');
const { Course } = await import('../src/models/courseModel.js');
const { Department } = await import('../src/models/departmentModel.js');
const { Examination } = await import('../src/models/examinationModel.js');
const { FeeInvoice } = await import('../src/models/feeInvoiceModel.js');
const { Notification } = await import('../src/models/notificationModel.js');
const { Parent } = await import('../src/models/parentModel.js');
const { Result } = await import('../src/models/resultModel.js');
const { Section } = await import('../src/models/sectionModel.js');
const { Staff } = await import('../src/models/staffModel.js');
const { Student } = await import('../src/models/studentModel.js');
const { Subject } = await import('../src/models/subjectModel.js');
const { Timetable } = await import('../src/models/timetableModel.js');
const { User } = await import('../src/models/userModel.js');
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

describe('Stage 4 Role-Based Dashboards: Metrics, Aggregations & Isolation', () => {
  const stubs = [];

  function stubMethod(target, method, impl) {
    const original = target[method];
    target[method] = impl;
    stubs.push(() => {
      target[method] = original;
    });
  }

  afterEach(() => {
    while (stubs.length) {
      stubs.pop()();
    }
  });

  it('returns accurate Super Admin and Admin dashboard aggregations while blocking discontinued Principal role', async () => {
    const app = createApp();
    const superUser = { _id: new mongoose.Types.ObjectId(), name: 'Super', email: 'super@campuscore.test', role: 'super_admin', isActive: true };
    const adminUser = { _id: new mongoose.Types.ObjectId(), name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const principalUser = { _id: new mongoose.Types.ObjectId(), name: 'Principal', email: 'prin@campuscore.test', role: 'principal', isActive: true };
    const users = new Map([superUser, adminUser, principalUser].map((u) => [u._id.toString(), u]));

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id?.toString()) || null }));
    stubMethod(User, 'countDocuments', async (q = {}) => (q.isActive ? 18 : 20));
    stubMethod(User, 'aggregate', async () => [
      { _id: 'student', total: 12, active: 11 },
      { _id: 'staff', total: 5, active: 5 },
      { _id: 'admin', total: 3, active: 2 }
    ]);

    stubMethod(Department, 'countDocuments', async () => 5);
    stubMethod(Course, 'countDocuments', async () => 9);
    stubMethod(Batch, 'countDocuments', async () => 3);
    stubMethod(Section, 'countDocuments', async () => 22);
    stubMethod(Subject, 'countDocuments', async () => 40);
    stubMethod(Student, 'countDocuments', async () => 130);
    stubMethod(Staff, 'countDocuments', async () => 25);
    stubMethod(Parent, 'countDocuments', async () => 85);
    stubMethod(Parent, 'aggregate', async () => [{ count: 4 }]);
    stubMethod(Examination, 'countDocuments', async (q = {}) => (q.status === 'published' ? 3 : 7));
    stubMethod(AcademicEvent, 'countDocuments', async () => 6);

    stubMethod(AuditLog, 'countDocuments', async () => 14);
    stubMethod(AuditLog, 'find', () =>
      makeQueryChain([
        {
          _id: new mongoose.Types.ObjectId(),
          action: 'user.create',
          entityType: 'User',
          summary: 'Created principal account',
          actorRole: 'super_admin',
          status: 'success',
          createdAt: new Date()
        }
      ])
    );

    stubMethod(FeeInvoice, 'find', () =>
      makeQueryChain([
        { grossAmount: 5000, waiverAmount: 500, outstandingAmount: 4500, status: 'overdue', dueDate: new Date('2025-01-01T00:00:00Z') },
        { grossAmount: 3000, waiverAmount: 0, outstandingAmount: 3000, status: 'issued', dueDate: new Date('2028-01-01T00:00:00Z') }
      ])
    );
    stubMethod(Notification, 'find', () =>
      makeQueryChain([{ _id: new mongoose.Types.ObjectId(), type: 'fee_invoice_created', title: 'Alert', message: '4 overdue invoices', isRead: false, createdAt: new Date() }])
    );
    stubMethod(Attendance, 'aggregate', async () => [
      { _id: 'present', count: 80 },
      { _id: 'late', count: 10 },
      { _id: 'absent', count: 10 },
      { _id: 'excused', count: 5 }
    ]);
    stubMethod(Result, 'aggregate', async () => [
      { _id: 'pass', count: 45 },
      { _id: 'fail', count: 5 },
      { _id: 'incomplete', count: 2 }
    ]);

    await withServer(app, async (baseUrl) => {
      // Super Admin
      const saRes = await fetch(`${baseUrl}/api/dashboard/summary`, {
        headers: { Authorization: `Bearer ${createAccessToken(superUser)}` }
      });
      assert.equal(saRes.status, 200);
      const saBody = await saRes.json();
      assert.equal(saBody.data.details.userStats.totalUsers, 20);
      assert.equal(saBody.data.details.userStats.activeUsers, 18);
      assert.equal(saBody.data.details.userStats.inactiveUsers, 2);
      assert.equal(saBody.data.details.roleDistribution.length, 3);
      assert.equal(JSON.stringify(saBody).includes('passwordHash'), false);

      // Admin
      const admRes = await fetch(`${baseUrl}/api/dashboard/summary`, {
        headers: { Authorization: `Bearer ${createAccessToken(adminUser)}` }
      });
      assert.equal(admRes.status, 200);
      const admBody = await admRes.json();
      assert.equal(admBody.data.details.peopleCounts.parents, 85);
      assert.equal(admBody.data.details.academicStructure.subjects, 40);
      assert.equal(admBody.data.details.operationalAlerts.pendingParentVerifications, 4);
      assert.equal(admBody.data.details.feeSummary.totalOutstandingDues, 7500);
      assert.equal(admBody.data.details.feeSummary.totalOverdueDues, 4500);

      // Discontinued Principal blocked -> 403
      const prinRes = await fetch(`${baseUrl}/api/dashboard/summary`, {
        headers: { Authorization: `Bearer ${createAccessToken(principalUser)}` }
      });
      assert.equal(prinRes.status, 403);
    });
  });

  it('enforces HOD cross-department isolation and Staff assigned-section isolation', async () => {
    const app = createApp();
    const dept1Id = new mongoose.Types.ObjectId();
    const secAId = new mongoose.Types.ObjectId();
    const sub1Id = new mongoose.Types.ObjectId();
    const hodStaffId = new mongoose.Types.ObjectId();
    const staffId = new mongoose.Types.ObjectId();

    const hodUser = { _id: new mongoose.Types.ObjectId(), name: 'HOD', email: 'hod@campuscore.test', role: 'hod', isActive: true };
    const staffUser = { _id: new mongoose.Types.ObjectId(), name: 'Staff', email: 'staff@campuscore.test', role: 'staff', isActive: true };
    const users = new Map([hodUser, staffUser].map((u) => [u._id.toString(), u]));

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id?.toString()) || null }));
    stubMethod(Staff, 'findOne', ({ user }) => {
      if (user?.toString() === hodUser._id.toString()) {
        return makeQueryChain({ _id: hodStaffId, user: hodUser._id, department: dept1Id, assignedSubjects: [] });
      }
      return makeQueryChain({ _id: staffId, user: staffUser._id, department: dept1Id, assignedSubjects: [sub1Id] });
    });

    const seenQueries = { studentFilters: [], invoiceQueries: [], attMatch: null, resMatch: null };
    stubMethod(Department, 'findById', () => makeQueryChain({ _id: dept1Id, name: 'CSE', code: 'CSE' }));
    stubMethod(Student, 'countDocuments', async (q) => {
      seenQueries.studentFilters.push(q);
      return 30;
    });
    stubMethod(Staff, 'countDocuments', async () => 8);
    stubMethod(Attendance, 'countDocuments', async () => 14);
    stubMethod(Examination, 'countDocuments', async () => 2);
    stubMethod(Examination, 'find', () =>
      makeQueryChain([{ _id: new mongoose.Types.ObjectId(), name: 'Midterm', code: 'MT1', examType: 'internal', status: 'scheduled', startDate: new Date() }])
    );
    stubMethod(Subject, 'countDocuments', async () => 9);
    stubMethod(Subject, 'find', () => makeQueryChain([{ _id: sub1Id, code: 'CS101', name: 'Programming', semester: 1, type: 'theory' }]));
    stubMethod(Section, 'countDocuments', async () => 4);
    stubMethod(Section, 'find', ({ classAdvisor }) => {
      if (classAdvisor) return makeQueryChain([{ _id: secAId }]);
      return makeQueryChain([{ _id: secAId, name: 'A', semester: 1, course: { code: 'BTCSE' }, batch: { name: '2025' } }]);
    });
    stubMethod(Timetable, 'countDocuments', async () => 6);
    stubMethod(Timetable, 'find', () => makeQueryChain([{ section: secAId }]));
    stubMethod(Attendance, 'aggregate', async (pipeline) => {
      seenQueries.attMatch = pipeline[0]?.$match;
      return [{ _id: 'present', count: 15 }, { _id: 'absent', count: 5 }];
    });
    stubMethod(Result, 'aggregate', async (pipeline) => {
      seenQueries.resMatch = pipeline[0]?.$match;
      return [{ _id: 'pass', count: 28 }];
    });
    stubMethod(FeeInvoice, 'find', (q) => {
      seenQueries.invoiceQueries.push(q);
      return makeQueryChain([{ outstandingAmount: 1200, grossAmount: 1200, waiverAmount: 0, status: 'issued', dueDate: new Date('2028-01-01T00:00:00Z') }]);
    });
    stubMethod(Notification, 'find', () => makeQueryChain([]));

    await withServer(app, async (baseUrl) => {
      const hodRes = await fetch(`${baseUrl}/api/dashboard/summary`, {
        headers: { Authorization: `Bearer ${createAccessToken(hodUser)}` }
      });
      assert.equal(hodRes.status, 200);
      const hodBody = await hodRes.json();
      assert.equal(hodBody.data.details.department.code, 'CSE');
      assert.equal(hodBody.data.details.attendanceOverview.displayPercentage, '75.00%');
      assert.equal(hodBody.data.details.feeSummary, undefined);
      assert.equal(seenQueries.attMatch.department.toString(), dept1Id.toString());
      assert.equal(seenQueries.resMatch.department.toString(), dept1Id.toString());
      assert.equal(seenQueries.resMatch.isPublished, true);
      assert.equal(seenQueries.invoiceQueries.length, 0);

      const staffRes = await fetch(`${baseUrl}/api/dashboard/summary`, {
        headers: { Authorization: `Bearer ${createAccessToken(staffUser)}` }
      });
      assert.equal(staffRes.status, 200);
      const staffBody = await staffRes.json();
      assert.equal(staffBody.data.details.assignedSubjects.length, 1);
      assert.equal(staffBody.data.details.authorizedSections.length, 1);
      assert.equal(staffBody.data.details.authorizedSections[0].isAdvisor, true);
      assert.equal(staffBody.data.details.marksWorkload.pendingExamsCount, 1);
      // Staff student filter strictly scoped to secAId
      assert.deepEqual(seenQueries.studentFilters[1].section.$in, [secAId.toString()]);
    });
  });

  it('enforces Parent multi-child verified isolation and hides unpublished results for Student/Parent', async () => {
    const app = createApp();
    const deptId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();
    const batchId = new mongoose.Types.ObjectId();
    const sec1Id = new mongoose.Types.ObjectId();
    const sec2Id = new mongoose.Types.ObjectId();

    const stu1Id = new mongoose.Types.ObjectId();
    const stu2Id = new mongoose.Types.ObjectId();
    const stuPendingId = new mongoose.Types.ObjectId();
    const stu1User = { _id: new mongoose.Types.ObjectId(), name: 'Child One', email: 'c1@campuscore.test', role: 'student', isActive: true };
    const parentUser = { _id: new mongoose.Types.ObjectId(), name: 'Multi Parent', email: 'p1@campuscore.test', role: 'parent', isActive: true };
    const users = new Map([stu1User, parentUser].map((u) => [u._id.toString(), u]));

    const studentDocs = [
      { _id: stu1Id, user: { _id: stu1User._id, name: 'Child One' }, rollNumber: 'CS2501', department: { _id: deptId, code: 'CSE' }, course: { _id: courseId, code: 'BTCSE' }, batch: batchId, section: { _id: sec1Id, name: 'A' }, currentSemester: 1 },
      { _id: stu2Id, user: { _id: new mongoose.Types.ObjectId(), name: 'Child Two' }, rollNumber: 'CS2502', department: { _id: deptId, code: 'CSE' }, course: { _id: courseId, code: 'BTCSE' }, batch: batchId, section: { _id: sec2Id, name: 'B' }, currentSemester: 1 },
      { _id: stuPendingId, user: { _id: new mongoose.Types.ObjectId(), name: 'Unverified Child' }, rollNumber: 'CS2599', department: { _id: deptId, code: 'CSE' }, course: { _id: courseId, code: 'BTCSE' }, batch: batchId, section: { _id: sec2Id, name: 'B' }, currentSemester: 1 }
    ];

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id?.toString()) || null }));
    stubMethod(Student, 'findOne', ({ user }) => {
      const uid = user?.toString();
      const found = studentDocs.find((s) => s.user._id.toString() === uid);
      return makeQueryChain(found ? { ...found, department: deptId, course: courseId, batch: batchId, section: sec1Id } : null);
    });
    stubMethod(Parent, 'findOne', () =>
      makeQueryChain({
        _id: new mongoose.Types.ObjectId(),
        user: parentUser._id,
        linkedStudents: [
          { student: stu1Id, verificationStatus: 'verified' },
          { student: stu2Id, verificationStatus: 'verified' },
          { student: stuPendingId, verificationStatus: 'pending' }
        ]
      })
    );
    stubMethod(Student, 'find', ({ _id }) => {
      const allowed = new Set((_id?.$in || []).map((id) => id.toString()));
      return makeQueryChain(
        studentDocs
          .filter((s) => allowed.has(s._id.toString()))
          .map((s) => ({ ...s, department: deptId, course: courseId, section: s.section._id }))
      );
    });
    stubMethod(Timetable, 'countDocuments', async () => 12);

    // Child 1: 2/2 present (100%), Child 2: 1/2 present (50%) -> combined = 3/4 = 75.00%
    stubMethod(Attendance, 'find', () =>
      makeQueryChain([
        {
          subject: { _id: new mongoose.Types.ObjectId(), name: 'CS', code: 'CS101' },
          records: [
            { student: { _id: stu1Id, rollNumber: 'CS2501', user: { name: 'Child One' } }, status: 'present' },
            { student: { _id: stu2Id, rollNumber: 'CS2502', user: { name: 'Child Two' } }, status: 'present' },
            { student: { _id: stuPendingId, rollNumber: 'CS2599', user: { name: 'Unverified Child' } }, status: 'absent' }
          ]
        },
        {
          subject: { _id: new mongoose.Types.ObjectId(), name: 'CS', code: 'CS101' },
          records: [
            { student: { _id: stu1Id, rollNumber: 'CS2501', user: { name: 'Child One' } }, status: 'present' },
            { student: { _id: stu2Id, rollNumber: 'CS2502', user: { name: 'Child Two' } }, status: 'absent' }
          ]
        }
      ])
    );

    const resultQueries = [];
    stubMethod(Result, 'countDocuments', async (q) => {
      resultQueries.push(q);
      return 2;
    });
    stubMethod(Result, 'find', (q) => {
      resultQueries.push(q);
      return makeQueryChain([
        { _id: new mongoose.Types.ObjectId(), student: stu1Id, examination: { name: 'Sem 1', code: 'EX1', semester: 1 }, sgpa: 8.75, overallStatus: 'pass', publishedAt: new Date() },
        { _id: new mongoose.Types.ObjectId(), student: stu2Id, examination: { name: 'Sem 1', code: 'EX1', semester: 1 }, sgpa: 7.5, overallStatus: 'pass', publishedAt: new Date() }
      ]);
    });
    stubMethod(Examination, 'find', () =>
      makeQueryChain([{ _id: new mongoose.Types.ObjectId(), name: 'End Sem', code: 'ES2', examType: 'end_sem', batch: batchId, semester: 2, status: 'scheduled', startDate: new Date() }])
    );
    stubMethod(FeeInvoice, 'find', () =>
      makeQueryChain([
        { student: stu1Id, grossAmount: 2000, waiverAmount: 0, outstandingAmount: 2000, dueDate: new Date('2025-01-01T00:00:00Z'), status: 'overdue' },
        { student: stu2Id, grossAmount: 1500, waiverAmount: 500, outstandingAmount: 1000, dueDate: new Date('2028-01-01T00:00:00Z'), status: 'issued' }
      ])
    );
    stubMethod(Notification, 'find', () => makeQueryChain([]));

    await withServer(app, async (baseUrl) => {
      const parentRes = await fetch(`${baseUrl}/api/dashboard/summary`, {
        headers: { Authorization: `Bearer ${createAccessToken(parentUser)}` }
      });
      assert.equal(parentRes.status, 200);
      const parentBody = await parentRes.json();

      // Aggregated across both verified children: 3/4 = 75.00%
      assert.equal(parentBody.data.metrics[0].value, 2);
      assert.equal(parentBody.data.metrics[1].value, '75.00%');
      assert.equal(parentBody.data.details.children.length, 2);
      assert.equal(
        parentBody.data.details.children.some((c) => c.studentId === stuPendingId.toString()),
        false
      );
      assert.equal(parentBody.data.details.children[0].feeDues.totalOutstandingDues, 2000);
      assert.equal(parentBody.data.details.children[1].feeDues.totalOutstandingDues, 1000);
      assert.equal(parentBody.data.details.feeSummary.totalOutstandingDues, 3000);

      // Every Result query strictly requires isPublished: true
      assert.ok(resultQueries.length >= 2);
      assert.equal(resultQueries.every((q) => q.isPublished === true), true);

      // Student sees own data only (and Result queries strictly require isPublished: true)
      const stuRes = await fetch(`${baseUrl}/api/dashboard/summary`, {
        headers: { Authorization: `Bearer ${createAccessToken(stu1User)}` }
      });
      assert.equal(stuRes.status, 200);
      const stuBody = await stuRes.json();
      assert.equal(stuBody.data.role, 'student');
      assert.equal(stuBody.data.metrics[0].value, 1);
      assert.equal(stuBody.data.details.upcomingExaminations.length, 1);
      assert.equal(resultQueries.every((q) => q.isPublished === true), true);
    });
  });

  it('handles empty datasets and missing profile links gracefully across all 6 active roles', async () => {
    const app = createApp();
    const roles = ['super_admin', 'admin', 'hod', 'staff', 'student', 'parent'];
    const users = new Map();
    const tokens = {};

    for (const r of roles) {
      const u = { _id: new mongoose.Types.ObjectId(), name: `Empty ${r}`, email: `${r}@campuscore.test`, role: r, isActive: true };
      users.set(u._id.toString(), u);
      tokens[r] = createAccessToken(u);
    }

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id?.toString()) || null }));
    stubMethod(User, 'countDocuments', async () => 0);
    stubMethod(User, 'aggregate', async () => []);
    stubMethod(Department, 'countDocuments', async () => 0);
    stubMethod(Course, 'countDocuments', async () => 0);
    stubMethod(Batch, 'countDocuments', async () => 0);
    stubMethod(Section, 'countDocuments', async () => 0);
    stubMethod(Subject, 'countDocuments', async () => 0);
    stubMethod(Student, 'countDocuments', async () => 0);
    stubMethod(Staff, 'countDocuments', async () => 0);
    stubMethod(Parent, 'countDocuments', async () => 0);
    stubMethod(Parent, 'aggregate', async () => []);
    stubMethod(Examination, 'countDocuments', async () => 0);
    stubMethod(AcademicEvent, 'countDocuments', async () => 0);
    stubMethod(AuditLog, 'countDocuments', async () => 0);
    stubMethod(AuditLog, 'find', () => makeQueryChain([]));
    stubMethod(Notification, 'find', () => makeQueryChain([]));
    stubMethod(FeeInvoice, 'find', () => makeQueryChain([]));
    stubMethod(Attendance, 'aggregate', async () => []);
    stubMethod(Result, 'aggregate', async () => []);
    stubMethod(Staff, 'findOne', () => makeQueryChain(null));
    stubMethod(Student, 'findOne', () => makeQueryChain(null));
    stubMethod(Parent, 'findOne', () => makeQueryChain(null));

    await withServer(app, async (baseUrl) => {
      for (const r of roles) {
        const res = await fetch(`${baseUrl}/api/dashboard/summary`, {
          headers: { Authorization: `Bearer ${tokens[r]}` }
        });
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.data.role, r);
        assert.equal(body.data.metrics.length, 4);
        assert.ok(body.data.details);
      }
    });
  });
});
