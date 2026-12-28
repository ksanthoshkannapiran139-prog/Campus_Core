# CampusConnect STUN & TURN Deployment Guide

## 1. Environment Variables

Configured in `apps/campusconnect/server/.env` and served dynamically to authenticated clients via `GET /api/calls/ice-servers`:

| Variable | Required | Purpose | Example Placeholder |
|---|---|---|---|
| `CC_STUN_URLS` | Recommended | Comma-separated STUN URLs for reflexive NAT candidate discovery | `stun:stun.l.google.com:19302` |
| `CC_TURN_URLS` | Required for production cross-network calls | Comma-separated TURN/TURNS relay URLs (UDP, TCP, TLS) | `turn:turn.yourdomain.edu:3478?transport=udp,turn:turn.yourdomain.edu:3478?transport=tcp,turns:turn.yourdomain.edu:5349?transport=tcp` |
| `CC_TURN_USERNAME` | Required if `CC_TURN_URLS` is set | TURN relay authentication username or HMAC identity | `<TURN_USERNAME>` |
| `CC_TURN_CREDENTIAL` | Required if `CC_TURN_URLS` is set | TURN relay password or ephemeral secret | `<TURN_CREDENTIAL>` |

> Never commit `.env` files, hardcode TURN credentials in frontend code, or use unauthenticated public TURN servers in production.

## 2. Development vs. Production Behavior

- **Local / Same-Network Development:** STUN (`CC_STUN_URLS`) enables host and server-reflexive ICE candidates on permissive LANs and loopback tests.
- **Unconfigured TURN Warning:** When `CC_TURN_URLS`, `CC_TURN_USERNAME`, or `CC_TURN_CREDENTIAL` are unset, `GET /api/calls/ice-servers` returns `turnConfigured: false` and an explicit warning rendered inside `CallOverlay`. Cross-network calls across symmetric NATs or institutional firewalls cannot be guaranteed without a TURN relay.

## 3. Recommended Production `coturn` Configuration

1. Deploy `coturn` on a Linux VM with a dedicated public IPv4/IPv6 address and TLS certificate (`turns` on port `5349`).
2. Example `/etc/turnserver.conf` baseline:

```ini
listening-port=3478
tls-listening-port=5349
fingerprint
lt-cred-mech
use-auth-secret
static-auth-secret=<COTURN_SHARED_SECRET>
realm=turn.yourdomain.edu
cert=/etc/letsencrypt/live/turn.yourdomain.edu/fullchain.pem
pkey=/etc/letsencrypt/live/turn.yourdomain.edu/privkey.pem
min-port=49152
max-port=65535
no-multicast-peers
no-loopback-peers
```

3. **Firewall Rules:** Open `3478/udp`, `3478/tcp`, `5349/tcp`, and relay UDP media range `49152-65535/udp`.
4. **HTTPS + WebSocket Requirement:** All browser participants in production must access CampusCore/CampusConnect over HTTPS (`https://`) with WebSocket forwarding on `/campusconnect/socket.io/`.

## 4. Testing Procedure

1. Verify `GET /api/calls/ice-servers` returns `turnConfigured: true` and valid `urls` array.
2. Connect two authorized accounts across **different networks** (e.g., office/campus Wi-Fi + cellular hotspot).
3. Establish both audio and video calls and inspect `chrome://webrtc-internals` (`candidate-pair` state `succeeded` using `relay` candidates when direct UDP is blocked).

## 5. FUTURE MOBILE CLIENT

Flutter clients call the identical authenticated `GET /api/calls/ice-servers` endpoint on startup or call initiation to receive time-valid STUN/TURN credentials without embedding static TURN secrets in the mobile binary.
