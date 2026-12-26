import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import mongoose from 'mongoose';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-key-for-unit-tests';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key-for-unit-tests';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/userModel.js');
const { Staff } = await import('../src/models/staffModel.js');
const { Student } = await import('../src/models/studentModel.js');
const { Parent } = await import('../src/models/parentModel.js');
const { Section } = await import('../src/models/sectionModel.js');
const { Timetable } = await import('../src/models/timetableModel.js');
const { Department } = await import('../src/models/departmentModel.js');
const { Course } = await import('../src/models/courseModel.js');
const { Subject } = await import('../src/models/subjectModel.js');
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
  const items = Array.isArray(result) ? [...result] : result;
  const state = { skip: 0, limit: null };
  const chain = {
    sort: () => chain,
    skip: (n) => {
      state.skip = Number(n) || 0;
      return chain;
    },
    limit: (n) => {
      state.limit = Number(n) || null;
      return chain;
    },
    select: () => chain,
    populate: () => chain,
    lean: async () => {
      if (!Array.isArray(items)) return items;
      const sliced = items.slice(state.skip);
      return state.limit !== null ? sliced.slice(0, state.limit) : sliced;
    },
    then: (resolve, reject) => chain.lean().then(resolve, reject)
  };
  return chain;
}

function matchesRegex(value, regex) {
  if (!regex) return true;
  if (typeof regex === 'string') return String(value) === regex;
  return regex.test(String(value || ''));
}

function filterDocs(docs, filter = {}) {
  return docs.filter((doc) => {
    for (const [key, cond] of Object.entries(filter)) {
      if (key === '$or') {
        if (!cond.some((branch) => filterDocs([doc], branch).length > 0)) return false;
        continue;
      }
      if (key === '$and') {
        if (!cond.every((branch) => filterDocs([doc], branch).length > 0)) return false;
        continue;
      }
      const rawVal = doc[key];
      const strVal = rawVal?._id?.toString() || rawVal?.toString() || '';
      if (cond instanceof RegExp) {
        if (!matchesRegex(rawVal, cond)) return false;
      } else if (cond && typeof cond === 'object' && '$in' in cond) {
        const set = new Set((cond.$in || []).map((v) => v.toString()));
        if (!set.has(strVal)) return false;
      } else if (strVal !== cond?.toString()) {
        return false;
      }
    }
    return true;
  });
}

describe('Stage 1 Global Search API & 7-Role Isolation', () => {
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

  it('enforces 7-role RBAC, department/section/child isolation, validation, pagination, and strips sensitive fields', async () => {
    const app = createApp();

    const dept1Id = new mongoose.Types.ObjectId();
    const dept2Id = new mongoose.Types.ObjectId();
    const course1Id = new mongoose.Types.ObjectId();
    const course2Id = new mongoose.Types.ObjectId();
    const batch1Id = new mongoose.Types.ObjectId();
    const secAId = new mongoose.Types.ObjectId();
    const secBId = new mongoose.Types.ObjectId();
    const secCId = new mongoose.Types.ObjectId();
    const sub1Id = new mongoose.Types.ObjectId();
    const sub2Id = new mongoose.Types.ObjectId();

    const superAdminUser = { _id: new mongoose.Types.ObjectId(), name: 'Root Super', email: 'super@campuscore.test', role: 'super_admin', isActive: true, passwordHash: '$2b$12$secret' };
    const adminUser = { _id: new mongoose.Types.ObjectId(), name: 'College Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true, passwordHash: '$2b$12$secret' };
    const principalUser = { _id: new mongoose.Types.ObjectId(), name: 'College Principal', email: 'principal@campuscore.test', role: 'principal', isActive: true, passwordHash: '$2b$12$secret' };
    const hodUser = { _id: new mongoose.Types.ObjectId(), name: 'Dr. CSE HOD', email: 'hod.cse@campuscore.test', role: 'hod', isActive: true, passwordHash: '$2b$12$secret' };
    const staffUser = { _id: new mongoose.Types.ObjectId(), name: 'Prof. Section A', email: 'staff.cse@campuscore.test', role: 'staff', isActive: true, passwordHash: '$2b$12$secret' };
    const stuAUser = { _id: new mongoose.Types.ObjectId(), name: 'Aarav CSE SecA', email: 'aarav@campuscore.test', role: 'student', isActive: true, passwordHash: '$2b$12$secret' };
    const stuBUser = { _id: new mongoose.Types.ObjectId(), name: 'Bala CSE SecB', email: 'bala@campuscore.test', role: 'student', isActive: true, passwordHash: '$2b$12$secret' };
    const stuECEUser = { _id: new mongoose.Types.ObjectId(), name: 'Chitra ECE', email: 'chitra@campuscore.test', role: 'student', isActive: true, passwordHash: '$2b$12$secret' };
    const parentUser = { _id: new mongoose.Types.ObjectId(), name: 'Parent One', email: 'parent@campuscore.test', role: 'parent', isActive: true, passwordHash: '$2b$12$secret' };

    const allUsers = [superAdminUser, adminUser, principalUser, hodUser, staffUser, stuAUser, stuBUser, stuECEUser, parentUser];

    const hodStaffId = new mongoose.Types.ObjectId();
    const staffId = new mongoose.Types.ObjectId();
    const staffDocs = [
      {
        _id: hodStaffId,
        user: hodUser,
        employeeId: 'EMP001',
        department: { _id: dept1Id, name: 'Computer Science', code: 'CSE' },
        designation: 'HOD CSE',
        assignedSubjects: [sub1Id],
        employmentStatus: 'active'
      },
      {
        _id: staffId,
        user: staffUser,
        employeeId: 'EMP002',
        department: { _id: dept1Id, name: 'Computer Science', code: 'CSE' },
        designation: 'Assistant Professor',
        assignedSubjects: [sub1Id],
        employmentStatus: 'active'
      },
      {
        _id: new mongoose.Types.ObjectId(),
        user: { _id: new mongoose.Types.ObjectId(), name: 'Prof. ECE Other', email: 'ece.staff@campuscore.test', role: 'staff' },
        employeeId: 'EMP201',
        department: { _id: dept2Id, name: 'Electronics', code: 'ECE' },
        designation: 'Professor',
        assignedSubjects: [sub2Id],
        employmentStatus: 'active'
      }
    ];

    const stuAId = new mongoose.Types.ObjectId();
    const stuBId = new mongoose.Types.ObjectId();
    const stuECEId = new mongoose.Types.ObjectId();
    const studentDocs = [
      {
        _id: stuAId,
        user: stuAUser,
        rollNumber: 'CSE2501',
        admissionNumber: 'ADM2501',
        department: { _id: dept1Id, name: 'Computer Science', code: 'CSE' },
        course: { _id: course1Id, name: 'B.Tech CSE', code: 'BTCSE' },
        batch: { _id: batch1Id, name: '2025-2029' },
        section: { _id: secAId, name: 'A', semester: 1 },
        currentSemester: 1,
        academicStatus: 'active'
      },
      {
        _id: stuBId,
        user: stuBUser,
        rollNumber: 'CSE2502',
        admissionNumber: 'ADM2502',
        department: { _id: dept1Id, name: 'Computer Science', code: 'CSE' },
        course: { _id: course1Id, name: 'B.Tech CSE', code: 'BTCSE' },
        batch: { _id: batch1Id, name: '2025-2029' },
        section: { _id: secBId, name: 'B', semester: 1 },
        currentSemester: 1,
        academicStatus: 'active'
      },
      {
        _id: stuECEId,
        user: stuECEUser,
        rollNumber: 'ECE2501',
        admissionNumber: 'ADM2503',
        department: { _id: dept2Id, name: 'Electronics', code: 'ECE' },
        course: { _id: course2Id, name: 'B.Tech ECE', code: 'BTECE' },
        batch: { _id: batch1Id, name: '2025-2029' },
        section: { _id: secCId, name: 'A', semester: 1 },
        currentSemester: 1,
        academicStatus: 'active'
      }
    ];

    const departmentDocs = [
      { _id: dept1Id, name: 'Computer Science Search', code: 'CSE', isActive: true },
      { _id: dept2Id, name: 'Electronics Search', code: 'ECE', isActive: true }
    ];
    const courseDocs = [
      { _id: course1Id, name: 'B.Tech Computer Search', code: 'BTCSE', degreeType: 'UG', department: { _id: dept1Id, name: 'Computer Science Search', code: 'CSE' } },
      { _id: course2Id, name: 'B.Tech Electronics Search', code: 'BTECE', degreeType: 'UG', department: { _id: dept2Id, name: 'Electronics Search', code: 'ECE' } }
    ];
    const subjectDocs = [
      { _id: sub1Id, name: 'Data Structures Search', code: 'CS101', semester: 1, type: 'theory', department: { _id: dept1Id, name: 'Computer Science Search', code: 'CSE' }, course: { _id: course1Id, name: 'B.Tech Computer Search', code: 'BTCSE' } },
      { _id: sub2Id, name: 'Digital Circuits Search', code: 'EC101', semester: 1, type: 'theory', department: { _id: dept2Id, name: 'Electronics Search', code: 'ECE' }, course: { _id: course2Id, name: 'B.Tech Electronics Search', code: 'BTECE' } }
    ];

    const parentDoc = {
      _id: new mongoose.Types.ObjectId(),
      user: parentUser._id,
      linkedStudents: [
        { student: stuAId, verificationStatus: 'verified' },
        { student: stuBId, verificationStatus: 'pending' }
      ]
    };

    stubMethod(User, 'findOne', ({ _id }) => ({
      select: async () => allUsers.find((u) => u._id.toString() === _id?.toString()) || null
    }));
    stubMethod(User, 'find', (filter) => makeQueryChain(filterDocs(allUsers, filter)));

    stubMethod(Staff, 'findOne', ({ user }) => {
      const uid = user?.toString();
      const found = staffDocs.find((s) => s.user._id.toString() === uid) || null;
      return makeQueryChain(found ? { ...found, department: found.department._id } : null);
    });
    stubMethod(Staff, 'find', (filter) => makeQueryChain(filterDocs(staffDocs, filter)));
    stubMethod(Staff, 'countDocuments', async (filter) => filterDocs(staffDocs, filter).length);

    stubMethod(Student, 'findOne', ({ user }) => {
      const uid = user?.toString();
      const found = studentDocs.find((s) => s.user._id.toString() === uid) || null;
      return makeQueryChain(found ? { ...found, department: found.department._id, course: found.course._id, batch: found.batch._id, section: found.section._id } : null);
    });
    stubMethod(Student, 'find', (filter) => makeQueryChain(filterDocs(studentDocs, filter)));
    stubMethod(Student, 'countDocuments', async (filter) => filterDocs(studentDocs, filter).length);

    stubMethod(Parent, 'findOne', ({ user }) => makeQueryChain(user?.toString() === parentUser._id.toString() ? parentDoc : null));
    stubMethod(Section, 'find', () => makeQueryChain([]));
    stubMethod(Timetable, 'find', ({ faculty }) => {
      if (faculty?.toString() === staffId.toString()) {
        return makeQueryChain([{ section: secAId, subject: sub1Id }]);
      }
      return makeQueryChain([]);
    });

    stubMethod(Department, 'find', (filter) => makeQueryChain(filterDocs(departmentDocs, filter)));
    stubMethod(Department, 'countDocuments', async (filter) => filterDocs(departmentDocs, filter).length);
    stubMethod(Course, 'find', (filter) => makeQueryChain(filterDocs(courseDocs, filter)));
    stubMethod(Course, 'countDocuments', async (filter) => filterDocs(courseDocs, filter).length);
    stubMethod(Subject, 'find', (filter) => makeQueryChain(filterDocs(subjectDocs, filter)));
    stubMethod(Subject, 'countDocuments', async (filter) => filterDocs(subjectDocs, filter).length);

    await withServer(app, async (baseUrl) => {
      // 1. Unauthenticated blocked
      const unauthRes = await fetch(`${baseUrl}/api/search?q=CSE`);
      assert.equal(unauthRes.status, 401);

      const adminToken = createAccessToken(adminUser);
      const superToken = createAccessToken(superAdminUser);
      const principalToken = createAccessToken(principalUser);
      const hodToken = createAccessToken(hodUser);
      const staffToken = createAccessToken(staffUser);
      const studentToken = createAccessToken(stuAUser);
      const parentToken = createAccessToken(parentUser);

      // 2. Invalid queries rejected
      for (const badQs of ['', 'q=a', 'q=CS&limit=50', 'q=CS&types=invalid_entity']) {
        const badRes = await fetch(`${baseUrl}/api/search?${badQs}`, {
          headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert.equal(badRes.status, 400);
      }

      // 3. Super Admin and Admin see institution-wide results; discontinued Principal is rejected (403)
      for (const tok of [superToken, adminToken]) {
        const res = await fetch(`${baseUrl}/api/search?q=250&limit=2`, {
          headers: { Authorization: `Bearer ${tok}` }
        });
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.data.groups.students.items.length, 2);
        assert.equal(body.data.groups.students.total, 3);
        assert.equal(body.data.groups.students.hasMore, true);
        const rawText = JSON.stringify(body);
        assert.equal(rawText.includes('passwordHash'), false);
        assert.equal(rawText.includes('@campuscore.test'), false);
      }

      const prinSearchRes = await fetch(`${baseUrl}/api/search?q=250`, {
        headers: { Authorization: `Bearer ${principalToken}` }
      });
      assert.equal(prinSearchRes.status, 403);

      // 4. HOD: strictly department-scoped (CSE only, never ECE)
      const hodRes = await fetch(`${baseUrl}/api/search?q=Search&types=departments,courses,subjects`, {
        headers: { Authorization: `Bearer ${hodToken}` }
      });
      assert.equal(hodRes.status, 200);
      const hodBody = await hodRes.json();
      assert.deepEqual(hodBody.data.groups.departments.items.map((d) => d.code), ['CSE']);
      assert.deepEqual(hodBody.data.groups.courses.items.map((c) => c.code), ['BTCSE']);
      assert.deepEqual(hodBody.data.groups.subjects.items.map((s) => s.code), ['CS101']);

      const hodPeopleRes = await fetch(`${baseUrl}/api/search?q=EMP`, {
        headers: { Authorization: `Bearer ${hodToken}` }
      });
      const hodPeople = await hodPeopleRes.json();
      assert.deepEqual(
        hodPeople.data.groups.staff.items.map((s) => s.employeeId),
        ['EMP001', 'EMP002']
      );

      // 5. Staff: Section A only (NOT Section B same course/sem!), NO staff enumeration
      const staffRes = await fetch(`${baseUrl}/api/search?q=250`, {
        headers: { Authorization: `Bearer ${staffToken}` }
      });
      assert.equal(staffRes.status, 200);
      const staffBody = await staffRes.json();
      assert.deepEqual(staffBody.data.groups.students.items.map((s) => s.rollNumber), ['CSE2501']);
      assert.equal(staffBody.data.groups.staff.items.length, 0);

      // 6. Student: own record only + own course/dept/subjects + NO staff
      const stuRes = await fetch(`${baseUrl}/api/search?q=CSE`, {
        headers: { Authorization: `Bearer ${studentToken}` }
      });
      assert.equal(stuRes.status, 200);
      const stuBody = await stuRes.json();
      assert.deepEqual(stuBody.data.groups.students.items.map((s) => s.rollNumber), ['CSE2501']);
      assert.equal(stuBody.data.groups.staff.items.length, 0);
      assert.deepEqual(stuBody.data.groups.departments.items.map((d) => d.code), ['CSE']);

      // 7. Parent: verified child only (CSE2501, NOT pending CSE2502) + NO staff
      const parRes = await fetch(`${baseUrl}/api/search?q=CSE`, {
        headers: { Authorization: `Bearer ${parentToken}` }
      });
      assert.equal(parRes.status, 200);
      const parBody = await parRes.json();
      assert.deepEqual(parBody.data.groups.students.items.map((s) => s.rollNumber), ['CSE2501']);
      assert.equal(parBody.data.groups.staff.items.length, 0);
    });
  });
});
