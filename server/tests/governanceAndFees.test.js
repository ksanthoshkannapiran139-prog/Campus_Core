import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import mongoose from 'mongoose';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-key-for-unit-tests';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key-for-unit-tests';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/userModel.js');
const { RefreshToken } = await import('../src/models/refreshTokenModel.js');
const { AuditLog } = await import('../src/models/auditLogModel.js');
const { FeeInvoice } = await import('../src/models/feeInvoiceModel.js');
const { Student } = await import('../src/models/studentModel.js');
const { Staff } = await import('../src/models/staffModel.js');
const { Parent } = await import('../src/models/parentModel.js');
const { Notification } = await import('../src/models/notificationModel.js');
const { sanitizeAuditMetadata } = await import('../src/services/auditService.js');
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

describe('Stage 5 Regression: User Management, Profile/Password, Audit Logs & Payment-Free Fees', () => {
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

  it('enforces User Management role hierarchy, session revocation on deactivation, and self-service profile/password updates', async () => {
    const app = createApp();
    const superId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();
    const targetStaffId = new mongoose.Types.ObjectId();

    const users = new Map([
      [
        superId.toString(),
        {
          _id: superId,
          name: 'Super Root',
          email: 'super@campuscore.test',
          role: 'super_admin',
          isActive: true,
          passwordHash: '$2b$12$existinghash',
          setPassword: async function setPassword(p) { this.passwordHash = `hashed:${p}`; },
          verifyPassword: async function verifyPassword(p) { return p === 'OldPass123'; },
          save: async function save() { return this; }
        }
      ],
      [
        adminId.toString(),
        {
          _id: adminId,
          name: 'College Admin',
          email: 'admin@campuscore.test',
          role: 'admin',
          isActive: true,
          passwordHash: '$2b$12$existinghash',
          setPassword: async function setPassword(p) { this.passwordHash = `hashed:${p}`; },
          verifyPassword: async function verifyPassword(p) { return p === 'AdminPass123'; },
          save: async function save() { return this; }
        }
      ],
      [
        targetStaffId.toString(),
        {
          _id: targetStaffId,
          name: 'Target Staff',
          email: 'staff@campuscore.test',
          role: 'staff',
          isActive: true,
          passwordHash: '$2b$12$existinghash',
          save: async function save() { return this; }
        }
      ]
    ]);

    const revokedUsers = [];

    stubMethod(User, 'findOne', ({ _id }) => {
      const found = users.get(_id?.toString()) || null;
      return {
        select: async () => (found && found.isActive ? found : null)
      };
    });
    stubMethod(User, 'findById', async (id) => users.get(id?.toString()) || null);
    stubMethod(User, 'exists', async ({ email }) => {
      for (const u of users.values()) {
        if (u.email === email) return { _id: u._id };
      }
      return null;
    });
    stubMethod(User, 'countDocuments', async () => 0);
    stubMethod(User.prototype, 'save', async function save() {
      this._id = this._id || new mongoose.Types.ObjectId();
      users.set(this._id.toString(), this);
      return this;
    });
    stubMethod(RefreshToken, 'updateMany', async ({ user }) => {
      revokedUsers.push(user?.toString());
      return { modifiedCount: 1 };
    });

    const superToken = createAccessToken(users.get(superId.toString()));
    const adminToken = createAccessToken(users.get(adminId.toString()));

    await withServer(app, async (baseUrl) => {
      // Admin cannot create super_admin or admin -> 403 privilege escalation prevention
      const escalateCreate = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: 'Rogue Admin',
          email: 'rogue@campuscore.test',
          password: 'Password123',
          role: 'admin'
        })
      });
      assert.equal(escalateCreate.status, 403);

      // Admin cannot modify super_admin -> 403
      const modifySuper = await fetch(`${baseUrl}/api/users/${superId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ isActive: false })
      });
      assert.equal(modifySuper.status, 403);

      // Super Admin cannot deactivate self -> 400
      const selfDeactivate = await fetch(`${baseUrl}/api/users/${superId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ isActive: false })
      });
      assert.equal(selfDeactivate.status, 400);

      // Admin cannot create discontinued 'principal' role -> 400, but can create HOD -> 201
      const createPrin = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: 'Discontinued Principal',
          email: 'newprin@campuscore.test',
          password: 'Password123',
          role: 'principal'
        })
      });
      assert.equal(createPrin.status, 400);

      const createHod = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          name: 'New HOD',
          email: 'newhod@campuscore.test',
          password: 'Password123',
          role: 'hod'
        })
      });
      assert.equal(createHod.status, 201);

      // Deactivating user revokes all active RefreshToken sessions immediately
      const deactivateStaff = await fetch(`${baseUrl}/api/users/${targetStaffId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ isActive: false })
      });
      assert.equal(deactivateStaff.status, 200);
      assert.equal(revokedUsers.includes(targetStaffId.toString()), true);

      // Self-service profile name edit
      const patchProfile = await fetch(`${baseUrl}/api/auth/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ name: 'Updated College Admin' })
      });
      assert.equal(patchProfile.status, 200);
      const profBody = await patchProfile.json();
      assert.equal(profBody.data.user.name, 'Updated College Admin');

      // Wrong current password fails -> 400
      const badPwd = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ currentPassword: 'WrongPassword1', newPassword: 'NewPassword123' })
      });
      assert.equal(badPwd.status, 400);

      // Valid password change revokes refresh tokens
      const okPwd = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ currentPassword: 'AdminPass123', newPassword: 'NewPassword123' })
      });
      assert.equal(okPwd.status, 200);
      assert.equal(revokedUsers.includes(adminId.toString()), true);
    });
  });

  it('enforces Audit Log RBAC, read-only immutability, and metadata secret sanitization', async () => {
    const app = createApp();
    const adminUser = { _id: new mongoose.Types.ObjectId(), name: 'Adm', email: 'adm@campuscore.test', role: 'admin', isActive: true };
    const principalUser = { _id: new mongoose.Types.ObjectId(), name: 'Prin', email: 'prin@campuscore.test', role: 'principal', isActive: true };
    const hodUser = { _id: new mongoose.Types.ObjectId(), name: 'HOD', email: 'hod@campuscore.test', role: 'hod', isActive: true };
    const stuUser = { _id: new mongoose.Types.ObjectId(), name: 'Stu', email: 'stu@campuscore.test', role: 'student', isActive: true };
    const users = new Map([adminUser, principalUser, hodUser, stuUser].map((u) => [u._id.toString(), u]));

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id?.toString()) || null }));
    stubMethod(AuditLog, 'find', () =>
      makeQueryChain([{ _id: new mongoose.Types.ObjectId(), action: 'auth.login', entityType: 'User', summary: 'Login', status: 'success', createdAt: new Date() }])
    );
    stubMethod(AuditLog, 'countDocuments', async () => 1);

    const sanitized = sanitizeAuditMetadata({
      role: 'admin',
      password: 'plain-password',
      passwordHash: '$2b$secret',
      refreshToken: 'tok',
      nested: { accessToken: 'abc', note: 'safe' }
    });
    assert.deepEqual(sanitized, { role: 'admin', nested: { note: 'safe' } });

    await withServer(app, async (baseUrl) => {
      const admRes = await fetch(`${baseUrl}/api/audit-logs`, {
        headers: { Authorization: `Bearer ${createAccessToken(adminUser)}` }
      });
      assert.equal(admRes.status, 200);

      for (const blocked of [principalUser, hodUser, stuUser]) {
        const res = await fetch(`${baseUrl}/api/audit-logs`, {
          headers: { Authorization: `Bearer ${createAccessToken(blocked)}` }
        });
        assert.equal(res.status, 403);
      }

      // Immutable: no write endpoints on /api/audit-logs
      const mutateRes = await fetch(`${baseUrl}/api/audit-logs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${createAccessToken(adminUser)}` },
        body: JSON.stringify({ action: 'tamper' })
      });
      assert.equal(mutateRes.status, 404);
    });
  });

  it('prevents Student/Parent ?department bypass on /api/fees/summary and prevents cancelFeeInvoice from triggering waiver notifications', async () => {
    const app = createApp();
    const dept1Id = new mongoose.Types.ObjectId();
    const dept2Id = new mongoose.Types.ObjectId();
    const stu1Id = new mongoose.Types.ObjectId();
    const invoiceId = new mongoose.Types.ObjectId();

    const adminUser = { _id: new mongoose.Types.ObjectId(), name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true };
    const stu1User = { _id: new mongoose.Types.ObjectId(), name: 'Stu1', email: 'stu1@campuscore.test', role: 'student', isActive: true };
    const hodUser = { _id: new mongoose.Types.ObjectId(), name: 'HOD1', email: 'hod1@campuscore.test', role: 'hod', isActive: true };
    const users = new Map([adminUser, stu1User, hodUser].map((u) => [u._id.toString(), u]));

    let capturedFindQuery = null;
    const notifCalls = [];

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id?.toString()) || null }));
    stubMethod(Student, 'findOne', ({ user }) =>
      makeQueryChain(
        user?.toString() === stu1User._id.toString()
          ? { _id: stu1Id, department: dept1Id, course: new mongoose.Types.ObjectId(), batch: new mongoose.Types.ObjectId(), section: new mongoose.Types.ObjectId() }
          : null
      )
    );
    stubMethod(Staff, 'findOne', () =>
      makeQueryChain({ _id: new mongoose.Types.ObjectId(), user: hodUser._id, department: dept1Id })
    );
    stubMethod(FeeInvoice, 'find', (q) => {
      capturedFindQuery = q;
      return makeQueryChain([]);
    });

    const invoiceDoc = {
      _id: invoiceId,
      invoiceNumber: 'INV-CANCEL-1',
      student: stu1Id,
      department: dept1Id,
      grossAmount: 2000,
      waiverAmount: 200,
      outstandingAmount: 1800,
      status: 'issued',
      waivers: [{ _id: new mongoose.Types.ObjectId(), amount: 200, reason: 'Initial grant' }],
      save: async function save() { return this; }
    };
    stubMethod(FeeInvoice, 'findById', () => makeQueryChain(invoiceDoc));
    stubMethod(Notification, 'bulkWrite', async (ops) => {
      notifCalls.push(...ops);
      return { upsertedCount: ops.length };
    });

    await withServer(app, async (baseUrl) => {
      // Student attempting ?department=<dept2Id> MUST still be locked to student IDs (never bypass!)
      const stuBypassAttempt = await fetch(`${baseUrl}/api/fees/summary?department=${dept2Id}`, {
        headers: { Authorization: `Bearer ${createAccessToken(stu1User)}` }
      });
      assert.equal(stuBypassAttempt.status, 200);
      assert.deepEqual(capturedFindQuery.student.$in, [stu1Id.toString()]);

      // Invalid department param returns 400 VALIDATION_ERROR
      const badQuery = await fetch(`${baseUrl}/api/fees/summary?department=not-an-objectid`, {
        headers: { Authorization: `Bearer ${createAccessToken(adminUser)}` }
      });
      assert.equal(badQuery.status, 400);

      // HOD is blocked from institutional fees -> 403
      capturedFindQuery = null;
      const hodFeeRes = await fetch(`${baseUrl}/api/fees/summary?department=${dept2Id}`, {
        headers: { Authorization: `Bearer ${createAccessToken(hodUser)}` }
      });
      assert.equal(hodFeeRes.status, 403);
      assert.equal(capturedFindQuery, null);

      // Cancelling an invoice with an existing waiver MUST NOT emit a waiver notification
      const cancelRes = await fetch(`${baseUrl}/api/fees/invoices/${invoiceId}/cancel`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${createAccessToken(adminUser)}` },
        body: JSON.stringify({ reason: 'Duplicate entry' })
      });
      assert.equal(cancelRes.status, 200);
      assert.equal(notifCalls.length, 0);
    });
  });
});
