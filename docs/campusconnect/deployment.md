# CampusConnect Deployment Guide

## Independent Deployment Topology

CampusConnect consists of two independently deployable units inside the CampusCore monorepo:

1. **CampusConnect API + Socket.IO Server** (`apps/campusconnect/server`)
2. **CampusConnect Web SPA** (`apps/campusconnect/client`)

Both connect to the **shared CampusCore MongoDB database** (`campuscore`) and validate **CampusCore JWTs** (`JWT_ACCESS_SECRET`).

## Required Environment Variables

### Server (`apps/campusconnect/server/.env`)

- `NODE_ENV=production`
- `PORT=5200`
- `MONGO_URI=<shared campuscore MongoDB Atlas URI>`
- `JWT_ACCESS_SECRET=<exact same access secret as CampusCore server>`
- `JWT_ACCESS_EXPIRES_IN=15m`
- `CLIENT_URL=https://connect.yourdomain.edu,https://campuscore.yourdomain.edu`
- `CAMPUSCORE_API_URL=https://api.yourdomain.edu/api`
- `CAMPUSCORE_WEB_URL=https://campuscore.yourdomain.edu`
- `FILE_STORAGE_PROVIDER=local`
- `LOCAL_STORAGE_DIR=/var/data/campusconnect/private` *(must be outside static/public web directories in production)*
- `CC_MAX_ATTACHMENT_BYTES=10485760`
- `CC_STUN_URLS=stun:stun.l.google.com:19302`
- `CC_TURN_URLS=turn:turn.yourdomain.edu:3478,turns:turn.yourdomain.edu:5349`
- `CC_TURN_USERNAME=<turn-username>`
- `CC_TURN_CREDENTIAL=<turn-secret>`

### Client (`apps/campusconnect/client/.env.production`)

- `VITE_CC_API_URL=https://connect-api.yourdomain.edu/api`
- `VITE_CC_SOCKET_URL=https://connect-api.yourdomain.edu`
- `VITE_CAMPUSCORE_URL=https://campuscore.yourdomain.edu`
- `VITE_CAMPUSCORE_API_URL=https://api.yourdomain.edu/api`

### CampusCore Client Integration (`Client/.env.production`)

- `VITE_CAMPUSCONNECT_URL=https://connect.yourdomain.edu`

## Same-Origin Production Reverse Proxy (`https://campuscore.com/campusconnect`)

When serving CampusConnect directly inside the CampusCore SPA at `/campusconnect`:

- CampusConnect frontend components are embedded inside `Client/` and built as part of the main CampusCore bundle (`Client/dist`).
- Requests are routed over the **same browser origin**:
  - `/campusconnect/api/*` → rewritten to CampusConnect Server `/api/*` (forward `X-CC-Proxy-Prefix: /campusconnect` so `ccRefreshToken` cookie is scoped to `Path=/campusconnect/api/auth`).
  - `/campusconnect/socket.io/*` → proxied to CampusConnect Server `/socket.io/*` with `Upgrade` & `Connection: upgrade` WebSocket headers.
- In local Vite development (`Client/vite.config.js`), both proxies target `VITE_CC_SERVER_URL` (default `http://localhost:5200`).

Example Nginx snippet for `https://campuscore.com`:

```nginx
location ^~ /campusconnect/api/ {
    proxy_pass http://127.0.0.1:5200/api/;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-CC-Proxy-Prefix /campusconnect;
}

location ^~ /campusconnect/socket.io/ {
    proxy_pass http://127.0.0.1:5200/socket.io/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
}
```

## Infrastructure Requirements (HTTPS, WebSockets & TURN)

1. **HTTPS Everywhere:** Browser `navigator.mediaDevices.getUserMedia()` (audio/video calling) and `SameSite=None; Secure` cookies require HTTPS in production (`localhost` works in dev).
2. **WebSocket Upgrade Support:** Reverse proxies (Nginx / Cloudflare / ALB) must forward `Upgrade` and `Connection: upgrade` headers for `/socket.io/` and use sticky sessions if scaling multiple Socket.IO server instances (or attach `@socket.io/redis-adapter` before horizontal scaling).
3. **TURN Relay Server (Required for Production Cross-Network Calls):**
   - STUN alone only discovers public NAT mappings and fails behind symmetric NATs or strict campus/mobile carrier firewalls.
   - Without `CC_TURN_URLS`, `CC_TURN_USERNAME`, and `CC_TURN_CREDENTIAL` configured (for example with **coturn**), `/api/calls/ice-servers` surfaces a clear warning (`turnConfigured: false`), and calls between separate networks cannot be guaranteed to connect.
4. **Group Call Scaling Note:** Current calling implements 1-to-1 peer-to-peer WebRTC (`CallSession`). Group audio/video SFU media routing (e.g. LiveKit / mediasoup) requires dedicated SFU media infrastructure and is not simulated.
