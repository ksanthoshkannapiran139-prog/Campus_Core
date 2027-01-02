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
const { ResponsiveSidebar, Sidebar } = await import('../src/components/layout/Sidebar.jsx');
const { DashboardLayout } = await import('../src/components/layout/DashboardLayout.jsx');
const { Breadcrumbs } = await import('../src/components/common/Breadcrumbs.jsx');
const { PageHeader } = await import('../src/components/common/PageHeader.jsx');
const { MetricCard } = await import('../src/components/common/MetricCard.jsx');
const { AnnouncementPanel } = await import('../src/components/common/AnnouncementPanel.jsx');
const { ConfirmDialog } = await import('../src/components/common/ConfirmDialog.jsx');
const { ExcelImportModal } = await import('../src/components/common/ExcelImportModal.jsx');
const { LoginPage } = await import('../src/pages/LoginPage.jsx');
const { NotificationsPage } = await import('../src/pages/NotificationsPage.jsx');

describe('CampusCore UI/UX Redesign (Burgundy Luxe System & Light/Dark Themes)', () => {
  it('defines Burgundy Luxe Light & Dark tokens across CampusCore & CampusConnect + pre-paint FOUC guard', () => {
    const tokensCss = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
    assert.match(tokensCss, /--color-brand-primary:\s*#5B2333/i);
    assert.match(tokensCss, /--bg-canvas:\s*#F7F0E8/i);
    assert.match(tokensCss, /--color-accent-gold:\s*#C89B72/i);
    assert.match(tokensCss, /--text-primary:\s*#30252A/i);
    assert.match(tokensCss, /--bg-surface:\s*#FFFFFF/i);
    assert.match(tokensCss, /:root\[data-theme="dark"\]/);
    assert.match(tokensCss, /--bg-canvas:\s*#161114/i);
    assert.match(tokensCss, /--bg-sidebar:\s*#1D1619/i);
    assert.match(tokensCss, /--bg-topbar:\s*#21191D/i);
    assert.match(tokensCss, /--bg-surface:\s*#281F23/i);
    assert.match(tokensCss, /--bg-surface-elevated:\s*#30252A/i);
    assert.match(tokensCss, /--text-primary:\s*#F7F0E8/i);
    assert.match(tokensCss, /--text-secondary:\s*#D4C5CA/i);
    assert.match(tokensCss, /--text-muted:\s*#A9959C/i);
    assert.match(tokensCss, /--border-subtle:\s*#3D2F35/i);

    const ccTokensCss = readFileSync(new URL('../../apps/campusconnect/client/src/styles/tokens.css', import.meta.url), 'utf8');
    assert.match(ccTokensCss, /--cc-brand-primary:\s*#5B2333/i);
    assert.match(ccTokensCss, /--cc-bg:\s*#F7F0E8/i);
    assert.match(ccTokensCss, /--cc-brand-accent:\s*#C89B72/i);
    assert.match(ccTokensCss, /--cc-text-primary:\s*#30252A/i);
    assert.match(ccTokensCss, /--cc-bg:\s*#161114/i);

    const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.match(indexHtml, /campuscore-theme/);
    assert.match(indexHtml, /documentElement\.dataset\.theme/);
    assert.match(indexHtml, /#5B2333/i);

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

  it('implements reusable ResponsiveSidebar drawer, accessible hamburger/close controls, and eliminates icon-only collapse', () => {
    assert.equal(Sidebar, ResponsiveSidebar);

    const openDrawerHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(ResponsiveSidebar, {
          role: 'admin',
          roleLabel: 'College Administrator',
          mobileOpen: true,
          onNavigate: () => {},
          onClose: () => {}
        })
      )
    );
    assert.match(openDrawerHtml, /id="campuscore-sidebar"/);
    assert.match(openDrawerHtml, /class="sidebar mobile-open"/);
    assert.match(openDrawerHtml, /id="sidebar-close-btn"/);
    assert.match(openDrawerHtml, /aria-label="Close navigation menu"/);
    assert.match(openDrawerHtml, /aria-label="Primary navigation"/);

    const headerHtml = renderToStaticMarkup(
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
              mobileOpen: true,
              onToggleMobile: () => {},
              onLogout: () => {}
            })
          )
        )
      )
    );
    assert.match(headerHtml, /class="mobile-menu-button"/);
    assert.match(headerHtml, /aria-controls="campuscore-sidebar"/);
    assert.match(headerHtml, /aria-expanded="true"/);
    assert.match(headerHtml, /class="topbar-brand"/);
    assert.match(headerHtml, /aria-label="Open search bar"/);

    const layoutSrc = readFileSync(new URL('../src/components/layout/DashboardLayout.jsx', import.meta.url), 'utf8');
    assert.match(layoutSrc, /document\.body\.style\.overflow\s*=\s*'hidden'/);
    assert.match(layoutSrc, /event\.key === 'Escape'/);
    assert.match(layoutSrc, /min-width:\s*1025px/);

    const indexCss = readFileSync(new URL('../src/styles/index.css', import.meta.url), 'utf8');
    assert.match(indexCss, /@media\s*\(max-width:\s*1024px\)/);
    assert.match(indexCss, /@media\s*\(max-width:\s*767px\)/);
    assert.doesNotMatch(indexCss, /var\(--sidebar-collapsed\)/);
    assert.match(indexCss, /\.nav-item\s*\{\s*min-height:\s*44px/);
  });
});
