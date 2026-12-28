import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import mongoose from 'mongoose';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'cc-test-access-secret-123456';

const { createApp } = await import('../src/app.js');
const { User, Notification } = await import('../src/models/campusCoreModels.js');
const { Conversation } = await import('../src/models/conversationModel.js');
const { ConversationMember } = await import('../src/models/conversationMemberModel.js');
const { MessageAttachment } = await import('../src/models/messageAttachmentModel.js');
const { CallSession } = await import('../src/models/callSessionModel.js');
const { Message } = await import('../src/models/messageModel.js');
const { createCampusConnectAccessToken } = await import('../src/utils/tokenUtils.js');
const { resolveSafeStoragePath } = await import('../src/storage/localStorageProvider.js');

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

describe('CampusConnect Stage 6-7 Private File Sharing & WebRTC Call REST APIs', () => {
  const stubs = [];
  let tempDir = null;

  const stub = (obj, method, impl) => {
    const orig = obj[method];
    obj[method] = impl;
    stubs.push(() => {
      obj[method] = orig;
    });
  };

  afterEach(async () => {
    while (stubs.length) stubs.pop()();
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      tempDir = null;
    }
    delete process.env.LOCAL_STORAGE_DIR;
    delete process.env.CC_MAX_ATTACHMENT_BYTES;
  });

  it('rejects path traversal, invalid MIME/magic bytes, oversized files, and unauthorized downloads', async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-storage-'));
    process.env.LOCAL_STORAGE_DIR = tempDir;
    process.env.CC_MAX_ATTACHMENT_BYTES = '1024'; // 1 KB limit for test

    assert.throws(
      () => resolveSafeStoragePath('../escape.pdf', tempDir),
      (err) => err.code === 'INVALID_STORAGE_KEY'
    );

    const memberId = new mongoose.Types.ObjectId();
    const outsiderId = new mongoose.Types.ObjectId();
    const convId = new mongoose.Types.ObjectId();

    const users = new Map([
      [memberId.toString(), { _id: memberId, name: 'Member', email: 'm@campuscore.test', role: 'staff', isActive: true }],
      [outsiderId.toString(), { _id: outsiderId, name: 'Outsider', email: 'o@campuscore.test', role: 'student', isActive: true }]
    ]);

    const storedAttachments = [];

    stub(User, 'findOne', ({ _id }) => makeChain(users.get(_id?.toString()) || null));
    stub(Conversation, 'findById', () => makeChain({ _id: convId, type: 'direct' }));
    stub(ConversationMember, 'findOne', ({ conversation, user }) => {
      if (conversation.toString() === convId.toString() && user.toString() === memberId.toString()) {
        return makeChain({ _id: new mongoose.Types.ObjectId(), conversation: convId, user: memberId, isActive: true });
      }
      return makeChain(null);
    });
    stub(MessageAttachment, 'create', async (doc) => {
      const saved = { ...doc, _id: new mongoose.Types.ObjectId(), createdAt: new Date() };
      storedAttachments.push(saved);
      return saved;
    });
    stub(MessageAttachment, 'findById', (id) =>
      makeChain(storedAttachments.find((a) => a._id.toString() === id.toString()) || null)
    );

    const memberToken = createCampusConnectAccessToken({ _id: memberId, role: 'staff' });
    const outsiderToken = createCampusConnectAccessToken({ _id: outsiderId, role: 'student' });

    await withServer(async (base) => {
      // 1. Valid PDF upload
      const validForm = new FormData();
      validForm.append('file', new Blob(['%PDF-1.4\nValid syllabus PDF'], { type: 'application/pdf' }), 'syllabus.pdf');
      const okUp = await fetch(`${base}/api/conversations/${convId}/attachments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${memberToken}` },
        body: validForm
      });
      assert.equal(okUp.status, 201);
      const okBody = await okUp.json();
      assert.equal(okBody.data.attachment.kind, 'pdf');
      assert.equal(okBody.data.attachment.storageKey, undefined);
      const attId = okBody.data.attachment._id;

      // 2. Spoofed PDF magic bytes
      const badSigForm = new FormData();
      badSigForm.append('file', new Blob(['NOT_A_PDF_HEADER'], { type: 'application/pdf' }), 'fake.pdf');
      const badSig = await fetch(`${base}/api/conversations/${convId}/attachments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${memberToken}` },
        body: badSigForm
      });
      assert.equal(badSig.status, 400);

      // 3. Invalid MIME/extension
      const badMimeForm = new FormData();
      badMimeForm.append('file', new Blob(['alert(1)'], { type: 'application/javascript' }), 'script.js');
      const badMime = await fetch(`${base}/api/conversations/${convId}/attachments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${memberToken}` },
        body: badMimeForm
      });
      assert.equal(badMime.status, 400);

      // 4. Oversized file (> 1024 bytes)
      const bigForm = new FormData();
      bigForm.append('file', new Blob([`%PDF-1.4\n${'A'.repeat(2048)}`], { type: 'application/pdf' }), 'huge.pdf');
      const bigRes = await fetch(`${base}/api/conversations/${convId}/attachments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${memberToken}` },
        body: bigForm
      });
      assert.equal(bigRes.status, 400);

      // 5. Unauthorized download blocked (403)
      const unauthDl = await fetch(`${base}/api/files/${attId}/download`, {
        headers: { Authorization: `Bearer ${outsiderToken}` }
      });
      assert.equal(unauthDl.status, 403);

      // 6. Authorized member download succeeds with nosniff header
      const authDl = await fetch(`${base}/api/files/${attId}/download`, {
        headers: { Authorization: `Bearer ${memberToken}` }
      });
      assert.equal(authDl.status, 200);
      assert.equal(authDl.headers.get('x-content-type-options'), 'nosniff');
      assert.match(await authDl.text(), /%PDF-1\.4/);
    });
  });

  it('returns ICE config warning without TURN and enforces CallSession accept/end state transitions', async () => {
    const callerId = new mongoose.Types.ObjectId();
    const calleeId = new mongoose.Types.ObjectId();
    const convId = new mongoose.Types.ObjectId();
    let activeSession = null;

    const users = new Map([
      [callerId.toString(), { _id: callerId, name: 'Caller', email: 'c@campuscore.test', role: 'staff', isActive: true }],
      [calleeId.toString(), { _id: calleeId, name: 'Callee', email: 'd@campuscore.test', role: 'student', isActive: true }]
    ]);

    stub(User, 'findOne', ({ _id }) => makeChain(users.get(_id?.toString()) || null));
    stub(Conversation, 'findById', () => makeChain({ _id: convId, type: 'direct' }));
    stub(ConversationMember, 'findOne', ({ user }) =>
      makeChain(users.has(user.toString()) ? { _id: new mongoose.Types.ObjectId(), conversation: convId, user, isActive: true } : null)
    );
    stub(ConversationMember, 'find', () =>
      makeChain([
        { user: users.get(callerId.toString()), isActive: true, isBlocked: false },
        { user: users.get(calleeId.toString()), isActive: true, isBlocked: false }
      ])
    );
    stub(CallSession, 'findOne', () => makeChain(null));
    stub(CallSession, 'create', async (doc) => {
      activeSession = {
        ...doc,
        _id: new mongoose.Types.ObjectId(),
        save: async function save() {
          return this;
        }
      };
      return activeSession;
    });
    stub(CallSession, 'findById', () => {
      if (!activeSession) return makeChain(null);
      let isPopulated = false;
      const getVal = () =>
        isPopulated
          ? {
              ...activeSession,
              caller: users.get(activeSession.caller.toString()),
              callee: users.get(activeSession.callee.toString())
            }
          : activeSession;
      const chain = {
        select: () => chain,
        populate: () => {
          isPopulated = true;
          return chain;
        },
        lean: async () => getVal(),
        then: (resolve, reject) => Promise.resolve(getVal()).then(resolve, reject)
      };
      return chain;
    });
    stub(Notification, 'bulkWrite', async () => ({ upsertedCount: 1 }));
    stub(Message, 'create', async (d) => d);

    const callerToken = createCampusConnectAccessToken({ _id: callerId, role: 'staff' });
    const calleeToken = createCampusConnectAccessToken({ _id: calleeId, role: 'student' });

    await withServer(async (base) => {
      const iceRes = await fetch(`${base}/api/calls/ice-servers`, {
        headers: { Authorization: `Bearer ${callerToken}` }
      });
      assert.equal(iceRes.status, 200);
      const iceBody = await iceRes.json();
      assert.equal(iceBody.data.turnConfigured, false);
      assert.match(iceBody.data.warning, /TURN relay server is not configured/);

      const createRes = await fetch(`${base}/api/calls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${callerToken}` },
        body: JSON.stringify({ conversationId: convId.toString(), callType: 'video' })
      });
      assert.equal(createRes.status, 201);
      const callId = (await createRes.json()).data.callSession._id;

      // Caller cannot accept own call
      const selfAccept = await fetch(`${base}/api/calls/${callId}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${callerToken}` }
      });
      assert.equal(selfAccept.status, 403);

      // Callee accepts call
      const acceptRes = await fetch(`${base}/api/calls/${callId}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${calleeToken}` }
      });
      assert.equal(acceptRes.status, 200);

      // End call
      const endRes = await fetch(`${base}/api/calls/${callId}/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${callerToken}` },
        body: JSON.stringify({ reason: 'completed' })
      });
      assert.equal(endRes.status, 200);
      const endBody = await endRes.json();
      assert.equal(endBody.data.callSession.status, 'ended');

      // Busy recipient rejection when active call exists
      activeSession.status = 'ringing';
      stub(CallSession, 'findOne', () => makeChain(activeSession));
      const busyRes = await fetch(`${base}/api/calls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${callerToken}` },
        body: JSON.stringify({ conversationId: convId.toString(), callType: 'audio' })
      });
      assert.equal(busyRes.status, 409);
    });
  });
});
