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
const { Section } = await import('../src/models/sectionModel.js');
const { Staff } = await import('../src/models/staffModel.js');
const { Student } = await import('../src/models/studentModel.js');
const { Parent } = await import('../src/models/parentModel.js');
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

describe('Step 2 People & Verified Mapping APIs (Staff, Student, Parent)', () => {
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

  it('creates Staff + linked User safely, hashes password, and rolls back User if Staff creation fails', async () => {
    const app = createApp();
    const adminId = new mongoose.Types.ObjectId();
    const deptId = new mongoose.Types.ObjectId();
    const adminUser = { _id: adminId, name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };

    const users = new Map([[adminId.toString(), adminUser]]);
    const deletedUsers = [];
    const createdStaff = [];

    stubMethod(User, 'findOne', ({ _id }) => ({
      select: async () => users.get(_id) || null
    }));
    stubMethod(User, 'exists', async ({ email }) => {
      for (const u of users.values()) {
        if (u.email === email) return { _id: u._id };
      }
      return null;
    });
    stubMethod(User.prototype, 'save', async function save() {
      this._id = this._id || new mongoose.Types.ObjectId();
      users.set(this._id.toString(), this);
      return this;
    });
    stubMethod(User, 'deleteOne', async ({ _id }) => {
      deletedUsers.push(_id.toString());
      users.delete(_id.toString());
    });

    stubMethod(Department, 'findById', async (id) => (id === deptId.toString() ? { _id: deptId, name: 'CSE', code: 'CSE' } : null));
    stubMethod(Staff, 'exists', async () => null);

    let shouldFailStaffCreate = false;
    stubMethod(Staff, 'create', async (payload) => {
      if (shouldFailStaffCreate) {
        throw new Error('Simulated DB write error');
      }
      const doc = { _id: new mongoose.Types.ObjectId(), ...payload };
      createdStaff.push(doc);
      return doc;
    });
    stubMethod(Staff, 'findById', (id) => {
      const found = createdStaff.find((s) => s._id.toString() === id.toString());
      if (!found) return makeQueryChain(null);
      const userObj = users.get(found.user.toString());
      return makeQueryChain({
        ...found,
        user: { _id: userObj._id, name: userObj.name, email: userObj.email, role: userObj.role }
      });
    });

    const adminToken = createAccessToken(adminUser);

    await withServer(app, async (baseUrl) => {
      // Successful creation
      const res = await fetch(`${baseUrl}/api/staff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: 'Dr. Alan',
          email: 'alan@campuscore.test',
          password: 'StaffPassword123',
          role: 'staff',
          employeeId: 'emp101',
          department: deptId.toString(),
          designation: 'Assistant Professor'
        })
      });
      assert.equal(res.status, 201);
      const body = await res.json();
      assert.equal(body.data.staff.employeeId, 'EMP101');
      assert.equal(body.data.staff.user.passwordHash, undefined);
      const savedUser = [...users.values()].find((u) => u.email === 'alan@campuscore.test');
      assert.ok(savedUser.passwordHash.startsWith('$2'));

      // Duplicate email -> 409
      const dupEmail = await fetch(`${baseUrl}/api/staff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: 'Duplicate',
          email: 'alan@campuscore.test',
          password: 'StaffPassword123',
          employeeId: 'emp102',
          department: deptId.toString(),
          designation: 'Lecturer'
        })
      });
      assert.equal(dupEmail.status, 409);

      // Rollback User when Staff.create fails
      shouldFailStaffCreate = true;
      const failRes = await fetch(`${baseUrl}/api/staff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: 'Rollback User',
          email: 'rollback@campuscore.test',
          password: 'StaffPassword123',
          employeeId: 'emp103',
          department: deptId.toString(),
          designation: 'Lecturer'
        })
      });
      assert.equal(failRes.status, 500);
      assert.equal(deletedUsers.length, 1);
      assert.equal([...users.values()].some((u) => u.email === 'rollback@campuscore.test'), false);
    });
  });

  it('enforces Parent-Student verification workflow and prevents unverified access', async () => {
    const app = createApp();
    const adminId = new mongoose.Types.ObjectId();
    const parentUserId = new mongoose.Types.ObjectId();
    const studentUserId = new mongoose.Types.ObjectId();
    const otherStudentUserId = new mongoose.Types.ObjectId();
    const deptId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();
    const batchId = new mongoose.Types.ObjectId();
    const sectionId = new mongoose.Types.ObjectId();

    const adminUser = { _id: adminId, name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const parentUser = { _id: parentUserId, name: 'Parent One', email: 'parent1@campuscore.test', role: 'parent', isActive: true };
    const studentUser = { _id: studentUserId, name: 'Student One', email: 'stu1@campuscore.test', role: 'student', isActive: true };

    const studentOneId = new mongoose.Types.ObjectId();
    const studentTwoId = new mongoose.Types.ObjectId();
    const mappingId = new mongoose.Types.ObjectId();

    const studentOne = {
      _id: studentOneId,
      user: studentUserId,
      rollNumber: 'CS2501',
      admissionNumber: 'ADM2501',
      department: deptId,
      course: courseId,
      batch: batchId,
      section: sectionId,
      currentSemester: 1
    };
    const studentTwo = {
      _id: studentTwoId,
      user: otherStudentUserId,
      rollNumber: 'CS2502',
      admissionNumber: 'ADM2502',
      department: deptId,
      course: courseId,
      batch: batchId,
      section: sectionId,
      currentSemester: 1
    };

    const parentDoc = {
      _id: new mongoose.Types.ObjectId(),
      user: parentUserId,
      linkedStudents: [
        {
          _id: mappingId,
          student: studentOneId,
          relationship: 'father',
          verificationStatus: 'pending',
          verifiedBy: null,
          verifiedAt: null
        }
      ],
      save: async function save() { return this; }
    };
    parentDoc.linkedStudents.id = (id) =>
      parentDoc.linkedStudents.find((m) => m._id.toString() === id.toString()) || null;

    const usersById = new Map([
      [adminId.toString(), adminUser],
      [parentUserId.toString(), parentUser],
      [studentUserId.toString(), studentUser]
    ]);

    stubMethod(User, 'findOne', ({ _id }) => ({
      select: async () => usersById.get(_id) || null
    }));
    stubMethod(Parent, 'findOne', () =>
      makeQueryChain({
        ...parentDoc,
        linkedStudents: parentDoc.linkedStudents.map((m) => ({
          ...m,
          student: m.student.toString() === studentOneId.toString() ? studentOne : studentTwo
        }))
      })
    );
    stubMethod(Parent, 'findById', (id) => {
      if (id.toString() !== parentDoc._id.toString()) return makeQueryChain(null);
      return makeQueryChain(parentDoc);
    });
    stubMethod(Student, 'find', ({ _id }) => {
      const ids = _id?.$in || [];
      const list = [studentOne, studentTwo].filter((s) => ids.includes(s._id.toString()));
      return makeQueryChain(list);
    });
    stubMethod(Student, 'findOne', ({ user }) => {
      const found = [studentOne, studentTwo].find((s) => s.user.toString() === user.toString()) || null;
      return makeQueryChain(found);
    });
    stubMethod(Student, 'findById', (id) => {
      if (id === studentOneId.toString()) return makeQueryChain(studentOne);
      if (id === studentTwoId.toString()) return makeQueryChain(studentTwo);
      return makeQueryChain(null);
    });

    // Note: getParentVerifiedStudentIds reads raw mapping.student as ObjectId/string
    // Override Parent.findOne to return unpopulated mapping.student for scopeUtils vs populated for getMyStudents
    let scopeModeCall = false;
    stubMethod(Parent, 'findOne', () => ({
      lean: async () => ({
        ...parentDoc,
        linkedStudents: parentDoc.linkedStudents.map((m) => ({ ...m, student: m.student }))
      }),
      populate: async () => ({
        ...parentDoc,
        linkedStudents: parentDoc.linkedStudents.map((m) => ({ ...m, student: studentOne }))
      })
    }));

    const adminToken = createAccessToken(adminUser);
    const parentToken = createAccessToken(parentUser);
    const studentToken = createAccessToken(studentUser);

    await withServer(app, async (baseUrl) => {
      // Pending mapping grants zero student access to Parent
      const pendingList = await fetch(`${baseUrl}/api/parents/me/students`, {
        headers: { Authorization: `Bearer ${parentToken}` }
      });
      assert.equal(pendingList.status, 200);
      const pendingBody = await pendingList.json();
      assert.equal(pendingBody.data.students.length, 0);

      const pendingDirect = await fetch(`${baseUrl}/api/students/${studentOneId}`, {
        headers: { Authorization: `Bearer ${parentToken}` }
      });
      assert.equal(pendingDirect.status, 403);

      // Parent cannot verify their own mapping
      const selfVerify = await fetch(
        `${baseUrl}/api/parents/${parentDoc._id}/mappings/${mappingId}/verify`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${parentToken}` },
          body: JSON.stringify({ verificationStatus: 'verified' })
        }
      );
      assert.equal(selfVerify.status, 403);

      // Admin verifies mapping
      const adminVerify = await fetch(
        `${baseUrl}/api/parents/${parentDoc._id}/mappings/${mappingId}/verify`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ verificationStatus: 'verified', remarks: 'ID verified' })
        }
      );
      assert.equal(adminVerify.status, 200);
      assert.equal(parentDoc.linkedStudents[0].verificationStatus, 'verified');

      // Now Parent can access Student One, but still NOT Student Two
      const verifiedList = await fetch(`${baseUrl}/api/parents/me/students`, {
        headers: { Authorization: `Bearer ${parentToken}` }
      });
      assert.equal(verifiedList.status, 200);
      const verifiedBody = await verifiedList.json();
      assert.equal(verifiedBody.data.students.length, 1);

      const verifiedDirect = await fetch(`${baseUrl}/api/students/${studentOneId}`, {
        headers: { Authorization: `Bearer ${parentToken}` }
      });
      assert.equal(verifiedDirect.status, 200);

      const otherStudentBlocked = await fetch(`${baseUrl}/api/students/${studentTwoId}`, {
        headers: { Authorization: `Bearer ${parentToken}` }
      });
      assert.equal(otherStudentBlocked.status, 403);

      // Student cannot view other student or Staff list
      const stuOtherBlocked = await fetch(`${baseUrl}/api/students/${studentTwoId}`, {
        headers: { Authorization: `Bearer ${studentToken}` }
      });
      assert.equal(stuOtherBlocked.status, 403);

      const stuStaffBlocked = await fetch(`${baseUrl}/api/staff`, {
        headers: { Authorization: `Bearer ${studentToken}` }
      });
      assert.equal(stuStaffBlocked.status, 403);
    });
  });

  it('handles partial-success CSV import and CSV export for Students', async () => {
    const app = createApp();
    const adminId = new mongoose.Types.ObjectId();
    const adminUser = { _id: adminId, name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };

    const deptId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();
    const batchId = new mongoose.Types.ObjectId();
    const sectionId = new mongoose.Types.ObjectId();

    const users = new Map([[adminId.toString(), adminUser]]);
    const students = [];

    stubMethod(User, 'findOne', ({ _id }) => ({
      select: async () => users.get(_id) || null
    }));
    stubMethod(User, 'exists', async ({ email }) => {
      for (const u of users.values()) {
        if (u.email === email) return { _id: u._id };
      }
      return null;
    });
    stubMethod(User.prototype, 'save', async function save() {
      this._id = this._id || new mongoose.Types.ObjectId();
      users.set(this._id.toString(), this);
      return this;
    });
    stubMethod(User, 'deleteOne', async ({ _id }) => {
      users.delete(_id.toString());
    });

    stubMethod(Course, 'find', () => makeQueryChain([{ _id: courseId, code: 'BTCSE' }]));
    stubMethod(Course, 'findById', async () => ({ _id: courseId, totalSemesters: 8 }));
    stubMethod(Batch, 'find', () => makeQueryChain([{ _id: batchId, course: courseId, name: '2025-2029' }]));
    stubMethod(Section, 'find', () =>
      makeQueryChain([{ _id: sectionId, batch: batchId, semester: 1, name: 'A' }])
    );
    stubMethod(Section, 'findById', async () => ({
      _id: sectionId,
      batch: batchId,
      course: courseId,
      department: deptId,
      semester: 1
    }));

    stubMethod(Student, 'exists', async ({ $or }) => {
      for (const s of students) {
        if ($or.some((q) => (q.rollNumber && q.rollNumber === s.rollNumber) || (q.admissionNumber && q.admissionNumber === s.admissionNumber))) {
          return { _id: s._id };
        }
      }
      return null;
    });
    stubMethod(Student, 'create', async (payload) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...payload };
      students.push(doc);
      return doc;
    });
    stubMethod(Student, 'findById', (id) => {
      const found = students.find((s) => s._id.toString() === id.toString());
      if (!found) return makeQueryChain(null);
      const u = users.get(found.user.toString());
      return makeQueryChain({
        ...found,
        user: { _id: u._id, name: u.name, email: u.email, role: u.role },
        department: { code: 'CSE' },
        course: { code: 'BTCSE' },
        batch: { name: '2025-2029' },
        section: { name: 'A' }
      });
    });
    stubMethod(Student, 'find', () => {
      const populated = students.map((s) => {
        const u = users.get(s.user.toString());
        return {
          ...s,
          user: { name: u.name, email: u.email },
          department: { code: 'CSE' },
          course: { code: 'BTCSE' },
          batch: { name: '2025-2029' },
          section: { name: 'A' }
        };
      });
      return makeQueryChain(populated);
    });

    const adminToken = createAccessToken(adminUser);
    const csvPayload = [
      'name,email,password,rollNumber,admissionNumber,courseCode,batchName,sectionName,semester',
      'Alice,alice@campuscore.test,StudentPass123,CS2501,ADM001,BTCSE,2025-2029,A,1',
      'Bad Course,bad@campuscore.test,StudentPass123,CS2502,ADM002,UNKNOWN,2025-2029,A,1',
      'Dup Roll,alice2@campuscore.test,StudentPass123,CS2501,ADM003,BTCSE,2025-2029,A,1'
    ].join('\n');

    await withServer(app, async (baseUrl) => {
      const importRes = await fetch(`${baseUrl}/api/students/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ csv: csvPayload })
      });
      assert.equal(importRes.status, 200);
      const importBody = await importRes.json();
      assert.equal(importBody.data.totalRows, 3);
      assert.equal(importBody.data.importedCount, 1);
      assert.equal(importBody.data.failedCount, 2);
      assert.equal(importBody.data.errors[0].row, 3);
      assert.equal(importBody.data.errors[1].row, 4);

      const exportRes = await fetch(`${baseUrl}/api/students/export`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(exportRes.status, 200);
      assert.match(exportRes.headers.get('content-type') || '', /text\/csv/);
      const csvOut = await exportRes.text();
      assert.match(csvOut, /CS2501,ADM001,Alice,alice@campuscore\.test/);
    });
  });

  it('attaches Staff and Student profiles to existing Users via admin-only endpoints', async () => {
    const app = createApp();
    const adminId = new mongoose.Types.ObjectId();
    const hodId = new mongoose.Types.ObjectId();
    const studentUserId = new mongoose.Types.ObjectId();
    const deptId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();
    const batchId = new mongoose.Types.ObjectId();
    const sectionId = new mongoose.Types.ObjectId();

    const adminUser = { _id: adminId, name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const hodUser = { _id: hodId, name: 'HOD User', email: 'hod@campuscore.test', role: 'hod', isActive: true };
    const studentUser = { _id: studentUserId, name: 'Student User', email: 'student@campuscore.test', role: 'student', isActive: true };

    const users = new Map([
      [adminId.toString(), adminUser],
      [hodId.toString(), hodUser],
      [studentUserId.toString(), studentUser]
    ]);
    const staffDocs = [];
    const studentDocs = [];

    stubMethod(User, 'findOne', ({ _id }) => ({
      select: async () => users.get(_id) || null
    }));
    stubMethod(User, 'findById', async (id) => users.get(id?.toString()) || null);
    stubMethod(Department, 'findById', async (id) =>
      id?.toString() === deptId.toString() ? { _id: deptId, name: 'AIML', code: 'AIML' } : null
    );
    stubMethod(Course, 'findById', async (id) =>
      id?.toString() === courseId.toString() ? { _id: courseId, name: 'B.Sc AIML', code: 'BSC-AIML', totalSemesters: 6 } : null
    );
    stubMethod(Section, 'findById', async (id) =>
      id?.toString() === sectionId.toString()
        ? { _id: sectionId, name: 'A', batch: batchId, course: courseId, department: deptId, semester: 1 }
        : null
    );

    stubMethod(Staff, 'exists', async (query) => {
      const hit = staffDocs.find((s) =>
        (query.user && s.user.toString() === query.user.toString()) ||
        (query.employeeId && s.employeeId === query.employeeId)
      );
      return hit ? { _id: hit._id } : null;
    });
    stubMethod(Staff, 'create', async (payload) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...payload };
      staffDocs.push(doc);
      return doc;
    });
    stubMethod(Staff, 'findById', (id) => {
      const found = staffDocs.find((s) => s._id.toString() === id.toString());
      if (!found) return makeQueryChain(null);
      const u = users.get(found.user.toString());
      return makeQueryChain({
        ...found,
        user: { _id: u._id, name: u.name, email: u.email, role: u.role },
        department: { _id: deptId, name: 'AIML', code: 'AIML' }
      });
    });

    stubMethod(Student, 'exists', async (query) => {
      const hit = studentDocs.find((s) =>
        (query.user && s.user.toString() === query.user.toString()) ||
        (query.$or && query.$or.some((q) => (q.rollNumber && q.rollNumber === s.rollNumber) || (q.admissionNumber && q.admissionNumber === s.admissionNumber)))
      );
      return hit ? { _id: hit._id } : null;
    });
    stubMethod(Student, 'create', async (payload) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...payload };
      studentDocs.push(doc);
      return doc;
    });
    stubMethod(Student, 'findById', (id) => {
      const found = studentDocs.find((s) => s._id.toString() === id.toString());
      if (!found) return makeQueryChain(null);
      const u = users.get(found.user.toString());
      return makeQueryChain({
        ...found,
        user: { _id: u._id, name: u.name, email: u.email, role: u.role },
        department: { _id: deptId, name: 'AIML', code: 'AIML' },
        course: { _id: courseId, name: 'B.Sc AIML', code: 'BSC-AIML', totalSemesters: 6 },
        batch: { _id: batchId, name: '2026-2029', startYear: 2026, endYear: 2029 },
        section: { _id: sectionId, name: 'A', semester: 1 }
      });
    });

    const adminToken = createAccessToken(adminUser);
    const hodToken = createAccessToken(hodUser);

    await withServer(app, async (baseUrl) => {
      // Non-admin blocked
      const forbiddenStaff = await fetch(`${baseUrl}/api/staff/attach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hodToken}` },
        body: JSON.stringify({
          userId: hodId.toString(),
          employeeId: 'EMP-AIML-001',
          department: deptId.toString(),
          designation: 'Professor & HOD'
        })
      });
      assert.equal(forbiddenStaff.status, 403);

      // Role mismatch blocked
      const wrongRoleStaff = await fetch(`${baseUrl}/api/staff/attach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          userId: studentUserId.toString(),
          employeeId: 'EMP-AIML-001',
          department: deptId.toString(),
          designation: 'Professor & HOD'
        })
      });
      assert.equal(wrongRoleStaff.status, 400);

      // Attach HOD staff profile
      const attachStaffRes = await fetch(`${baseUrl}/api/staff/attach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          userId: hodId.toString(),
          employeeId: 'EMP-AIML-001',
          department: deptId.toString(),
          designation: 'Professor & HOD'
        })
      });
      assert.equal(attachStaffRes.status, 201);
      const staffBody = await attachStaffRes.json();
      assert.equal(staffBody.data.staff.employeeId, 'EMP-AIML-001');
      assert.equal(staffBody.data.staff.user._id, hodId.toString());

      // Duplicate staff attach blocked
      const dupStaffRes = await fetch(`${baseUrl}/api/staff/attach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          userId: hodId.toString(),
          employeeId: 'EMP-AIML-099',
          department: deptId.toString(),
          designation: 'Professor & HOD'
        })
      });
      assert.equal(dupStaffRes.status, 409);

      // Role mismatch for student attach
      const wrongRoleStudent = await fetch(`${baseUrl}/api/students/attach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          userId: hodId.toString(),
          rollNumber: 'AIML26-001',
          admissionNumber: 'ADM-AIML-001',
          section: sectionId.toString(),
          currentSemester: 1
        })
      });
      assert.equal(wrongRoleStudent.status, 400);

      // Attach student profile
      const attachStuRes = await fetch(`${baseUrl}/api/students/attach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          userId: studentUserId.toString(),
          rollNumber: 'AIML26-001',
          admissionNumber: 'ADM-AIML-001',
          section: sectionId.toString(),
          currentSemester: 1,
          academicStatus: 'active'
        })
      });
      assert.equal(attachStuRes.status, 201);
      const stuBody = await attachStuRes.json();
      assert.equal(stuBody.data.student.rollNumber, 'AIML26-001');
      assert.equal(stuBody.data.student.department._id, deptId.toString());
      assert.equal(stuBody.data.student.course._id, courseId.toString());
    });
  });
});
