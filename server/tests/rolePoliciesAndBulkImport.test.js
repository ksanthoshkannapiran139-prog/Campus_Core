import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import ExcelJS from 'exceljs';
import mongoose from 'mongoose';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-key-for-unit-tests';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key-for-unit-tests';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';

const { createApp } = await import('../src/app.js');
const { USER_ROLES, User } = await import('../src/models/userModel.js');
const { RefreshToken } = await import('../src/models/refreshTokenModel.js');
const { AuditLog } = await import('../src/models/auditLogModel.js');
const { Department } = await import('../src/models/departmentModel.js');
const { Course } = await import('../src/models/courseModel.js');
const { Batch } = await import('../src/models/batchModel.js');
const { Section } = await import('../src/models/sectionModel.js');
const { Staff } = await import('../src/models/staffModel.js');
const { Student } = await import('../src/models/studentModel.js');
const { Parent } = await import('../src/models/parentModel.js');
const { Examination } = await import('../src/models/examinationModel.js');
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

async function buildWorkbookBuffer(sheetName, headers, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(headers);
  for (const row of rows) {
    ws.addRow(row);
  }
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

describe('Six-Role Architecture, Principal Discontinuation, HOD Restrictions & Bulk Excel Import', () => {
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

  it('enforces exactly six active roles and blocks discontinued principal at login, refresh, and API auth', async () => {
    assert.deepEqual(USER_ROLES, ['super_admin', 'admin', 'hod', 'staff', 'student', 'parent']);

    const app = createApp();
    const principalUser = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Legacy Principal',
      email: 'principal@campuscore.test',
      role: 'principal',
      isActive: true,
      verifyPassword: async () => true
    };
    let mintedRefresh = false;

    stubMethod(User, 'findOne', (query) => {
      const matched =
        query.email === 'principal@campuscore.test' ||
        query._id?.toString() === principalUser._id.toString()
          ? principalUser
          : null;
      return {
        select: async () => matched
      };
    });
    stubMethod(RefreshToken, 'create', async () => {
      mintedRefresh = true;
      return {};
    });
    stubMethod(RefreshToken, 'findOneAndUpdate', () =>
      makeQueryChain({
        _id: new mongoose.Types.ObjectId(),
        family: 'fam1',
        user: principalUser
      })
    );
    stubMethod(RefreshToken, 'updateMany', async () => ({ modifiedCount: 1 }));
    stubMethod(AuditLog, 'create', async (doc) => doc);

    const prinToken = createAccessToken(principalUser);

    await withServer(app, async (baseUrl) => {
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'principal@campuscore.test', password: 'Password123' })
      });
      assert.equal(loginRes.status, 403);
      assert.equal(mintedRefresh, false);
      const loginBody = await loginRes.json();
      assert.equal(loginBody.code, 'ROLE_DISCONTINUED');

      const refreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: 'cc_refresh=dummy-token-value' }
      });
      assert.equal(refreshRes.status, 401);

      const meRes = await fetch(`${baseUrl}/api/auth/profile`, {
        headers: { Authorization: `Bearer ${prinToken}` }
      });
      assert.equal(meRes.status, 403);
      const meBody = await meRes.json();
      assert.equal(meBody.code, 'ROLE_DISCONTINUED');
    });
  });

  it('blocks HOD from examination write, result publish, audit logs, and institutional fees while allowing Admin', async () => {
    const app = createApp();
    const deptId = new mongoose.Types.ObjectId();
    const hodUser = { _id: new mongoose.Types.ObjectId(), name: 'HOD', email: 'hod@campuscore.test', role: 'hod', isActive: true };
    const adminUser = { _id: new mongoose.Types.ObjectId(), name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const users = new Map([hodUser, adminUser].map((u) => [u._id.toString(), u]));

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id?.toString()) || null }));
    stubMethod(Staff, 'findOne', () =>
      makeQueryChain({ _id: new mongoose.Types.ObjectId(), user: hodUser._id, department: deptId })
    );
    stubMethod(AuditLog, 'find', () => makeQueryChain([]));
    stubMethod(AuditLog, 'countDocuments', async () => 0);

    const hodToken = createAccessToken(hodUser);
    const adminToken = createAccessToken(adminUser);

    await withServer(app, async (baseUrl) => {
      const dummyId = new mongoose.Types.ObjectId().toString();

      // HOD cannot create or delete examinations -> 403
      const hodExamPost = await fetch(`${baseUrl}/api/examinations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          name: 'Blocked Exam',
          code: 'BLK1',
          academicYear: '2026-2027',
          batch: dummyId,
          semester: 1,
          startDate: '2026-12-01',
          endDate: '2026-12-05',
          schedules: [{ subject: dummyId }]
        })
      });
      assert.equal(hodExamPost.status, 403);

      const hodExamDel = await fetch(`${baseUrl}/api/examinations/${dummyId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${hodToken}` }
      });
      assert.equal(hodExamDel.status, 403);

      // HOD cannot publish results, view audit logs, or access institutional fees -> 403
      const hodPub = await fetch(`${baseUrl}/api/results/examinations/${dummyId}/publish`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${hodToken}` }
      });
      assert.equal(hodPub.status, 403);

      const hodAudit = await fetch(`${baseUrl}/api/audit-logs`, {
        headers: { Authorization: `Bearer ${hodToken}` }
      });
      assert.equal(hodAudit.status, 403);

      const hodFees = await fetch(`${baseUrl}/api/fees/categories`, {
        headers: { Authorization: `Bearer ${hodToken}` }
      });
      assert.equal(hodFees.status, 403);

      // Admin CAN access Audit Logs -> 200
      const adminAudit = await fetch(`${baseUrl}/api/audit-logs`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(adminAudit.status, 200);

      // Admin can view examinations (HOD can also view department overview cleanly)
      stubMethod(Examination, 'find', () => makeQueryChain([]));
      stubMethod(Examination, 'countDocuments', async () => 0);
      const hodExamView = await fetch(`${baseUrl}/api/examinations`, {
        headers: { Authorization: `Bearer ${hodToken}` }
      });
      assert.equal(hodExamView.status, 200);
    });
  });

  it('supports Student .xlsx template download, preview validation (duplicates & hierarchy), and confirm onboarding without password exposure', async () => {
    const app = createApp();
    const adminUser = { _id: new mongoose.Types.ObjectId(), name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const hodUser = { _id: new mongoose.Types.ObjectId(), name: 'HOD', email: 'hod@campuscore.test', role: 'hod', isActive: true };
    const users = new Map([adminUser, hodUser].map((u) => [u._id.toString(), u]));

    const deptId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();
    const batchId = new mongoose.Types.ObjectId();
    const sectionId = new mongoose.Types.ObjectId();

    const createdUsers = [];
    const createdStudents = [];
    const auditEntries = [];

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id?.toString()) || null }));
    stubMethod(User, 'find', (query) => {
      if (query?.email?.$in) {
        return makeQueryChain([{ email: 'existing@campuscore.test' }]);
      }
      return makeQueryChain([]);
    });
    stubMethod(User, 'exists', async ({ email }) =>
      email === 'existing@campuscore.test' || createdUsers.some((u) => u.email === email)
    );
    stubMethod(User.prototype, 'save', async function save() {
      createdUsers.push({ _id: this._id, name: this.name, email: this.email, role: this.role });
      return this;
    });

    stubMethod(Department, 'find', () => makeQueryChain([{ _id: deptId, code: 'CSE', name: 'Computer Science' }]));
    stubMethod(Course, 'find', () =>
      makeQueryChain([{ _id: courseId, code: 'BTCSE', name: 'B.Tech CSE', department: deptId, totalSemesters: 8 }])
    );
    stubMethod(Course, 'findById', () =>
      makeQueryChain({ _id: courseId, code: 'BTCSE', department: deptId, totalSemesters: 8 })
    );
    stubMethod(Batch, 'find', () => makeQueryChain([{ _id: batchId, course: courseId, name: '2025-2029' }]));
    stubMethod(Section, 'find', () => makeQueryChain([{ _id: sectionId, batch: batchId, semester: 1, name: 'A' }]));
    stubMethod(Section, 'findById', () =>
      makeQueryChain({ _id: sectionId, batch: batchId, course: courseId, department: deptId, semester: 1, name: 'A' })
    );

    stubMethod(Student, 'find', (query) => {
      if (query?.$or) {
        return makeQueryChain([{ rollNumber: 'CS2599', admissionNumber: 'ADM2599' }]);
      }
      return makeQueryChain([]);
    });
    stubMethod(Student, 'exists', async ({ $or }) =>
      createdStudents.some((s) =>
        $or.some((cond) => (cond.rollNumber && s.rollNumber === cond.rollNumber) || (cond.admissionNumber && s.admissionNumber === cond.admissionNumber))
      )
    );
    stubMethod(Student, 'create', async (payload) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...payload };
      createdStudents.push(doc);
      return doc;
    });
    stubMethod(Student, 'findById', (id) =>
      makeQueryChain(createdStudents.find((s) => s._id.toString() === id.toString()) || null)
    );
    stubMethod(AuditLog, 'create', async (doc) => {
      auditEntries.push(doc);
      return doc;
    });

    const adminToken = createAccessToken(adminUser);
    const hodToken = createAccessToken(hodUser);

    await withServer(app, async (baseUrl) => {
      // HOD blocked from template & import -> 403
      const hodTpl = await fetch(`${baseUrl}/api/students/import/template`, {
        headers: { Authorization: `Bearer ${hodToken}` }
      });
      assert.equal(hodTpl.status, 403);

      // Admin downloads .xlsx template without password column
      const tplRes = await fetch(`${baseUrl}/api/students/import/template`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(tplRes.status, 200);
      const tplBuf = Buffer.from(await tplRes.arrayBuffer());
      const tplWb = new ExcelJS.Workbook();
      await tplWb.xlsx.load(tplBuf);
      const hdrs = tplWb.worksheets[0].getRow(1).values.filter(Boolean);
      assert.equal(hdrs.includes('rollNumber'), true);
      assert.equal(hdrs.includes('password'), false);

      // Preview workbook: 1 valid row, 1 intra-file dup roll, 1 existing DB email, 1 invalid semester
      const xlsxBuf = await buildWorkbookBuffer(
        'Students',
        ['name', 'email', 'rollNumber', 'admissionNumber', 'departmentCode', 'courseCode', 'batchName', 'sectionName', 'semester'],
        [
          ['Riya Sharma', 'riya@campuscore.test', 'CS2601', 'ADM2601', 'CSE', 'BTCSE', '2025-2029', 'A', 1],
          ['Dup Roll', 'duproll@campuscore.test', 'CS2601', 'ADM2602', 'CSE', 'BTCSE', '2025-2029', 'A', 1],
          ['Existing Email', 'existing@campuscore.test', 'CS2603', 'ADM2603', 'CSE', 'BTCSE', '2025-2029', 'A', 1],
          ['Bad Sem', 'badsem@campuscore.test', 'CS2604', 'ADM2604', 'CSE', 'BTCSE', '2025-2029', 'A', 12]
        ]
      );

      const previewForm = new FormData();
      previewForm.append('file', new Blob([xlsxBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'students.xlsx');
      const previewRes = await fetch(`${baseUrl}/api/students/import/preview`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: previewForm
      });
      assert.equal(previewRes.status, 200);
      const previewBody = await previewRes.json();
      assert.equal(previewBody.data.totalRows, 4);
      assert.equal(previewBody.data.validCount, 1);
      assert.equal(previewBody.data.invalidCount, 3);
      assert.equal(createdStudents.length, 0);

      // Confirm import writes only the 1 valid student + User + AuditLog
      const confirmForm = new FormData();
      confirmForm.append('file', new Blob([xlsxBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'students.xlsx');
      const confirmRes = await fetch(`${baseUrl}/api/students/import/confirm`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: confirmForm
      });
      assert.equal(confirmRes.status, 200);
      const confirmBody = await confirmRes.json();
      assert.equal(confirmBody.data.importedCount, 1);
      assert.equal(confirmBody.data.failedCount, 3);
      assert.equal(confirmBody.data.initialPasswordProvisioned, true);
      assert.equal(createdStudents.length, 1);
      assert.equal(createdStudents[0].rollNumber, 'CS2601');
      assert.equal(createdUsers.length, 1);
      assert.equal(auditEntries.some((a) => a.action === 'student.bulk_import'), true);
    });
  });

  it('supports Parent .xlsx multi-child import without duplicating User/Parent and keeps mappings pending verification', async () => {
    const app = createApp();
    const adminUser = { _id: new mongoose.Types.ObjectId(), name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const usersMap = new Map([[adminUser._id.toString(), adminUser]]);

    const stu1Id = new mongoose.Types.ObjectId();
    const stu2Id = new mongoose.Types.ObjectId();
    const stu1 = { _id: stu1Id, rollNumber: 'CS2601', user: { name: 'Riya Sharma' } };
    const stu2 = { _id: stu2Id, rollNumber: 'CS2602', user: { name: 'Arjun Sharma' } };

    const createdParentUsers = [];
    const createdParents = [];
    const auditEntries = [];

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => usersMap.get(_id?.toString()) || null }));
    stubMethod(User, 'find', () => makeQueryChain([]));
    stubMethod(User, 'exists', async ({ email }) =>
      createdParentUsers.some((u) => u.email === email)
    );
    stubMethod(User.prototype, 'save', async function save() {
      createdParentUsers.push({ _id: this._id, name: this.name, email: this.email, role: this.role });
      return this;
    });

    stubMethod(Student, 'find', (query) => {
      if (query?.rollNumber?.$in) {
        return makeQueryChain([stu1, stu2].filter((s) => query.rollNumber.$in.includes(s.rollNumber)));
      }
      return makeQueryChain([]);
    });
    stubMethod(Student, 'countDocuments', async (query) => {
      const ids = query?._id?.$in || [];
      return [stu1Id.toString(), stu2Id.toString()].filter((id) => ids.map(String).includes(id)).length;
    });
    stubMethod(Student, 'findById', (id) =>
      makeQueryChain([stu1, stu2].find((s) => s._id.toString() === id.toString()) || null)
    );

    stubMethod(Parent, 'find', () => makeQueryChain([]));
    stubMethod(Parent, 'create', async (payload) => {
      const parentDoc = {
        _id: new mongoose.Types.ObjectId(),
        ...payload,
        linkedStudents: [...(payload.linkedStudents || [])],
        save: async function save() {
          return this;
        }
      };
      createdParents.push(parentDoc);
      return parentDoc;
    });
    stubMethod(Parent, 'findById', (id) =>
      makeQueryChain(createdParents.find((p) => p._id.toString() === id.toString()) || null)
    );
    stubMethod(AuditLog, 'create', async (doc) => {
      auditEntries.push(doc);
      return doc;
    });

    const adminToken = createAccessToken(adminUser);

    await withServer(app, async (baseUrl) => {
      // Download Parent .xlsx template
      const tplRes = await fetch(`${baseUrl}/api/parents/import/template`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(tplRes.status, 200);

      // Upload workbook with:
      // Row 2 & 3: same parent email linked to two children (CS2601 & CS2602)
      // Row 4: duplicate mapping (same email + CS2601)
      // Row 5: non-existent student roll number
      const xlsxBuf = await buildWorkbookBuffer(
        'Parents',
        ['parentName', 'email', 'contactNumber', 'studentRollNumber', 'relationship'],
        [
          ['Meera Sharma', 'meera.parent@campuscore.test', '9876543210', 'CS2601', 'mother'],
          ['Meera Sharma', 'meera.parent@campuscore.test', '9876543210', 'CS2602', 'mother'],
          ['Meera Sharma', 'meera.parent@campuscore.test', '9876543210', 'CS2601', 'mother'],
          ['Unknown Child Parent', 'other.parent@campuscore.test', '9123456789', 'NO9999', 'father']
        ]
      );

      const previewForm = new FormData();
      previewForm.append('file', new Blob([xlsxBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'parents.xlsx');
      const previewRes = await fetch(`${baseUrl}/api/parents/import/preview`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: previewForm
      });
      assert.equal(previewRes.status, 200);
      const previewBody = await previewRes.json();
      assert.equal(previewBody.data.totalRows, 4);
      assert.equal(previewBody.data.validCount, 2);
      assert.equal(previewBody.data.invalidCount, 2);
      assert.equal(previewBody.data.uniqueParentCount, 1);
      assert.equal(previewBody.data.validRows[0].action, 'create_parent');
      assert.equal(previewBody.data.validRows[1].action, 'link_child');
      assert.equal(previewBody.data.validRows.every((r) => r.verificationStatus === 'pending'), true);
      assert.equal(createdParents.length, 0);

      // Confirm import creates ONE parent User + ONE Parent with 2 pending linkedStudents
      const confirmForm = new FormData();
      confirmForm.append('file', new Blob([xlsxBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'parents.xlsx');
      const confirmRes = await fetch(`${baseUrl}/api/parents/import/confirm`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: confirmForm
      });
      assert.equal(confirmRes.status, 200);
      const confirmBody = await confirmRes.json();
      assert.equal(confirmBody.data.createdParentsCount, 1);
      assert.equal(confirmBody.data.linkedChildrenCount, 2);
      assert.equal(confirmBody.data.importedCount, 2);
      assert.equal(confirmBody.data.failedCount, 2);
      assert.equal(createdParentUsers.length, 1);
      assert.equal(createdParents.length, 1);
      assert.equal(createdParents[0].linkedStudents.length, 2);
      assert.equal(
        createdParents[0].linkedStudents.every((m) => m.verificationStatus === 'pending'),
        true
      );
      assert.equal(auditEntries.some((a) => a.action === 'parent.bulk_import'), true);
    });
  });
});
