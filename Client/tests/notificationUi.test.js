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

const { AuthContext } = await import('../src/context/AuthContext.jsx');
const { NotificationCenter, resolveNotificationTarget } = await import('../src/components/layout/NotificationCenter.jsx');
const { notificationsApi } = await import('../src/services/notificationService.js');
const { apiClient } = await import('../src/services/apiClient.js');

describe('Stage 2 Frontend Notification Center', () => {
  const originalAdapter = apiClient.defaults.adapter;

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('calls notification endpoints cleanly via notificationsApi', async () => {
    const calls = [];
    apiClient.defaults.adapter = async (config) => {
      calls.push({ method: config.method, url: config.url, params: config.params });
      if (config.url === '/notifications') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: { notifications: [{ _id: 'n1', title: 'Results', isRead: false }], unreadCount: 1 },
            meta: { total: 1, page: 1, limit: 15, totalPages: 1 }
          }
        };
      }
      if (config.url === '/notifications/unread-count') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { unreadCount: 3 } }
        };
      }
      if (config.url === '/notifications/n1/read') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { notification: { _id: 'n1', isRead: true }, unreadCount: 0 } }
        };
      }
      if (config.url === '/notifications/read-all') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { modifiedCount: 1, unreadCount: 0 } }
        };
      }
      throw new Error(`Unexpected url: ${config.url}`);
    };

    const listRes = await notificationsApi.list({ page: 1, limit: 15 });
    assert.equal(listRes.items.length, 1);
    assert.equal(listRes.unreadCount, 1);

    const unread = await notificationsApi.getUnreadCount();
    assert.equal(unread, 3);

    const readOne = await notificationsApi.markAsRead('n1');
    assert.equal(readOne.unreadCount, 0);

    const readAll = await notificationsApi.markAllAsRead();
    assert.equal(readAll.modifiedCount, 1);
    assert.equal(calls.length, 4);
  });

  it('resolves notification target routes strictly according to role permissions', () => {
    assert.equal(resolveNotificationTarget({ targetRoute: '/academic/results' }, 'student'), '/academic/results');
    assert.equal(resolveNotificationTarget({ targetRoute: '/finance/fees' }, 'parent'), '/finance/fees');
    assert.equal(resolveNotificationTarget({ targetRoute: '/core/parents' }, 'parent'), '/core/parents');
    assert.equal(resolveNotificationTarget({ targetRoute: '/core/parents' }, 'student'), '/dashboard');
  });

  it('renders accessible notification bell trigger', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        {
          value: {
            user: { id: 'u1', name: 'Student One', email: 'stu@campuscore.test', role: 'student' },
            loading: false,
            login: async () => {},
            logout: async () => {}
          }
        },
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(NotificationCenter)
        )
      )
    );

    assert.match(html, /aria-label="Notifications"/);
    assert.match(html, /notif-bell-btn/);
  });
});
