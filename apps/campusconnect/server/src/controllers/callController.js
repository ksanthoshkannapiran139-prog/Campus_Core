import { asyncHandler } from '../utils/asyncHandler.js';
import { getIceServerConfig } from '../config/iceServers.js';
import {
  acceptCallSession,
  endCallSession,
  initiateCallSession,
  listUserCallHistory,
  rejectCallSession
} from '../services/callService.js';

export const iceServers = asyncHandler(async (req, res) => {
  const config = getIceServerConfig();
  res.status(200).json({
    success: true,
    message: 'WebRTC ICE server configuration retrieved',
    data: config
  });
});

export const listCalls = asyncHandler(async (req, res) => {
  const result = await listUserCallHistory(req.user, req.validated.query);
  res.status(200).json({
    success: true,
    message: 'Call history retrieved',
    data: { calls: result.calls },
    meta: result.meta
  });
});

export const createCall = asyncHandler(async (req, res) => {
  const session = await initiateCallSession(req.user, req.validated.body);
  const io = req.app.get('io');
  if (io) {
    io.to(`user:${session.callee._id.toString()}`).emit('call:incoming', {
      callSession: session
    });
  }

  res.status(201).json({
    success: true,
    message: 'Call session initiated',
    data: { callSession: session }
  });
});

export const acceptCall = asyncHandler(async (req, res) => {
  const session = await acceptCallSession(req.user, req.validated.params.id);
  const io = req.app.get('io');
  if (io) {
    io.to(`user:${session.caller._id.toString()}`).emit('call:accepted', {
      callSession: session
    });
  }

  res.status(200).json({
    success: true,
    message: 'Call accepted',
    data: { callSession: session }
  });
});

export const rejectCall = asyncHandler(async (req, res) => {
  const session = await rejectCallSession(req.user, req.validated.params.id);
  const io = req.app.get('io');
  if (io) {
    for (const uid of [session.caller._id.toString(), session.callee._id.toString()]) {
      io.to(`user:${uid}`).emit('call:rejected', { callSession: session });
    }
  }

  res.status(200).json({
    success: true,
    message: 'Call rejected',
    data: { callSession: session }
  });
});

export const endCall = asyncHandler(async (req, res) => {
  const session = await endCallSession(
    req.user,
    req.validated.params.id,
    req.validated?.body?.reason || 'ended'
  );
  const io = req.app.get('io');
  if (io) {
    for (const uid of [session.caller._id.toString(), session.callee._id.toString()]) {
      io.to(`user:${uid}`).emit('call:ended', { callSession: session });
    }
  }

  res.status(200).json({
    success: true,
    message: 'Call ended',
    data: { callSession: session }
  });
});
