import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import mongoose from 'mongoose';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-key-for-unit-tests';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key-for-unit-tests';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/userModel.js');
const { Notification } = await import('../src/models/notificationModel.js');
const { Student } = await import('../src/models/studentModel.js');
const { Parent } = await import('../src/models/parentModel.js');
const { Attendance } = await import('../src/models/attendanceModel.js');
const { FeeStructure } = await import('../src/models/feeStructureModel.js');
const { FeeInvoice } = await import('../src/models/feeInvoiceModel.js');
const { verifyParentMapping } = await import('../src/services/parentService.js');
const { createSingleInvoice, applyFeeWaiver } = await import('../src/services/feeService.js');
const {
  notifyAttendanceShortageForSession,
  notifyResultPublished
} = await import('../src/services/notificationService.js');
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

describe('Stage 2 Notification Center APIs & Triggers', () => {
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

  it('enforces notification ownership, unread count, mark-read, read-all, and validation', async () => {
    const app = createApp();
    const stuUserId = new mongoose.Types.ObjectId();
    const otherUserId = new mongoose.Types.ObjectId();
    const adminUserId = new mongoose.Types.ObjectId();

    const users = new Map([
      [stuUserId.toString(), { _id: stuUserId, name: 'Stu', email: 'stu@campuscore.test', role: 'student', isActive: true }],
      [otherUserId.toString(), { _id: otherUserId, name: 'Other', email: 'other@campuscore.test', role: 'student', isActive: true }],
      [adminUserId.toString(), { _id: adminUserId, name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true }]
    ]);

    const notif1Id = new mongoose.Types.ObjectId();
    const notif2Id = new mongoose.Types.ObjectId();
    const otherNotifId = new mongoose.Types.ObjectId();

    const notifications = [
      {
        _id: notif1Id,
        recipient: stuUserId,
        type: 'result_published',
        title: 'Results published',
        message: 'Sem 1 published',
        isRead: false,
        readAt: null,
        createdAt: new Date('2026-12-26T10:00:00Z'),
        save: async function save() { return this; }
      },
      {
        _id: notif2Id,
        recipient: stuUserId,
        type: 'fee_invoice_created',
        title: 'Invoice issued',
        message: 'INV-1 due',
        isRead: false,
        readAt: null,
        createdAt: new Date('2026-12-26T11:00:00Z'),
        save: async function save() { return this; }
      },
      {
        _id: otherNotifId,
        recipient: otherUserId,
        type: 'attendance_shortage',
        title: 'Private shortage',
        message: 'Other student private data',
        isRead: false,
        readAt: null,
        createdAt: new Date('2026-12-26T12:00:00Z'),
        save: async function save() { return this; }
      }
    ];

    stubMethod(User, 'findOne', ({ _id }) => ({
      select: async () => users.get(_id?.toString()) || null
    }));

    stubMethod(Notification, 'find', (filter) => {
      const items = notifications.filter((n) => {
        if (filter.recipient && n.recipient.toString() !== filter.recipient.toString()) return false;
        if (filter.isRead !== undefined && n.isRead !== filter.isRead) return false;
        return true;
      });
      return makeQueryChain(items);
    });
    stubMethod(Notification, 'countDocuments', async (filter) =>
      notifications.filter((n) => {
        if (filter.recipient && n.recipient.toString() !== filter.recipient.toString()) return false;
        if (filter.isRead !== undefined && n.isRead !== filter.isRead) return false;
        return true;
      }).length
    );
    stubMethod(Notification, 'findById', async (id) =>
      notifications.find((n) => n._id.toString() === id.toString()) || null
    );
    stubMethod(Notification, 'updateMany', async (filter, update) => {
      let modifiedCount = 0;
      for (const n of notifications) {
        if (n.recipient.toString() === filter.recipient.toString() && n.isRead === false) {
          n.isRead = update.$set.isRead;
          n.readAt = update.$set.readAt;
          modifiedCount += 1;
        }
      }
      return { modifiedCount };
    });

    const stuToken = createAccessToken(users.get(stuUserId.toString()));
    const adminToken = createAccessToken(users.get(adminUserId.toString()));

    await withServer(app, async (baseUrl) => {
      const unauthRes = await fetch(`${baseUrl}/api/notifications`);
      assert.equal(unauthRes.status, 401);

      const badLimitRes = await fetch(`${baseUrl}/api/notifications?limit=200`, {
        headers: { Authorization: `Bearer ${stuToken}` }
      });
      assert.equal(badLimitRes.status, 400);

      const listRes = await fetch(`${baseUrl}/api/notifications`, {
        headers: { Authorization: `Bearer ${stuToken}` }
      });
      assert.equal(listRes.status, 200);
      const listBody = await listRes.json();
      assert.equal(listBody.data.notifications.length, 2);
      assert.equal(listBody.data.unreadCount, 2);

      const countRes = await fetch(`${baseUrl}/api/notifications/unread-count`, {
        headers: { Authorization: `Bearer ${stuToken}` }
      });
      const countBody = await countRes.json();
      assert.equal(countBody.data.unreadCount, 2);

      // Other user or Admin cannot mark Student's private notification
      const forbiddenRes = await fetch(`${baseUrl}/api/notifications/${notif1Id}/read`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(forbiddenRes.status, 403);

      const stealOtherRes = await fetch(`${baseUrl}/api/notifications/${otherNotifId}/read`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${stuToken}` }
      });
      assert.equal(stealOtherRes.status, 403);

      // Mark one read
      const markRes = await fetch(`${baseUrl}/api/notifications/${notif1Id}/read`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${stuToken}` }
      });
      assert.equal(markRes.status, 200);
      const markBody = await markRes.json();
      assert.equal(markBody.data.notification.isRead, true);
      assert.equal(markBody.data.unreadCount, 1);

      // Mark all remaining read
      const allRes = await fetch(`${baseUrl}/api/notifications/read-all`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${stuToken}` }
      });
      assert.equal(allRes.status, 200);
      const allBody = await allRes.json();
      assert.equal(allBody.data.modifiedCount, 1);
      assert.equal(allBody.data.unreadCount, 0);
    });
  });

  it('triggers deduplicated notifications only for students & verified parents and never fails core ops on trigger errors', async () => {
    const stuId = new mongoose.Types.ObjectId();
    const stuUserId = new mongoose.Types.ObjectId();
    const verifiedParentUserId = new mongoose.Types.ObjectId();
    const pendingParentUserId = new mongoose.Types.ObjectId();
    const verifierId = new mongoose.Types.ObjectId();
    const mappingId = new mongoose.Types.ObjectId();
    const parentId = new mongoose.Types.ObjectId();
    const examId = new mongoose.Types.ObjectId();
    const attId = new mongoose.Types.ObjectId();

    const stored = new Map();
    stubMethod(Notification, 'bulkWrite', async (ops) => {
      let upsertedCount = 0;
      for (const op of ops) {
        const key = `${op.updateOne.filter.recipient}::${op.updateOne.filter.eventKey}`;
        if (!stored.has(key)) {
          stored.set(key, op.updateOne.update.$setOnInsert);
          upsertedCount += 1;
        }
      }
      return { upsertedCount };
    });

    stubMethod(Student, 'find', () =>
      makeQueryChain([{ _id: stuId, user: stuUserId, rollNumber: 'CS2501' }])
    );
    stubMethod(Student, 'findById', () =>
      makeQueryChain({
        _id: stuId,
        user: stuUserId,
        rollNumber: 'CS2501',
        department: new mongoose.Types.ObjectId(),
        course: new mongoose.Types.ObjectId(),
        batch: new mongoose.Types.ObjectId(),
        currentSemester: 1
      })
    );
    stubMethod(Parent, 'find', () =>
      makeQueryChain([
        {
          _id: parentId,
          user: verifiedParentUserId,
          linkedStudents: [{ student: stuId, verificationStatus: 'verified' }]
        },
        {
          _id: new mongoose.Types.ObjectId(),
          user: pendingParentUserId,
          linkedStudents: [{ student: stuId, verificationStatus: 'pending' }]
        }
      ])
    );

    // 1. Result publication trigger + retry idempotency
    const exam = { _id: examId, code: 'EX-DEC', name: 'End Sem Dec' };
    await notifyResultPublished({ exam, studentIds: [stuId] });
    await notifyResultPublished({ exam, studentIds: [stuId] });
    assert.equal(stored.size, 2); // stuUser + verifiedParent ONLY (not pendingParent)
    assert.equal([...stored.values()].some((n) => n.recipient.toString() === pendingParentUserId.toString()), false);

    // 2. Attendance shortage trigger (< 75%)
    stubMethod(Attendance, 'find', () =>
      makeQueryChain([
        { records: [{ student: stuId, status: 'present' }] },
        { records: [{ student: stuId, status: 'absent' }] },
        { records: [{ student: stuId, status: 'absent' }] }
      ])
    );
    await notifyAttendanceShortageForSession({
      attendanceDoc: { _id: attId, subject: { code: 'CS101' } },
      records: [{ student: stuId, status: 'absent' }]
    });
    assert.equal(stored.size, 4); // + stu + verifiedParent

    // 3. Parent verification trigger
    const parentDoc = {
      _id: parentId,
      user: verifiedParentUserId,
      linkedStudents: [{ _id: mappingId, student: stuId, verificationStatus: 'pending' }],
      save: async function save() { return this; }
    };
    parentDoc.linkedStudents.id = (id) =>
      parentDoc.linkedStudents.find((m) => m._id.toString() === id.toString()) || null;
    stubMethod(Parent, 'findById', () => makeQueryChain(parentDoc));

    await verifyParentMapping(
      parentId.toString(),
      mappingId.toString(),
      { verificationStatus: 'verified', remarks: 'Checked' },
      { _id: verifierId, role: 'admin', email: 'admin@campuscore.test' }
    );
    assert.equal(stored.size, 5);

    // 4 & 5. Fee invoice + fee waiver triggers (and resilience when bulkWrite fails)
    const courseId = new mongoose.Types.ObjectId();
    const structId = new mongoose.Types.ObjectId();
    const invoiceId = new mongoose.Types.ObjectId();
    stubMethod(Student, 'findById', () =>
      makeQueryChain({
        _id: stuId,
        user: stuUserId,
        rollNumber: 'CS2501',
        department: new mongoose.Types.ObjectId(),
        course: courseId,
        batch: new mongoose.Types.ObjectId(),
        currentSemester: 1
      })
    );
    stubMethod(FeeStructure, 'findById', async () => ({
      _id: structId,
      code: 'FS-1',
      course: courseId,
      academicYear: '2026-2027',
      semester: 1,
      items: [{ category: new mongoose.Types.ObjectId(), categoryName: 'Tuition', amount: 1000 }]
    }));
    stubMethod(FeeInvoice, 'exists', async () => null);
    const createdInvoice = {
      _id: invoiceId,
      invoiceNumber: 'INV-2026-001',
      student: stuId,
      grossAmount: 1000,
      waiverAmount: 0,
      outstandingAmount: 1000,
      dueDate: new Date('2027-01-15T00:00:00Z'),
      status: 'issued',
      waivers: [],
      save: async function save() { return this; }
    };
    stubMethod(FeeInvoice, 'create', async () => createdInvoice);
    stubMethod(FeeInvoice, 'findById', (id) =>
      makeQueryChain(id.toString() === invoiceId.toString() ? createdInvoice : null)
    );

    await createSingleInvoice(
      { student: stuId.toString(), feeStructure: structId.toString(), dueDate: '2027-01-15' },
      { _id: verifierId, role: 'admin', email: 'admin@campuscore.test' }
    );
    assert.equal(stored.size, 7);

    await applyFeeWaiver(
      invoiceId.toString(),
      { amount: 250, reason: 'Merit grant' },
      { _id: verifierId, role: 'principal', email: 'principal@campuscore.test' }
    );
    assert.equal(stored.size, 9);

    // Trigger failure must NOT break core fee waiver operation
    stubMethod(Notification, 'bulkWrite', async () => {
      throw new Error('Simulated notification failure');
    });
    const resilient = await applyFeeWaiver(
      invoiceId.toString(),
      { amount: 100, reason: 'Additional support' },
      { _id: verifierId, role: 'admin', email: 'admin@campuscore.test' }
    );
    assert.equal(resilient.outstandingAmount, 650);
  });
});
