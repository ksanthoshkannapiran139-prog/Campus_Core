import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddMembersModal } from '../components/AddMembersModal.jsx';
import { CallOverlay } from '../components/CallOverlay.jsx';
import { ChatMainPane } from '../components/ChatMainPane.jsx';
import { CreateGroupModal } from '../components/CreateGroupModal.jsx';
import { LeftSidebar } from '../components/LeftSidebar.jsx';
import { NewConversationModal } from '../components/NewConversationModal.jsx';
import { RightInfoPanel } from '../components/RightInfoPanel.jsx';
import { SettingsModal } from '../components/SettingsModal.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import {
  ccCallsApi,
  ccConversationsApi,
  ccFilesApi,
  ccMessagesApi
} from '../services/ccService.js';
import { createCampusConnectSocket, emitWithAck } from '../services/socketClient.js';
import {
  acquireCallMedia,
  attachTrackSafely,
  flushPendingIceCandidates,
  inspectMediaDevices,
  measureConnectionQuality,
  subscribeMediaDeviceChange
} from '../utils/webrtcUtils.js';
import {
  NON_BLOCKING_CALL_PHASES,
  acceptCallSignalling,
  createInitiatingCallState,
  initiateCallSignalling
} from '../utils/callSignallingFlow.js';

const RING_TIMEOUT_MS = 45000;

export function WorkspacePage({
  embedded = false,
  externalSocket = null,
  externalSocketConnected = false,
  pendingCallAction = null,
  onConsumePendingCallAction = null,
  onWorkspaceCallActiveChange = null
} = {}) {
  const { user, preferences, savePreferences, logout } = useAuth();

  const [conversations, setConversations] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [attachments, setAttachments] = useState([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [mobileView, setMobileView] = useState('list');
  const [socketConnected, setSocketConnected] = useState(Boolean(externalSocket?.connected ?? externalSocketConnected));
  const [typingByConv, setTypingByConv] = useState({});

  const [newDmOpen, setNewDmOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [addMembersOpen, setAddMembersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // WebRTC Call State
  const [callState, setCallState] = useState(null);
  const socketRef = useRef(null);
  const pcRef = useRef(null);
  const activeCallIdRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const pendingIceRef = useRef([]);
  const statsIntervalRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const iceRestartAttemptedRef = useRef(false);
  const offerSentForCallRef = useRef(null);
  const answerSentForCallRef = useRef(null);
  const acceptedCallIdRef = useRef(null);
  const pendingOfferRef = useRef(null);
  const selectedIdRef = useRef(null);
  const callStateRef = useRef(null);
  const mediaInFlightRef = useRef(false);
  const showReadReceiptsRef = useRef(preferences?.showReadReceipts);
  const ringTimeoutRef = useRef(null);
  const handleAcceptCallRef = useRef(null);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    showReadReceiptsRef.current = preferences?.showReadReceipts;
  }, [preferences?.showReadReceipts]);

  useEffect(() => {
    if (!onWorkspaceCallActiveChange) return undefined;
    onWorkspaceCallActiveChange(true);
    return () => onWorkspaceCallActiveChange(false);
  }, [onWorkspaceCallActiveChange]);

  useEffect(() => {
    if (!callState) return undefined;
    return subscribeMediaDeviceChange(async () => {
      const info = await inspectMediaDevices();
      setCallState((prev) =>
        prev
          ? {
              ...prev,
              canSwitchCamera: info.hasMultipleCameras,
              audioOutputs: info.audioOutputs
            }
          : null
      );
    });
  }, [Boolean(callState)]);

  const selectedConversation = useMemo(
    () => conversations.find((c) => c._id === selectedId) || null,
    [conversations, selectedId]
  );

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        (c.name || '').toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q)
    );
  }, [conversations, searchQuery]);

  const cleanupMediaAndPeer = useCallback(() => {
    if (statsIntervalRef.current) {
      clearInterval(statsIntervalRef.current);
      statsIntervalRef.current = null;
    }
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (ringTimeoutRef.current) {
      clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => t.stop());
      remoteStreamRef.current = null;
    }
    pendingIceRef.current = [];
    activeCallIdRef.current = null;
    iceRestartAttemptedRef.current = false;
    offerSentForCallRef.current = null;
    answerSentForCallRef.current = null;
    acceptedCallIdRef.current = null;
    pendingOfferRef.current = null;
    mediaInFlightRef.current = false;
  }, []);

  useEffect(() => {
    if (ringTimeoutRef.current) {
      clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    if (callState?.role === 'caller' && callState?.phase === 'ringing' && callState?.callId) {
      const ringingCallId = callState.callId;
      ringTimeoutRef.current = setTimeout(async () => {
        ringTimeoutRef.current = null;
        if (callStateRef.current?.callId !== ringingCallId || callStateRef.current?.phase !== 'ringing') {
          return;
        }
        if (socketRef.current?.connected) {
          await emitWithAck(socketRef.current, 'call:end', {
            callId: ringingCallId,
            reason: 'missed'
          }).catch(() => {});
        }
        cleanupMediaAndPeer();
        setCallState((prev) =>
          prev && prev.callId === ringingCallId
            ? {
                ...prev,
                phase: 'missed',
                connectionLabel: 'No answer',
                error: 'Recipient did not answer the call.'
              }
            : prev
        );
      }, RING_TIMEOUT_MS);
    }
    return () => {
      if (ringTimeoutRef.current) {
        clearTimeout(ringTimeoutRef.current);
        ringTimeoutRef.current = null;
      }
    };
  }, [callState?.role, callState?.phase, callState?.callId, cleanupMediaAndPeer]);

  const createPeerConnection = useCallback(
    async ({ callId, callType, facingMode = 'user', isCaller = false }) => {
      if (pcRef.current && activeCallIdRef.current === callId) {
        const iceConfig = await ccCallsApi.getIceServers();
        return { pc: pcRef.current, iceConfig, hasMultipleCameras: Boolean(callStateRef.current?.canSwitchCamera), audioOutputs: callStateRef.current?.audioOutputs || [] };
      }
      if (pcRef.current && activeCallIdRef.current !== callId) {
        cleanupMediaAndPeer();
      }

      const iceConfig = await ccCallsApi.getIceServers().catch(() => ({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
        warning: ''
      }));
      let stream = localStreamRef.current;
      let hasMultipleCameras = false;
      let audioOutputs = [];

      if (!stream || stream.getTracks().every((t) => t.readyState === 'ended')) {
        if (mediaInFlightRef.current) {
          throw new Error('Media permission request already in progress.');
        }
        mediaInFlightRef.current = true;
        try {
          const acquired = await acquireCallMedia({
            callType,
            facingMode,
            onTrackEnded: () => {
              setCallState((prev) =>
                prev ? { ...prev, error: 'A local media device disconnected during the call.' } : null
              );
            }
          });
          stream = acquired.stream;
          hasMultipleCameras = acquired.hasMultipleCameras;
          audioOutputs = acquired.audioOutputs;
        } finally {
          mediaInFlightRef.current = false;
        }
      }

      localStreamRef.current = stream;
      activeCallIdRef.current = callId;
      iceRestartAttemptedRef.current = false;

      const pc = new RTCPeerConnection({ iceServers: iceConfig.iceServers });
      pcRef.current = pc;

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      pc.ontrack = (event) => {
        if (attachTrackSafely(event, remoteStream)) {
          setCallState((prev) =>
            prev ? { ...prev, streamRevision: (prev.streamRevision || 0) + 1 } : null
          );
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && socketRef.current?.connected) {
          socketRef.current.emit('call:ice-candidate', {
            callId,
            candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate
          });
        }
      };

      const syncConnectionHealth = async () => {
        const conn = pc.connectionState;
        const ice = pc.iceConnectionState;

        if (conn === 'connected' || ice === 'connected' || ice === 'completed') {
          if (reconnectTimerRef.current) {
            clearTimeout(reconnectTimerRef.current);
            reconnectTimerRef.current = null;
          }
          iceRestartAttemptedRef.current = false;
          setCallState((prev) =>
            prev
              ? {
                  ...prev,
                  phase: 'connected',
                  connectedAt: prev.connectedAt || Date.now(),
                  connectionLabel: 'Connected'
                }
              : null
          );
          if (!statsIntervalRef.current) {
            statsIntervalRef.current = setInterval(async () => {
              const qualityLabel = await measureConnectionQuality(pc);
              if (qualityLabel) {
                setCallState((prev) => (prev ? { ...prev, qualityLabel } : null));
              }
            }, 4000);
          }
        } else if (conn === 'disconnected' || ice === 'disconnected') {
          setCallState((prev) =>
            prev
              ? {
                  ...prev,
                  phase: 'reconnecting',
                  connectionLabel: 'Reconnecting...'
                }
              : null
          );
          if (isCaller && !iceRestartAttemptedRef.current && socketRef.current?.connected) {
            iceRestartAttemptedRef.current = true;
            try {
              const restartOffer = await pc.createOffer({ iceRestart: true });
              await pc.setLocalDescription(restartOffer);
              socketRef.current.emit('call:offer', { callId, offer: restartOffer });
            } catch {
              // ignore restart race
            }
          }
        } else if (conn === 'failed' || ice === 'failed') {
          if (statsIntervalRef.current) {
            clearInterval(statsIntervalRef.current);
            statsIntervalRef.current = null;
          }
          setCallState((prev) =>
            prev
              ? {
                  ...prev,
                  phase: 'failed',
                  connectionLabel: 'Connection failed',
                  error: iceConfig.warning
                    ? 'Peer connection failed. Cross-network calls require a configured TURN relay server.'
                    : 'Peer connection failed due to network restrictions.'
                }
              : null
          );
        } else if (ice === 'checking' || conn === 'connecting') {
          setCallState((prev) =>
            prev && prev.phase !== 'connected'
              ? { ...prev, phase: 'connecting', connectionLabel: 'Connecting...' }
              : prev
          );
        }
      };

      pc.oniceconnectionstatechange = syncConnectionHealth;
      pc.onconnectionstatechange = syncConnectionHealth;

      setCallState((prev) =>
        prev ? { ...prev, streamRevision: (prev.streamRevision || 0) + 1 } : null
      );

      return { pc, iceConfig, hasMultipleCameras, audioOutputs };
    },
    [cleanupMediaAndPeer]
  );

  const loadConversations = useCallback(async () => {
    const res = await ccConversationsApi.list({ limit: 50 });
    setConversations(res.items);
  }, []);

  const loadConversationContent = useCallback(
    async (convId) => {
      if (!convId) return;
      setLoadingMessages(true);
      try {
        const [msgRes, attRes] = await Promise.all([
          ccMessagesApi.list(convId, { limit: 30 }),
          ccFilesApi.list(convId, { limit: 24 })
        ]);
        setMessages(msgRes.items);
        setHasMoreMessages(Boolean(msgRes.meta?.hasNextPage));
        setAttachments(attRes.items);

        if (preferences?.showReadReceipts !== false && msgRes.items.length > 0) {
          const lastMsg = msgRes.items[msgRes.items.length - 1];
          await ccMessagesApi.markRead(convId, lastMsg._id).catch(() => {});
          setConversations((prev) =>
            prev.map((c) => (c._id === convId ? { ...c, unreadCount: 0 } : c))
          );
        }
      } finally {
        setLoadingMessages(false);
      }
    },
    [preferences?.showReadReceipts]
  );

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (selectedId) {
      loadConversationContent(selectedId);
    }
  }, [selectedId, loadConversationContent]);

  useEffect(() => {
    const isExternal = Boolean(externalSocket);
    const socket = externalSocket || createCampusConnectSocket();
    socketRef.current = socket;
    setSocketConnected(Boolean(socket.connected));

    const listeners = [];
    const on = (event, handler) => {
      listeners.push([event, handler]);
      socket.on(event, handler);
    };

    on('connect', () => setSocketConnected(true));
    on('disconnect', () => setSocketConnected(false));

    on('presence:snapshot', ({ onlineUserIds = [] }) => {
      const onlineSet = new Set(onlineUserIds);
      setConversations((prev) =>
        prev.map((conv) => ({
          ...conv,
          peer: conv.peer ? { ...conv.peer, isOnline: onlineSet.has(conv.peer.id) } : null,
          members: (conv.members || []).map((m) => ({ ...m, isOnline: onlineSet.has(m.id) }))
        }))
      );
    });

    on('presence:update', ({ userId, isOnline }) => {
      setConversations((prev) =>
        prev.map((conv) => ({
          ...conv,
          peer: conv.peer?.id === userId ? { ...conv.peer, isOnline } : conv.peer,
          members: (conv.members || []).map((m) => (m.id === userId ? { ...m, isOnline } : m))
        }))
      );
    });

    on('conversation:created', ({ conversation }) => {
      setConversations((prev) => {
        if (prev.some((c) => c._id === conversation._id)) return prev;
        return [conversation, ...prev];
      });
      socket.emit('conversation:join', { conversationId: conversation._id });
    });

    on('conversation:updated', ({ conversation }) => {
      setConversations((prev) => prev.map((c) => (c._id === conversation._id ? conversation : c)));
    });

    on('conversation:member_removed', ({ conversationId, removedUserId, conversation }) => {
      if (removedUserId === user?.id) {
        setConversations((prev) => prev.filter((c) => c._id !== conversationId));
        if (selectedIdRef.current === conversationId) {
          setSelectedId(null);
          setMessages([]);
        }
      } else if (conversation) {
        setConversations((prev) => prev.map((c) => (c._id === conversationId ? conversation : c)));
      }
    });

    on('message:new', ({ conversationId, message }) => {
      const isCurrent = selectedIdRef.current === conversationId;
      const senderId = message.sender?._id?.toString() || message.sender?.toString();

      if (senderId !== user?.id) {
        socket.emit('receipt:delivered', { messageId: message._id });
        if (isCurrent && showReadReceiptsRef.current !== false) {
          socket.emit('receipt:read', { conversationId, lastReadMessageId: message._id });
        }
      }

      if (isCurrent) {
        setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
      }

      setConversations((prev) => {
        const updated = prev.map((c) => {
          if (c._id !== conversationId) return c;
          return {
            ...c,
            lastMessage: {
              messageId: message._id,
              text: message.text || 'Shared an attachment',
              sender: senderId,
              senderName: message.sender?.name || '',
              messageType: message.messageType,
              sentAt: message.createdAt
            },
            lastMessageAt: message.createdAt,
            unreadCount: isCurrent || senderId === user?.id ? 0 : (c.unreadCount || 0) + 1
          };
        });
        return updated.sort((a, b) => new Date(b.lastMessageAt) - new Date(a.lastMessageAt));
      });
    });

    on('message:updated', ({ conversationId, message }) => {
      if (selectedIdRef.current === conversationId) {
        setMessages((prev) => prev.map((m) => (m._id === message._id ? message : m)));
      }
    });

    on('message:deleted', ({ conversationId, messageId, deletedAt }) => {
      if (selectedIdRef.current === conversationId) {
        setMessages((prev) =>
          prev.map((m) =>
            m._id === messageId ? { ...m, deletedAt, text: 'This message was deleted', attachments: [] } : m
          )
        );
      }
    });

    on('receipt:delivered', ({ conversationId, messageId, userId, deliveredAt }) => {
      if (selectedIdRef.current === conversationId) {
        setMessages((prev) =>
          prev.map((m) =>
            m._id === messageId && !(m.deliveredTo || []).some((d) => d.user === userId)
              ? { ...m, deliveredTo: [...(m.deliveredTo || []), { user: userId, deliveredAt }] }
              : m
          )
        );
      }
    });

    on('receipt:read', ({ conversationId, userId, readAt }) => {
      if (selectedIdRef.current === conversationId) {
        setMessages((prev) =>
          prev.map((m) =>
            !(m.readBy || []).some((r) => r.user === userId)
              ? { ...m, readBy: [...(m.readBy || []), { user: userId, readAt }] }
              : m
          )
        );
      }
    });

    on('typing:start', ({ conversationId, userId, userName }) => {
      if (userId === user?.id) return;
      setTypingByConv((prev) => {
        const current = prev[conversationId] || {};
        return { ...prev, [conversationId]: { ...current, [userId]: userName } };
      });
    });

    on('typing:stop', ({ conversationId, userId }) => {
      setTypingByConv((prev) => {
        const current = { ...(prev[conversationId] || {}) };
        delete current[userId];
        return { ...prev, [conversationId]: current };
      });
    });

    // WebRTC call listeners
    on('call:incoming', ({ callSession }) => {
      if (!callSession?._id) return;
      console.info('[CampusConnect WebRTC]', {
        callId: callSession._id,
        event: 'call:incoming_received',
        recipientId: user?.id
      });
      if (socket.connected) {
        socket.emit('call:incoming:ack', { callId: callSession._id });
      }
      const active = callStateRef.current;
      if (active?.callId && active.callId !== callSession._id && !NON_BLOCKING_CALL_PHASES.includes(active.phase)) {
        socket.emit('call:busy', { callId: callSession._id });
        return;
      }
      setCallState({
        callId: callSession._id,
        role: 'callee',
        conversationId: callSession.conversation,
        callType: callSession.callType,
        peerName: callSession.caller?.name || 'CampusCore User',
        phase: 'incoming',
        connectionLabel: 'Incoming call',
        micMuted: false,
        camOff: false,
        facingMode: 'user',
        canSwitchCamera: false,
        audioOutputs: [],
        streamRevision: 0
      });
    });

    on('call:accepted', async ({ callSession }) => {
      console.info('[CampusConnect WebRTC]', { callId: callSession?._id, event: 'call:accepted' });
      acceptedCallIdRef.current = callSession._id;
      setCallState((prev) =>
        prev
          ? {
              ...prev,
              callId: callSession._id,
              phase: 'connecting',
              connectionLabel: 'Requesting media...',
              error: ''
            }
          : null
      );
      try {
        const { pc, iceConfig, hasMultipleCameras, audioOutputs } = await createPeerConnection({
          callId: callSession._id,
          callType: callSession.callType,
          isCaller: true
        });
        setCallState((prev) =>
          prev
            ? {
                ...prev,
                callId: callSession._id,
                phase: prev.phase === 'connected' ? 'connected' : 'connecting',
                connectionLabel: prev.phase === 'connected' ? 'Connected' : 'Connecting peer media...',
                turnWarning: iceConfig.warning,
                canSwitchCamera: hasMultipleCameras,
                audioOutputs
              }
            : null
        );
        if (offerSentForCallRef.current !== callSession._id) {
          offerSentForCallRef.current = callSession._id;
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await emitWithAck(socket, 'call:offer', {
            callId: callSession._id,
            offer: { type: offer.type, sdp: offer.sdp }
          });
        }
      } catch (err) {
        offerSentForCallRef.current = null;
        if (socket.connected) {
          socket.emit('call:state', { callId: callSession._id, state: 'peer_media_unavailable' });
        }
        setCallState((prev) =>
          prev
            ? {
                ...prev,
                phase: 'media_unavailable',
                connectionLabel: 'Media unavailable',
                error: err.message
              }
            : null
        );
      }
    });

    on('call:offer', async ({ callId, offer }) => {
      console.info('[CampusConnect WebRTC]', { callId, event: 'call:offer' });
      pendingOfferRef.current = { callId, offer };
      try {
        let pc = pcRef.current;
        if (!pc) {
          const current = callStateRef.current;
          const created = await createPeerConnection({
            callId,
            callType: current?.callType || 'audio',
            isCaller: false
          });
          pc = created.pc;
        }
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        await flushPendingIceCandidates(pc, pendingIceRef.current);
        pendingOfferRef.current = null;
        if (answerSentForCallRef.current !== callId || pc.signalingState === 'have-remote-offer') {
          answerSentForCallRef.current = callId;
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await emitWithAck(socket, 'call:answer', {
            callId,
            answer: { type: answer.type, sdp: answer.sdp }
          });
        }
      } catch (err) {
        if (socket.connected) {
          socket.emit('call:state', { callId, state: 'peer_media_unavailable' });
        }
        setCallState((prev) =>
          prev
            ? {
                ...prev,
                phase: 'media_unavailable',
                connectionLabel: 'Media unavailable',
                error: err.message
              }
            : null
        );
      }
    });

    on('call:state', ({ callId, state } = {}) => {
      const currentCallId = activeCallIdRef.current || callStateRef.current?.callId;
      if (!callId || (currentCallId && callId !== currentCallId)) return;
      if (state === 'peer_media_unavailable') {
        setCallState((prev) =>
          prev && prev.phase !== 'connected'
            ? {
                ...prev,
                connectionLabel: 'Waiting for peer media...',
                error: 'Peer microphone or camera is unavailable — waiting for peer to retry.'
              }
            : prev
        );
      } else if (state === 'peer_media_ready') {
        setCallState((prev) =>
          prev
            ? {
                ...prev,
                connectionLabel: prev.phase === 'connected' ? 'Connected' : 'Connecting peer media...',
                error: ''
              }
            : prev
        );
      }
    });

    on('call:answer', async ({ callId, answer }) => {
      console.info('[CampusConnect WebRTC]', { callId, event: 'call:answer' });
      if (!pcRef.current) return;
      try {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(answer));
        await flushPendingIceCandidates(pcRef.current, pendingIceRef.current);
      } catch (err) {
        setCallState((prev) => (prev ? { ...prev, phase: 'failed', connectionLabel: 'Negotiation failed', error: err.message } : null));
      }
    });

    on('call:ice-candidate', async ({ candidate }) => {
      if (!candidate) return;
      if (pcRef.current?.remoteDescription) {
        try {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // ignore late/invalid ICE candidate
        }
      } else {
        pendingIceRef.current.push(candidate);
      }
    });

    on('call:rejected', ({ callSession } = {}) => {
      const targetCallId = callSession?._id;
      const currentCallId = activeCallIdRef.current || callStateRef.current?.callId;
      if (targetCallId && currentCallId && targetCallId !== currentCallId) return;

      const prevPhase = callStateRef.current?.phase || null;
      console.info('[CampusConnect WebRTC]', {
        callId: targetCallId,
        event: 'call:rejected',
        previousPhase: prevPhase,
        status: callSession?.status,
        reason: callSession?.endReason
      });
      cleanupMediaAndPeer();

      if (callSession?.status === 'busy') {
        setCallState((prev) =>
          prev ? { ...prev, phase: 'busy', connectionLabel: 'Recipient busy', error: 'User is currently on another call.' } : null
        );
        return;
      }
      setCallState(null);
    });

    on('call:ended', ({ callSession } = {}) => {
      const targetCallId = callSession?._id;
      const currentCallId = activeCallIdRef.current || callStateRef.current?.callId;
      if (targetCallId && currentCallId && targetCallId !== currentCallId) return;

      const prevPhase = callStateRef.current?.phase || null;
      console.info('[CampusConnect WebRTC]', {
        callId: targetCallId,
        event: 'call:ended',
        previousPhase: prevPhase,
        nextPhase: null,
        status: callSession?.status,
        reason: callSession?.endReason
      });
      const endedById = callSession?.endedBy?._id?.toString() || callSession?.endedBy?.toString();
      if (socket.connected && targetCallId && endedById !== user?.id) {
        socket.emit('call:end:ack', { callId: targetCallId });
      }
      cleanupMediaAndPeer();
      setCallState(null);
    });

    return () => {
      for (const [event, handler] of listeners) {
        socket.off(event, handler);
      }
      cleanupMediaAndPeer();
      if (!isExternal) {
        socket.disconnect();
      }
    };
  }, [user?.id, externalSocket, createPeerConnection, cleanupMediaAndPeer]);

  async function handleSelectConversation(conv) {
    setSelectedId(conv._id);
    setMobileView('chat');
    socketRef.current?.emit('conversation:join', { conversationId: conv._id });
  }

  async function handleLoadOlder() {
    if (!selectedId || messages.length === 0) return;
    setLoadingMessages(true);
    try {
      const firstId = messages[0]._id;
      const res = await ccMessagesApi.list(selectedId, { limit: 30, before: firstId });
      setMessages((prev) => [...res.items, ...prev]);
      setHasMoreMessages(Boolean(res.meta?.hasNextPage));
    } finally {
      setLoadingMessages(false);
    }
  }

  async function handleSendMessage(convId, payload) {
    const clientMessageId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `msg-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    if (socketRef.current?.connected) {
      await emitWithAck(socketRef.current, 'message:send', {
        conversationId: convId,
        ...payload,
        clientMessageId
      });
    } else {
      const message = await ccMessagesApi.send(convId, { ...payload, clientMessageId });
      setMessages((prev) => [...prev, message]);
    }

    if (payload.attachmentIds?.length) {
      const attRes = await ccFilesApi.list(convId, { limit: 24 });
      setAttachments(attRes.items);
    }
  }

  async function handleStartCall(conv, callType) {
    const existing = callStateRef.current;
    if (existing?.callId && !NON_BLOCKING_CALL_PHASES.includes(existing.phase)) {
      return;
    }

    cleanupMediaAndPeer();
    setCallState(createInitiatingCallState(conv, callType));

    try {
      const result = await initiateCallSignalling({
        socket: socketRef.current,
        conversation: conv,
        callType,
        getIceServers: () => ccCallsApi.getIceServers()
      });
      setCallState(result.callState);
    } catch (err) {
      cleanupMediaAndPeer();
      setCallState({
        callId: null,
        role: 'caller',
        conversationId: conv._id,
        callType,
        peerName: conv.name,
        phase: 'failed',
        connectionLabel: 'Signalling unavailable',
        error: err.message || 'Unable to start call.'
      });
    }
  }

  async function acquireAndNegotiateCallee({ acceptingCallId, callType }) {
    const { pc, iceConfig, hasMultipleCameras, audioOutputs } = await createPeerConnection({
      callId: acceptingCallId,
      callType,
      isCaller: false
    });

    if (pendingOfferRef.current?.callId === acceptingCallId) {
      const pendingOffer = pendingOfferRef.current.offer;
      pendingOfferRef.current = null;
      await pc.setRemoteDescription(new RTCSessionDescription(pendingOffer));
      await flushPendingIceCandidates(pc, pendingIceRef.current);
      if (answerSentForCallRef.current !== acceptingCallId || pc.signalingState === 'have-remote-offer') {
        answerSentForCallRef.current = acceptingCallId;
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await emitWithAck(socketRef.current, 'call:answer', {
          callId: acceptingCallId,
          answer: { type: answer.type, sdp: answer.sdp }
        });
      }
    }

    if (socketRef.current?.connected) {
      socketRef.current.emit('call:state', { callId: acceptingCallId, state: 'peer_media_ready' });
    }

    setCallState((prev) =>
      prev && prev.callId === acceptingCallId
        ? {
            ...prev,
            role: 'callee',
            phase: prev.phase === 'connected' ? 'connected' : 'connecting',
            connectionLabel: prev.phase === 'connected' ? 'Connected' : 'Connecting peer media...',
            turnWarning: iceConfig.warning,
            canSwitchCamera: hasMultipleCameras,
            audioOutputs,
            error: ''
          }
        : prev
    );
  }

  async function handleAcceptCall(overrideState = null) {
    const target = overrideState?.callId ? overrideState : (callStateRef.current || callState);
    if (!target?.callId || target.phase === 'connecting' || target.phase === 'connected') {
      return;
    }
    const acceptingCallId = target.callId;
    console.info('[CampusConnect WebRTC]', { callId: acceptingCallId, event: 'accept_clicked' });

    setCallState((prev) =>
      prev
        ? { ...prev, role: 'callee', phase: 'connecting', connectionLabel: 'Accepting call...', error: '' }
        : {
            callId: acceptingCallId,
            role: 'callee',
            conversationId: target.conversationId,
            callType: target.callType,
            peerName: target.peerName || 'CampusCore User',
            phase: 'connecting',
            connectionLabel: 'Accepting call...',
            micMuted: false,
            camOff: false,
            facingMode: 'user',
            canSwitchCamera: false,
            audioOutputs: [],
            streamRevision: 0,
            error: ''
          }
    );

    try {
      if (acceptedCallIdRef.current !== acceptingCallId) {
        await acceptCallSignalling({ socket: socketRef.current, callId: acceptingCallId });
        acceptedCallIdRef.current = acceptingCallId;
      }
    } catch (err) {
      cleanupMediaAndPeer();
      setCallState((prev) =>
        prev
          ? {
              ...prev,
              role: 'callee',
              phase: 'failed',
              connectionLabel: 'Signalling unavailable',
              error: err.message
            }
          : null
      );
      return;
    }

    setCallState((prev) =>
      prev && prev.callId === acceptingCallId
        ? { ...prev, connectionLabel: 'Requesting media...' }
        : prev
    );

    try {
      await acquireAndNegotiateCallee({ acceptingCallId, callType: target.callType });
    } catch (err) {
      if (socketRef.current?.connected) {
        socketRef.current.emit('call:state', { callId: acceptingCallId, state: 'peer_media_unavailable' });
      }
      setCallState((prev) =>
        prev && prev.callId === acceptingCallId
          ? {
              ...prev,
              role: 'callee',
              phase: 'media_unavailable',
              connectionLabel: 'Media unavailable',
              error: err.message
            }
          : prev
      );
    }
  }

  handleAcceptCallRef.current = handleAcceptCall;

  useEffect(() => {
    if (!pendingCallAction?.callSession?._id || !socketRef.current) return;
    const { callSession, action } = pendingCallAction;
    onConsumePendingCallAction?.();

    if (callSession.conversation) {
      setSelectedId(callSession.conversation);
      setMobileView('chat');
      socketRef.current?.emit('conversation:join', { conversationId: callSession.conversation });
    }

    const nextCallState = {
      callId: callSession._id,
      role: 'callee',
      conversationId: callSession.conversation,
      callType: callSession.callType,
      peerName: callSession.caller?.name || 'CampusCore User',
      phase: 'incoming',
      connectionLabel: 'Incoming call',
      micMuted: false,
      camOff: false,
      facingMode: 'user',
      canSwitchCamera: false,
      audioOutputs: [],
      streamRevision: 0
    };
    setCallState(nextCallState);

    if (action === 'accept') {
      handleAcceptCallRef.current?.(nextCallState);
    }
  }, [pendingCallAction, onConsumePendingCallAction]);

  async function handleRetryMedia() {
    const active = callStateRef.current || callState;
    if (!active) return;
    if (active.role === 'callee' && active.callId) {
      if (acceptedCallIdRef.current !== active.callId) {
        await handleAcceptCall();
        return;
      }
      try {
        setCallState((prev) =>
          prev ? { ...prev, phase: 'connecting', connectionLabel: 'Retrying media...', error: '' } : null
        );
        await acquireAndNegotiateCallee({
          acceptingCallId: active.callId,
          callType: active.callType
        });
      } catch (err) {
        setCallState((prev) =>
          prev ? { ...prev, phase: 'media_unavailable', connectionLabel: 'Media unavailable', error: err.message } : null
        );
      }
      return;
    }
    if (active.role === 'caller' && !active.callId && active.conversationId) {
      const conv = conversations.find((c) => c._id === active.conversationId) || {
        _id: active.conversationId,
        name: active.peerName
      };
      await handleStartCall(conv, active.callType);
      return;
    }
    if (active.role === 'caller' && active.callId) {
      try {
        setCallState((prev) =>
          prev ? { ...prev, phase: 'connecting', connectionLabel: 'Retrying media...', error: '' } : null
        );
        const { pc, iceConfig, hasMultipleCameras, audioOutputs } = await createPeerConnection({
          callId: active.callId,
          callType: active.callType,
          isCaller: true
        });
        offerSentForCallRef.current = active.callId;
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await emitWithAck(socketRef.current, 'call:offer', {
          callId: active.callId,
          offer: { type: offer.type, sdp: offer.sdp }
        });
        if (socketRef.current?.connected) {
          socketRef.current.emit('call:state', { callId: active.callId, state: 'peer_media_ready' });
        }
        setCallState((prev) =>
          prev
            ? {
                ...prev,
                phase: prev.phase === 'connected' ? 'connected' : 'connecting',
                connectionLabel: prev.phase === 'connected' ? 'Connected' : 'Connecting peer media...',
                turnWarning: iceConfig.warning,
                canSwitchCamera: hasMultipleCameras,
                audioOutputs,
                error: ''
              }
            : null
        );
      } catch (err) {
        setCallState((prev) =>
          prev ? { ...prev, phase: 'media_unavailable', connectionLabel: 'Media unavailable', error: err.message } : null
        );
      }
    }
  }

  async function handleRejectCall() {
    if (callState?.callId && socketRef.current?.connected) {
      await emitWithAck(socketRef.current, 'call:reject', { callId: callState.callId }).catch(() => {});
    }
    cleanupMediaAndPeer();
    setCallState(null);
  }

  async function handleCancelCall() {
    if (callState?.callId && socketRef.current?.connected) {
      await emitWithAck(socketRef.current, 'call:cancel', { callId: callState.callId }).catch(() => {});
    }
    cleanupMediaAndPeer();
    setCallState(null);
  }

  async function handleEndCall() {
    const active = callStateRef.current || callState;
    const targetCallId = active?.callId;
    const prevPhase = active?.phase || null;
    const role = active?.role;
    const wasAccepted = targetCallId && acceptedCallIdRef.current === targetCallId;

    console.info('[CampusConnect WebRTC]', {
      callId: targetCallId,
      event: 'end_clicked',
      previousPhase: prevPhase,
      nextPhase: null
    });

    cleanupMediaAndPeer();
    setCallState(null);

    if (targetCallId && socketRef.current?.connected) {
      if (role === 'callee' && prevPhase === 'media_unavailable' && !wasAccepted) {
        await emitWithAck(socketRef.current, 'call:reject', {
          callId: targetCallId,
          reason: 'media_error'
        }).catch(() => {});
      } else {
        await emitWithAck(socketRef.current, 'call:end', {
          callId: targetCallId,
          reason: prevPhase === 'media_unavailable' ? 'media_error' : 'ended'
        }).catch(() => {});
      }
    }
  }

  function handleToggleMic() {
    const tracks = localStreamRef.current?.getAudioTracks() || [];
    const nextMuted = !callState?.micMuted;
    tracks.forEach((t) => {
      t.enabled = !nextMuted;
    });
    setCallState((prev) => (prev ? { ...prev, micMuted: nextMuted } : null));
  }

  function handleToggleCam() {
    const tracks = localStreamRef.current?.getVideoTracks() || [];
    const nextOff = !callState?.camOff;
    tracks.forEach((t) => {
      t.enabled = !nextOff;
    });
    setCallState((prev) => (prev ? { ...prev, camOff: nextOff } : null));
  }

  async function handleSwitchCamera() {
    if (!localStreamRef.current || !pcRef.current) return;
    const nextFacing = callState?.facingMode === 'user' ? 'environment' : 'user';
    try {
      const { stream } = await acquireCallMedia({ callType: 'video', facingMode: nextFacing });
      const newTrack = stream.getVideoTracks()[0];
      stream.getAudioTracks().forEach((t) => t.stop());
      const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && newTrack) {
        await sender.replaceTrack(newTrack);
        localStreamRef.current.getVideoTracks().forEach((t) => {
          t.stop();
          localStreamRef.current.removeTrack(t);
        });
        localStreamRef.current.addTrack(newTrack);
        setCallState((prev) =>
          prev
            ? { ...prev, facingMode: nextFacing, streamRevision: (prev.streamRevision || 0) + 1 }
            : null
        );
      }
    } catch (err) {
      setCallState((prev) => (prev ? { ...prev, error: err.message } : null));
    }
  }

  async function handleSelectAudioOutput(deviceId) {
    if (remoteVideoRef.current && typeof remoteVideoRef.current.setSinkId === 'function') {
      try {
        await remoteVideoRef.current.setSinkId(deviceId);
        setCallState((prev) => (prev ? { ...prev, selectedAudioOutput: deviceId } : null));
      } catch {
        // ignore unsupported sink error
      }
    }
  }

  const activeTypingNames = Object.values(typingByConv[selectedId] || {});

  return (
    <div className={`cc-root ${embedded ? 'cc-embedded' : 'cc-standalone'}`}>
    <div className={`cc-shell ${!showRightPanel || !selectedConversation ? 'no-right-panel' : ''}`}>
      <LeftSidebar
        user={user}
        conversations={filteredConversations}
        selectedId={selectedId}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSelectConversation={handleSelectConversation}
        onOpenNewDm={() => setNewDmOpen(true)}
        onOpenCreateGroup={() => setNewGroupOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onLogout={logout}
        socketConnected={socketConnected}
        mobileHidden={mobileView === 'chat'}
        embedded={embedded}
      />

      <ChatMainPane
        currentUser={user}
        conversation={selectedConversation}
        messages={messages}
        loadingMessages={loadingMessages}
        hasMoreMessages={hasMoreMessages}
        typingUsers={activeTypingNames}
        showRightPanel={showRightPanel}
        onToggleRightPanel={() => setShowRightPanel((p) => !p)}
        onMobileBack={() => setMobileView('list')}
        onLoadOlder={handleLoadOlder}
        onSendMessage={handleSendMessage}
        onEditMessage={async (msgId, nextText) => {
          await ccMessagesApi.edit(msgId, nextText);
        }}
        onDeleteMessage={async (msgId) => {
          await ccMessagesApi.remove(msgId);
        }}
        onUploadAttachment={(convId, file, onPct) => ccFilesApi.upload(convId, file, onPct)}
        onDownloadAttachment={(att) => ccFilesApi.download(att._id, att.originalName)}
        onTypingChange={(convId, active) => {
          socketRef.current?.emit(active ? 'typing:start' : 'typing:stop', { conversationId: convId });
        }}
        onStartAudioCall={(conv) => handleStartCall(conv, 'audio')}
        onStartVideoCall={(conv) => handleStartCall(conv, 'video')}
        mobileHidden={mobileView === 'list'}
      />

      {showRightPanel && selectedConversation && (
        <RightInfoPanel
          currentUser={user}
          conversation={selectedConversation}
          attachments={attachments}
          onClose={() => setShowRightPanel(false)}
          onDownloadAttachment={(att) => ccFilesApi.download(att._id, att.originalName)}
          onToggleMute={async (conv) => {
            const currentlyMuted = Boolean(conv.mutedUntil && new Date(conv.mutedUntil) > new Date());
            const mutedUntil = currentlyMuted
              ? null
              : new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
            await ccConversationsApi.updateSettings(conv._id, { mutedUntil });
            setConversations((prev) =>
              prev.map((c) => (c._id === conv._id ? { ...c, mutedUntil } : c))
            );
          }}
          onToggleBlock={async (conv) => {
            const nextBlocked = !conv.isBlocked;
            await ccConversationsApi.updateSettings(conv._id, { isBlocked: nextBlocked });
            setConversations((prev) =>
              prev.map((c) => (c._id === conv._id ? { ...c, isBlocked: nextBlocked } : c))
            );
          }}
          onAddMembers={() => setAddMembersOpen(true)}
          onRemoveMember={async (convId, uid) => {
            const res = await ccConversationsApi.removeMember(convId, uid);
            setConversations((prev) => prev.map((c) => (c._id === convId ? res.conversation : c)));
          }}
          onToggleOnlyAdminsPost={async (convId, onlyAdminsCanPost) => {
            const res = await ccConversationsApi.updateGroup(convId, { onlyAdminsCanPost });
            setConversations((prev) => prev.map((c) => (c._id === convId ? res.conversation : c)));
          }}
          onLeaveGroup={async (convId) => {
            await ccConversationsApi.leaveGroup(convId);
            setConversations((prev) => prev.filter((c) => c._id !== convId));
            setSelectedId(null);
            setMessages([]);
          }}
        />
      )}

      <NewConversationModal
        open={newDmOpen}
        onClose={() => setNewDmOpen(false)}
        onSelectUser={async (targetUserId) => {
          const res = await ccConversationsApi.createDirect(targetUserId);
          setConversations((prev) => {
            const exists = prev.some((c) => c._id === res.conversation._id);
            return exists ? prev : [res.conversation, ...prev];
          });
          setNewDmOpen(false);
          handleSelectConversation(res.conversation);
        }}
      />

      <CreateGroupModal
        open={newGroupOpen}
        userRole={user?.role}
        onClose={() => setNewGroupOpen(false)}
        onCreate={async (payload) => {
          const res = await ccConversationsApi.createGroup(payload);
          setConversations((prev) => [res.conversation, ...prev]);
          handleSelectConversation(res.conversation);
        }}
      />

      <AddMembersModal
        open={addMembersOpen}
        conversation={selectedConversation}
        onClose={() => setAddMembersOpen(false)}
        onAdd={async (convId, memberIds) => {
          const res = await ccConversationsApi.addMembers(convId, memberIds);
          setConversations((prev) => prev.map((c) => (c._id === convId ? res.conversation : c)));
        }}
      />

      <SettingsModal
        open={settingsOpen}
        preferences={preferences}
        embedded={embedded}
        onClose={() => setSettingsOpen(false)}
        onSave={savePreferences}
      />

      <CallOverlay
        callState={callState}
        localStream={localStreamRef.current}
        remoteStream={remoteStreamRef.current}
        localVideoRef={localVideoRef}
        remoteVideoRef={remoteVideoRef}
        onAccept={() => handleAcceptCall()}
        onReject={handleRejectCall}
        onCancel={handleCancelCall}
        onEnd={handleEndCall}
        onRetryMedia={handleRetryMedia}
        onToggleMic={handleToggleMic}
        onToggleCam={handleToggleCam}
        onSwitchCamera={handleSwitchCamera}
        onSelectAudioOutput={handleSelectAudioOutput}
      />
    </div>
    </div>
  );
}
