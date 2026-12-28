import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import mongoose from 'mongoose';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'cc-test-access-secret-123456';

const { createApp } = await import('../src/app.js');
const { User, Notification, AuditLog } = await import('../src/models/campusCoreModels.js');
const { Conversation } = await import('../src/models/conversationModel.js');
const { ConversationMember } = await import('../src/models/conversationMemberModel.js');
const { Message } = await import('../src/models/messageModel.js');
const { CcUserPreference } = await import('../src/models/ccUserPreferenceModel.js');
const { createCampusConnectAccessToken } = await import('../src/utils/tokenUtils.js');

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
    skip: () => chain,
    limit: () => chain,
    populate: () => chain,
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject)
  };
  return chain;
}

describe('CampusConnect Stage 3-4 Messaging, Pagination, Groups & RBAC', () => {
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

  it('supports message sending, idempotency, pagination, and blocks non-member reads', async () => {
    const adminId = new mongoose.Types.ObjectId();
    const peerId = new mongoose.Types.ObjectId();
    const outsiderId = new mongoose.Types.ObjectId();
    const convId = new mongoose.Types.ObjectId();

    const users = new Map([
      [adminId.toString(), { _id: adminId, name: 'Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true }],
      [peerId.toString(), { _id: peerId, name: 'Student Peer', email: 'stu@campuscore.test', role: 'student', isActive: true }],
      [outsiderId.toString(), { _id: outsiderId, name: 'Outsider', email: 'out@campuscore.test', role: 'student', isActive: true }]
    ]);

    const memberships = [
      { _id: new mongoose.Types.ObjectId(), conversation: convId, user: adminId, role: 'member', isActive: true, unreadCount: 0, isBlocked: false },
      { _id: new mongoose.Types.ObjectId(), conversation: convId, user: peerId, role: 'member', isActive: true, unreadCount: 0, isBlocked: false }
    ];

    const messagesStore = [];

    stub(User, 'findOne', ({ _id }) => makeChain(users.get(_id?.toString()) || null));
    stub(Conversation, 'findById', () => makeChain({ _id: convId, type: 'direct', lastMessageAt: new Date() }));
    stub(Conversation, 'updateOne', async () => ({ modifiedCount: 1 }));
    stub(ConversationMember, 'findOne', ({ conversation, user }) => {
      const m = memberships.find(
        (x) => x.conversation.toString() === conversation.toString() && x.user.toString() === user.toString() && x.isActive
      );
      return makeChain(m || null);
    });
    stub(ConversationMember, 'find', ({ conversation }) =>
      makeChain(memberships.filter((x) => x.conversation.toString() === conversation.toString() && x.isActive))
    );
    stub(ConversationMember, 'updateMany', async () => ({ modifiedCount: 1 }));
    stub(ConversationMember, 'updateOne', async () => ({ modifiedCount: 1 }));
    stub(CcUserPreference, 'find', () => makeChain([]));
    stub(Notification, 'bulkWrite', async () => ({ upsertedCount: 0 }));

    stub(Message, 'findOne', (filter) => {
      if (filter.clientMessageId) {
        const hit = messagesStore.find(
          (m) => m.sender._id.toString() === filter.sender.toString() && m.clientMessageId === filter.clientMessageId
        );
        return makeChain(hit || null);
      }
      return makeChain(null);
    });

    stub(Message, 'create', async (doc) => {
      const created = {
        ...doc,
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        sender: users.get(doc.sender.toString()),
        attachments: []
      };
      messagesStore.push(created);
      return created;
    });

    stub(Message, 'findById', (id) => {
      const hit = messagesStore.find((m) => m._id.toString() === id.toString());
      return makeChain(hit || null);
    });

    stub(Message, 'countDocuments', async () => messagesStore.length);
    stub(Message, 'find', () => makeChain([...messagesStore].reverse()));
    stub(Message, 'updateMany', async () => ({ modifiedCount: messagesStore.length }));

    const adminToken = createCampusConnectAccessToken({ _id: adminId, role: 'admin' });
    const outsiderToken = createCampusConnectAccessToken({ _id: outsiderId, role: 'student' });

    await withServer(async (base) => {
      // Send message with clientMessageId
      const sendRes = await fetch(`${base}/api/conversations/${convId}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ text: 'Hello from CampusConnect', clientMessageId: 'cid-1' })
      });
      assert.equal(sendRes.status, 201);
      assert.equal(messagesStore.length, 1);

      // Idempotent duplicate submission returns 200 without duplicating message
      const dupRes = await fetch(`${base}/api/conversations/${convId}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ text: 'Hello from CampusConnect', clientMessageId: 'cid-1' })
      });
      assert.equal(dupRes.status, 200);
      assert.equal(messagesStore.length, 1);

      // Member retrieves paginated history
      const listRes = await fetch(`${base}/api/conversations/${convId}/messages?page=1&limit=10`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(listRes.status, 200);
      const listBody = await listRes.json();
      assert.equal(listBody.data.messages.length, 1);
      assert.equal(listBody.meta.total, 1);

      // Outsider is blocked
      const outRes = await fetch(`${base}/api/conversations/${convId}/messages`, {
        headers: { Authorization: `Bearer ${outsiderToken}` }
      });
      assert.equal(outRes.status, 403);
    });
  });

  it('validates group creation permissions and rejects student group creation', async () => {
    const adminId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const memberId = new mongoose.Types.ObjectId();
    let createdGroup = null;
    const savedMembers = [];

    const users = new Map([
      [adminId.toString(), { _id: adminId, name: 'College Admin', email: 'admin@campuscore.test', role: 'admin', isActive: true }],
      [studentId.toString(), { _id: studentId, name: 'Student User', email: 'student@campuscore.test', role: 'student', isActive: true }],
      [memberId.toString(), { _id: memberId, name: 'Faculty One', email: 'fac@campuscore.test', role: 'staff', isActive: true }]
    ]);

    stub(User, 'findOne', ({ _id }) => makeChain(users.get(_id?.toString()) || null));
    stub(User, 'find', ({ _id }) => {
      const ids = (_id?.$in || []).map((x) => x.toString());
      return makeChain([...users.values()].filter((u) => ids.includes(u._id.toString())));
    });
    stub(Conversation, 'create', async (doc) => {
      createdGroup = { ...doc, _id: new mongoose.Types.ObjectId(), createdAt: new Date() };
      return createdGroup;
    });
    stub(Conversation, 'findById', () => makeChain(createdGroup));
    stub(ConversationMember, 'insertMany', async (docs) => {
      docs.forEach((d) => savedMembers.push({ ...d, _id: new mongoose.Types.ObjectId() }));
      return savedMembers;
    });
    stub(ConversationMember, 'findOne', ({ user }) => {
      const hit = savedMembers.find((m) => m.user.toString() === user.toString() && m.isActive);
      return makeChain(hit || null);
    });
    stub(ConversationMember, 'find', () =>
      makeChain(savedMembers.map((m) => ({ ...m, user: users.get(m.user.toString()) })))
    );
    const { MessageAttachment } = await import('../src/models/messageAttachmentModel.js');
    stub(MessageAttachment, 'find', () => makeChain([]));
    stub(Notification, 'bulkWrite', async () => ({ upsertedCount: 1 }));
    stub(AuditLog, 'create', async (d) => d);

    const studentToken = createCampusConnectAccessToken({ _id: studentId, role: 'student' });
    const adminToken = createCampusConnectAccessToken({ _id: adminId, role: 'admin' });

    await withServer(async (base) => {
      const stuRes = await fetch(`${base}/api/conversations/groups`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentToken}`
        },
        body: JSON.stringify({
          name: 'Unauthorized Student Group',
          groupCategory: 'custom',
          memberIds: [memberId.toString()]
        })
      });
      assert.equal(stuRes.status, 403);

      const admRes = await fetch(`${base}/api/conversations/groups`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          name: 'CS Faculty Staff Room',
          groupCategory: 'staff',
          onlyAdminsCanPost: true,
          memberIds: [memberId.toString()]
        })
      });
      assert.equal(admRes.status, 201);
      const admBody = await admRes.json();
      assert.equal(admBody.data.conversation.type, 'group');
      assert.equal(admBody.data.conversation.memberCount, 2);
    });
  });
});
