import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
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
const { ThemeProvider } = await import('../src/context/ThemeContext.jsx');
const { InstitutionalHeader } = await import('../src/components/layout/InstitutionalHeader.jsx');
const { Sidebar } = await import('../src/components/layout/Sidebar.jsx');
const { Breadcrumbs } = await import('../src/components/common/Breadcrumbs.jsx');
const { PageHeader } = await import('../src/components/common/PageHeader.jsx');
const { MetricCard } = await import('../src/components/common/MetricCard.jsx');
const { AnnouncementPanel } = await import('../src/components/common/AnnouncementPanel.jsx');
const { ConfirmDialog } = await import('../src/components/common/ConfirmDialog.jsx');
const { ExcelImportModal } = await import('../src/components/common/ExcelImportModal.jsx');
const { LoginPage } = await import('../src/pages/LoginPage.jsx');
const { NotificationsPage } = await import('../src/pages/NotificationsPage.jsx');

describe('CampusCore UI/UX Redesign (Green-Led Institutional System & Light/Dark Themes)', () => {
  it('defines approved Light tokens untouched and deep forest-green Dark tokens + pre-paint FOUC guard', () => {
    const tokensCss = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
    assert.match(tokensCss, /--color-brand-primary:\s*#24563C/i);
    assert.match(tokensCss, /--color-brand-secondary:\s*#397A52/i);
    assert.match(tokensCss, /--color-brand-tint:\s*#EAF2EC/i);
    assert.match(tokensCss, /--color-accent-gold:\s*#D3A64B/i);
    assert.match(tokensCss, /:root\[data-theme="dark"\]/);
    assert.match(tokensCss, /--bg-canvas:\s*#101A14/i);
    assert.match(tokensCss, /--bg-sidebar:\s*#122019/i);
    assert.match(tokensCss, /--bg-topbar:\s*#16231B/i);
    assert.match(tokensCss, /--bg-surface:\s*#1C2A21/i);
    assert.match(tokensCss, /--bg-surface-elevated:\s*#233329/i);
    assert.match(tokensCss, /--text-primary:\s*#F0F5F0/i);
    assert.match(tokensCss, /--text-secondary:\s*#B7C8BB/i);
    assert.match(tokensCss, /--text-muted:\s*#91A698/i);
    assert.match(tokensCss, /--border-subtle:\s*#34483A/i);

    const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(indexHtml, /campuscore-theme/);
    assert.match(indexHtml, /documentElement\.dataset\.theme/);

    const indexCss = readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
    assert.match(indexCss, /:-webkit-autofill/);
    assert.match(indexCss, /select option/);
    assert.match(indexCss, /\.metrics-grid/);
    assert.match(indexCss, /::-webkit-scrollbar/);
  });

  it('renders InstitutionalHeader with CampusCore utility bar, theme toggle, search, notifications, and profile trigger', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { defaultTheme: 'light' },
        React.createElement(
          AuthContext.Provider,
          {
            value: {
              user: { id: 'u1', name: 'Asha Menon', email: 'admin@campuscore.test', role: 'admin' },
              loading: false
            }
          },
          React.createElement(
            MemoryRouter,
            null,
            React.createElement(InstitutionalHeader, {
              user: { id: 'u1', name: 'Asha Menon', email: 'admin@campuscore.test', role: 'admin' },
              roleLabel: 'College Administrator',
              mobileOpen: false,
              onToggleMobile: () => {},
              onLogout: () => {}
            })
          )
        )
      )
    );

    assert.match(html, /One College\. One Platform\. Everyone Connected\./);
    assert.match(html, /Switch to dark mode/);
    assert.match(html, /Asha Menon/);
    assert.match(html, /College Administrator Portal/);

    const headerSrc = readFileSync(new URL('../src/components/layout/InstitutionalHeader.jsx', import.meta.url), 'utf8');
    assert.doesNotMatch(headerSrc, /Light theme|Dark theme/);
    assert.match(headerSrc, /My Profile/);
    assert.match(headerSrc, /Sign out/);

    const analyticsSrc = readFileSync(new URL('../src/components/analytics/SuperAdminAnalytics.jsx', import.meta.url), 'utf8');
    assert.match(analyticsSrc, /studentCount \|\| 0\) > 0/);
    assert.match(analyticsSrc, /analytics-grid/);
    assert.doesNotMatch(analyticsSrc, /analytics-trend-bar/);

    for (const role of ['super_admin', 'admin', 'hod', 'staff', 'student', 'parent']) {
      const sidebarHtml = renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(Sidebar, { role, roleLabel: role, onNavigate: () => {} })
        )
      );
      assert.doesNotMatch(sidebarHtml, /Sign out/);
      assert.doesNotMatch(sidebarHtml, /logout-button/);
    }
  });

  it('renders LoginPage with CampusCore green hero, six-role pillars, and no STAYSYNC/Principal branding', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { defaultTheme: 'dark' },
        React.createElement(
          AuthContext.Provider,
          { value: { user: null, loading: false, login: async () => {} } },
          React.createElement(MemoryRouter, null, React.createElement(LoginPage))
        )
      )
    );

    assert.match(html, /Institutional ERP Portal/);
    assert.match(html, /Six-role RBAC &amp; immutable audit logs/);
    assert.match(html, /Switch to light mode/);
    assert.doesNotMatch(html, /STAYSYNC|Principal/i);
  });

  it('renders Breadcrumbs, PageHeader, MetricCard, AnnouncementPanel, ConfirmDialog, and ImportWizard stepper', () => {
    const headerHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(PageHeader, {
          eyebrow: 'Academic Management',
          title: 'Results & SGPA',
          breadcrumbs: [{ label: 'Dashboard', to: '/dashboard' }, { label: 'Results' }]
        })
      )
    );
    assert.match(headerHtml, /aria-label="Breadcrumb"/);
    assert.match(headerHtml, /<h1>Results &amp; SGPA<\/h1>/);

    const cardHtml = renderToStaticMarkup(
      React.createElement(MetricCard, { label: 'Active Students', value: 133, hint: '+4 this week' })
    );
    assert.match(cardHtml, /<span>Active Students<\/span>/);
    assert.match(cardHtml, /<strong>133<\/strong>/);

    const noticeHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(AnnouncementPanel, {
          notifications: [{ _id: 'n1', title: 'Exam Schedule', message: 'CIA 1 opens Monday', createdAt: '2026-12-26T09:00:00Z' }]
        })
      )
    );
    assert.match(noticeHtml, /Exam Schedule/);
    assert.match(noticeHtml, /View all/);

    const confirmHtml = renderToStaticMarkup(
      React.createElement(ConfirmDialog, {
        open: true,
        title: 'Delete Course',
        message: 'Confirm removal?',
        confirmLabel: 'Delete Course',
        onConfirm: () => {},
        onCancel: () => {}
      })
    );
    assert.match(confirmHtml, /role="alertdialog"/);
    assert.match(confirmHtml, /Delete Course/);

    const wizardHtml = renderToStaticMarkup(
      React.createElement(ExcelImportModal, {
        open: true,
        title: 'Bulk Student Import',
        templateFilename: 'tpl.xlsx',
        onClose: () => {},
        onDownloadTemplate: async () => new Blob(),
        onPreview: async () => ({}),
        onConfirm: async () => ({})
      })
    );
    assert.match(wizardHtml, /1\. Select \.xlsx File/);
    assert.match(wizardHtml, /2\. Preview Validation/);
    assert.match(wizardHtml, /3\. Confirm Import/);

    const notifPageHtml = renderToStaticMarkup(
      React.createElement(
        AuthContext.Provider,
        { value: { user: { id: 'u1', role: 'student' }, loading: false } },
        React.createElement(MemoryRouter, null, React.createElement(NotificationsPage))
      )
    );
    assert.match(notifPageHtml, /class="tab-bar"/);
    assert.match(notifPageHtml, /class="tab-button active"/);
  });
});
