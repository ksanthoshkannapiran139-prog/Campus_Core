# CampusConnect Call REST & Socket.IO API Reference

All REST endpoints are accessible at `/api/calls/*` (standalone) or `/campusconnect/api/calls/*` (CampusCore same-origin proxy). Authentication via `Authorization: Bearer <accessToken>` (`issuer: 'campuscore'`) is mandatory on every endpoint.

## 1. REST Endpoints

| Method | Endpoint | Description | Responses |
|---|---|---|---|
| `GET` | `/api/calls/ice-servers` | Returns STUN/TURN `iceServers`, `turnConfigured`, and `warning` | `200 OK`, `401` |
| `GET` | `/api/calls` | Paginated call history for authenticated user (`page`, `limit`, `conversationId`) | `200 OK`, `403`, `401` |
| `POST` | `/api/calls` | Initiates `audio` or `video` call in authorized DM (`{ conversationId, callType }`); enforces `CALL_IN_PROGRESS` and `USER_BUSY` | `201 Created`, `400`, `403`, `409` |
| `POST` | `/api/calls/:id/accept` | Recipient accepts `ringing` call | `200 OK`, `403`, `400 INVALID_CALL_STATE` |
| `POST` | `/api/calls/:id/reject` | Participant rejects (`rejected`), cancels (`cancelled`/`missed`), or declines busy (`busy`) | `200 OK`, `403`, `400` |
| `POST` | `/api/calls/:id/end` | Terminates call (`ended`, `missed`, `cancelled`, `failed`), computes `durationSeconds`, creates `call_log` message | `200 OK`, `403`, `404` |

## 2. Socket.IO Signalling Events

Socket path: `/socket.io` (standalone) or `/campusconnect/socket.io` (same-origin proxy). Handshake validates JWT + active MongoDB user + 6-role membership.

| Event | Direction | Payload | Validation & Effect |
|---|---|---|---|
| `call:initiate` | C → S | `{ conversationId, callType }` | Checks DM membership, blocked state, caller & callee busy state; creates session; returns `{ callSession, recipientOnline }`; emits `call:incoming` to callee |
| `call:incoming` | S → C | `{ callSession }` | Delivered to `user:<calleeId>` |
| `call:accept` | C → S | `{ callId }` | Validates callee identity & `ringing` state; emits `call:accepted` to caller |
| `call:accepted` | S → C | `{ callSession }` | Triggers caller WebRTC offer creation |
| `call:reject` | C → S | `{ callId, reason }` | Finalizes as `rejected`, `busy`, `cancelled`, or `missed`; emits `call:rejected` to both |
| `call:busy` | C → S | `{ callId }` | Marks call `busy`; emits `call:rejected` to caller |
| `call:cancel` | C → S | `{ callId }` | Cancels ringing call (`cancelled` + missed notification); emits `call:ended` |
| `call:offer` | C → S → C | `{ callId, offer }` | Requires `offer.type === 'offer'`, `offer.sdp`, and non-terminal participant session |
| `call:answer` | C → S → C | `{ callId, answer }` | Requires `answer.type === 'answer'`, `answer.sdp`, and non-terminal participant session |
| `call:ice-candidate` | C → S → C | `{ callId, candidate }` | Requires valid `candidate` object and active participant session |
| `call:state` | C → S → C | `{ callId, state }` | Relays peer connection/reconnecting status updates |
| `call:end` | C → S → C | `{ callId, reason }` | Finalizes call session & duration; emits `call:ended` to both peers |

## 3. Disconnect & Logout Session Cleanup

- When a user logs out (`POST /api/auth/logout` with Bearer token), any `ringing` or `accepted` `CallSession` for that user is finalized immediately (`reason: 'logout'`) and `call:ended` is emitted to the peer.
- When all sockets for a user disconnect unexpectedly, active calls are cleaned up cleanly after a `12s` Socket.IO reconnection grace window unless the user reconnects within that window.

## 4. FUTURE MOBILE CLIENT

Future Flutter/Dart mobile clients should invoke `call:initiate`, `call:accept`, `call:reject`, `call:busy`, `call:offer`, `call:answer`, `call:ice-candidate`, and `call:end` over Socket.IO with the identical event schemas and call `GET /api/calls/ice-servers` before constructing `RTCPeerConnection`.
