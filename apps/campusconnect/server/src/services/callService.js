import mongoose from 'mongoose';
import { CallSession } from '../models/callSessionModel.js';
import { ConversationMember } from '../models/conversationMemberModel.js';
import { Message } from '../models/messageModel.js';
import { AppError } from '../utils/appError.js';
import { assertActiveMembership } from './conversationService.js';
import { notifyIncomingCall, notifyMissedCall } from './notificationService.js';

export const TERMINAL_CALL_STATUSES = ['ended', 'rejected', 'missed', 'failed', 'busy', 'cancelled'];
const STALE_RINGING_CALL_MS = 90 * 1000;
const acceptInFlightByCallId = new Map();

function idStr(val) {
  return val?._id?.toString() || val?.toString() || '';
}

function isStaleRingingCall(session) {
  if (!session || session.status !== 'ringing' || session.answeredAt || !session.startedAt) {
    return false;
  }
  return Date.now() - new Date(session.startedAt).getTime() > STALE_RINGING_CALL_MS;
}

async function expireStaleRingingIfNeeded(session, actorUser) {
  if (!session) return false;
  if (TERMINAL_CALL_STATUSES.includes(session.status)) return true;
  if (!isStaleRingingCall(session)) return false;
  await endCallSession(actorUser, session._id.toString(), 'ring_timeout').catch(() => {});
  return true;
}

export async function initiateCallSession(callerUser, { conversationId, callType = 'audio' }) {
  const { conversation } = await assertActiveMembership(conversationId, callerUser._id);
  if (conversation.type !== 'direct') {
    throw new AppError(
      'Audio/video calling is supported for authorized one-to-one conversations',
      400,
      'VALIDATION_ERROR'
    );
  }

  const members = await ConversationMember.find({
    conversation: conversation._id,
    isActive: true
  })
    .populate('user', '_id name role isActive')
    .lean();

  if (members.some((m) => m.isBlocked)) {
    throw new AppError('Calls are disabled because this conversation is blocked', 403, 'CONVERSATION_BLOCKED');
  }

  const calleeMember = members.find((m) => {
    const uid = idStr(m.user);
    return uid && uid !== callerUser._id.toString();
  });

  if (!calleeMember || calleeMember.user?.isActive === false) {
    throw new AppError('Recipient is not available for calling', 404, 'NOT_FOUND');
  }

  const calleeId = idStr(calleeMember.user);

  const [callerBusy, calleeBusy] = await Promise.all([
    CallSession.findOne({
      $or: [{ caller: callerUser._id }, { callee: callerUser._id }],
      status: { $in: ['ringing', 'accepted'] }
    }).lean(),
    CallSession.findOne({
      $or: [{ caller: calleeId }, { callee: calleeId }],
      status: { $in: ['ringing', 'accepted'] }
    }).lean()
  ]);

  if (callerBusy) {
    const expired = await expireStaleRingingIfNeeded(callerBusy, callerUser);
    if (!expired) {
      throw new AppError('You already have an active call in progress', 409, 'CALL_IN_PROGRESS');
    }
  }

  if (calleeBusy) {
    const expired = await expireStaleRingingIfNeeded(calleeBusy, callerUser);
    if (!expired) {
      throw new AppError('Recipient is currently busy on another call', 409, 'USER_BUSY');
    }
  }

  const session = await CallSession.create({
    conversation: conversation._id,
    caller: callerUser._id,
    callee: calleeId,
    callType,
    status: 'ringing',
    startedAt: new Date()
  });

  await notifyIncomingCall({
    callSession: session,
    caller: callerUser,
    calleeId
  });

  return CallSession.findById(session._id)
    .populate('caller', '_id name role')
    .populate('callee', '_id name role')
    .lean();
}

export async function assertCallParticipant(userId, callId) {
  if (!mongoose.Types.ObjectId.isValid(callId)) {
    throw new AppError('Invalid call session identifier', 400, 'VALIDATION_ERROR');
  }
  const session = await CallSession.findById(callId);
  if (!session) {
    throw new AppError('Call session not found', 404, 'NOT_FOUND');
  }
  const uid = userId.toString();
  const callerId = idStr(session.caller);
  const calleeId = idStr(session.callee);
  if (callerId !== uid && calleeId !== uid) {
    throw new AppError('You are not a participant in this call session', 403, 'FORBIDDEN');
  }
  return session;
}

export async function assertActiveCallParticipant(userId, callId) {
  const session = await assertCallParticipant(userId, callId);
  if (TERMINAL_CALL_STATUSES.includes(session.status)) {
    throw new AppError(
      `Signalling rejected because call session is already '${session.status}'`,
      409,
      'INVALID_CALL_STATE'
    );
  }
  return session;
}

export async function acceptCallSession(user, callId) {
  const key = String(callId || '');
  const prev = acceptInFlightByCallId.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(async () => {
    const session = await assertCallParticipant(user._id, callId);
    const calleeId = idStr(session.callee);
    if (calleeId !== user._id.toString()) {
      throw new AppError('Only the recipient can accept an incoming call', 403, 'FORBIDDEN');
    }
    if (session.status !== 'ringing') {
      throw new AppError(`Call cannot be accepted from '${session.status}' state`, 400, 'INVALID_CALL_STATE');
    }

    session.status = 'accepted';
    session.answeredAt = new Date();
    await session.save();

    return CallSession.findById(session._id)
      .populate('caller', '_id name role')
      .populate('callee', '_id name role')
      .lean();
  });
  acceptInFlightByCallId.set(key, run);
  try {
    return await run;
  } finally {
    if (acceptInFlightByCallId.get(key) === run) {
      acceptInFlightByCallId.delete(key);
    }
  }
}

export async function rejectCallSession(user, callId, reason = 'rejected') {
  const session = await assertCallParticipant(user._id, callId);
  if (session.status !== 'ringing') {
    throw new AppError(`Call cannot be rejected from '${session.status}' state`, 400, 'INVALID_CALL_STATE');
  }

  const isCaller = idStr(session.caller) === user._id.toString();
  if (reason === 'busy') {
    session.status = 'busy';
  } else if (isCaller) {
    session.status = reason === 'cancelled' ? 'cancelled' : 'missed';
  } else {
    session.status = 'rejected';
  }

  session.endedAt = new Date();
  session.endedBy = user._id;
  session.endReason = reason;
  await session.save();

  if (session.status === 'missed' || session.status === 'cancelled') {
    await notifyMissedCall({
      callSession: session,
      caller: user,
      calleeId: idStr(session.callee)
    });
  }

  return CallSession.findById(session._id)
    .populate('caller', '_id name role')
    .populate('callee', '_id name role')
    .lean();
}

export async function endCallSession(user, callId, reason = 'ended') {
  const session = await assertCallParticipant(user._id, callId);
  if (TERMINAL_CALL_STATUSES.includes(session.status)) {
    return CallSession.findById(session._id)
      .populate('caller', '_id name role')
      .populate('callee', '_id name role')
      .lean();
  }

  const now = new Date();
  const wasRinging = session.status === 'ringing';
  if (reason === 'failed') {
    session.status = 'failed';
  } else if (wasRinging) {
    session.status = reason === 'cancelled' ? 'cancelled' : 'missed';
  } else {
    session.status = 'ended';
  }

  session.endedAt = now;
  session.endedBy = user._id;
  session.endReason = reason;
  session.durationSeconds =
    session.answeredAt ? Math.max(0, Math.round((now.getTime() - new Date(session.answeredAt).getTime()) / 1000)) : 0;

  await session.save();

  if (wasRinging) {
    await notifyMissedCall({
      callSession: session,
      caller: user,
      calleeId: idStr(session.callee)
    });
  }

  await Message.create({
    conversation: session.conversation,
    sender: session.caller,
    messageType: 'call_log',
    text:
      session.status === 'missed' || session.status === 'cancelled'
        ? `Missed ${session.callType} call`
        : session.status === 'failed'
          ? `Failed ${session.callType} call`
          : `${session.callType === 'video' ? 'Video' : 'Audio'} call · ${session.durationSeconds}s`
  }).catch(() => {});

  return CallSession.findById(session._id)
    .populate('caller', '_id name role')
    .populate('callee', '_id name role')
    .lean();
}

export async function cleanupActiveCallsForUser(user, reason = 'disconnected') {
  if (!user?._id) return [];
  const activeCalls = await CallSession.find({
    $or: [{ caller: user._id }, { callee: user._id }],
    status: { $in: ['ringing', 'accepted'] }
  }).lean();

  const finalized = [];
  for (const call of activeCalls) {
    try {
      const done = await endCallSession(user, call._id.toString(), reason);
      finalized.push(done);
    } catch {
      // ignore concurrent cleanup
    }
  }
  return finalized;
}

export async function listUserCallHistory(user, { page = 1, limit = 20, conversationId }) {
  const filter = {
    $or: [{ caller: user._id }, { callee: user._id }]
  };
  if (conversationId) {
    await assertActiveMembership(conversationId, user._id);
    filter.conversation = conversationId;
  }

  const total = await CallSession.countDocuments(filter);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const skip = (page - 1) * limit;

  const calls = await CallSession.find(filter)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .populate('caller', '_id name role')
    .populate('callee', '_id name role')
    .lean();

  return {
    calls,
    meta: {
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1
    }
  };
}
