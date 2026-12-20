import assert from 'node:assert/strict';
import http from 'node:http';
import { afterEach, beforeEach, describe, it } from 'node:test';
import express from 'express';
import mongoose from 'mongoose';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-key-for-unit-tests';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key-for-unit-tests';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';

const { createApp } = await import('../src/app.js');
const { authenticate, authorize } = await import('../src/middleware/authMiddleware.js');
const { errorHandler } = await import('../src/middleware/errorMiddleware.js');
const { USER_ROLES, User } = await import('../src/models/userModel.js');
const { RefreshToken } = await import('../src/models/refreshTokenModel.js');
const { createAccessToken, hashToken } = await import('../src/utils/tokenUtils.js');

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

describe('CampusCore Phase 1 Auth & RBAC', () => {
  let originalReadyStateDescriptor;
  let stubs = [];

  function stubMethod(target, method, impl) {
    const original = target[method];
    target[method] = impl;
    stubs.push(() => {
      target[method] = original;
    });
  }

  beforeEach(() => {
    originalReadyStateDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  });

  afterEach(() => {
    while (stubs.length) {
      stubs.pop()();
    }
    if (originalReadyStateDescriptor) {
      Object.defineProperty(mongoose.connection, 'readyState', originalReadyStateDescriptor);
    } else {
      delete mongoose.connection.readyState;
    }
  });

  it('GET /api/health returns 503 when database is disconnected and 200 when connected', async () => {
    const app = createApp();

    Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, value: 0 });
    await withServer(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.deepEqual(body, {
        success: false,
        status: 'unhealthy',
        database: 'disconnected'
      });
    });

    Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, value: 1 });
    await withServer(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.deepEqual(body, {
        success: true,
        status: 'healthy',
        database: 'connected'
      });
    });
  });

  it('POST /api/auth/login validates input, rejects unknown/invalid credentials, and logs in valid users', async () => {
    const app = createApp();
    const userDoc = {
      _id: new mongoose.Types.ObjectId(),
      name: 'College Admin',
      email: 'admin@campuscore.test',
      role: 'admin',
      isActive: true,
      lastLoginAt: null,
      verifyPassword: async (pwd) => pwd === 'ValidPass1234!',
      save: async () => {}
    };

    const createdTokens = [];
    stubMethod(User, 'findOne', ({ email }) => ({
      select: async () => (email === userDoc.email ? userDoc : null)
    }));
    stubMethod(RefreshToken, 'create', async (doc) => {
      createdTokens.push(doc);
      return doc;
    });

    await withServer(app, async (baseUrl) => {
      const badValidation = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email', password: '123' })
      });
      assert.equal(badValidation.status, 400);

      const unknownUser = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'unknown@campuscore.test', password: 'ValidPass1234!' })
      });
      assert.equal(unknownUser.status, 401);

      const wrongPass = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@campuscore.test', password: 'WrongPassword123' })
      });
      assert.equal(wrongPass.status, 401);

      const validLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@campuscore.test', password: 'ValidPass1234!' })
      });
      assert.equal(validLogin.status, 200);
      const body = await validLogin.json();
      assert.equal(body.success, true);
      assert.equal(body.data.user.email, 'admin@campuscore.test');
      assert.equal(body.data.user.role, 'admin');
      assert.equal(body.data.user.passwordHash, undefined);
      assert.ok(body.data.accessToken);
      assert.match(validLogin.headers.get('set-cookie') || '', /refreshToken=.*;.*HttpOnly/i);
      assert.equal(createdTokens.length, 1);
    });
  });

  it('GET /api/auth/profile requires valid bearer token and returns user profile', async () => {
    const app = createApp();
    const userDoc = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Staff User',
      email: 'staff@campuscore.test',
      role: 'staff',
      isActive: true,
      lastLoginAt: null
    };

    stubMethod(User, 'findOne', ({ _id }) => ({
      select: async () => (_id === userDoc._id.toString() ? userDoc : null)
    }));

    const validToken = createAccessToken(userDoc);

    await withServer(app, async (baseUrl) => {
      const noHeader = await fetch(`${baseUrl}/api/auth/profile`);
      assert.equal(noHeader.status, 401);

      const invalidToken = await fetch(`${baseUrl}/api/auth/profile`, {
        headers: { Authorization: 'Bearer invalid.jwt.token' }
      });
      assert.equal(invalidToken.status, 401);

      const validRes = await fetch(`${baseUrl}/api/auth/profile`, {
        headers: { Authorization: `Bearer ${validToken}` }
      });
      assert.equal(validRes.status, 200);
      const body = await validRes.json();
      assert.equal(body.data.user.email, 'staff@campuscore.test');
      assert.equal(body.data.user.role, 'staff');
    });
  });

  it('POST /api/auth/refresh rotates tokens and revokes entire family on reuse', async () => {
    const app = createApp();
    const userDoc = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Student User',
      email: 'student@campuscore.test',
      role: 'student',
      isActive: true,
      lastLoginAt: null
    };

    const tokenStore = [
      {
        _id: new mongoose.Types.ObjectId(),
        user: userDoc,
        tokenHash: hashToken('initial-refresh-token'),
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
        replacedByTokenHash: null,
        family: 'family-1'
      }
    ];

    stubMethod(RefreshToken, 'findOneAndUpdate', (query, update) => ({
      populate: async () => {
        const record = tokenStore.find(
          (doc) =>
            doc.tokenHash === query.tokenHash &&
            doc.revokedAt === null &&
            doc.expiresAt > query.expiresAt.$gt
        );
        if (!record) return null;
        record.revokedAt = update.$set.revokedAt;
        record.replacedByTokenHash = update.$set.replacedByTokenHash;
        return record;
      }
    }));

    stubMethod(RefreshToken, 'findOne', async (query) => {
      return tokenStore.find((doc) => doc.tokenHash === query.tokenHash) || null;
    });

    stubMethod(RefreshToken, 'updateMany', async (query, update) => {
      for (const doc of tokenStore) {
        if (
          (query.family ? doc.family === query.family : true) &&
          doc.revokedAt === null
        ) {
          doc.revokedAt = update.$set.revokedAt;
        }
      }
    });

    stubMethod(RefreshToken, 'create', async (doc) => {
      const saved = { _id: new mongoose.Types.ObjectId(), ...doc, user: userDoc, revokedAt: null };
      tokenStore.push(saved);
      return saved;
    });

    await withServer(app, async (baseUrl) => {
      // Missing cookie
      const missingRes = await fetch(`${baseUrl}/api/auth/refresh`, { method: 'POST' });
      assert.equal(missingRes.status, 401);

      // Valid rotation
      const rotateRes = await fetch(`${baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: 'refreshToken=initial-refresh-token' }
      });
      assert.equal(rotateRes.status, 200);
      const setCookie = rotateRes.headers.get('set-cookie') || '';
      const rotatedTokenMatch = setCookie.match(/refreshToken=([^;]+)/);
      assert.ok(rotatedTokenMatch);
      const rotatedToken = rotatedTokenMatch[1];
      assert.notEqual(rotatedToken, 'initial-refresh-token');

      // Reuse already-revoked initial token -> 401 AND revokes active rotated token in family-1
      const reuseRes = await fetch(`${baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: 'refreshToken=initial-refresh-token' }
      });
      assert.equal(reuseRes.status, 401);

      // Subsequent attempt with the rotated token must also fail because the family was revoked
      const postReuseRes = await fetch(`${baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: `refreshToken=${rotatedToken}` }
      });
      assert.equal(postReuseRes.status, 401);
      assert.ok(tokenStore.every((doc) => doc.revokedAt !== null));
    });
  });

  it('POST /api/auth/logout revokes session family and clears cookie', async () => {
    const app = createApp();
    const tokenStore = [
      {
        _id: new mongoose.Types.ObjectId(),
        tokenHash: hashToken('active-session-token'),
        revokedAt: null,
        family: 'family-logout'
      },
      {
        _id: new mongoose.Types.ObjectId(),
        tokenHash: hashToken('sibling-token'),
        revokedAt: null,
        family: 'family-logout'
      }
    ];

    stubMethod(RefreshToken, 'findOneAndUpdate', async (query, update) => {
      const record = tokenStore.find(
        (doc) => doc.tokenHash === query.tokenHash && doc.revokedAt === null
      );
      if (!record) return null;
      record.revokedAt = update.$set.revokedAt;
      return record;
    });

    stubMethod(RefreshToken, 'updateMany', async (query, update) => {
      for (const doc of tokenStore) {
        if (doc.family === query.family && doc.revokedAt === null) {
          doc.revokedAt = update.$set.revokedAt;
        }
      }
    });

    await withServer(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Cookie: 'refreshToken=active-session-token' }
      });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('set-cookie') || '', /refreshToken=;/);
      assert.ok(tokenStore.every((doc) => doc.revokedAt !== null));
    });
  });

  it('authorize middleware enforces all 7 roles accurately over HTTP', async () => {
    const testApp = express();
    const usersById = new Map(
      USER_ROLES.map((role) => {
        const id = new mongoose.Types.ObjectId();
        return [
          id.toString(),
          { _id: id, name: role, email: `${role}@campuscore.test`, role, isActive: true }
        ];
      })
    );

    stubMethod(User, 'findOne', ({ _id }) => ({
      select: async () => usersById.get(_id) || null
    }));

    for (const role of USER_ROLES) {
      testApp.get(`/rbac/${role}`, authenticate, authorize(role), (req, res) => {
        res.status(200).json({ success: true, role: req.user.role });
      });
    }
    testApp.use(errorHandler);

    await withServer(testApp, async (baseUrl) => {
      for (const actor of usersById.values()) {
        const token = createAccessToken(actor);
        for (const targetRole of USER_ROLES) {
          const res = await fetch(`${baseUrl}/rbac/${targetRole}`, {
            headers: { Authorization: `Bearer ${token}` }
          });
          if (actor.role === targetRole) {
            assert.equal(res.status, 200);
          } else {
            assert.equal(res.status, 403);
          }
        }
      }
    });
  });

  it('CORS allows localhost dev ports like 5174 in non-production while blocking untrusted origins', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      const app = createApp();
      await withServer(app, async (baseUrl) => {
        const dev5174 = await fetch(`${baseUrl}/api/health`, {
          method: 'OPTIONS',
          headers: {
            Origin: 'http://localhost:5174',
            'Access-Control-Request-Method': 'POST'
          }
        });
        assert.equal(dev5174.headers.get('access-control-allow-origin'), 'http://localhost:5174');
        assert.equal(dev5174.headers.get('access-control-allow-credentials'), 'true');

        const untrusted = await fetch(`${baseUrl}/api/health`, {
          method: 'OPTIONS',
          headers: {
            Origin: 'https://evil.example.com',
            'Access-Control-Request-Method': 'POST'
          }
        });
        assert.equal(untrusted.headers.get('access-control-allow-origin'), null);
      });
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
  });
});
