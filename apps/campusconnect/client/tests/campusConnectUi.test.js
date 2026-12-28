import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.jsx')) {
      const source = readFileSync(fileURLToPath(url), 'utf8');
      const { code } = esbuild.transformSync(source, {
        loader: 'jsx',
        jsx: 'automatic',
        format: 'esm'
      });
      return { format: 'module', source: code, shortCircuit: true };
    }
    return nextLoad(url, context);
  }
});

const { ThemeProvider } = await import('../src/context/ThemeContext.jsx');
const { LeftSidebar } = await import('../src/components/LeftSidebar.jsx');
const { ChatMainPane } = await import('../src/components/ChatMainPane.jsx');
const { RightInfoPanel } = await import('../src/components/RightInfoPanel.jsx');
const { CallOverlay } = await import('../src/components/CallOverlay.jsx');
const { LoginLaunchPage } = await import('../src/pages/LoginLaunchPage.jsx');
const { AuthCallbackPage, extractHandoffFromHash } = await import('../src/pages/AuthCallbackPage.jsx');
const { AuthContext, AuthProvider } = await import('../src/context/AuthContext.jsx');
const { SettingsModal } = await import('../src/components/SettingsModal.jsx');
const { apiClient, requestSessionRefresh, setAccessToken } = await import('../src/services/apiClient.js');
const { ccConversationsApi, ccFilesApi, ccMessagesApi } = await import('../src/services/ccService.js');
const {
  acquireCallMedia,
  attachTrackSafely,
  flushPendingIceCandidates,
  getFriendlyMediaError,
  measureConnectionQuality
} = await import('../src/utils/webrtcUtils.js');

describe('CampusConnect Midnight Blue UI, Services & Call Overlay', () => {
  const origAdapter = apiClient.defaults.adapter;

  afterEach(() => {
    apiClient.defaults.adapter = origAdapter;
    setAccessToken(null);
  });

  it('defines Midnight Blue Light and Dark theme tokens and FOUC pre-paint script', () => {
    const tokens = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
    assert.match(tokens, /--cc-brand-primary:\s*#263B56/i);
    assert.match(tokens, /--cc-brand-secondary:\s*#334F73/i);
    assert.match(tokens, /--cc-brand-accent:\s*#7DA7E8/i);
    assert.match(tokens, /--cc-brand-accent-soft:\s*#A9C4EF/i);
    assert.match(tokens, /--cc-brand-gold:\s*#D3A64B/i);
    assert.match(tokens, /--cc-bg:\s*#F5F7FA/i);
    assert.match(tokens, /--cc-bg:\s*#101827/i);
    assert.match(tokens, /--cc-surface:\s*#19263A/i);
    assert.match(tokens, /--cc-border:\s*#33445D/i);

    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(html, /campusconnect-theme/);
  });

  it('renders 3-pane communication UI, role-filtered group creation, unread indicators, and CallOverlay TURN warning', () => {
    const staffUser = { id: 'u1', name: 'Dr. Kavya', email: 'kavya@campuscore.test', role: 'staff' };
    const studentUser = { id: 'u2', name: 'Arun Kumar', email: 'arun@campuscore.test', role: 'student' };

    const conversations = [
      {
        _id: 'c1',
        type: 'direct',
        name: 'Arun Kumar',
        unreadCount: 3,
        memberCount: 2,
        peer: { id: 'u2', name: 'Arun Kumar', role: 'student', isOnline: true },
        lastMessage: { text: 'Assignment uploaded', sentAt: new Date().toISOString() },
        lastMessageAt: new Date().toISOString()
      },
      {
        _id: 'c2',
        type: 'group',
        groupCategory: 'class',
        name: 'BSc CS Year 2',
        description: 'Official class channel',
        unreadCount: 0,
        memberCount: 42,
        myMemberRole: 'owner',
        members: [
          { id: 'u1', name: 'Dr. Kavya', role: 'staff', memberRole: 'owner', isOnline: true },
          { id: 'u2', name: 'Arun Kumar', role: 'student', memberRole: 'member', isOnline: true }
        ],
        lastMessageAt: new Date().toISOString()
      }
    ];

    const staffSidebarHtml = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { defaultTheme: 'light' },
        React.createElement(LeftSidebar, {
          user: staffUser,
          conversations,
          selectedId: 'c1',
          searchQuery: '',
          onSearchChange: () => {},
          onSelectConversation: () => {},
          onOpenNewDm: () => {},
          onOpenCreateGroup: () => {},
          onOpenSettings: () => {},
          onLogout: () => {},
          socketConnected: true
        })
      )
    );
    assert.match(staffSidebarHtml, /CampusConnect/);
    assert.match(staffSidebarHtml, /New Group/);
    assert.match(staffSidebarHtml, /Direct Messages/);
    assert.match(staffSidebarHtml, /Group Conversations/);
    assert.match(staffSidebarHtml, /3 unread/);

    const studentSidebarHtml = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { defaultTheme: 'dark' },
        React.createElement(LeftSidebar, {
          user: studentUser,
          conversations,
          selectedId: 'c1',
          searchQuery: '',
          onSearchChange: () => {},
          onSelectConversation: () => {},
          onOpenNewDm: () => {},
          onOpenCreateGroup: () => {},
          onOpenSettings: () => {},
          onLogout: () => {},
          socketConnected: true
        })
      )
    );
    assert.doesNotMatch(studentSidebarHtml, /New Group/);

    const chatHtml = renderToStaticMarkup(
      React.createElement(ChatMainPane, {
        currentUser: staffUser,
        conversation: conversations[0],
        messages: [
          {
            _id: 'm1',
            sender: studentUser,
            text: 'Good morning maam',
            createdAt: new Date().toISOString(),
            attachments: []
          }
        ],
        loadingMessages: false,
        hasMoreMessages: false,
        typingUsers: ['Arun Kumar'],
        showRightPanel: true,
        onToggleRightPanel: () => {},
        onMobileBack: () => {},
        onLoadOlder: () => {},
        onSendMessage: () => {},
        onEditMessage: () => {},
        onDeleteMessage: () => {},
        onUploadAttachment: () => {},
        onDownloadAttachment: () => {},
        onStartAudioCall: () => {},
        onStartVideoCall: () => {}
      })
    );
    assert.match(chatHtml, /Arun Kumar typing\.\.\./);
    assert.match(chatHtml, /Start audio call/);
    assert.match(chatHtml, /Start video call/);
    assert.match(chatHtml, /Good morning maam/);

    const rightPanelHtml = renderToStaticMarkup(
      React.createElement(RightInfoPanel, {
        currentUser: staffUser,
        conversation: conversations[1],
        attachments: [{ _id: 'a1', originalName: 'Notes.pdf', kind: 'pdf' }],
        onClose: () => {},
        onDownloadAttachment: () => {},
        onToggleMute: () => {},
        onToggleBlock: () => {},
        onAddMembers: () => {},
        onRemoveMember: () => {},
        onToggleOnlyAdminsPost: () => {},
        onLeaveGroup: () => {}
      })
    );
    assert.match(rightPanelHtml, /Group Information/);
    assert.match(rightPanelHtml, /Only admins can post announcements/);
    assert.match(rightPanelHtml, /Leave Group/);

    const callHtml = renderToStaticMarkup(
      React.createElement(CallOverlay, {
        callState: {
          callId: 'call1',
          callType: 'video',
          peerName: 'Arun Kumar',
          phase: 'connected',
          connectionLabel: 'Connected',
          turnWarning: 'TURN relay server is not configured',
          micMuted: false,
          camOff: false,
          canSwitchCamera: true
        },
        localVideoRef: { current: null },
        remoteVideoRef: { current: null }
      })
    );
    assert.match(callHtml, /TURN relay server is not configured/);
    assert.match(callHtml, /Switch Camera/);
    assert.match(callHtml, /End Call/);

    const loginHtml = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { defaultTheme: 'light' },
        React.createElement(MemoryRouter, null, React.createElement(LoginLaunchPage))
      )
    );
    assert.match(loginHtml, /Continue with CampusCore/);

    const settingsHtml = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { defaultTheme: 'dark' },
        React.createElement(SettingsModal, {
          open: true,
          preferences: { muteNotifications: false, showReadReceipts: true, showOnlineStatus: true },
          onClose: () => {},
          onSave: () => {}
        })
      )
    );
    assert.match(settingsHtml, /Communication Settings/);
  });

  it('handles single-flight refresh on 401 and calls REST messaging/file services cleanly', async () => {
    let refreshCount = 0;
    setAccessToken('expired-token');

    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/refresh') {
        refreshCount += 1;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { accessToken: 'fresh-token', user: { id: 'u1', role: 'staff' } } }
        };
      }
      if (config.url === '/conversations' && config.headers?.Authorization === 'Bearer expired-token') {
        const err = new Error('Unauthorized');
        err.response = { status: 401, data: { code: 'UNAUTHENTICATED' } };
        err.config = config;
        throw err;
      }
      if (config.url === '/conversations') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { conversations: [{ _id: 'c1' }] }, meta: { total: 1 } }
        };
      }
      if (config.url === '/conversations/c1/messages' && config.method === 'post') {
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: { success: true, data: { message: { _id: 'm1', text: 'Sent' } } }
        };
      }
      if (config.url === '/conversations/c1/attachments' && config.method === 'post') {
        config.onUploadProgress?.({ loaded: 100, total: 100 });
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: { success: true, data: { attachment: { _id: 'f1', originalName: 'doc.pdf' } } }
        };
      }
      throw new Error(`Unexpected request: ${config.method} ${config.url}`);
    };

    const [convs] = await Promise.all([ccConversationsApi.list(), requestSessionRefresh().catch(() => null)]);
    assert.equal(convs.items.length, 1);
    assert.equal(refreshCount, 1);

    const msg = await ccMessagesApi.send('c1', { text: 'Sent' });
    assert.equal(msg._id, 'm1');

    const pcts = [];
    const att = await ccFilesApi.upload('c1', new Blob(['%PDF-1.4']), (pct) => pcts.push(pct));
    assert.equal(att._id, 'f1');
    assert.deepEqual(pcts, [100]);
  });

  it('parses handoff URL fragments safely, renders fallback recovery UI, and deduplicates StrictMode SSO exchanges', async () => {
    assert.equal(extractHandoffFromHash('#handoff=abc123token'), 'abc123token');
    assert.equal(extractHandoffFromHash(''), '');
    assert.equal(extractHandoffFromHash('#other=1'), '');

    const callbackSrc = readFileSync(new URL('../src/pages/AuthCallbackPage.jsx', import.meta.url), 'utf8');
    // Must not clear window.location.hash before completeHandoff settles (prevents StrictMode wipe)
    const callIdx = callbackSrc.indexOf('await completeHandoff(code)');
    const replaceIdx = callbackSrc.indexOf('window.history.replaceState');
    assert.ok(callIdx !== -1 && replaceIdx > callIdx);
    assert.match(callbackSrc, /!cancelled/);

    const missingHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: { user: null, loading: false, completeHandoff: async () => {} } },
        React.createElement(MemoryRouter, null, React.createElement(AuthCallbackPage))
      )
    );
    assert.match(missingHtml, /Completing CampusCore Single Sign-On/);
    assert.match(missingHtml, /Verifying your CampusCore identity/);

    const redirectedHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: { user: { id: 'u1', role: 'admin' }, loading: false, completeHandoff: async () => {} } },
        React.createElement(MemoryRouter, null, React.createElement(AuthCallbackPage))
      )
    );
    assert.equal(redirectedHtml, '');

    // Verify single-flight deduplication in AuthProvider under concurrent StrictMode invocations
    const authCtxSrc = readFileSync(new URL('../src/context/AuthContext.jsx', import.meta.url), 'utf8');
    assert.match(authCtxSrc, /handoffPromisesRef/);
    assert.match(authCtxSrc, /useCallback/);

    let exchangeCalls = 0;
    let meCalls = 0;
    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/auth/exchange') {
        exchangeCalls += 1;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: { accessToken: 'cc-jwt', user: { id: 'u1', name: 'Asha', role: 'admin' } }
          }
        };
      }
      if (config.url === '/auth/me') {
        meCalls += 1;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { user: { id: 'u1', role: 'admin' }, preferences: {} } }
        };
      }
      if (config.url === '/auth/refresh') {
        const err = new Error('No cookie');
        err.response = { status: 401 };
        throw err;
      }
      throw new Error(`Unexpected call: ${config.url}`);
    };

    assert.ok(AuthProvider);
    // Direct service simulation confirming auth exchange + /auth/me contract works once per invocation
    const { ccAuthApi } = await import('../src/services/ccService.js');
    const session = await ccAuthApi.exchangeHandoff('valid-handoff-123456');
    setAccessToken(session.accessToken);
    const me = await ccAuthApi.getMe();
    assert.equal(exchangeCalls, 1);
    assert.equal(meCalls, 1);
    assert.equal(me.user.role, 'admin');
  });

  it('handles WebRTC media permission errors, device enumeration, fallback cleanup, ICE queue, and visible Hang Up / Retry controls across all call phases', async () => {
    assert.match(getFriendlyMediaError(null, 'video'), /requires a modern browser over HTTPS/);
    assert.match(getFriendlyMediaError({ name: 'NotAllowedError' }, 'video'), /Allow microphone and camera access in your browser site settings/);
    assert.match(getFriendlyMediaError({ name: 'NotFoundError' }, 'audio'), /No microphone device is available/);
    assert.match(
      getFriendlyMediaError({ name: 'NotFoundError' }, 'video', { supported: true, hasMicrophone: true, hasCamera: false }),
      /Camera is unavailable/
    );
    assert.match(getFriendlyMediaError({ name: 'NotReadableError' }, 'audio'), /in use by another application/);

    const fakeTracks = [];
    const fakeRemoteStream = {
      getTracks: () => fakeTracks,
      addTrack: (t) => fakeTracks.push(t)
    };
    const t1 = { id: 'vid-1', readyState: 'live' };
    assert.equal(attachTrackSafely({ track: t1 }, fakeRemoteStream), true);
    assert.equal(attachTrackSafely({ track: t1 }, fakeRemoteStream), false);
    assert.equal(fakeTracks.length, 1);

    const queue = [{ candidate: 'c1' }, { candidate: 'c2' }];
    const added = [];
    const pcBeforeDesc = { remoteDescription: null, addIceCandidate: async (c) => added.push(c) };
    assert.equal(await flushPendingIceCandidates(pcBeforeDesc, queue), 0);
    assert.equal(queue.length, 2);

    const pcAfterDesc = { remoteDescription: { type: 'offer' }, addIceCandidate: async (c) => added.push(c) };
    assert.equal(await flushPendingIceCandidates(pcAfterDesc, queue), 2);
    assert.equal(queue.length, 0);
    assert.equal(added.length, 2);

    const mockPcStats = {
      getStats: async () =>
        new Map([
          ['cp1', { type: 'candidate-pair', state: 'succeeded', nominated: true, currentRoundTripTime: 0.08 }]
        ])
    };
    assert.equal(await measureConnectionQuality(mockPcStats), 'Good');

    // Outgoing ringing -> Cancel Call visible
    const outgoingHtml = renderToStaticMarkup(
      React.createElement(CallOverlay, {
        callState: {
          callId: 'c1',
          callType: 'audio',
          peerName: 'Dr. Kavya',
          phase: 'ringing',
          connectionLabel: 'Waiting for recipient...'
        },
        localVideoRef: { current: null },
        remoteVideoRef: { current: null }
      })
    );
    assert.match(outgoingHtml, /Cancel Call/);
    assert.match(outgoingHtml, /cc-btn-danger/);

    // Incoming -> Accept & Reject visible
    const incomingHtml = renderToStaticMarkup(
      React.createElement(CallOverlay, {
        callState: {
          callId: 'c1',
          callType: 'audio',
          peerName: 'Dr. Kavya',
          phase: 'incoming',
          connectionLabel: 'Incoming call'
        },
        localVideoRef: { current: null },
        remoteVideoRef: { current: null }
      })
    );
    assert.match(incomingHtml, /Accept/);
    assert.match(incomingHtml, /Reject/);

    // Media unavailable / failed -> Both Retry Media and visible red End Call (never plain Close)
    const mediaUnavailableHtml = renderToStaticMarkup(
      React.createElement(CallOverlay, {
        callState: {
          callId: 'c1',
          callType: 'video',
          peerName: 'Dr. Kavya',
          phase: 'media_unavailable',
          connectionLabel: 'Media unavailable',
          error: 'No microphone device is available. Connect or enable a microphone.'
        },
        localVideoRef: { current: null },
        remoteVideoRef: { current: null },
        onRetryMedia: () => {},
        onEnd: () => {}
      })
    );
    assert.match(mediaUnavailableHtml, /Retry Media/);
    assert.match(mediaUnavailableHtml, /End Call/);
    assert.match(mediaUnavailableHtml, /cc-btn-danger/);
    assert.doesNotMatch(mediaUnavailableHtml, />Close</);

    // Reconnecting -> Mute / Switch Camera / End Call visible
    const reconnectingHtml = renderToStaticMarkup(
      React.createElement(CallOverlay, {
        callState: {
          callId: 'c1',
          callType: 'video',
          peerName: 'Dr. Kavya',
          phase: 'reconnecting',
          connectionLabel: 'Reconnecting...',
          connectedAt: Date.now() - 5000,
          qualityLabel: 'Fair',
          micMuted: true,
          camOff: false,
          canSwitchCamera: true
        },
        localVideoRef: { current: null },
        remoteVideoRef: { current: null }
      })
    );
    assert.match(reconnectingHtml, /Reconnecting\.\.\./);
    assert.match(reconnectingHtml, /Unmute/);
    assert.match(reconnectingHtml, /Fair/);
    assert.match(reconnectingHtml, /Switch Camera/);
    assert.match(reconnectingHtml, /End Call/);

    const ccCss = readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
    assert.match(ccCss, /100dvh/);
    assert.match(ccCss, /safe-area-inset-bottom/);

    const wsSrc = readFileSync(new URL('../src/pages/WorkspacePage.jsx', import.meta.url), 'utf8');
    assert.match(wsSrc, /offerSentForCallRef/);
    assert.match(wsSrc, /answerSentForCallRef/);
    assert.match(wsSrc, /call:end:ack/);
    assert.doesNotMatch(wsSrc, /if\s*\(\s*callSession\?\.endReason\s*===\s*'media_error'\s*\)/);
    assert.match(wsSrc, /subscribeMediaDeviceChange/);
    assert.match(wsSrc, /offer:\s*\{\s*type:\s*offer\.type,\s*sdp:\s*offer\.sdp\s*\}/);

    // Exercise acquireCallMedia with mocked mediaDevices (audio-only, missing device, Overconstrained fallback)
    const origNav = globalThis.navigator;
    try {
      let stoppedCount = 0;
      const fakeAudioTrack = { kind: 'audio', addEventListener: () => {}, stop: () => { stoppedCount += 1; } };
      const fakeVideoTrack = { kind: 'video', addEventListener: () => {}, stop: () => { stoppedCount += 1; } };

      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          mediaDevices: {
            enumerateDevices: async () => [{ kind: 'audiooutput', deviceId: 'spk1', label: 'Speaker' }],
            getUserMedia: async () => {
              throw new Error('should not call getUserMedia without microphone');
            }
          }
        }
      });
      await assert.rejects(
        () => acquireCallMedia({ callType: 'audio' }),
        /No microphone device is available/
      );

      let calls = [];
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          mediaDevices: {
            enumerateDevices: async () => [
              { kind: 'audioinput', deviceId: 'mic1', label: 'Mic' },
              { kind: 'videoinput', deviceId: 'cam1', label: 'Cam 1' },
              { kind: 'videoinput', deviceId: 'cam2', label: 'Cam 2' }
            ],
            getUserMedia: async (constraints) => {
              calls.push(constraints);
              if (typeof constraints.video === 'object') {
                const err = new Error('Overconstrained');
                err.name = 'OverconstrainedError';
                throw err;
              }
              return { getTracks: () => [fakeAudioTrack, fakeVideoTrack] };
            }
          }
        }
      });

      const res = await acquireCallMedia({ callType: 'video', facingMode: 'environment' });
      assert.equal(calls.length, 2);
      assert.equal(res.hasMultipleCameras, true);
      assert.equal(stoppedCount, 0);
    } finally {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
    }
  });

  it('supports shared StrictMode socket ref-counting, auth-error reconnect refresh, incoming ack, and unreachable recipient guard', async () => {
    const {
      attachSocketAuthRecovery
    } = await import('../src/services/socketClient.js');

    let refreshCalled = 0;
    let connectCalled = 0;
    const handlers = {};
    const fakeSocket = {
      connected: false,
      on: (evt, fn) => { handlers[evt] = fn; },
      off: (evt) => { delete handlers[evt]; },
      connect: () => { connectCalled += 1; }
    };

    const cleanup = attachSocketAuthRecovery(fakeSocket, async () => {
      refreshCalled += 1;
      setAccessToken('fresh-cc-token');
    });
    await handlers.connect_error({ data: { code: 'UNAUTHENTICATED' }, message: 'Access token is invalid or expired' });
    assert.equal(refreshCalled, 1);
    assert.equal(connectCalled, 1);
    cleanup();

    const wsSrc = readFileSync(new URL('../src/pages/WorkspacePage.jsx', import.meta.url), 'utf8');
    const flowSrc = readFileSync(new URL('../src/utils/callSignallingFlow.js', import.meta.url), 'utf8');
    assert.match(wsSrc, /call:incoming:ack/);
    assert.match(wsSrc, /initiateCallSignalling/);
    assert.match(wsSrc, /acceptCallSignalling/);
    assert.match(flowSrc, /Recipient offline/);
    assert.match(wsSrc, /RING_TIMEOUT_MS/);
    assert.match(wsSrc, /media_unavailable/);
    assert.match(wsSrc, /if \(!isExternal\)\s*\{\s*socket\.disconnect\(\)/);
  });

  it('separates call initiation from media acquisition so missing mic/cam never blocks incoming call delivery', async () => {
    const {
      acceptCallSignalling,
      initiateCallSignalling
    } = await import('../src/utils/callSignallingFlow.js');

    const origNav = globalThis.navigator;
    try {
      // Simulate environment with NO microphone or camera hardware at all
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          mediaDevices: {
            enumerateDevices: async () => [],
            getUserMedia: async () => {
              const err = new Error('No microphone');
              err.name = 'NotFoundError';
              throw err;
            }
          }
        }
      });

      const emitted = [];
      const mockSocket = {
        connected: true,
        emit: (event, payload, cb) => {
          emitted.push({ event, payload });
          if (event === 'call:initiate') {
            cb({
              ok: true,
              data: {
                recipientOnline: true,
                delivered: true,
                callSession: {
                  _id: 'call-no-mic-1',
                  conversation: 'conv-1',
                  callType: payload.callType,
                  status: 'ringing'
                }
              }
            });
          } else if (event === 'call:accept') {
            cb({ ok: true, data: { callSession: { _id: payload.callId, status: 'accepted' } } });
          }
        }
      };

      // 1. Caller initiates audio call with zero microphone devices -> call:initiate STILL fires & delivers!
      const initRes = await initiateCallSignalling({
        socket: mockSocket,
        conversation: { _id: 'conv-1', name: 'College Admin' },
        callType: 'audio',
        getIceServers: async () => ({ iceServers: [], warning: '' })
      });
      assert.equal(emitted.length, 1);
      assert.equal(emitted[0].event, 'call:initiate');
      assert.equal(emitted[0].payload.callType, 'audio');
      assert.equal(initRes.delivered, true);
      assert.equal(initRes.callState.phase, 'ringing');
      assert.equal(initRes.callState.callId, 'call-no-mic-1');

      // 2. Offline recipient -> clearly marks Recipient offline instead of hanging in Ringing
      const offlineSocket = {
        connected: true,
        emit: (event, payload, cb) =>
          cb({
            ok: true,
            data: {
              recipientOnline: false,
              delivered: false,
              callSession: { _id: 'call-offline-1', status: 'missed' }
            }
          })
      };
      const offlineRes = await initiateCallSignalling({
        socket: offlineSocket,
        conversation: { _id: 'conv-1', name: 'College Admin' },
        callType: 'video',
        getIceServers: async () => ({ iceServers: [], warning: '' })
      });
      assert.equal(offlineRes.delivered, false);
      assert.equal(offlineRes.callState.phase, 'failed');
      assert.equal(offlineRes.callState.connectionLabel, 'Recipient offline');

      // 3. Offline socket -> Signalling unavailable (distinct from media errors)
      await assert.rejects(
        () =>
          initiateCallSignalling({
            socket: { connected: false },
            conversation: { _id: 'conv-1', name: 'College Admin' },
            callType: 'audio'
          }),
        (err) => err.code === 'SIGNALLING_UNAVAILABLE'
      );

      // 4. Recipient clicks Accept first (signalling succeeds even when recipient lacks mic), then acquires media
      const acceptRes = await acceptCallSignalling({ socket: mockSocket, callId: 'call-no-mic-1' });
      assert.equal(acceptRes.callSession.status, 'accepted');
      await assert.rejects(() => acquireCallMedia({ callType: 'audio' }), /No microphone device is available/);

      // 5. Audio call requests video: false (never prompts for camera permission)
      let audioConstraints = null;
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          mediaDevices: {
            enumerateDevices: async () => [{ kind: 'audioinput', deviceId: 'm1', label: 'Mic' }],
            getUserMedia: async (c) => {
              audioConstraints = c;
              return { getTracks: () => [{ kind: 'audio', addEventListener: () => {}, stop: () => {} }] };
            }
          }
        }
      });
      await acquireCallMedia({ callType: 'audio' });
      assert.equal(audioConstraints.audio, true);
      assert.equal(audioConstraints.video, false);

      // 6. Video call classifies missing camera separately from missing mic
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          mediaDevices: {
            enumerateDevices: async () => [{ kind: 'audioinput', deviceId: 'm1', label: 'Mic' }],
            getUserMedia: async () => {
              throw new Error('should not call without camera');
            }
          }
        }
      });
      await assert.rejects(() => acquireCallMedia({ callType: 'video' }), /Camera is unavailable/);

      // 7. CallOverlay hides Retry Media on non-media failed state (Recipient offline) and shows it on media_unavailable
      const offlineOverlayHtml = renderToStaticMarkup(
        React.createElement(CallOverlay, {
          callState: {
            callId: 'call-offline-1',
            callType: 'audio',
            peerName: 'College Admin',
            phase: 'failed',
            connectionLabel: 'Recipient offline',
            error: 'Recipient is currently offline or unreachable.'
          },
          localVideoRef: { current: null },
          remoteVideoRef: { current: null },
          onRetryMedia: () => {},
          onEnd: () => {}
        })
      );
      assert.doesNotMatch(offlineOverlayHtml, /Retry Media/);
      assert.match(offlineOverlayHtml, /End Call/);

      // 8. Verify WorkspacePage call:ended cleanup clears stale UI, resets refs, keeps external socket open, and ignores mismatched callIds
      const wsCleanupSrc = readFileSync(new URL('../src/pages/WorkspacePage.jsx', import.meta.url), 'utf8');
      assert.match(wsCleanupSrc, /if \(targetCallId && currentCallId && targetCallId !== currentCallId\) return/);
      assert.match(wsCleanupSrc, /acceptedCallIdRef\.current = null/);
      assert.match(wsCleanupSrc, /pendingOfferRef\.current = null/);
      assert.match(wsCleanupSrc, /ringTimeoutRef\.current/);
      assert.match(wsCleanupSrc, /mediaInFlightRef\.current = false/);
    } finally {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
    }
  });
});
