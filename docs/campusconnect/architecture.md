# CampusConnect Architecture

> **Parent Ecosystem:** CampusCore (`C:\CampusCore`)
> **Application Type:** Real-time institutional messaging, group communication, private file sharing, and WebRTC audio/video calling
> **Shared Identity & Database:** Reuses CampusCore MongoDB database (`campuscore`) and CampusCore JWT identity (`JWT_ACCESS_SECRET`, `issuer: 'campuscore'`, six active roles only).

## 1. Monorepo Placement & Independence

```text
CampusCore/
├── Client/                      # Existing CampusCore React SPA (port 5173)
├── server/                      # Existing CampusCore Express API (port 5000)
├── apps/
│   └── campusconnect/
│       ├── client/              # Independent React + Vite SPA (port 5174)
│       ├── server/              # Independent Express + Socket.IO server (port 5200)
│       └── README.md
└── docs/
    └── campusconnect/
        ├── architecture.md
        ├── api-reference.md
        ├── socket-events.md
        └── deployment.md
```

CampusConnect ships its own `package.json`, `.env`, Vite production build, and Node/Express + Socket.IO server while sharing the centralized MongoDB database and identity provider.

## 2. Authentication Integration Contract

CampusCore remains the **single source of truth** for users, passwords, and active roles (`super_admin`, `admin`, `hod`, `staff`, `student`, `parent`). Discontinued roles (`principal`) and inactive users (`isActive: false`) are rejected everywhere.

1. **SSO Handoff Launch (Primary Browser Flow):**
   - Authenticated user in CampusCore visits `/campusconnect` (or clicks **CampusConnect** in the CampusCore sidebar).
   - CampusCore calls `POST /api/auth/campusconnect-handoff`, which creates a short-lived (`60s`), single-use, SHA-256 hashed handoff token in `cc_auth_handoffs` and redirects the browser to `${VITE_CAMPUSCONNECT_URL}/auth/callback#handoff=<code>`.
   - Using the URL hash fragment (`#`) avoids leaking codes into HTTP server logs or `Referer` headers.
   - CampusConnect Client immediately strips the hash fragment and calls `POST /api/auth/exchange` on CampusConnect Server.
   - CampusConnect Server atomically consumes the single-use handoff record, verifies `user.isActive === true` and `USER_ROLES.includes(user.role)` in MongoDB `users`, and issues:
     - A CampusConnect access JWT (`issuer: 'campuscore'`, `audience: 'campusconnect-web'`, signed with `JWT_ACCESS_SECRET`).
     - A separate CampusConnect `httpOnly` refresh session cookie (`ccRefreshToken`, `path: '/api/auth'`, persisted hashed in `cc_sessions`), **never touching or exposing CampusCore `refreshTokens`**.
2. **Bearer Token Validation (REST & Socket.IO):**
   - Protected CampusConnect REST endpoints and Socket.IO handshakes accept signed Bearer JWTs with `issuer: 'campuscore'` and `audience` in `['campuscore-web', 'campusconnect-web']`.
   - Every authenticated request re-verifies the user record in MongoDB (`isActive: true`, valid non-discontinued role). Client-supplied user IDs or roles are never trusted.

## 3. Six-Role Communication Authorization Matrix

| Role | Direct Message & Search Scope | Group Creation Scope |
|---|---|---|
| `super_admin` | Any active 6-role user across the institution | `admin`, `department`, `staff`, `class`, `custom` |
| `admin` | Any active 6-role user across the institution | `admin`, `department`, `staff`, `class`, `custom` |
| `hod` | Own department `staff`, own department `students`, verified `parents` of own department students, fellow `hod`, `admin`, `super_admin` | `department`, `staff`, `class`, `custom` (must stay within own department scope) |
| `staff` | Own department `hod` & `staff`, students in assigned sections/subjects or advised sections, verified `parents` of those assigned students, `admin` | `class`, `staff`, `custom` (only scoped permitted participants) |
| `student` | Classmates in own section/batch, staff assigned to own section/subjects/batch or own section advisor, own department `hod`, `admin` | Not allowed to bypass peer/class boundaries (`custom` / `class` only if permitted, or strictly validated to authorized contacts; student group creation disabled by default for institutional safety—`super_admin`/`admin`/`hod`/`staff` create official class/department groups) |
| `parent` | Staff teaching verified linked children's sections/subjects, verified children's department `hod`, `admin` | Cannot create arbitrary groups; communicates in DM or invited class/parent-teacher groups |

> Pending or rejected parent-student mappings (`verificationStatus !== 'verified'`) never grant communication access.

## 4. Database Collections (Existing `campuscore` DB)

CampusConnect adds properly namespaced collections referencing existing `users`, `departments`, `courses`, `batches`, `sections`:

- `cc_conversations`: Direct pairs (`directPairKey` unique sparse index) and Group metadata (`type`, `groupCategory`, `department`, `section`, `batch`, `onlyAdminsCanPost`, `lastMessage`, `lastMessageAt`).
- `cc_conversation_members`: Per-user membership (`conversation` + `user` unique index, `role: owner|admin|member`, `unreadCount`, `lastReadAt`, `lastReadMessage`, `mutedUntil`, `isBlocked`, `isActive`).
- `cc_messages`: Persisted messages (`conversation`, `sender`, `clientMessageId` idempotency key, `messageType`, `text`, `attachments[]`, `replyTo`, `deliveredTo[]`, `readBy[]`, `editedAt`, `deletedAt`).
- `cc_message_attachments`: Private attachment metadata (`conversation`, `message`, `uploadedBy`, `originalName`, `extension`, `mimeType`, `sizeBytes`, `sha256`, `storageProvider`, `storageKey` excluded from API responses).
- `cc_call_sessions`: 1-to-1 WebRTC audio/video call state (`caller`, `callee`, `conversation`, `callType`, `status`, `startedAt`, `answeredAt`, `endedAt`, `durationSeconds`).
- `cc_auth_handoffs` & `cc_sessions`: Short-lived single-use SSO handoff codes and isolated CampusConnect refresh sessions (TTL-indexed).
- `cc_user_preferences`: Per-user communication preferences (`muteNotifications`, `showReadReceipts`, `showOnlineStatus`).

## 5. Real-Time Engine, WebRTC & Notifications

- **Socket.IO:** Enforces JWT + MongoDB active-user verification during `io.use(...)` handshake, joins personal room `user:<userId>`, and validates active `ConversationMember` membership before every `conversation:join`, `typing:*`, `message:*`, `receipt:*`, and `call:*` event.
- **WebRTC:** Uses Socket.IO only for authenticated signalling (`call:initiate`, `call:accept`, `call:reject`, `call:offer`, `call:answer`, `call:ice-candidate`, `call:end`). Media flows peer-to-peer (or via configured TURN relay). Production cross-network calls require configuring `CC_TURN_URLS`, `CC_TURN_USERNAME`, and `CC_TURN_CREDENTIAL`.
- **Notifications:** Reuses existing CampusCore `notifications` collection (`cc_direct_message`, `cc_group_message`, `cc_group_invitation`, `cc_incoming_call`, `cc_missed_call`) with `eventKey` deduplication and `targetRoute: '/campusconnect'`.
