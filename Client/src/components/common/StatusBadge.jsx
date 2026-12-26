const VARIANT_MAP = {
  active: 'badge-success',
  verified: 'badge-success',
  pass: 'badge-success',
  present: 'badge-success',
  published: 'badge-success',
  completed: 'badge-success',
  success: 'badge-success',
  waived: 'badge-success',
  true: 'badge-success',
  pending: 'badge-warning',
  issued: 'badge-warning',
  on_leave: 'badge-warning',
  late: 'badge-warning',
  incomplete: 'badge-warning',
  ongoing: 'badge-warning',
  locked: 'badge-warning',
  shortage: 'badge-danger',
  overdue: 'badge-danger',
  failure: 'badge-danger',
  graduated: 'badge-info',
  excused: 'badge-info',
  scheduled: 'badge-info',
  inactive: 'badge-danger',
  rejected: 'badge-danger',
  suspended: 'badge-danger',
  dropped: 'badge-danger',
  cancelled: 'badge-neutral',
  fail: 'badge-danger',
  absent: 'badge-danger',
  false: 'badge-neutral'
};

export function StatusBadge({ status, label }) {
  const key = String(status ?? '').toLowerCase();
  const variant = VARIANT_MAP[key] || 'badge-neutral';
  const text = label ?? (key === 'true' ? 'Active' : key === 'false' ? 'Inactive' : String(status || '').replace(/_/g, ' '));
  return <span className={`status-badge ${variant}`}>{text}</span>;
}
