import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import mongoose from 'mongoose';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-key-for-unit-tests';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key-for-unit-tests';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/userModel.js');
const { Department } = await import('../src/models/departmentModel.js');
const { Course } = await import('../src/models/courseModel.js');
const { Batch } = await import('../src/models/batchModel.js');
const { Subject } = await import('../src/models/subjectModel.js');
const { Section } = await import('../src/models/sectionModel.js');
const { Staff } = await import('../src/models/staffModel.js');
const { Student } = await import('../src/models/studentModel.js');
const { createAccessToken } = await import('../src/utils/tokenUtils.js');
const { parsePagination, buildPaginationMeta } = await import('../src/utils/pagination.js');
const { parseCsv, serializeCsv } = await import('../src/utils/csvUtils.js');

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

describe('Step 1 Utilities: Pagination & CSV', () => {
  it('parses and clamps pagination defaults safely', () => {
    assert.deepEqual(parsePagination({}), { page: 1, limit: 20, skip: 0 });
    assert.deepEqual(parsePagination({ page: '3', limit: '500' }), { page: 3, limit: 100, skip: 200 });
    assert.deepEqual(parsePagination({ page: '-2', limit: '0' }), { page: 1, limit: 20, skip: 0 });
    assert.deepEqual(buildPaginationMeta(45, 2, 20), {
      total: 45,
      page: 2,
      limit: 20,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: true
    });
  });

  it('parses and serializes RFC-4180 CSV with quoted commas, escaped quotes, and formula neutralization', () => {
    const csv = '\uFEFFname,email,note\r\n"Doe, Jane",jane@campuscore.test,"Quoted ""hello"""\r\nBob,bob@campuscore.test,Normal';
    const parsed = parseCsv(csv);
    assert.deepEqual(parsed.headers, ['name', 'email', 'note']);
    assert.equal(parsed.rows.length, 2);
    assert.deepEqual(parsed.rows[0], {
      name: 'Doe, Jane',
      email: 'jane@campuscore.test',
      note: 'Quoted "hello"'
    });

    assert.throws(() => parseCsv('a,b\n"unterminated'), /Malformed CSV/);

    const serialized = serializeCsv(['name', 'formula'], [{ name: 'Doe, Jane', formula: '=CMD()' }]);
    assert.equal(serialized, 'name,formula\r\n"Doe, Jane",\'=CMD()');
  });
});

describe('Step 1 Academic Structure APIs (Department, Course, Batch, Subject, Section)', () => {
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
      populate: () => chain,
      lean: async () => result,
      then: (resolve, reject) => Promise.resolve(result).then(resolve, reject)
    };
    return chain;
  }

  function makeAuthUsers() {
    const admin = { _id: new mongoose.Types.ObjectId(), name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const student = { _id: new mongoose.Types.ObjectId(), name: 'Student', email: 'student@campuscore.test', role: 'student', isActive: true };
    const byId = new Map([
      [admin._id.toString(), admin],
      [student._id.toString(), student]
    ]);
    stubMethod(User, 'findOne', ({ _id }) => ({
      select: async () => byId.get(_id) || null
    }));
    return {
      adminToken: createAccessToken(admin),
      studentToken: createAccessToken(student)
    };
  }

  afterEach(() => {
    while (stubs.length) {
      stubs.pop()();
    }
  });

  it('enforces authentication and role-based access across academic structure routes', async () => {
    const app = createApp();
    const { adminToken, studentToken } = makeAuthUsers();

    stubMethod(Student, 'findOne', () => makeQueryChain(null));
    stubMethod(Department, 'find', () => makeQueryChain([]));
    stubMethod(Department, 'countDocuments', async () => 0);

    await withServer(app, async (baseUrl) => {
      const unauth = await fetch(`${baseUrl}/api/departments`);
      assert.equal(unauth.status, 401);

      const studentRead = await fetch(`${baseUrl}/api/departments`, {
        headers: { Authorization: `Bearer ${studentToken}` }
      });
      assert.equal(studentRead.status, 200);

      const studentWrite = await fetch(`${baseUrl}/api/departments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentToken}`
        },
        body: JSON.stringify({ name: 'Computer Science', code: 'CSE' })
      });
      assert.equal(studentWrite.status, 403);

      const badId = await fetch(`${baseUrl}/api/departments/not-an-id`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(badId.status, 400);
    });
  });

  it('creates, updates, prevents duplicate code, and guards deletion on Department', async () => {
    const app = createApp();
    const { adminToken } = makeAuthUsers();
    const deptId = new mongoose.Types.ObjectId();
    const deptDoc = {
      _id: deptId,
      name: 'Computer Science',
      code: 'CSE',
      description: 'CS Dept',
      isActive: true,
      populate: async function () { return this; },
      save: async function save() { return this; },
      deleteOne: async () => {}
    };

    let createdCount = 0;
    stubMethod(Department, 'create', async (payload) => {
      createdCount += 1;
      if (createdCount > 1) {
        const dup = new Error('Duplicate');
        dup.code = 11000;
        throw dup;
      }
      return { ...deptDoc, ...payload };
    });
    stubMethod(Department, 'findById', async (id) => (id === deptId.toString() ? deptDoc : null));
    stubMethod(Course, 'exists', async () => ({ _id: new mongoose.Types.ObjectId() }));
    stubMethod(Subject, 'exists', async () => null);
    stubMethod(Section, 'exists', async () => null);
    stubMethod(Staff, 'exists', async () => null);
    stubMethod(Student, 'exists', async () => null);

    await withServer(app, async (baseUrl) => {
      const createRes = await fetch(`${baseUrl}/api/departments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ name: 'Computer Science', code: 'cse' })
      });
      assert.equal(createRes.status, 201);
      const createdBody = await createRes.json();
      assert.equal(createdBody.data.department.code, 'CSE');

      const dupRes = await fetch(`${baseUrl}/api/departments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ name: 'Computer Science', code: 'CSE' })
      });
      assert.equal(dupRes.status, 409);

      const patchRes = await fetch(`${baseUrl}/api/departments/${deptId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ name: 'Computer Science & Engineering' })
      });
      assert.equal(patchRes.status, 200);
      assert.equal(deptDoc.name, 'Computer Science & Engineering');

      const blockedDelete = await fetch(`${baseUrl}/api/departments/${deptId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(blockedDelete.status, 409);
    });
  });

  it('validates Course, Batch, Subject, and Section hierarchy & business constraints', async () => {
    const app = createApp();
    const { adminToken } = makeAuthUsers();

    const deptId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();
    const batchId = new mongoose.Types.ObjectId();

    const deptDoc = { _id: deptId, name: 'Computer Science', code: 'CSE' };
    const courseDoc = {
      _id: courseId,
      name: 'B.Tech CSE',
      code: 'BTCSE',
      department: deptId,
      durationYears: 4,
      totalSemesters: 8,
      populate: async function () { return this; }
    };
    const batchDoc = {
      _id: batchId,
      name: '2025-2029',
      course: courseId,
      startYear: 2025,
      endYear: 2029,
      currentSemester: 1,
      populate: async function () { return this; }
    };

    stubMethod(Department, 'findById', async (id) => (id?.toString() === deptId.toString() ? deptDoc : null));
    stubMethod(Course, 'findById', async (id) => (id?.toString() === courseId.toString() ? courseDoc : null));
    stubMethod(Batch, 'findById', async (id) => (id?.toString() === batchId.toString() ? batchDoc : null));

    stubMethod(Course, 'create', async (p) => ({
      ...p,
      _id: courseId,
      populate: async function () { return this; }
    }));
    stubMethod(Batch, 'create', async (p) => ({
      ...p,
      _id: batchId,
      populate: async function () { return this; }
    }));
    stubMethod(Subject, 'create', async (p) => ({
      ...p,
      _id: new mongoose.Types.ObjectId(),
      populate: async function () { return this; }
    }));
    stubMethod(Section, 'create', async (p) => ({
      ...p,
      _id: new mongoose.Types.ObjectId(),
      populate: async function () { return this; }
    }));

    await withServer(app, async (baseUrl) => {
      // Course creation
      const courseRes = await fetch(`${baseUrl}/api/courses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: 'B.Tech CSE',
          code: 'btcse',
          department: deptId.toString(),
          degreeType: 'UG',
          durationYears: 4,
          totalSemesters: 8
        })
      });
      assert.equal(courseRes.status, 201);

      // Batch invalid year range -> 400
      const badBatchYear = await fetch(`${baseUrl}/api/batches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: 'Bad Batch',
          course: courseId.toString(),
          startYear: 2026,
          endYear: 2024
        })
      });
      assert.equal(badBatchYear.status, 400);

      // Batch semester > totalSemesters -> 400
      const badBatchSem = await fetch(`${baseUrl}/api/batches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: '2025-2029',
          course: courseId.toString(),
          startYear: 2025,
          endYear: 2029,
          currentSemester: 9
        })
      });
      assert.equal(badBatchSem.status, 400);

      // Subject passMarks > maxMarks -> 400
      const badSubjectMarks = await fetch(`${baseUrl}/api/subjects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: 'Algorithms',
          code: 'CS301',
          department: deptId.toString(),
          course: courseId.toString(),
          semester: 3,
          credits: 4,
          maxMarks: 100,
          passMarks: 110
        })
      });
      assert.equal(badSubjectMarks.status, 400);

      // Valid Subject
      const validSubject = await fetch(`${baseUrl}/api/subjects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: 'Algorithms',
          code: 'cs301',
          department: deptId.toString(),
          course: courseId.toString(),
          semester: 3,
          credits: 4
        })
      });
      assert.equal(validSubject.status, 201);
      const subBody = await validSubject.json();
      assert.equal(subBody.data.subject.code, 'CS301');

      // Section derives course & department automatically from batch
      const validSection = await fetch(`${baseUrl}/api/sections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: 'a',
          batch: batchId.toString(),
          semester: 3,
          capacity: 60,
          room: 'LH-101'
        })
      });
      assert.equal(validSection.status, 201);
      const secBody = await validSection.json();
      assert.equal(secBody.data.section.name, 'A');
      assert.equal(secBody.data.section.course, courseId.toString());
      assert.equal(secBody.data.section.department, deptId.toString());
    });
  });

  it('enforces HOD department scoping for Subjects and read-only access for Sections', async () => {
    const app = createApp();
    const hodUserId = new mongoose.Types.ObjectId();
    const ownDeptId = new mongoose.Types.ObjectId();
    const otherDeptId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();

    const hodUser = {
      _id: hodUserId,
      name: 'HOD CSE',
      email: 'hod@campuscore.test',
      role: 'hod',
      isActive: true
    };

    stubMethod(User, 'findOne', ({ _id }) => ({
      select: async () => (_id === hodUserId.toString() ? hodUser : null)
    }));
    stubMethod(Staff, 'findOne', () =>
      makeQueryChain({ _id: new mongoose.Types.ObjectId(), user: hodUserId, department: ownDeptId })
    );
    stubMethod(Department, 'findById', async (id) => ({ _id: id, name: 'Dept', code: 'D' }));
    stubMethod(Course, 'findById', async () => ({ _id: courseId, totalSemesters: 8 }));
    stubMethod(Subject, 'create', async (p) => ({
      ...p,
      _id: new mongoose.Types.ObjectId(),
      populate: async function () { return this; }
    }));

    const hodToken = createAccessToken(hodUser);

    await withServer(app, async (baseUrl) => {
      // HOD can create a subject in own department
      const ownSubject = await fetch(`${baseUrl}/api/subjects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          name: 'Operating Systems',
          code: 'CS401',
          department: ownDeptId.toString(),
          course: courseId.toString(),
          semester: 4,
          credits: 4
        })
      });
      assert.equal(ownSubject.status, 201);

      // HOD cannot create a subject in another department
      const otherSubject = await fetch(`${baseUrl}/api/subjects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          name: 'Circuits',
          code: 'EC401',
          department: otherDeptId.toString(),
          course: courseId.toString(),
          semester: 4,
          credits: 4
        })
      });
      assert.equal(otherSubject.status, 403);

      // HOD cannot create or update Sections (read-only)
      const hodCreateSection = await fetch(`${baseUrl}/api/sections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          name: 'B',
          batch: new mongoose.Types.ObjectId().toString(),
          semester: 4
        })
      });
      assert.equal(hodCreateSection.status, 403);
    });
  });
});
