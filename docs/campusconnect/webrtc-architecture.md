# CampusConnect WebRTC Audio & Video Architecture

## 1. Overview

CampusConnect implements authenticated 1-to-1 peer-to-peer WebRTC audio and video calling integrated directly inside CampusCore (`http://localhost:5173/campusconnect`) and supported on both desktop browsers and mobile browsers.

- **Signalling Transport:** Authenticated Socket.IO over same-origin `/campusconnect/socket.io/*` (or `/socket.io/*` in standalone deployments)
- **Call Persistence:** MongoDB `cc_call_sessions` (`CallSession`) + call history logs (`cc_messages` `messageType: 'call_log'`)
- **Media Transport:** Direct WebRTC `RTCPeerConnection` (peer-to-peer via STUN on local/permissive networks, relayed via TURN across symmetric NATs/firewalls)
- **Privacy Guarantee:** Audio and video media never pass through CampusCore/CampusConnect Node servers unless relayed encrypted through configured TURN infrastructure; zero media recording occurs.

## 2. Signalling & Media Flow

```text
Caller                          Socket.IO Server (5200)                      Callee
  |                                       |                                     |
  |-- call:initiate {conversationId} ---->| Validates DM & 6-role RBAC          |
  |                                       | Checks callerBusy & calleeBusy      |
  |                                       | Creates CallSession (ringing)       |
  |<-- ack {callSession, recipientOnline}-|-- call:incoming {callSession} ----->|
  |                                       |                                     |
  |                                       |<-- call:accept {callId} ------------| Acquires media
  |   Acquires media + RTCPeerConnection  |<-- emits call:accepted -------------| Creates RTCPeerConnection
  |<-- receives call:accepted ------------|                                     |
  |                                       |                                     |
  |-- call:offer {callId, offer} -------->| Validates active CallSession        |
  |                                       |-- call:offer ---------------------->| Sets remoteDesc + flushes ICE
  |                                       |<-- call:answer {callId, answer} ----| Creates SDP answer
  |<-- receives call:answer --------------|                                     | Sets remoteDesc + flushes ICE
  |                                       |                                     |
  |<== call:ice-candidate (bidirectional) =====================================>| ICE candidate trickle
  |                                       |                                     |
  |   connected when pc.connectionState / iceConnectionState === 'connected'    |
  |   reconnecting -> caller triggers ICE restart offer on 'disconnected'       |
  |                                       |                                     |
  |-- call:end {callId} ----------------->| Computes durationSeconds & logs --->| Receives call:ended
```

## 3. Call Lifecycle States

- **`CcCallSession` Backend States:** `ringing`, `accepted`, `rejected`, `ended`, `missed`, `failed`, `busy`, `cancelled`.
- **Client UI Connection Phases:** `initiating`, `ringing`, `connecting`, `connected`, `reconnecting`, `rejected`, `busy`, `missed`, `failed`, `ended`, `cancelled`.
- **Media-Backed `connected` Rule:** UI never switches to `connected` merely on `call:accept`; it transitions to `connected` only when `RTCPeerConnection.connectionState === 'connected'` or `iceConnectionState` reaches `'connected'` / `'completed'`.

## 4. PeerConnection, ICE Queueing & Recovery

1. **One `RTCPeerConnection` per `callId`:** Deduplicated by `activeCallIdRef` so React `StrictMode` or re-renders never spawn duplicate connections, offers, or answers.
2. **Pre-Description Candidate Queueing:** Trickled ICE candidates arriving before `setRemoteDescription` are buffered in `pendingIceRef` and flushed deterministically via `flushPendingIceCandidates()`.
3. **Track Binding:** `attachTrackSafely()` supports both `event.streams[0]` and standalone `event.track`; `CallOverlay` binds `.srcObject` via `useEffect` whenever `<video>`/`<audio>` mounts or `streamRevision` increments.
4. **Network Recovery:** When ICE/connection state transitions to `'disconnected'`, UI enters `'reconnecting'` and the caller issues a single `{ iceRestart: true }` SDP offer.
5. **Cleanup:** Closing tracks (`localStream` + `remoteStream`), detaching handlers, stopping `getStats()` intervals, closing `RTCPeerConnection`, and auto-finalizing lingering sessions on user disconnect (after a 12s reconnection grace period) or immediate `logout`.

## 5. Mobile Browser Compatibility & Limitations

- Full-screen responsive `100dvh` call modal on screens `<= 780px` using safe-area insets (`env(safe-area-inset-top)` / `env(safe-area-inset-bottom)`), touch-friendly `44px+` controls, `playsInline` attributes, and front/rear `facingMode` camera switching where multi-camera devices are exposed.
- **Browser Constraints:**
  - `navigator.mediaDevices.getUserMedia()` requires **HTTPS** (or `localhost` in dev).
  - Mobile browsers suspend background tabs and WebSockets when minimized or locked; reliable push-woken incoming calls when the browser app is closed are not possible without native mobile push/CallKit/ConnectionService integration.

## 6. Security & RBAC

- All six active roles (`super_admin`, `admin`, `hod`, `staff`, `student`, `parent`) may call only within already-authorized direct conversations (`assertActiveMembership`). Blocked conversations return `403 CONVERSATION_BLOCKED`.
- `principal` and inactive users are rejected across REST, Socket.IO handshake, and signalling events.
- Signalling payloads (`call:offer`, `call:answer`, `call:ice-candidate`) validate active participant identity and reject already-terminated calls (`409 INVALID_CALL_STATE`).

## 7. FUTURE MOBILE CLIENT (Flutter Reuse Contract)

When Flutter mobile development begins in a dedicated future phase:
- Authenticate using CampusCore access tokens (`issuer: 'campuscore'`) via Bearer auth on REST `/api/calls/*` and Socket.IO handshake `auth: { token }`.
- Reuse the exact same `CcCallSession` schema, `/api/calls/ice-servers` STUN/TURN endpoint, and Socket.IO `call:initiate`, `call:incoming`, `call:accept`, `call:accepted`, `call:reject`, `call:busy`, `call:offer`, `call:answer`, `call:ice-candidate`, and `call:end` events from a Flutter WebRTC client (`flutter_webrtc` + `socket_io_client`) with zero duplicate backend services.
