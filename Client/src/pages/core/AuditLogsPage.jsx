import { useState } from 'react';
import { auditLogsApi } from '../../services/auditService.js';
import { useResourceList } from '../../hooks/useResourceList.js';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const ACTION_OPTIONS = [
  'auth.login',
  'auth.profile_update',
  'auth.password_change',
  'user.create',
  'user.update',
  'user.status_change',
  'parent.mapping_create',
  'parent.mapping_verify',
  'result.publish',
  'fee.category_create',
  'fee.category_update',
  'fee.structure_create',
  'fee.structure_update',
  'fee.invoice_create',
  'fee.invoice_bulk_create',
  'fee.waiver_apply',
  'fee.invoice_cancel',
  'fee.overdue_sync'
];

const ENTITY_OPTIONS = ['User', 'Parent', 'Examination', 'FeeCategory', 'FeeStructure', 'FeeInvoice'];

export function AuditLogsPage() {
  const list = useResourceList(auditLogsApi.list, {
    search: '',
    action: '',
    entityType: '',
    status: ''
  });

  const [selectedLog, setSelectedLog] = useState(null);

  const columns = [
    {
      key: 'createdAt',
      label: 'Timestamp',
      render: (row) => new Date(row.createdAt).toLocaleString()
    },
    {
      key: 'actor',
      label: 'Actor',
      render: (row) => (
        <div>
          <strong>{row.actor?.name || row.actorEmail || 'System'}</strong>
          <span className="subtext" style={{ textTransform: 'capitalize' }}>
            {String(row.actorRole || 'system').replace(/_/g, ' ')}
            {row.actorEmail ? ` • ${row.actorEmail}` : ''}
          </span>
        </div>
      )
    },
    {
      key: 'action',
      label: 'Action',
      render: (row) => (
        <div>
          <strong>{row.action}</strong>
          <span className="subtext">{row.entityType}{row.entityId ? ` #${row.entityId.slice(-6)}` : ''}</span>
        </div>
      )
    },
    {
      key: 'summary',
      label: 'Summary',
      render: (row) => row.summary
    },
    {
      key: 'status',
      label: 'Outcome',
      render: (row) => <StatusBadge status={row.status} />
    },
    {
      key: 'details',
      label: 'Details',
      render: (row) => (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setSelectedLog(row)}
        >
          Inspect
        </button>
      )
    }
  ];

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Governance &amp; Security</p>
          <h1>Immutable Audit Logs</h1>
        </div>
      </div>

      <div className="card-panel">
        <FilterBar
          searchValue={list.filters.search}
          onSearchChange={(val) => list.updateFilter('search', val)}
          searchPlaceholder="Search summary, actor email, action, ID..."
          filters={[
            {
              key: 'action',
              label: 'Action',
              value: list.filters.action,
              onChange: (val) => list.updateFilter('action', val),
              options: ACTION_OPTIONS.map((a) => ({ value: a, label: a }))
            },
            {
              key: 'entityType',
              label: 'Entity',
              value: list.filters.entityType,
              onChange: (val) => list.updateFilter('entityType', val),
              options: ENTITY_OPTIONS.map((e) => ({ value: e, label: e }))
            },
            {
              key: 'status',
              label: 'Outcome',
              value: list.filters.status,
              onChange: (val) => list.updateFilter('status', val),
              options: [
                { value: 'success', label: 'Success' },
                { value: 'failure', label: 'Failure' }
              ]
            }
          ]}
          onReset={list.resetFilters}
        />

        <DataTable
          columns={columns}
          rows={list.items}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
        />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      <ModalForm
        open={Boolean(selectedLog)}
        title={`Audit Event: ${selectedLog?.action || ''}`}
        onClose={() => setSelectedLog(null)}
        onSubmit={(e) => {
          e.preventDefault();
          setSelectedLog(null);
        }}
        submitLabel="Close"
      >
        {selectedLog && (
          <dl className="detail-list">
            <div className="detail-row">
              <dt>Timestamp</dt>
              <dd>{new Date(selectedLog.createdAt).toLocaleString()}</dd>
            </div>
            <div className="detail-row">
              <dt>Actor</dt>
              <dd>{selectedLog.actorEmail || 'System'} ({selectedLog.actorRole})</dd>
            </div>
            <div className="detail-row">
              <dt>Entity</dt>
              <dd>{selectedLog.entityType} {selectedLog.entityId ? `(${selectedLog.entityId})` : ''}</dd>
            </div>
            <div className="detail-row">
              <dt>Summary</dt>
              <dd>{selectedLog.summary}</dd>
            </div>
            <div className="detail-row">
              <dt>IP Address</dt>
              <dd>{selectedLog.ipAddress || '—'}</dd>
            </div>
            <div className="detail-row">
              <dt>Metadata</dt>
              <dd>
                <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 12 }}>
                  {JSON.stringify(selectedLog.metadata || {}, null, 2)}
                </pre>
              </dd>
            </div>
          </dl>
        )}
      </ModalForm>
    </section>
  );
}
