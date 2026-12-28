import { emitWithAck } from '../services/socketClient.js';

export const NON_BLOCKING_CALL_PHASES = [
  'ended',
  'rejected',
  'missed',
  'failed',
  'busy',
  'cancelled',
  'error',
  'media_unavailable'
];

export function createInitiatingCallState(conversation, callType) {
  return {
    callId: null,
    role: 'caller',
    conversationId: conversation._id,
    callType,
    peerName: conversation.name || 'CampusCore User',
    phase: 'initiating',
    connectionLabel: 'Starting call...',
    micMuted: false,
    camOff: false,
    facingMode: 'user',
    canSwitchCamera: false
  };
}

/**
 * Initiates a CampusConnect call strictly through authenticated signalling.
 * Intentionally does NOT acquire local microphone/camera media here so missing
 * or blocked caller hardware never prevents `call:incoming` delivery to the recipient.
 */
export async function initiateCallSignalling({ socket, conversation, callType, getIceServers }) {
  if (!conversation?._id) {
    throw new Error('Select a valid conversation before starting a call.');
  }
  if (!socket || !socket.connected) {
    const err = new Error('Real-time signalling connection is offline. Wait for Live connection and retry.');
    err.code = 'SIGNALLING_UNAVAILABLE';
    throw err;
  }

  const [iceConfig, ackData] = await Promise.all([
    typeof getIceServers === 'function'
      ? getIceServers().catch(() => ({ iceServers: [], warning: '' }))
      : Promise.resolve({ iceServers: [], warning: '' }),
    emitWithAck(socket, 'call:initiate', {
      conversationId: conversation._id,
      callType
    })
  ]);

  const { callSession, recipientOnline, delivered } = ackData || {};
  if (!recipientOnline || delivered === false || callSession?.status === 'missed') {
    return {
      delivered: false,
      callSession: callSession || null,
      callState: {
        callId: callSession?._id || null,
        role: 'caller',
        conversationId: conversation._id,
        callType,
        peerName: conversation.name || 'CampusCore User',
        phase: 'failed',
        connectionLabel: 'Recipient offline',
        turnWarning: iceConfig.warning,
        error: 'Recipient is currently offline or unreachable. A missed-call notification was sent.'
      }
    };
  }

  return {
    delivered: true,
    callSession,
    callState: {
      callId: callSession._id,
      role: 'caller',
      conversationId: conversation._id,
      callType,
      peerName: conversation.name || 'CampusCore User',
      phase: 'ringing',
      connectionLabel: 'Waiting for recipient...',
      turnWarning: iceConfig.warning,
      micMuted: false,
      camOff: false,
      facingMode: 'user',
      canSwitchCamera: false,
      audioOutputs: [],
      streamRevision: 0
    }
  };
}

export async function acceptCallSignalling({ socket, callId }) {
  if (!callId) {
    throw new Error('Missing incoming call identifier.');
  }
  if (!socket || !socket.connected) {
    const err = new Error('Real-time signalling connection is offline.');
    err.code = 'SIGNALLING_UNAVAILABLE';
    throw err;
  }
  return emitWithAck(socket, 'call:accept', { callId });
}
