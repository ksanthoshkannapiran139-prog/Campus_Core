import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import mongoose from 'mongoose';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-key-for-unit-tests';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key-for-unit-tests';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';

const { createApp } = await import('../src/app.js');
const { AuditLog } = await import('../src/models/auditLogModel.js');
const { Department } = await import('../src/models/departmentModel.js');
const { FeeInvoice } = await import('../src/models/feeInvoiceModel.js');
const { FileRecord } = await import('../src/models/fileModel.js');
const { RefreshToken } = await import('../src/models/refreshTokenModel.js');
const { Staff } = await import('../src/models/staffModel.js');
const { Student } = await import('../src/models/studentModel.js');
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

describe('Stage 6: Super Admin Analytics & Safe User Deletion', () => {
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

  it('restricts Super Admin analytics to super_admin, supports date filters, empty states, and strips sensitive info', async () => {
    const app = createApp();
    const superUser = { _id: new mongoose.Types.ObjectId(), name: 'Super', email: 'super@campuscore.test', role: 'super_admin', isActive: true };
    const otherUsers = ['admin', 'principal', 'hod', 'staff', 'student', 'parent'].map((r) => ({
      _id: new mongoose.Types.ObjectId(),
      name: `User ${r}`,
      email: `${r}@campuscore.test`,
      role: r,
      isActive: true
    }));

    const usersMap = new Map([superUser, ...otherUsers].map((u) => [u._id.toString(), u]));
    const capturedUserAggPipelines = [];

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => usersMap.get(_id?.toString()) || null }));
    stubMethod(User, 'countDocuments', async () => 5);
    stubMethod(User, 'aggregate', async (pipeline) => {
      capturedUserAggPipelines.push(pipeline);
      const groupStr = JSON.stringify(pipeline);
      if (groupStr.includes('$dateToString')) {
        return [{ _id: '2026-12-20', count: 3 }, { _id: '2026-12-25', count: 2 }];
      }
      if (groupStr.includes('"$role"')) {
        return [{ _id: 'student', total: 8, active: 7 }, { _id: 'admin', total: 2, active: 2 }];
      }
      return [{ _id: true, count: 9 }, { _id: false, count: 1 }];
    });
    stubMethod(User, 'find', () =>
      makeQueryChain([
        { _id: new mongoose.Types.ObjectId(), name: 'New Student', email: 'secret@campuscore.test', role: 'student', isActive: true, createdAt: new Date() }
      ])
    );

    const dept1Id = new mongoose.Types.ObjectId();
    stubMethod(Department, 'find', () =>
      makeQueryChain([
        { _id: dept1Id, name: 'Computer Science', code: 'CSE' },
        { _id: new mongoose.Types.ObjectId(), name: 'Empty Dept', code: 'CIV' }
      ])
    );
    stubMethod(Student, 'aggregate', async () => [
      { _id: dept1Id, count: 42 },
      { _id: null, count: 3 }
    ]);
    stubMethod(AuditLog, 'aggregate', async () => [
      { _id: '2026-12-25', total: 10, success: 9, failure: 1 }
    ]);

    await withServer(app, async (baseUrl) => {
      // Other 6 roles blocked -> 403
      for (const u of otherUsers) {
        const res = await fetch(`${baseUrl}/api/dashboard/super-admin/analytics?range=30d`, {
          headers: { Authorization: `Bearer ${createAccessToken(u)}` }
        });
        assert.equal(res.status, 403);
      }

      // Invalid range rejected -> 400
      const badRange = await fetch(`${baseUrl}/api/dashboard/super-admin/analytics?range=1y`, {
        headers: { Authorization: `Bearer ${createAccessToken(superUser)}` }
      });
      assert.equal(badRange.status, 400);

      // 7d filter applies $match.createdAt
      const res7d = await fetch(`${baseUrl}/api/dashboard/super-admin/analytics?range=7d`, {
        headers: { Authorization: `Bearer ${createAccessToken(superUser)}` }
      });
      assert.equal(res7d.status, 200);
      const body7d = await res7d.json();
      assert.equal(body7d.data.range, '7d');
      assert.ok(body7d.data.startDate);
      assert.equal(body7d.data.userGrowth[0].cumulativeTotal, 8); // 5 baseline + 3
      assert.equal(body7d.data.userGrowth[1].cumulativeTotal, 10);
      assert.equal(body7d.data.activeVsInactive.active, 9);
      assert.equal(body7d.data.activeVsInactive.inactive, 1);
      assert.equal(body7d.data.departmentStudents.length, 3); // CSE(42), UNASSIGNED(3), CIV(0)
      assert.equal(body7d.data.auditTrends[0].failure, 1);
      assert.equal(JSON.stringify(body7d).includes('secret@campuscore.test'), false);
      assert.equal(JSON.stringify(body7d).includes('passwordHash'), false);

      // 'all' range omits $match.createdAt on User growth
      capturedUserAggPipelines.length = 0;
      const resAll = await fetch(`${baseUrl}/api/dashboard/super-admin/analytics?range=all`, {
        headers: { Authorization: `Bearer ${createAccessToken(superUser)}` }
      });
      assert.equal(resAll.status, 200);
      const bodyAll = await resAll.json();
      assert.equal(bodyAll.data.startDate, null);
      assert.equal(capturedUserAggPipelines[0][0].$match, undefined);

      // Empty dataset returns safe empty structures
      stubMethod(User, 'aggregate', async () => []);
      stubMethod(User, 'find', () => makeQueryChain([]));
      stubMethod(Department, 'find', () => makeQueryChain([]));
      stubMethod(Student, 'aggregate', async () => []);
      stubMethod(AuditLog, 'aggregate', async () => []);

      const emptyRes = await fetch(`${baseUrl}/api/dashboard/super-admin/analytics?range=90d`, {
        headers: { Authorization: `Bearer ${createAccessToken(superUser)}` }
      });
      assert.equal(emptyRes.status, 200);
      const emptyBody = await emptyRes.json();
      assert.deepEqual(emptyBody.data.userGrowth, []);
      assert.deepEqual(emptyBody.data.roleDistribution, []);
      assert.deepEqual(emptyBody.data.departmentStudents, []);
      assert.deepEqual(emptyBody.data.recentRegistrations, []);
      assert.deepEqual(emptyBody.data.auditTrends, []);
    });
  });

  it('enforces safe user delete protections across hierarchy, last super_admin, academic/fee/document/audit links, and unreferenced delete', async () => {
    const app = createApp();
    const superId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();
    const principalId = new mongoose.Types.ObjectId();
    const linkedStuUserId = new mongoose.Types.ObjectId();
    const linkedFeeUserId = new mongoose.Types.ObjectId();
    const cleanUserId = new mongoose.Types.ObjectId();

    const users = new Map([
      [superId.toString(), { _id: superId, name: 'Super', email: 'super@campuscore.test', role: 'super_admin', isActive: true }],
      [adminId.toString(), { _id: adminId, name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true }],
      [principalId.toString(), { _id: principalId, name: 'Principal', email: 'prin@campuscore.test', role: 'principal', isActive: true }],
      [linkedStuUserId.toString(), { _id: linkedStuUserId, name: 'Linked Student', email: 'stu@campuscore.test', role: 'student', isActive: true }],
      [linkedFeeUserId.toString(), { _id: linkedFeeUserId, name: 'Fee Clerk', email: 'fee@campuscore.test', role: 'staff', isActive: true }],
      [cleanUserId.toString(), { _id: cleanUserId, name: 'Unused Principal', email: 'unused@campuscore.test', role: 'principal', isActive: true }]
    ]);

    const auditEntries = [];
    let revokedTokensFor = null;
    let deletedTokensFor = null;

    stubMethod(User, 'findOne', ({ _id }) => ({ select: async () => users.get(_id?.toString()) || null }));
    stubMethod(User, 'findById', async (id) => users.get(id?.toString()) || null);
    stubMethod(User, 'countDocuments', async () => 0); // simulates only 1 active super_admin
    stubMethod(User, 'deleteOne', async ({ _id }) => {
      users.delete(_id?.toString());
      return { deletedCount: 1 };
    });

    stubMethod(RefreshToken, 'updateMany', async ({ user }) => {
      revokedTokensFor = user?.toString();
      return { modifiedCount: 1 };
    });
    stubMethod(RefreshToken, 'deleteMany', async ({ user }) => {
      deletedTokensFor = user?.toString();
      return { deletedCount: 1 };
    });

    stubMethod(Student, 'exists', async ({ user }) => (user?.toString() === linkedStuUserId.toString() ? { _id: 's1' } : null));
    stubMethod(Staff, 'exists', async () => null);
    stubMethod(FeeInvoice, 'exists', async ({ $or }) =>
      JSON.stringify($or).includes(linkedFeeUserId.toString()) ? { _id: 'inv1' } : null
    );
    stubMethod(FileRecord, 'exists', async ({ uploadedBy }) =>
      uploadedBy?.toString() === linkedFeeUserId.toString() ? { _id: 'f1' } : null
    );
    stubMethod(AuditLog, 'exists', async ({ actor }) =>
      actor?.toString() === linkedFeeUserId.toString() ? { _id: 'a1' } : null
    );
    stubMethod(AuditLog, 'create', async (entry) => {
      auditEntries.push(entry);
      return entry;
    });

    const superToken = createAccessToken(users.get(superId.toString()));
    const adminToken = createAccessToken(users.get(adminId.toString()));
    const principalToken = createAccessToken(users.get(principalId.toString()));

    await withServer(app, async (baseUrl) => {
      // Principal cannot delete users -> 403
      const prinDel = await fetch(`${baseUrl}/api/users/${cleanUserId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${principalToken}` }
      });
      assert.equal(prinDel.status, 403);

      // Admin cannot delete Super Admin -> 403
      const adminDelSuper = await fetch(`${baseUrl}/api/users/${superId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(adminDelSuper.status, 403);

      // Self deletion blocked -> 400
      const selfDel = await fetch(`${baseUrl}/api/users/${superId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.equal(selfDel.status, 400);

      // Last active super_admin deletion blocked -> 409
      const secondSuperId = new mongoose.Types.ObjectId();
      const secondSuperToken = createAccessToken({ _id: secondSuperId, role: 'super_admin', isActive: true });
      users.set(secondSuperId.toString(), { _id: secondSuperId, role: 'super_admin', isActive: true });
      const lastSuperDel = await fetch(`${baseUrl}/api/users/${superId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${secondSuperToken}` }
      });
      assert.equal(lastSuperDel.status, 409);

      // Linked Student profile blocks permanent deletion -> 409 + audit logged + User preserved
      const stuDel = await fetch(`${baseUrl}/api/users/${linkedStuUserId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.equal(stuDel.status, 409);
      const stuBody = await stuDel.json();
      assert.equal(stuBody.code, 'USER_HAS_PROTECTED_REFERENCES');
      assert.match(stuBody.message, /Student profile/);
      assert.ok(users.has(linkedStuUserId.toString()));

      // Linked Fee/File/Audit references block permanent deletion -> 409 + User preserved
      const feeDel = await fetch(`${baseUrl}/api/users/${linkedFeeUserId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.equal(feeDel.status, 409);
      const feeBody = await feeDel.json();
      assert.match(feeBody.message, /Fee invoices/);
      assert.match(feeBody.message, /Uploaded documents/);
      assert.match(feeBody.message, /Audit log history/);
      assert.ok(users.has(linkedFeeUserId.toString()));

      // Unreferenced eligible user succeeds -> 200, tokens cleaned, user removed, audit recorded
      const cleanDel = await fetch(`${baseUrl}/api/users/${cleanUserId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(cleanDel.status, 200);
      assert.equal(users.has(cleanUserId.toString()), false);
      assert.equal(revokedTokensFor, cleanUserId.toString());
      assert.equal(deletedTokensFor, cleanUserId.toString());
      assert.ok(
        auditEntries.some(
          (e) => e.action === 'user.delete' && e.status === 'success' && e.metadata.deletedUserId === cleanUserId.toString()
        )
      );
    });
  });
});
