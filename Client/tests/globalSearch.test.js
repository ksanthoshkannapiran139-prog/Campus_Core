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
const { GlobalSearchBar, resolveSearchResultPath } = await import('../src/components/layout/GlobalSearchBar.jsx');
const { globalSearch } = await import('../src/services/searchService.js');
const { apiClient } = await import('../src/services/apiClient.js');

describe('Stage 1 Frontend Global Search', () => {
  const originalAdapter = apiClient.defaults.adapter;

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('calls GET /api/search with trimmed query, types, and limit via searchService', async () => {
    let captured = null;
    apiClient.defaults.adapter = async (config) => {
      captured = config;
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: {
          success: true,
          data: {
            query: 'CS101',
            totalResults: 1,
            groups: {
              students: { items: [], total: 0, hasMore: false },
              staff: { items: [], total: 0, hasMore: false },
              departments: { items: [], total: 0, hasMore: false },
              courses: { items: [], total: 0, hasMore: false },
              subjects: { items: [{ id: 's1', type: 'subject', title: 'Programming', code: 'CS101' }], total: 1, hasMore: false }
            }
          }
        }
      };
    };

    const data = await globalSearch({ q: '  CS101  ', types: ['subjects'], page: 1, limit: 5 });
    assert.equal(captured.url, '/search');
    assert.equal(captured.params.q, 'CS101');
    assert.equal(captured.params.types, 'subjects');
    assert.equal(captured.params.limit, 5);
    assert.equal(data.totalResults, 1);
  });

  it('resolves navigation paths strictly to role-permitted routes', () => {
    const stuItem = { type: 'student', rollNumber: 'CS2501', title: 'Aarav' };
    assert.equal(resolveSearchResultPath(stuItem, 'admin'), '/core/students?search=CS2501');
    assert.equal(resolveSearchResultPath(stuItem, 'student'), '/profile');
    assert.equal(resolveSearchResultPath(stuItem, 'parent'), '/core/parents');

    const subItem = { type: 'subject', code: 'CS101', title: 'Algorithms' };
    assert.equal(resolveSearchResultPath(subItem, 'hod'), '/core/subjects?search=CS101');
    assert.equal(resolveSearchResultPath(subItem, 'student'), '/academic/timetable');
    assert.equal(resolveSearchResultPath(subItem, 'parent'), '/academic/timetable');

    const staffItem = { type: 'staff', employeeId: 'EMP101', title: 'Dr. Rao' };
    assert.equal(resolveSearchResultPath(staffItem, 'admin'), '/core/staff?search=EMP101');
    assert.equal(resolveSearchResultPath(staffItem, 'staff'), '/academic/timetable');
  });

  it('renders accessible topbar search combobox inside GlobalSearchBar', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        {
          value: {
            user: { id: 'u1', name: 'Admin', email: 'admin@campuscore.test', role: 'admin' },
            loading: false,
            login: async () => {},
            logout: async () => {}
          }
        },
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(GlobalSearchBar)
        )
      )
    );

    assert.match(html, /role="combobox"/);
    assert.match(html, /aria-label="Search"/);
    assert.match(html, /placeholder="Search CampusCore"/);
  });
});
