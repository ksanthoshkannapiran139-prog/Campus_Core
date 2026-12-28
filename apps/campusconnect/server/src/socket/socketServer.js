import { Server } from 'socket.io';
import { authenticateTokenString } from '../middleware/authMiddleware.js';
import { ConversationMember } from '../models/conversationMemberModel.js';
import { CcUserPreference } from '../models/ccUserPreferenceModel.js';
import { assertActiveMembership } from '../services/conversationService.js';
import {
  markConversationRead,
  markMessageDelivered,
  sendMessage
} from '../services/messageService.js';
import {
  acceptCallSession,
  assertActiveCallParticipant,
  assertCallParticipant,
  cleanupActiveCallsForUser,
  endCallSession,
  initiateCallSession,
  rejectCallSession
} from '../services/callService.js';

function ackError(cb, error) {
  if (typeof cb === 'function') {
    cb({
      ok: false,
      code: error?.code || 'SOCKET_ERROR',
      message: error?.isOperational ? error.message : 'Operation failed'
    });
  }
}

function ackOk(cb, data = null) {
  if (typeof cb === 'function') {
    cb({ ok: true, data });
  }
}

export function attachSocketServer(httpServer, { corsOriginValidator }) {
  const io = new Server(httpServer, {
    cors: {
      origin: corsOriginValidator,
      credentials: true
    },
    pingInterval: 25000,
    pingTimeout: 20000
  });

  // userId -> Set<socketId>
  const onlineSockets = new Map();
  // userId -> Timeout handle for cleanup after permanent disconnect
  const disconnectCleanupTimers = new Map();
  // userId -> boolean (whether user hides online status)
  const hiddenPresenceUsers = new Set();

  function getOnlineUserIds() {
    const visible = new Set();
    for (const [uid, sockets] of onlineSockets.entries()) {
      if (sockets.size > 0 && !hiddenPresenceUsers.has(uid)) {
        visible.add(uid);
      }
    }
    return visible;
  }

  function getUserRoomInfo(targetUserId) {
    const roomName = `user:${targetUserId}`;
    const roomMemberCount = io.sockets.adapter.rooms.get(roomName)?.size || 0;
    const onlineSocketsCount = onlineSockets.get(targetUserId)?.size || 0;
    return {
      roomName,
      roomMemberCount,
      onlineSocketsCount,
      recipientOnline: roomMemberCount > 0 || onlineSocketsCount > 0
    };
  }

  io.use(async (socket, next) => {
    try {
      const authToken =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization?.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice(7).trim()
          : '');

      const user = await authenticateTokenString(authToken);
      socket.user = user;
      return next();
    } catch (error) {
      const err = new Error(error?.message || 'Unauthorized socket connection');
      err.data = { code: error?.code || 'UNAUTHENTICATED' };
      return next(err);
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    const userId = user._id.toString();

    if (disconnectCleanupTimers.has(userId)) {
      clearTimeout(disconnectCleanupTimers.get(userId));
      disconnectCleanupTimers.delete(userId);
    }

    // Join user room and register online socket synchronously BEFORE any async DB lookups
    // so immediate client events (call:initiate, message:send, etc.) never hit an unattached socket.
    socket.join(`user:${userId}`);

    if (!onlineSockets.has(userId)) {
      onlineSockets.set(userId, new Set());
    }
    const socketsSet = onlineSockets.get(userId);
    const wasOffline = socketsSet.size === 0;
    socketsSet.add(socket.id);

    const connectedRoom = getUserRoomInfo(userId);
    console.info('[CampusConnect Socket]', {
      event: 'connected',
      socketId: socket.id,
      authenticatedUserId: userId,
      role: user.role,
      roomName: connectedRoom.roomName,
      roomMemberCount: connectedRoom.roomMemberCount
    });

    (async () => {
      try {
        const [pref, memberships] = await Promise.all([
          CcUserPreference.findOne({ user: user._id }).select('showOnlineStatus').lean(),
          ConversationMember.find({ user: user._id, isActive: true }).select('conversation').lean()
        ]);

        if (pref && pref.showOnlineStatus === false) {
          hiddenPresenceUsers.add(userId);
        } else {
          hiddenPresenceUsers.delete(userId);
        }

        for (const m of memberships) {
          socket.join(`conversation:${m.conversation.toString()}`);
        }
      } catch {
        // Initial join best-effort; explicit join checks membership rigorously
      }

      if (wasOffline && !hiddenPresenceUsers.has(userId)) {
        io.emit('presence:update', { userId, isOnline: true });
      }

      socket.emit('presence:snapshot', {
        onlineUserIds: [...getOnlineUserIds()]
      });
    })();

    socket.on('conversation:join', async ({ conversationId } = {}, cb) => {
      try {
        await assertActiveMembership(conversationId, user._id);
        await socket.join(`conversation:${conversationId}`);
        ackOk(cb, { conversationId });
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('conversation:leave', ({ conversationId } = {}, cb) => {
      if (conversationId) {
        socket.leave(`conversation:${conversationId}`);
      }
      ackOk(cb, { conversationId });
    });

    socket.on('typing:start', async ({ conversationId } = {}, cb) => {
      try {
        await assertActiveMembership(conversationId, user._id);
        socket.to(`conversation:${conversationId}`).emit('typing:start', {
          conversationId,
          userId,
          userName: user.name
        });
        ackOk(cb);
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('typing:stop', async ({ conversationId } = {}, cb) => {
      try {
        await assertActiveMembership(conversationId, user._id);
        socket.to(`conversation:${conversationId}`).emit('typing:stop', {
          conversationId,
          userId
        });
        ackOk(cb);
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('message:send', async (payload = {}, cb) => {
      try {
        const { conversationId, text = '', attachmentIds = [], replyTo = null, clientMessageId } = payload;
        if (!text.trim() && (!Array.isArray(attachmentIds) || attachmentIds.length === 0)) {
          return ackError(cb, { isOperational: true, code: 'VALIDATION_ERROR', message: 'Message text or attachment required' });
        }

        const result = await sendMessage(user, conversationId, {
          text: String(text).trim(),
          attachmentIds,
          replyTo,
          clientMessageId
        });

        await socket.join(`conversation:${conversationId}`);

        if (!result.deduplicated) {
          const eventPayload = { conversationId, message: result.message };
          io.to(`conversation:${conversationId}`).emit('message:new', eventPayload);
          for (const uid of result.recipientUserIds) {
            io.to(`user:${uid}`).emit('message:new', eventPayload);
          }
        }

        ackOk(cb, { message: result.message, deduplicated: result.deduplicated });
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('receipt:delivered', async ({ messageId } = {}, cb) => {
      try {
        const receipt = await markMessageDelivered(user, messageId);
        io.to(`conversation:${receipt.conversationId}`).emit('receipt:delivered', receipt);
        ackOk(cb, receipt);
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('receipt:read', async ({ conversationId, lastReadMessageId = null } = {}, cb) => {
      try {
        const receipt = await markConversationRead(user, conversationId, lastReadMessageId);
        io.to(`conversation:${conversationId}`).emit('receipt:read', receipt);
        ackOk(cb, receipt);
      } catch (error) {
        ackError(cb, error);
      }
    });

    // --- WebRTC Signalling (Strictly validated participant-to-participant) ---
    socket.on('call:initiate', async ({ conversationId, callType = 'audio' } = {}, cb) => {
      try {
        const session = await initiateCallSession(user, { conversationId, callType });
        const callId = session._id.toString();
        const callerId = session.caller._id.toString();
        const calleeId = session.callee._id.toString();
        const roomInfo = getUserRoomInfo(calleeId);

        if (roomInfo.roomMemberCount === 0) {
          const missedSession = await endCallSession(user, callId, 'recipient_offline');
          console.info('[CampusConnect Call]', {
            event: 'call:initiate',
            callId,
            callerId,
            recipientId: calleeId,
            authenticatedUserId: userId,
            recipientRoom: roomInfo.roomName,
            recipientRoomCount: roomInfo.roomMemberCount,
            onlineSocketsCount: roomInfo.onlineSocketsCount,
            callType,
            emitted: false,
            recipientOnline: false,
            status: missedSession.status
          });
          return ackOk(cb, {
            callSession: missedSession,
            recipientOnline: false,
            recipientRoomCount: 0,
            delivered: false
          });
        }

        io.to(roomInfo.roomName).emit('call:incoming', { callSession: session });
        console.info('[CampusConnect Call]', {
          event: 'call:initiate',
          callId,
          callerId,
          recipientId: calleeId,
          authenticatedUserId: userId,
          recipientRoom: roomInfo.roomName,
          recipientRoomCount: roomInfo.roomMemberCount,
          onlineSocketsCount: roomInfo.onlineSocketsCount,
          callType,
          emitted: true,
          recipientOnline: true,
          status: session.status
        });
        ackOk(cb, {
          callSession: session,
          recipientOnline: true,
          recipientRoomCount: roomInfo.roomMemberCount,
          delivered: true
        });
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('call:incoming:ack', async ({ callId } = {}, cb) => {
      try {
        const session = await assertActiveCallParticipant(user._id, callId);
        const callerId = session.caller?._id?.toString() || session.caller.toString();
        const calleeId = session.callee?._id?.toString() || session.callee.toString();
        console.info('[CampusConnect Call]', {
          event: 'call:incoming:ack',
          callId,
          callerId,
          recipientId: calleeId,
          authenticatedUserId: userId,
          socketId: socket.id,
          recipientReceived: true
        });
        ackOk(cb, { callId, received: true });
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('call:accept', async ({ callId } = {}, cb) => {
      try {
        const session = await acceptCallSession(user, callId);
        const callerId = session.caller._id.toString();
        const calleeId = session.callee._id.toString();
        const callerRoom = getUserRoomInfo(callerId);
        console.info('[CampusConnect Call]', {
          event: 'call:accept',
          callId: session._id.toString(),
          callerId,
          recipientId: calleeId,
          authenticatedUserId: userId,
          callerRoomCount: callerRoom.roomMemberCount,
          status: session.status
        });
        io.to(callerRoom.roomName).emit('call:accepted', { callSession: session });
        ackOk(cb, { callSession: session });
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('call:reject', async ({ callId, reason = 'rejected' } = {}, cb) => {
      try {
        const session = await rejectCallSession(user, callId, reason);
        const callerId = session.caller._id.toString();
        const calleeId = session.callee._id.toString();
        console.info('[CampusConnect Call]', {
          event: 'call:reject',
          callId: session._id.toString(),
          callerId,
          recipientId: calleeId,
          authenticatedUserId: userId,
          status: session.status,
          reason
        });
        io.to(`user:${callerId}`).emit('call:rejected', { callSession: session });
        io.to(`user:${calleeId}`).emit('call:rejected', { callSession: session });
        ackOk(cb, { callSession: session });
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('call:busy', async ({ callId } = {}, cb) => {
      try {
        const session = await rejectCallSession(user, callId, 'busy');
        const callerId = session.caller._id.toString();
        const calleeId = session.callee._id.toString();
        console.info('[CampusConnect Call]', {
          event: 'call:busy',
          callId: session._id.toString(),
          callerId,
          recipientId: calleeId,
          authenticatedUserId: userId,
          status: session.status
        });
        io.to(`user:${callerId}`).emit('call:rejected', { callSession: session });
        ackOk(cb, { callSession: session });
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('call:cancel', async ({ callId } = {}, cb) => {
      try {
        const session = await endCallSession(user, callId, 'cancelled');
        const callerId = session.caller._id.toString();
        const calleeId = session.callee._id.toString();
        console.info('[CampusConnect Call]', {
          event: 'call:cancel',
          callId: session._id.toString(),
          callerId,
          recipientId: calleeId,
          authenticatedUserId: userId,
          status: session.status
        });
        io.to(`user:${callerId}`).emit('call:ended', { callSession: session });
        io.to(`user:${calleeId}`).emit('call:ended', { callSession: session });
        ackOk(cb, { callSession: session });
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('call:offer', async ({ callId, offer } = {}, cb) => {
      try {
        if (!offer || typeof offer !== 'object' || offer.type !== 'offer' || !offer.sdp) {
          return ackError(cb, { isOperational: true, code: 'VALIDATION_ERROR', message: 'Valid SDP offer required' });
        }
        const session = await assertActiveCallParticipant(user._id, callId);
        const callerId = session.caller?._id?.toString() || session.caller.toString();
        const calleeId = session.callee?._id?.toString() || session.callee.toString();
        const peerId = callerId === userId ? calleeId : callerId;
        io.to(`user:${peerId}`).emit('call:offer', { callId, fromUserId: userId, offer });
        ackOk(cb);
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('call:answer', async ({ callId, answer } = {}, cb) => {
      try {
        if (!answer || typeof answer !== 'object' || answer.type !== 'answer' || !answer.sdp) {
          return ackError(cb, { isOperational: true, code: 'VALIDATION_ERROR', message: 'Valid SDP answer required' });
        }
        const session = await assertActiveCallParticipant(user._id, callId);
        const callerId = session.caller?._id?.toString() || session.caller.toString();
        const calleeId = session.callee?._id?.toString() || session.callee.toString();
        const peerId = callerId === userId ? calleeId : callerId;
        io.to(`user:${peerId}`).emit('call:answer', { callId, fromUserId: userId, answer });
        ackOk(cb);
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('call:ice-candidate', async ({ callId, candidate } = {}, cb) => {
      try {
        if (!candidate || typeof candidate !== 'object' || candidate.candidate === undefined) {
          return ackError(cb, { isOperational: true, code: 'VALIDATION_ERROR', message: 'Valid ICE candidate required' });
        }
        const session = await assertActiveCallParticipant(user._id, callId);
        const callerId = session.caller?._id?.toString() || session.caller.toString();
        const calleeId = session.callee?._id?.toString() || session.callee.toString();
        const peerId = callerId === userId ? calleeId : callerId;
        io.to(`user:${peerId}`).emit('call:ice-candidate', { callId, fromUserId: userId, candidate });
        ackOk(cb);
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('call:state', async ({ callId, state } = {}, cb) => {
      try {
        if (!state || typeof state !== 'string') {
          return ackError(cb, { isOperational: true, code: 'VALIDATION_ERROR', message: 'Valid call state required' });
        }
        const session = await assertActiveCallParticipant(user._id, callId);
        const callerId = session.caller?._id?.toString() || session.caller.toString();
        const calleeId = session.callee?._id?.toString() || session.callee.toString();
        const peerId = callerId === userId ? calleeId : callerId;
        io.to(`user:${peerId}`).emit('call:state', { callId, fromUserId: userId, state });
        ackOk(cb);
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('call:end', async ({ callId, reason = 'ended' } = {}, cb) => {
      try {
        const session = await endCallSession(user, callId, reason);
        const callerId = session.caller._id.toString();
        const calleeId = session.callee._id.toString();
        const callerRoom = getUserRoomInfo(callerId);
        const calleeRoom = getUserRoomInfo(calleeId);
        console.info('[CampusConnect Call]', {
          event: 'call:end',
          callId: session._id.toString(),
          initiatingUserId: userId,
          callerId,
          recipientId: calleeId,
          socketId: socket.id,
          status: session.status,
          reason: session.endReason || reason,
          callerRoomCount: callerRoom.roomMemberCount,
          calleeRoomCount: calleeRoom.roomMemberCount,
          emittedCallEnded: true
        });
        io.to(callerRoom.roomName).emit('call:ended', { callSession: session });
        io.to(calleeRoom.roomName).emit('call:ended', { callSession: session });
        ackOk(cb, { callSession: session });
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('call:end:ack', async ({ callId } = {}, cb) => {
      try {
        const session = await assertCallParticipant(user._id, callId);
        const callerId = session.caller?._id?.toString() || session.caller.toString();
        const calleeId = session.callee?._id?.toString() || session.callee.toString();
        console.info('[CampusConnect Call]', {
          event: 'call:end:ack',
          callId,
          callerId,
          recipientId: calleeId,
          authenticatedUserId: userId,
          socketId: socket.id,
          status: session.status,
          recipientAcknowledged: true
        });
        ackOk(cb, { callId, acknowledged: true });
      } catch (error) {
        ackError(cb, error);
      }
    });

    socket.on('disconnect', () => {
      const set = onlineSockets.get(userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          onlineSockets.delete(userId);
          if (!hiddenPresenceUsers.has(userId)) {
            io.emit('presence:update', { userId, isOnline: false });
          }
          // Allow brief reconnection grace window before ending orphaned calls
          const timer = setTimeout(async () => {
            disconnectCleanupTimers.delete(userId);
            if (onlineSockets.has(userId)) return;
            const finalized = await cleanupActiveCallsForUser(user, 'disconnected');
            for (const sess of finalized) {
              if (!sess) continue;
              const cId = sess.caller?._id?.toString() || sess.caller?.toString();
              const rId = sess.callee?._id?.toString() || sess.callee?.toString();
              if (cId) io.to(`user:${cId}`).emit('call:ended', { callSession: sess });
              if (rId) io.to(`user:${rId}`).emit('call:ended', { callSession: sess });
            }
          }, 12000);
          timer.unref?.();
          disconnectCleanupTimers.set(userId, timer);
        }
      }
    });
  });

  return {
    io,
    getOnlineUserIds
  };
}
