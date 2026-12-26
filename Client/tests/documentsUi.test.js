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
const { DocumentsPage } = await import('../src/pages/DocumentsPage.jsx');
const { Sidebar } = await import('../src/components/layout/Sidebar.jsx');
const { getDocumentNavItemsForRole } = await import('../src/routes/navigation.js');
const { filesApi } = await import('../src/services/fileService.js');
const { apiClient } = await import('../src/services/apiClient.js');

function renderWithAuth(role, element) {
  return renderToStaticMarkup(
    React.createElement(
      AuthContext.Provider,
      {
        value: {
          user: { id: 'u1', name: 'Test User', email: 'test@campuscore.test', role },
          loading: false,
          login: async () => {},
          logout: async () => {}
        }
      },
      React.createElement(MemoryRouter, null, element)
    )
  );
}

describe('Stage 3 Frontend Documents & Files UI', () => {
  const originalAdapter = apiClient.defaults.adapter;

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('calls list, upload with progress, download, and delete via filesApi', async () => {
    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/files' && config.method === 'get') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: { files: [{ _id: 'f1', title: 'Transcript' }] },
            meta: { total: 1, page: 1, limit: 20, totalPages: 1 }
          }
        };
      }
      if (config.url === '/files' && config.method === 'post') {
        config.onUploadProgress?.({ loaded: 50, total: 100 });
        config.onUploadProgress?.({ loaded: 100, total: 100 });
        return {
          status: 201,
          statusText: 'Created',
          headers: {},
          config,
          data: { success: true, data: { file: { _id: 'f2', title: 'ID Card' } } }
        };
      }
      if (config.url === '/files/f1/download') {
        return {
          status: 200,
          statusText: 'OK',
          headers: { 'content-disposition': 'attachment; filename="transcript.pdf"' },
          config,
          data: new Blob(['%PDF-1.4'])
        };
      }
      if (config.url === '/files/f1' && config.method === 'delete') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { deletedId: 'f1' } }
        };
      }
      throw new Error(`Unexpected call: ${config.method} ${config.url}`);
    };

    const listed = await filesApi.list();
    assert.equal(listed.items.length, 1);

    const progressEvents = [];
    const uploaded = await filesApi.upload(new FormData(), (pct) => progressEvents.push(pct));
    assert.equal(uploaded._id, 'f2');
    assert.deepEqual(progressEvents, [50, 100]);

    const downloaded = await filesApi.download('f1', 'fallback.pdf');
    assert.equal(downloaded.filename, 'transcript.pdf');

    const deleted = await filesApi.remove('f1');
    assert.equal(deleted.deletedId, 'f1');
  });

  it('renders role-appropriate Upload controls and keeps super_admin sidebar restricted', () => {
    const adminHtml = renderWithAuth('admin', React.createElement(DocumentsPage));
    assert.match(adminHtml, /Documents &amp; Files/);
    assert.match(adminHtml, /Upload document/);

    const parentHtml = renderWithAuth('parent', React.createElement(DocumentsPage));
    assert.match(parentHtml, /Documents &amp; Files/);
    assert.doesNotMatch(parentHtml, /Upload document/);

    assert.equal(getDocumentNavItemsForRole('super_admin').length, 0);
    assert.equal(getDocumentNavItemsForRole('principal').length, 0);
    assert.equal(getDocumentNavItemsForRole('student').length, 1);

    const superSidebar = renderWithAuth(
      'super_admin',
      React.createElement(Sidebar, { role: 'super_admin', roleLabel: 'Super Admin', onLogout: () => {} })
    );
    assert.doesNotMatch(superSidebar, /Documents &amp; Files/);
  });
});
