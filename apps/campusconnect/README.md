# CampusConnect

Real-time institutional messaging, group communication, private file sharing, and WebRTC 1-to-1 audio/video calling for the **CampusCore** ecosystem.

## Folder Structure

- `apps/campusconnect/client`: React + Vite frontend (`http://localhost:5174`)
- `apps/campusconnect/server`: Node.js + Express + Mongoose + Socket.IO server (`http://localhost:5200`)
- `docs/campusconnect/`: Architecture, API reference, Socket.IO contract, and deployment guides

## Quick Start

### 1. Configure Environment Variables

Copy `.env.example` to `.env` in both apps:

- `apps/campusconnect/server/.env`:
  - `MONGO_URI` pointing to the existing CampusCore MongoDB database (`campuscore`)
  - `JWT_ACCESS_SECRET` matching `server/.env` in CampusCore
  - `CLIENT_URL=http://localhost:5174,http://localhost:5173`
  - `LOCAL_STORAGE_DIR=./storage/private`
- `apps/campusconnect/client/.env`:
  - `VITE_CC_API_URL=http://localhost:5200/api`
  - `VITE_CC_SOCKET_URL=http://localhost:5200`
  - `VITE_CAMPUSCORE_URL=http://localhost:5173`

### 2. Install & Run

```bash
# Backend
cd apps/campusconnect/server
npm install
npm run dev

# Frontend
cd apps/campusconnect/client
npm install
npm run dev
```

### 3. Tests & Build

```bash
# Backend tests
cd apps/campusconnect/server && npm test

# Frontend tests & build
cd apps/campusconnect/client && npm test && npm run build
```

## Authentication Flow

Users sign in via CampusCore (`http://localhost:5173`) and click **CampusConnect** in the sidebar. CampusCore issues a single-use 60-second SSO handoff token via `POST /api/auth/campusconnect-handoff` without exposing CampusCore refresh tokens.
