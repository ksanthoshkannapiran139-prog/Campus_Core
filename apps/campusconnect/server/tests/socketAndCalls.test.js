import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import { io as createClientSocket } from 'socket.io-client';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'cc-test-access-secret-123456';

const { createApp } = await import('../src/app.js');
const { attachSocketServer } = await import('../src/socket/socketServer.js');
const { User, Notification } = await import('../src/models/campusCoreModels.js');
const { CcUserPreference } = await import('../src/models/ccUserPreferenceModel.js');
const { Conversation } = await import('../src/models/conversationModel.js');
const { ConversationMember } = await import('../src/models/conversationMemberModel.js');
const { Message } = await import('../src/models/messageModel.js');
const { CallSession } = await import('../src/models/callSessionModel.js');
const { createCampusConnectAccessToken } = await import('../src/utils/tokenUtils.js');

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

describe('CampusConnect Stage 5 & 7 Socket.IO Real-Time Messaging & WebRTC Signalling', () => {
  const stubs = [];
  const openSockets = [];

  const stub = (obj, method, impl) => {
    const orig = obj[method];
    obj[method] = impl;
    stubs.push(() => {
      obj[method] = orig;
    });
  };

  afterEach(async () => {
    while (openSockets.length) {
      const sock = openSockets.pop();
      try {
        sock.disconnect();
      } catch {
        // ignore
      }
    }
    while (stubs.length) stubs.pop()();
  });

  it('rejects unauthenticated sockets, blocks unauthorized rooms, delivers real-time messages, and relays WebRTC signalling strictly to participants', async () => {
    const userA = { _id: new mongoose.Types.ObjectId(), name: 'Staff A', email: 'a@campuscore.test', role: 'staff', isActive: true };
    const userB = { _id: new mongoose.Types.ObjectId(), name: 'Student B', email: 'b@campuscore.test', role: 'student', isActive: true };
    const outsider = { _id: new mongoose.Types.ObjectId(), name: 'Outsider C', email: 'c@campuscore.test', role: 'student', isActive: true };
    const convId = new mongoose.Types.ObjectId();

    const users = new Map([
      [userA._id.toString(), userA],
      [userB._id.toString(), userB],
      [outsider._id.toString(), outsider]
    ]);

    const memberships = [
      { conversation: convId, user: userA._id, role: 'member', isActive: true, isBlocked: false },
      { conversation: convId, user: userB._id, role: 'member', isActive: true, isBlocked: false }
    ];

    const messages = [];
    let callSession = null;

    stub(User, 'findOne', ({ _id }) => makeChain(users.get(_id?.toString()) || null));
    stub(CcUserPreference, 'findOne', () => makeChain({ showOnlineStatus: true }));
    stub(CcUserPreference, 'find', () => makeChain([]));
    stub(Conversation, 'findById', () => makeChain({ _id: convId, type: 'direct' }));
    stub(Conversation, 'updateOne', async () => ({ modifiedCount: 1 }));
    stub(ConversationMember, 'findOne', ({ conversation, user }) => {
      const hit = memberships.find(
        (m) => m.conversation.toString() === conversation.toString() && m.user.toString() === user.toString() && m.isActive
      );
      return makeChain(hit || null);
    });
    stub(ConversationMember, 'find', ({ user, conversation }) => {
      if (user) {
        return makeChain(memberships.filter((m) => m.user.toString() === user.toString() && m.isActive));
      }
      if (conversation) {
        return makeChain(
          memberships
            .filter((m) => m.conversation.toString() === conversation.toString() && m.isActive)
            .map((m) => ({ ...m, user: users.get(m.user.toString()) }))
        );
      }
      return makeChain([]);
    });
    stub(ConversationMember, 'updateMany', async () => ({ modifiedCount: 1 }));
    stub(Notification, 'bulkWrite', async () => ({ upsertedCount: 0 }));

    stub(Message, 'findOne', () => makeChain(null));
    stub(Message, 'create', async (doc) => {
      const created = {
        ...doc,
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        sender: users.get(doc.sender.toString()),
        attachments: []
      };
      messages.push(created);
      return created;
    });
    stub(Message, 'findById', (id) => makeChain(messages.find((m) => m._id.toString() === id.toString()) || null));

    stub(CallSession, 'findOne', () => makeChain(null));
    stub(CallSession, 'find', () => makeChain(callSession && ['ringing', 'accepted'].includes(callSession.status) ? [callSession] : []));
    stub(CallSession, 'create', async (doc) => {
      callSession = {
        ...doc,
        _id: new mongoose.Types.ObjectId(),
        save: async function save() {
          return this;
        }
      };
      return callSession;
    });
    stub(CallSession, 'findById', () => {
      if (!callSession) return makeChain(null);
      let isPopulated = false;
      const getVal = () =>
        isPopulated
          ? { ...callSession, caller: userA, callee: userB }
          : callSession;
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

    const { app, corsOriginValidator } = createApp();
    const httpServer = http.createServer(app);
    const socketCtx = attachSocketServer(httpServer, { corsOriginValidator });
    app.set('io', socketCtx.io);
    app.set('socketContext', socketCtx);

    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const { port } = httpServer.address();
    const url = `http://127.0.0.1:${port}`;

    try {
      // 1. Reject bad token
      await assert.rejects(
        () =>
          new Promise((resolve, reject) => {
            const badSock = createClientSocket(url, { auth: { token: 'invalid' }, reconnection: false });
            openSockets.push(badSock);
            badSock.on('connect', () => resolve());
            badSock.on('connect_error', (err) => reject(err));
          })
      );

      const connectValid = (token) =>
        new Promise((resolve, reject) => {
          const sock = createClientSocket(url, { auth: { token }, reconnection: false });
          openSockets.push(sock);
          sock.on('connect', () => resolve(sock));
          sock.on('connect_error', reject);
        });

      const sockA = await connectValid(createCampusConnectAccessToken({ _id: userA._id, role: 'staff' }));
      const sockB = await connectValid(createCampusConnectAccessToken({ _id: userB._id, role: 'student' }));
      const sockOut = await connectValid(createCampusConnectAccessToken({ _id: outsider._id, role: 'student' }));

      // 2. Outsider cannot join authorized room
      const joinDeny = await new Promise((resolve) =>
        sockOut.emit('conversation:join', { conversationId: convId.toString() }, resolve)
      );
      assert.equal(joinDeny.ok, false);
      assert.equal(joinDeny.code, 'FORBIDDEN');

      // 3. Real-time message delivery A -> B
      const incomingMsgPromise = new Promise((resolve) => sockB.once('message:new', resolve));
      const sendAck = await new Promise((resolve) =>
        sockA.emit(
          'message:send',
          { conversationId: convId.toString(), text: 'Live socket hello', clientMessageId: 's-1' },
          resolve
        )
      );
      assert.equal(sendAck.ok, true);
      const delivered = await incomingMsgPromise;
      assert.equal(delivered.message.text, 'Live socket hello');

      // 4. WebRTC signalling: initiate -> incoming -> accept -> accepted -> offer -> answer -> ice -> end
      const incomingCallPromise = new Promise((resolve) => sockB.once('call:incoming', resolve));
      const initAck = await new Promise((resolve) =>
        sockA.emit('call:initiate', { conversationId: convId.toString(), callType: 'video' }, resolve)
      );
      assert.equal(initAck.ok, true);
      const incomingCall = await incomingCallPromise;
      const callId = incomingCall.callSession._id;

      const acceptedPromise = new Promise((resolve) => sockA.once('call:accepted', resolve));
      const acceptAck = await new Promise((resolve) => sockB.emit('call:accept', { callId }, resolve));
      assert.equal(acceptAck.ok, true);
      await acceptedPromise;

      // Duplicate accept on already-accepted call must be rejected cleanly
      const dupAcceptAck = await new Promise((resolve) => sockB.emit('call:accept', { callId }, resolve));
      assert.equal(dupAcceptAck.ok, false);
      assert.equal(dupAcceptAck.code, 'INVALID_CALL_STATE');

      const offerPromise = new Promise((resolve) => sockB.once('call:offer', resolve));
      const offerAck = await new Promise((resolve) =>
        sockA.emit('call:offer', { callId, offer: { type: 'offer', sdp: 'v=0-offer-sdp' } }, resolve)
      );
      assert.equal(offerAck.ok, true);
      const receivedOffer = await offerPromise;
      assert.equal(receivedOffer.offer.sdp, 'v=0-offer-sdp');

      const answerPromise = new Promise((resolve) => sockA.once('call:answer', resolve));
      await new Promise((resolve) =>
        sockB.emit('call:answer', { callId, answer: { type: 'answer', sdp: 'v=0-answer-sdp' } }, resolve)
      );
      const receivedAnswer = await answerPromise;
      assert.equal(receivedAnswer.answer.sdp, 'v=0-answer-sdp');

      const icePromise = new Promise((resolve) => sockB.once('call:ice-candidate', resolve));
      await new Promise((resolve) =>
        sockA.emit('call:ice-candidate', { callId, candidate: { candidate: 'candidate:1', sdpMid: '0' } }, resolve)
      );
      const receivedIce = await icePromise;
      assert.equal(receivedIce.candidate.candidate, 'candidate:1');

      // Outsider cannot inject offer into active call
      const spoofAck = await new Promise((resolve) =>
        sockOut.emit('call:offer', { callId, offer: { type: 'offer', sdp: 'spoof' } }, resolve)
      );
      assert.equal(spoofAck.ok, false);
      assert.equal(spoofAck.code, 'FORBIDDEN');

      // Invalid SDP type rejected
      const badOfferAck = await new Promise((resolve) =>
        sockA.emit('call:offer', { callId, offer: { type: 'answer', sdp: 'wrong-type' } }, resolve)
      );
      assert.equal(badOfferAck.ok, false);
      assert.equal(badOfferAck.code, 'VALIDATION_ERROR');

      // Terminate call
      const endedPromise = new Promise((resolve) => sockB.once('call:ended', resolve));
      const endAck = await new Promise((resolve) => sockA.emit('call:end', { callId, reason: 'hangup' }, resolve));
      assert.equal(endAck.ok, true);
      const ended = await endedPromise;
      assert.equal(ended.callSession.status, 'ended');

      // Stale signalling after call termination rejected
      const staleIceAck = await new Promise((resolve) =>
        sockA.emit('call:ice-candidate', { callId, candidate: { candidate: 'candidate:2' } }, resolve)
      );
      assert.equal(staleIceAck.ok, false);
      assert.equal(staleIceAck.code, 'INVALID_CALL_STATE');

      // Call busy flow: B initiates new call to A, A marks busy
      const call2Ack = await new Promise((resolve) =>
        sockB.emit('call:initiate', { conversationId: convId.toString(), callType: 'audio' }, resolve)
      );
      assert.equal(call2Ack.ok, true);
      assert.equal(call2Ack.data.recipientOnline, true);
      const busyAck = await new Promise((resolve) =>
        sockA.emit('call:busy', { callId: call2Ack.data.callSession._id }, resolve)
      );
      assert.equal(busyAck.ok, true);
      assert.equal(busyAck.data.callSession.status, 'busy');

      // Logout cleanup terminates active call and notifies peer via call:ended
      const call3Ack = await new Promise((resolve) =>
        sockA.emit('call:initiate', { conversationId: convId.toString(), callType: 'audio' }, resolve)
      );
      assert.equal(call3Ack.ok, true);

      // Caller cancel stops ringing call and notifies both peers via call:ended (status: cancelled)
      const cancelledPromise = new Promise((resolve) => sockB.once('call:ended', resolve));
      const cancelAck = await new Promise((resolve) =>
        sockA.emit('call:cancel', { callId: call3Ack.data.callSession._id }, resolve)
      );
      assert.equal(cancelAck.ok, true);
      assert.equal(cancelAck.data.callSession.status, 'cancelled');
      const cancelledEvt = await cancelledPromise;
      assert.equal(cancelledEvt.callSession.status, 'cancelled');

      const call4Ack = await new Promise((resolve) =>
        sockA.emit('call:initiate', { conversationId: convId.toString(), callType: 'audio' }, resolve)
      );
      assert.equal(call4Ack.ok, true);
      const logoutEndedPromise = new Promise((resolve) => sockB.once('call:ended', resolve));
      const { CcSession } = await import('../src/models/ccSessionModel.js');
      stub(CcSession, 'updateOne', async () => ({ modifiedCount: 1 }));
      const logoutRes = await fetch(`${url}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${createCampusConnectAccessToken({ _id: userA._id, role: 'staff' })}` }
      });
      assert.equal(logoutRes.status, 200);
      const logoutEnded = await logoutEndedPromise;
      assert.equal(logoutEnded.callSession.endReason, 'logout');
    } finally {
      await new Promise((resolve) => socketCtx.io.close(() => resolve()));
      await new Promise((resolve) => httpServer.close(() => resolve()));
    }
  });

  it('routes incoming calls across multiple recipient sockets, excludes outsiders, handles offline/reconnect, and expires stale ringing calls', async () => {
    const userA = { _id: new mongoose.Types.ObjectId(), name: 'Staff A', email: 'a2@campuscore.test', role: 'staff', isActive: true };
    const userB = { _id: new mongoose.Types.ObjectId(), name: 'Student B', email: 'b2@campuscore.test', role: 'student', isActive: true };
    const outsider = { _id: new mongoose.Types.ObjectId(), name: 'Outsider C', email: 'c2@campuscore.test', role: 'student', isActive: true };
    const convId = new mongoose.Types.ObjectId();

    const users = new Map([
      [userA._id.toString(), userA],
      [userB._id.toString(), userB],
      [outsider._id.toString(), outsider]
    ]);
    const memberships = [
      { conversation: convId, user: userA._id, role: 'member', isActive: true, isBlocked: false },
      { conversation: convId, user: userB._id, role: 'member', isActive: true, isBlocked: false }
    ];
    const sessions = [];

    stub(User, 'findOne', ({ _id }) => makeChain(users.get(_id?.toString()) || null));
    stub(CcUserPreference, 'findOne', () => makeChain({ showOnlineStatus: true }));
    stub(Conversation, 'findById', () => makeChain({ _id: convId, type: 'direct' }));
    stub(ConversationMember, 'findOne', ({ conversation, user }) => {
      const hit = memberships.find(
        (m) => m.conversation.toString() === conversation.toString() && m.user.toString() === user.toString() && m.isActive
      );
      return makeChain(hit || null);
    });
    stub(ConversationMember, 'find', ({ user, conversation }) => {
      if (user) {
        return makeChain(memberships.filter((m) => m.user.toString() === user.toString() && m.isActive));
      }
      return makeChain(
        memberships
          .filter((m) => m.conversation.toString() === conversation.toString() && m.isActive)
          .map((m) => ({ ...m, user: users.get(m.user.toString()) }))
      );
    });
    stub(Notification, 'bulkWrite', async () => ({ upsertedCount: 1 }));
    stub(Message, 'create', async (doc) => doc);

    stub(CallSession, 'findOne', (query = {}) => {
      const activeStatuses = query?.status?.$in || ['ringing', 'accepted'];
      const hit = sessions.find((s) => activeStatuses.includes(s.status));
      return makeChain(hit || null);
    });
    stub(CallSession, 'find', () => makeChain(sessions.filter((s) => ['ringing', 'accepted'].includes(s.status))));
    stub(CallSession, 'create', async (doc) => {
      const created = {
        ...doc,
        _id: new mongoose.Types.ObjectId(),
        startedAt: doc.startedAt || new Date(),
        save: async function save() {
          return this;
        }
      };
      sessions.push(created);
      return created;
    });
    stub(CallSession, 'findById', (id) => {
      const s = sessions.find((x) => x._id.toString() === id.toString()) || null;
      if (!s) return makeChain(null);
      let isPopulated = false;
      const getVal = () =>
        isPopulated
          ? {
              ...s,
              caller: users.get(s.caller.toString()),
              callee: users.get(s.callee.toString())
            }
          : s;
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

    const { app, corsOriginValidator } = createApp();
    const httpServer = http.createServer(app);
    const socketCtx = attachSocketServer(httpServer, { corsOriginValidator });
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const { port } = httpServer.address();
    const url = `http://127.0.0.1:${port}`;

    const connectValid = (token) =>
      new Promise((resolve, reject) => {
        const sock = createClientSocket(url, { auth: { token }, reconnection: false });
        openSockets.push(sock);
        sock.on('connect', () => resolve(sock));
        sock.on('connect_error', reject);
      });

    try {
      const sockA = await connectValid(createCampusConnectAccessToken({ _id: userA._id, role: 'staff' }));
      const sockOut = await connectValid(createCampusConnectAccessToken({ _id: outsider._id, role: 'student' }));

      let outsiderIncomingCount = 0;
      sockOut.on('call:incoming', () => {
        outsiderIncomingCount += 1;
      });

      // 1. Offline recipient -> immediately marked missed (recipient_offline), delivered: false (no stuck ringing)
      const offlineAck = await new Promise((resolve) =>
        sockA.emit('call:initiate', { conversationId: convId.toString(), callType: 'audio' }, resolve)
      );
      assert.equal(offlineAck.ok, true);
      assert.equal(offlineAck.data.recipientOnline, false);
      assert.equal(offlineAck.data.recipientRoomCount, 0);
      assert.equal(offlineAck.data.delivered, false);
      assert.equal(offlineAck.data.callSession.status, 'missed');
      assert.equal(offlineAck.data.callSession.endReason, 'recipient_offline');

      // 2. Recipient connects two active browser sessions; both receive call:incoming exactly once; outsider receives none
      const sockB1 = await connectValid(createCampusConnectAccessToken({ _id: userB._id, role: 'student' }));
      const sockB2 = await connectValid(createCampusConnectAccessToken({ _id: userB._id, role: 'student' }));

      let b1Count = 0;
      let b2Count = 0;
      const b1Incoming = new Promise((resolve) =>
        sockB1.on('call:incoming', (p) => {
          b1Count += 1;
          resolve(p);
        })
      );
      const b2Incoming = new Promise((resolve) =>
        sockB2.on('call:incoming', (p) => {
          b2Count += 1;
          resolve(p);
        })
      );

      const multiAck = await new Promise((resolve) =>
        sockA.emit('call:initiate', { conversationId: convId.toString(), callType: 'video' }, resolve)
      );
      assert.equal(multiAck.ok, true);
      assert.equal(multiAck.data.recipientOnline, true);
      assert.equal(multiAck.data.recipientRoomCount, 2);
      assert.equal(multiAck.data.delivered, true);

      const [evt1, evt2] = await Promise.all([b1Incoming, b2Incoming]);
      assert.equal(evt1.callSession._id, evt2.callSession._id);
      assert.equal(b1Count, 1);
      assert.equal(b2Count, 1);

      const receiptAck = await new Promise((resolve) =>
        sockB1.emit('call:incoming:ack', { callId: evt1.callSession._id }, resolve)
      );
      assert.equal(receiptAck.ok, true);
      assert.equal(receiptAck.data.received, true);

      // Cleanly end this call
      await new Promise((resolve) => sockB1.emit('call:reject', { callId: evt1.callSession._id }, resolve));

      // 3. Recipient disconnects and reconnects cleanly -> receives next call
      sockB1.disconnect();
      sockB2.disconnect();
      const sockBReconnect = await connectValid(createCampusConnectAccessToken({ _id: userB._id, role: 'student' }));
      const reconnectIncoming = new Promise((resolve) => sockBReconnect.once('call:incoming', resolve));
      const reconnectCallAck = await new Promise((resolve) =>
        sockA.emit('call:initiate', { conversationId: convId.toString(), callType: 'audio' }, resolve)
      );
      assert.equal(reconnectCallAck.ok, true);
      assert.equal(reconnectCallAck.data.delivered, true);
      const recEvt = await reconnectIncoming;
      assert.equal(recEvt.callSession._id, reconnectCallAck.data.callSession._id);

      // 4. Stale ringing session (>90s) auto-expires so it does not permanently block future calls
      const activeStale = sessions.find((s) => s._id.toString() === recEvt.callSession._id);
      activeStale.startedAt = new Date(Date.now() - 120 * 1000);
      const nextIncoming = new Promise((resolve) => sockBReconnect.once('call:incoming', resolve));
      const afterStaleAck = await new Promise((resolve) =>
        sockA.emit('call:initiate', { conversationId: convId.toString(), callType: 'audio' }, resolve)
      );
      assert.equal(afterStaleAck.ok, true);
      assert.equal(activeStale.status, 'missed');
      assert.equal(activeStale.endReason, 'ring_timeout');
      const staleReplEvt = await nextIncoming;

      // 5. Unauthorized caller cannot initiate call on conversation they do not belong to
      const unauthInitAck = await new Promise((resolve) =>
        sockOut.emit('call:initiate', { conversationId: convId.toString(), callType: 'audio' }, resolve)
      );
      assert.equal(unauthInitAck.ok, false);
      assert.equal(unauthInitAck.code, 'FORBIDDEN');

      // 6. Accept -> peer_media_unavailable state notification -> End Call terminates both sides cleanly
      await new Promise((resolve) => sockBReconnect.emit('call:accept', { callId: staleReplEvt.callSession._id }, resolve));
      const peerMediaNoticePromise = new Promise((resolve) => sockBReconnect.once('call:state', resolve));
      const stateAck = await new Promise((resolve) =>
        sockA.emit('call:state', { callId: staleReplEvt.callSession._id, state: 'peer_media_unavailable' }, resolve)
      );
      assert.equal(stateAck.ok, true);
      const stateEvt = await peerMediaNoticePromise;
      assert.equal(stateEvt.state, 'peer_media_unavailable');

      const callerEndPromise = new Promise((resolve) => sockA.once('call:ended', resolve));
      const calleeEndPromise = new Promise((resolve) => sockBReconnect.once('call:ended', resolve));
      const mediaEndAck = await new Promise((resolve) =>
        sockBReconnect.emit('call:end', { callId: staleReplEvt.callSession._id, reason: 'media_error' }, resolve)
      );
      assert.equal(mediaEndAck.ok, true);
      assert.equal(mediaEndAck.data.callSession.status, 'ended');
      const [cEnded, rEnded] = await Promise.all([callerEndPromise, calleeEndPromise]);
      assert.equal(cEnded.callSession.endReason, 'media_error');
      assert.equal(rEnded.callSession.endReason, 'media_error');

      // 7. Recipient confirms call:end:ack cleanly and outsider cannot end someone else's call
      const endAckReceipt = await new Promise((resolve) =>
        sockA.emit('call:end:ack', { callId: staleReplEvt.callSession._id }, resolve)
      );
      assert.equal(endAckReceipt.ok, true);
      assert.equal(endAckReceipt.data.acknowledged, true);

      const outsiderEndAck = await new Promise((resolve) =>
        sockOut.emit('call:end', { callId: staleReplEvt.callSession._id }, resolve)
      );
      assert.equal(outsiderEndAck.ok, false);
      assert.equal(outsiderEndAck.code, 'FORBIDDEN');

      // 8. Duplicate call:end is idempotent and leaves session ended cleanly
      const dupEndAck = await new Promise((resolve) =>
        sockA.emit('call:end', { callId: staleReplEvt.callSession._id }, resolve)
      );
      assert.equal(dupEndAck.ok, true);
      assert.equal(dupEndAck.data.callSession.status, 'ended');

      // 9. Shared sockets remain connected and multi-socket user receives call:ended when caller terminates
      const sockBSecond = await connectValid(createCampusConnectAccessToken({ _id: userB._id, role: 'student' }));
      const b1IncP = new Promise((resolve) => sockBReconnect.once('call:incoming', resolve));
      const b2IncP = new Promise((resolve) => sockBSecond.once('call:incoming', resolve));
      const callAfterEndAck = await new Promise((resolve) =>
        sockA.emit('call:initiate', { conversationId: convId.toString(), callType: 'video' }, resolve)
      );
      assert.equal(callAfterEndAck.ok, true);
      const [b1Inc, b2Inc] = await Promise.all([b1IncP, b2IncP]);
      const cidMulti = b1Inc.callSession._id;
      assert.equal(b2Inc.callSession._id, cidMulti);

      await new Promise((resolve) => sockBReconnect.emit('call:accept', { callId: cidMulti }, resolve));
      // Concurrent duplicate accept is rejected cleanly
      const dupAcceptMulti = await new Promise((resolve) => sockBSecond.emit('call:accept', { callId: cidMulti }, resolve));
      assert.equal(dupAcceptMulti.ok, false);

      const b1EndedP = new Promise((resolve) => sockBReconnect.once('call:ended', resolve));
      const b2EndedP = new Promise((resolve) => sockBSecond.once('call:ended', resolve));
      const callerEndMultiAck = await new Promise((resolve) =>
        sockA.emit('call:end', { callId: cidMulti, reason: 'media_error' }, resolve)
      );
      assert.equal(callerEndMultiAck.ok, true);
      const [b1EndEvt, b2EndEvt] = await Promise.all([b1EndedP, b2EndedP]);
      assert.equal(b1EndEvt.callSession._id, cidMulti);
      assert.equal(b2EndEvt.callSession._id, cidMulti);
      assert.equal(b1EndEvt.callSession.status, 'ended');

      assert.equal(outsiderIncomingCount, 0);
    } finally {
      await new Promise((resolve) => socketCtx.io.close(() => resolve()));
      await new Promise((resolve) => httpServer.close(() => resolve()));
    }
  });
});
