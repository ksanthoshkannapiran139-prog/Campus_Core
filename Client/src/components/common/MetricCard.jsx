export function MetricCard({ icon: Icon, label, value, loading = false, hint = '' }) {
  return (
    <article className="summary-card">
      {Icon && (
        <div className="summary-icon" aria-hidden="true">
          <Icon size={20} />
        </div>
      )}
      <div style={{ minWidth: 0 }}>
        <span>{label}</span>
        <strong>{loading ? '...' : value}</strong>
        {hint && <p className="summary-card-hint" style={{ margin: '4px 0 0' }}>{hint}</p>}
      </div>
    </article>
  );
}
