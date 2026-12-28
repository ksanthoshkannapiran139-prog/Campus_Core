# CampusConnect REST API Reference

Base URL: `<VITE_CC_API_URL>` (default `http://localhost:5200/api`).
All protected endpoints require `Authorization: Bearer <accessToken>` issued with `issuer: 'campuscore'`.
All responses return `{ success, message, data, meta? }`.

## Health

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Returns service & MongoDB connection state (`200` healthy / `503` unhealthy) |

## Authentication & Preferences

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/exchange` | Handoff / Bearer | Consumes single-use CampusCore handoff code (`body.handoffCode`) or Bearer token, sets `ccRefreshToken` `httpOnly` cookie, returns `{ user, accessToken }` |
| `POST` | `/api/auth/refresh` | Cookie | Rotates CampusConnect `ccRefreshToken` cookie (`cc_sessions`) and returns `{ user, accessToken }` |
| `POST` | `/api/auth/logout` | Cookie | Revokes current CampusConnect refresh session and clears cookie |
| `GET` | `/api/auth/me` | Bearer | Returns active user identity and communication preferences |
| `PATCH` | `/api/auth/preferences` | Bearer | Updates `{ muteNotifications, showReadReceipts, showOnlineStatus, desktopAlerts }` |

> Note: CampusCore server also exposes `POST /api/auth/campusconnect-handoff` (`authenticate`) to generate the 60s single-use SSO handoff code.

## Contacts & Conversations

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/conversations/users/search` | Bearer | Role- and scope-filtered search (`q`, `role`, `limit`) |
| `GET` | `/api/conversations` | Bearer | Paginated user conversations (`page`, `limit`, `type`, `q`) with `unreadCount` & `isOnline` |
| `POST` | `/api/conversations/direct` | Bearer | Creates or retrieves authorized 1-to-1 DM (`{ targetUserId }`) |
| `POST` | `/api/conversations/groups` | Bearer | Creates group (`admin`, `department`, `staff`, `class`, `custom`; restricted to authorized creators & scoped members) |
| `GET` | `/api/conversations/:id` | Bearer | Returns conversation details, active members, and recent attachments |
| `PATCH` | `/api/conversations/:id` | Bearer | Group owner/admin updates `{ name, description, onlyAdminsCanPost, avatarUrl }` |
| `POST` | `/api/conversations/:id/members` | Bearer | Group owner/admin adds authorized `{ memberIds }` |
| `DELETE` | `/api/conversations/:id/members/:userId` | Bearer | Group owner/admin removes member |
| `PATCH` | `/api/conversations/:id/members/:userId/role` | Bearer | Group owner/admin promotes/demotes (`admin` / `member`) |
| `POST` | `/api/conversations/:id/leave` | Bearer | Active member leaves group (auto-transfers ownership if owner leaves) |
| `PATCH` | `/api/conversations/:id/settings` | Bearer | Updates per-member `{ mutedUntil, isBlocked }` (`isBlocked` only on direct chats) |

## Messages & Receipts

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/conversations/:id/messages` | Bearer | Paginated messages (`page`, `limit`, `before`) |
| `POST` | `/api/conversations/:id/messages` | Bearer | Sends text/attachment/reply message (supports idempotent `clientMessageId`) |
| `POST` | `/api/conversations/:id/read` | Bearer | Marks conversation read up to `lastReadMessageId` and resets unread count |
| `POST` | `/api/messages/:id/delivered` | Bearer | Records delivery acknowledgement for authenticated participant |
| `PATCH` | `/api/messages/:id` | Bearer | Sender edits own non-deleted message |
| `DELETE` | `/api/messages/:id` | Bearer | Soft-deletes message (sender or group admin/owner) |

## Private File Sharing

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/conversations/:id/attachments` | Bearer | Multipart `file` upload validated by extension, MIME, magic signature / OOXML inspection & size limit |
| `GET` | `/api/conversations/:id/attachments` | Bearer | Lists conversation attachments filtered by `kind` (`all`, `image`, `pdf`, `document`, `audio`) |
| `GET` | `/api/files/:id/download` | Bearer | Streams private attachment after verifying conversation membership (`no-store`, `nosniff`) |

## WebRTC Call Sessions

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/calls/ice-servers` | Bearer | Returns configured STUN/TURN ICE servers and TURN readiness warning if unconfigured |
| `GET` | `/api/calls` | Bearer | Lists user's paginated call history (`page`, `limit`, `conversationId`) |
| `POST` | `/api/calls` | Bearer | Starts 1-to-1 `audio` or `video` ringing call session |
| `POST` | `/api/calls/:id/accept` | Bearer | Callee accepts ringing call |
| `POST` | `/api/calls/:id/reject` | Bearer | Participant rejects/cancels ringing call |
| `POST` | `/api/calls/:id/end` | Bearer | Ends call, computes `durationSeconds`, and logs `call_log` message |
