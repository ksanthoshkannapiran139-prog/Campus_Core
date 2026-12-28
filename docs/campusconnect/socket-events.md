# CampusConnect Socket.IO Real-Time Events

Socket server attaches to the HTTP server on port `5200` (configurable via `PORT`).

## Handshake Authentication

Clients connect with:
- `auth: { token: "<JWT>" }` or `headers: { Authorization: "Bearer <JWT>" }`.
- Server verifies JWT signature, `issuer: 'campuscore'`, audience, `isActive: true`, and active 6-role membership in MongoDB. Unauthenticated, expired, disabled, or `principal` connections are rejected before joining rooms.

## Rooms Managed Server-Side

- `user:<userId>`: Personal room joined automatically upon verified handshake.
- `conversation:<conversationId>`: Joined automatically for active memberships or explicitly via `conversation:join` after `assertActiveMembership(conversationId, user._id)`. Unrelated clients cannot subscribe to arbitrary rooms.

## Client → Server Events (with optional ack callback)

| Event | Payload | Authorization & Behavior |
|---|---|---|
| `conversation:join` | `{ conversationId }` | Validates active membership before `socket.join` |
| `conversation:leave` | `{ conversationId }` | Leaves room |
| `typing:start` | `{ conversationId }` | Validates membership; emits `typing:start` to peers in room |
| `typing:stop` | `{ conversationId }` | Validates membership; emits `typing:stop` to peers in room |
| `message:send` | `{ conversationId, text, attachmentIds, replyTo, clientMessageId }` | Validates membership, persists deduplicated message in MongoDB, emits `message:new` |
| `receipt:delivered` | `{ messageId }` | Validates membership, marks delivered, emits `receipt:delivered` |
| `receipt:read` | `{ conversationId, lastReadMessageId }` | Validates membership, marks read & resets unread counter, emits `receipt:read` |
| `call:initiate` | `{ conversationId, callType }` | Creates `CallSession` for authorized DM partner and emits `call:incoming` to `user:<calleeId>` |
| `call:accept` | `{ callId }` | Validates callee identity, marks `accepted`, notifies caller |
| `call:reject` | `{ callId, reason }` | Validates participant, marks `rejected` / `missed`, notifies both peers |
| `call:offer` | `{ callId, offer }` | Validates call participant + SDP object; relays strictly to peer `user:<peerId>` |
| `call:answer` | `{ callId, answer }` | Validates call participant + SDP object; relays strictly to peer `user:<peerId>` |
| `call:ice-candidate` | `{ callId, candidate }` | Validates call participant + candidate; relays strictly to peer `user:<peerId>` |
| `call:end` | `{ callId, reason }` | Validates participant, finalizes `durationSeconds`, notifies both peers |

## Server → Client Events

- `presence:snapshot` `{ onlineUserIds }`
- `presence:update` `{ userId, isOnline }`
- `conversation:created` `{ conversation }`
- `conversation:updated` `{ conversation }`
- `conversation:member_removed` `{ conversationId, removedUserId, conversation }`
- `message:new` `{ conversationId, message }`
- `message:updated` `{ conversationId, message }`
- `message:deleted` `{ conversationId, messageId, deletedAt }`
- `receipt:delivered` `{ messageId, conversationId, userId, deliveredAt }`
- `receipt:read` `{ conversationId, userId, readAt, lastReadMessageId }`
- `typing:start` `{ conversationId, userId, userName }`
- `typing:stop` `{ conversationId, userId }`
- `call:incoming`, `call:accepted`, `call:rejected`, `call:ended` `{ callSession }`
- `call:offer`, `call:answer`, `call:ice-candidate`
