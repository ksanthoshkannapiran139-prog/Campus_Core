import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import mongoose from 'mongoose';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'cc-test-access-secret-123456';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';

const { createApp } = await import('../src/app.js');
const {
  Parent,
  Section,
  Staff,
  Student,
  Subject,
  Timetable,
  User
} = await import('../src/models/campusCoreModels.js');
const { CcAuthHandoff } = await import('../src/models/ccAuthHandoffModel.js');
const { CcSession } = await import('../src/models/ccSessionModel.js');
const { AuditLog } = await import('../src/models/campusCoreModels.js');
const { createCampusConnectAccessToken, hashToken } = await import('../src/utils/tokenUtils.js');
const { assertCanDirectMessage, searchAuthorizedUsers } = await import('../src/services/scopeService.js');

async function withServer(fn) {
  const { app } = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function makeChain(value) {
  const chain = {
    select: () => chain,
    sort: () => chain,
    limit: () => chain,
    populate: () => chain,
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject)
  };
  return chain;
}

describe('CampusConnect Stage 1-2 Authentication & Scoping', () => {
  const stubs = [];
  const stub = (obj, method, impl) => {
    const orig = obj[method];
    obj[method] = impl;
    stubs.push(() => {
      obj[method] = orig;
    });
  };

  afterEach(() => {
    while (stubs.length) stubs.pop()();
  });

  it('validates CampusCore JWTs, blocks expired/invalid/disabled users and discontinued principal role', async () => {
    const staffId = new mongoose.Types.ObjectId();
    const disabledId = new mongoose.Types.ObjectId();
    const principalId = new mongoose.Types.ObjectId();

    const users = new Map([
      [staffId.toString(), { _id: staffId, name: 'Dr. Ravi', email: 'ravi@campuscore.test', role: 'staff', isActive: true }],
      [principalId.toString(), { _id: principalId, name: 'Legacy', email: 'old@campuscore.test', role: 'principal', isActive: true }]
    ]);

    stub(User, 'findOne', (query) => {
      const uid = query._id?.toString();
      const candidate = users.get(uid);
      if (!candidate || (query.isActive !== undefined && candidate.isActive !== query.isActive)) {
        return makeChain(null);
      }
      return makeChain(candidate);
    });

    const { CcUserPreference } = await import('../src/models/ccUserPreferenceModel.js');
    stub(CcUserPreference, 'findOne', () => makeChain(null));

    const validToken = createCampusConnectAccessToken({ _id: staffId, role: 'staff' });
    const principalToken = createCampusConnectAccessToken({ _id: principalId, role: 'principal' });
    const disabledToken = createCampusConnectAccessToken({ _id: disabledId, role: 'student' });

    const jwt = (await import('jsonwebtoken')).default;
    const expiredToken = jwt.sign(
      { sub: staffId.toString(), role: 'staff' },
      process.env.JWT_ACCESS_SECRET,
      { expiresIn: -10, issuer: 'campuscore', audience: 'campusconnect-web' }
    );

    await withServer(async (base) => {
      const okRes = await fetch(`${base}/api/auth/me`, {
        headers: { Authorization: `Bearer ${validToken}` }
      });
      assert.equal(okRes.status, 200);
      const okBody = await okRes.json();
      assert.equal(okBody.data.user.role, 'staff');

      const expRes = await fetch(`${base}/api/auth/me`, {
        headers: { Authorization: `Bearer ${expiredToken}` }
      });
      assert.equal(expRes.status, 401);

      const badRes = await fetch(`${base}/api/auth/me`, {
        headers: { Authorization: 'Bearer invalid.jwt.token' }
      });
      assert.equal(badRes.status, 401);

      const disabledRes = await fetch(`${base}/api/auth/me`, {
        headers: { Authorization: `Bearer ${disabledToken}` }
      });
      assert.equal(disabledRes.status, 401);

      const prinRes = await fetch(`${base}/api/auth/me`, {
        headers: { Authorization: `Bearer ${principalToken}` }
      });
      assert.equal(prinRes.status, 403);
      const prinBody = await prinRes.json();
      assert.equal(prinBody.code, 'ROLE_DISCONTINUED');
    });
  });

  it('consumes single-use handoff code once, rejects missing/expired/replayed handoffs, sets isolated cookie, and authenticates /api/auth/me', async () => {
    const userId = new mongoose.Types.ObjectId();
    const validCode = 'single-use-handoff-code-value-123456';
    const validHash = hashToken(validCode);
    const expiredCode = 'expired-handoff-code-value-987654';
    const expiredHash = hashToken(expiredCode);
    let consumed = false;
    const savedSessions = [];

    stub(CcAuthHandoff, 'findOneAndUpdate', async ({ codeHash, expiresAt }) => {
      if (codeHash === expiredHash) {
        return null; // expired ($gt: now fails in MongoDB)
      }
      if (codeHash === validHash && !consumed && expiresAt?.$gt instanceof Date) {
        consumed = true;
        return { _id: new mongoose.Types.ObjectId(), user: userId, codeHash };
      }
      return null;
    });

    stub(User, 'findOne', () =>
      makeChain({ _id: userId, name: 'Anita', email: 'anita@campuscore.test', role: 'student', isActive: true })
    );
    stub(CcSession, 'create', async (doc) => {
      savedSessions.push(doc);
      return doc;
    });
    stub(AuditLog, 'create', async (doc) => doc);
    const { CcUserPreference } = await import('../src/models/ccUserPreferenceModel.js');
    stub(CcUserPreference, 'findOne', () => makeChain(null));

    await withServer(async (base) => {
      // 1. Missing handoff rejected
      const missingRes = await fetch(`${base}/api/auth/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      assert.equal(missingRes.status, 400);

      // 2. Expired handoff rejected
      const expiredRes = await fetch(`${base}/api/auth/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handoffCode: expiredCode })
      });
      assert.equal(expiredRes.status, 401);

      // 3. Valid handoff succeeds + sets isolated CampusConnect cookie + authenticates /api/auth/me
      const first = await fetch(`${base}/api/auth/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5174' },
        body: JSON.stringify({ handoffCode: validCode })
      });
      assert.equal(first.status, 200);
      assert.equal(first.headers.get('access-control-allow-origin'), 'http://localhost:5174');
      assert.equal(first.headers.get('access-control-allow-credentials'), 'true');
      const setCookie = first.headers.get('set-cookie') || '';
      assert.match(setCookie, /ccRefreshToken=/);
      assert.match(setCookie, /Path=\/api\/auth/i);
      assert.match(setCookie, /SameSite=Lax/i);
      assert.match(setCookie, /HttpOnly/i);
      assert.equal(savedSessions.length, 1);

      // Verify same-origin reverse-proxy header scopes ccRefreshToken cookie to /campusconnect/api/auth
      consumed = false;
      const proxied = await fetch(`${base}/api/auth/exchange`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:5173',
          'x-cc-proxy-prefix': '/campusconnect'
        },
        body: JSON.stringify({ handoffCode: validCode })
      });
      assert.equal(proxied.status, 200);
      assert.match(proxied.headers.get('set-cookie') || '', /Path=\/campusconnect\/api\/auth/i);

      const firstBody = await first.json();
      assert.ok(firstBody.data.accessToken);
      assert.equal(firstBody.data.user.role, 'student');

      const meRes = await fetch(`${base}/api/auth/me`, {
        headers: { Authorization: `Bearer ${firstBody.data.accessToken}` }
      });
      assert.equal(meRes.status, 200);
      const meBody = await meRes.json();
      assert.equal(meBody.data.user.id, userId.toString());

      // 4. Replayed handoff rejected
      const replay = await fetch(`${base}/api/auth/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handoffCode: validCode })
      });
      assert.equal(replay.status, 401);
    });
  });

  it('enforces six-role and verified parent-child / department communication boundaries', async () => {
    const deptA = new mongoose.Types.ObjectId();
    const deptB = new mongoose.Types.ObjectId();
    const secA1 = new mongoose.Types.ObjectId();
    const secB1 = new mongoose.Types.ObjectId();

    const parentUserId = new mongoose.Types.ObjectId();
    const verifiedChildStudentId = new mongoose.Types.ObjectId();
    const pendingChildStudentId = new mongoose.Types.ObjectId();

    const teacherAUserId = new mongoose.Types.ObjectId();
    const teacherAStaffId = new mongoose.Types.ObjectId();
    const teacherBUserId = new mongoose.Types.ObjectId();
    const teacherBStaffId = new mongoose.Types.ObjectId();
    const randomStudentUserId = new mongoose.Types.ObjectId();

    const usersMap = new Map([
      [parentUserId.toString(), { _id: parentUserId, name: 'Parent One', email: 'p1@campuscore.test', role: 'parent', isActive: true }],
      [teacherAUserId.toString(), { _id: teacherAUserId, name: 'Teacher A', email: 'ta@campuscore.test', role: 'staff', isActive: true }],
      [teacherBUserId.toString(), { _id: teacherBUserId, name: 'Teacher B', email: 'tb@campuscore.test', role: 'staff', isActive: true }],
      [randomStudentUserId.toString(), { _id: randomStudentUserId, name: 'Student X', email: 'sx@campuscore.test', role: 'student', isActive: true }]
    ]);

    stub(User, 'find', (filter) => {
      let rows = [...usersMap.values()];
      if (filter?._id?.$in) {
        const set = new Set(filter._id.$in.map((id) => id.toString()));
        rows = rows.filter((u) => set.has(u._id.toString()));
      }
      if (filter?.role?.$in) {
        rows = rows.filter((u) => filter.role.$in.includes(u.role));
      } else if (typeof filter?.role === 'string') {
        rows = rows.filter((u) => u.role === filter.role);
      }
      if (filter?._id?.$ne) {
        rows = rows.filter((u) => u._id.toString() !== filter._id.$ne.toString());
      }
      return makeChain(rows);
    });

    stub(User, 'findOne', ({ _id }) => makeChain(usersMap.get(_id?.toString()) || null));

    stub(Parent, 'findOne', () =>
      makeChain({
        user: parentUserId,
        linkedStudents: [
          { student: verifiedChildStudentId, verificationStatus: 'verified' },
          { student: pendingChildStudentId, verificationStatus: 'pending' }
        ]
      })
    );

    stub(Student, 'find', ({ _id }) => {
      const ids = (_id?.$in || []).map((x) => x.toString());
      const rows = [];
      if (ids.includes(verifiedChildStudentId.toString())) {
        rows.push({ _id: verifiedChildStudentId, department: deptA, section: secA1, course: new mongoose.Types.ObjectId(), currentSemester: 2 });
      }
      return makeChain(rows);
    });

    stub(Section, 'find', () => makeChain([{ _id: secA1, classAdvisor: teacherAStaffId }]));
    stub(Timetable, 'find', () => makeChain([{ section: secA1, faculty: teacherAStaffId }]));
    stub(Staff, 'find', (filter) => {
      const rows = [
        { _id: teacherAStaffId, user: teacherAUserId, department: deptA, assignedSubjects: [] },
        { _id: teacherBStaffId, user: teacherBUserId, department: deptB, assignedSubjects: [] }
      ];
      if (filter?.department?.$in) {
        const depSet = new Set(filter.department.$in.map((d) => d.toString()));
        return makeChain(rows.filter((r) => depSet.has(r.department.toString())));
      }
      return makeChain(rows);
    });
    stub(Subject, 'find', () => makeChain([]));

    const parentUser = usersMap.get(parentUserId.toString());

    const allowedTarget = await assertCanDirectMessage(parentUser, teacherAUserId);
    assert.equal(allowedTarget.name, 'Teacher A');

    await assert.rejects(
      () => assertCanDirectMessage(parentUser, teacherBUserId),
      (err) => err.statusCode === 403
    );

    await assert.rejects(
      () => assertCanDirectMessage(parentUser, randomStudentUserId),
      (err) => err.statusCode === 403
    );

    const searchResults = await searchAuthorizedUsers(parentUser, { q: '', limit: 20 });
    assert.deepEqual(searchResults.map((u) => u.name), ['Teacher A']);
  });
});
