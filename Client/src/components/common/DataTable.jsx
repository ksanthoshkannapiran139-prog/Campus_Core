import { Inbox } from 'lucide-react';

export function DataTable({
  columns,
  rows,
  loading,
  error,
  onRetry,
  emptyTitle = 'No records found',
  emptyMessage = 'Try adjusting your filters or adding a new entry.',
  rowKey = (row) => row._id
}) {
  if (loading) {
    return (
      <div className="panel-state" role="status">
        <span className="spinner" />
        <span>Loading records...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="panel-state" role="alert">
        <p className="panel-state-error" style={{ margin: 0 }}>{error}</p>
        {onRetry && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    );
  }

  if (!rows || rows.length === 0) {
    return (
      <div className="panel-state">
        <div className="empty-panel-icon"><Inbox size={20} /></div>
        <strong style={{ color: 'var(--text-primary)' }}>{emptyTitle}</strong>
        <p style={{ margin: 0, maxWidth: 420 }}>{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key}>{col.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((col) => (
                <td key={col.key}>{col.render ? col.render(row) : row[col.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
