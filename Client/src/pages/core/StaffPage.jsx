import { useEffect, useState } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canManageStructure } from '../../routes/navigation.js';
import { departmentsApi, staffApi, subjectsApi, triggerCsvDownload } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';
import { CsvImportModal } from '../../components/common/CsvImportModal.jsx';

const EMPLOYMENT_STATUSES = ['active', 'on_leave', 'inactive'];
const EMPTY_FORM = {
  name: '', email: '', password: '', role: 'staff', employeeId: '',
  department: '', designation: '', qualification: '', specialization: '',
  phone: '', assignedSubjects: [], employmentStatus: 'active'
};

export function StaffPage() {
  const { user } = useAuth();
  const isSelfOnly = user?.role === 'staff';
  const canCreate = canManageStructure(user?.role);
  const canEdit = canCreate || user?.role === 'hod';
  const canExport = ['super_admin', 'admin', 'hod'].includes(user?.role);

  const list = useResourceList(staffApi.list, { search: '', department: '', employmentStatus: '' }, !isSelfOnly);

  const [myProfile, setMyProfile] = useState(null);
  const [myLoading, setMyLoading] = useState(isSelfOnly);
  const [myError, setMyError] = useState('');

  const [departments, setDepartments] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    if (isSelfOnly) {
      setMyLoading(true);
      staffApi.getMe()
        .then((profile) => setMyProfile(profile))
        .catch((err) => setMyError(getApiErrorMessage(err, 'Unable to load faculty profile.')))
        .finally(() => setMyLoading(false));
      return;
    }
    departmentsApi.list({ limit: 100 }).then((res) => setDepartments(res.items || [])).catch(() => {});
    subjectsApi.list({ limit: 100 }).then((res) => setSubjects(res.items || [])).catch(() => {});
  }, [isSelfOnly]);

  function openCreate() {
    setEditing(null);
    setForm({ ...EMPTY_FORM, department: departments[0]?._id || '' });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.user?.name || '',
      email: row.user?.email || '',
      password: '',
      role: row.user?.role || 'staff',
      employeeId: row.employeeId || '',
      department: row.department?._id || row.department || '',
      designation: row.designation || '',
      qualification: row.qualification || '',
      specialization: row.specialization || '',
      phone: row.phone || '',
      assignedSubjects: (row.assignedSubjects || []).map((s) => s._id || s),
      employmentStatus: row.employmentStatus || 'active'
    });
    setFormError('');
    setModalOpen(true);
  }

  function toggleSubject(subjectId) {
    setForm((prev) => {
      const exists = prev.assignedSubjects.includes(subjectId);
      return {
        ...prev,
        assignedSubjects: exists
          ? prev.assignedSubjects.filter((id) => id !== subjectId)
          : [...prev.assignedSubjects, subjectId]
      };
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      if (editing) {
        await staffApi.update(editing._id, {
          name: form.name,
          department: form.department,
          designation: form.designation,
          qualification: form.qualification,
          specialization: form.specialization,
          phone: form.phone,
          assignedSubjects: form.assignedSubjects,
          employmentStatus: form.employmentStatus
        });
        setNotice(`Staff profile "${form.name}" updated.`);
      } else {
        await staffApi.create(form);
        setNotice(`Staff account "${form.name}" onboarded.`);
      }
      setModalOpen(false);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to save staff profile.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleExport() {
    setActionError('');
    try {
      const blob = await staffApi.exportCsv(list.filters);
      triggerCsvDownload(blob, 'campuscore-staff.csv');
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to export staff CSV.'));
    }
  }

  if (isSelfOnly) {
    return (
      <section className="dashboard-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">Faculty Workspace</p>
            <h1>My Faculty Profile</h1>
          </div>
        </div>
        {myLoading && <div className="card-panel"><div className="panel-state"><span className="spinner" /><span>Loading profile...</span></div></div>}
        {myError && <div className="alert-banner alert-error" role="alert">{myError}</div>}
        {myProfile && (
          <div className="profile-grid">
            <article className="profile-card">
              <h2>Faculty Details</h2>
              <dl className="detail-list">
                <div className="detail-row"><dt>Employee ID</dt><dd>{myProfile.employeeId}</dd></div>
                <div className="detail-row"><dt>Name</dt><dd>{myProfile.user?.name}</dd></div>
                <div className="detail-row"><dt>Email</dt><dd>{myProfile.user?.email}</dd></div>
                <div className="detail-row"><dt>Department</dt><dd>{myProfile.department?.name}</dd></div>
                <div className="detail-row"><dt>Designation</dt><dd>{myProfile.designation}</dd></div>
                <div className="detail-row"><dt>Status</dt><dd><StatusBadge status={myProfile.employmentStatus} /></dd></div>
              </dl>
            </article>
            <article className="profile-card">
              <h2>Assigned Subjects</h2>
              {myProfile.assignedSubjects?.length > 0 ? (
                <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, fontSize: 13 }}>
                  {myProfile.assignedSubjects.map((sub) => (
                    <li key={sub._id}>{sub.code} — {sub.name} (Sem {sub.semester})</li>
                  ))}
                </ul>
              ) : (
                <p className="subtext">No subjects assigned yet.</p>
              )}
            </article>
          </div>
        )}
      </section>
    );
  }

  const columns = [
    { key: 'employeeId', label: 'Employee ID', render: (row) => <strong>{row.employeeId}</strong> },
    { key: 'name', label: 'Name & Email', render: (row) => <div><strong>{row.user?.name || '—'}</strong><span className="subtext">{row.user?.email || ''}</span></div> },
    { key: 'department', label: 'Department', render: (row) => row.department?.code || '—' },
    { key: 'designation', label: 'Designation', render: (row) => <div><span>{row.designation}</span><span className="subtext">{row.user?.role?.toUpperCase()}</span></div> },
    { key: 'subjects', label: 'Assigned Subjects', render: (row) => row.assignedSubjects?.length ? `${row.assignedSubjects.length} subject(s)` : '—' },
    { key: 'employmentStatus', label: 'Status', render: (row) => <StatusBadge status={row.employmentStatus} /> },
    ...(canEdit
      ? [{
          key: 'actions',
          label: 'Actions',
          render: (row) => (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>Edit</button>
          )
        }]
      : [])
  ];

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Core Management</p>
          <h1>Staff &amp; Faculty</h1>
        </div>
        <div className="page-actions">
          {canExport && (
            <button type="button" className="btn btn-secondary" onClick={handleExport}>
              <Download size={16} />
              <span>Export CSV</span>
            </button>
          )}
          {canCreate && (
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setImportOpen(true)}>
                <Upload size={16} />
                <span>Import CSV</span>
              </button>
              <button type="button" className="btn btn-primary" onClick={openCreate}>
                <Plus size={16} />
                <span>Add staff</span>
              </button>
            </>
          )}
        </div>
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      <div className="card-panel">
        <FilterBar
          searchValue={list.filters.search}
          onSearchChange={(val) => list.updateFilter('search', val)}
          searchPlaceholder="Search name, email, employee ID..."
          filters={[
            {
              key: 'department',
              label: 'Departments',
              value: list.filters.department,
              onChange: (val) => list.updateFilter('department', val),
              options: departments.map((d) => ({ value: d._id, label: `${d.code} - ${d.name}` }))
            },
            {
              key: 'employmentStatus',
              label: 'Status',
              value: list.filters.employmentStatus,
              onChange: (val) => list.updateFilter('employmentStatus', val),
              options: EMPLOYMENT_STATUSES.map((s) => ({ value: s, label: s.replace('_', ' ') }))
            }
          ]}
          onReset={list.resetFilters}
        />

        <DataTable columns={columns} rows={list.items} loading={list.loading} error={list.error} onRetry={list.reload} />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      <ModalForm
        open={modalOpen}
        title={editing ? 'Edit staff profile' : 'Onboard staff & user account'}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="staff-name">Full name</label>
            <input id="staff-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="staff-empid">Employee ID</label>
            <input id="staff-empid" required disabled={Boolean(editing)} value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} />
          </div>
          {!editing && (
            <>
              <div className="form-field">
                <label htmlFor="staff-email">Email</label>
                <input id="staff-email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div className="form-field">
                <label htmlFor="staff-password">Initial password (min 8 chars)</label>
                <input id="staff-password" type="password" minLength={8} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              </div>
              <div className="form-field">
                <label htmlFor="staff-role">Account role</label>
                <select id="staff-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                  <option value="staff">Staff / Faculty</option>
                  <option value="hod">HOD</option>
                </select>
              </div>
            </>
          )}
          <div className="form-field">
            <label htmlFor="staff-dept">Department</label>
            <select
              id="staff-dept"
              required
              disabled={user?.role === 'hod'}
              value={form.department}
              onChange={(e) => {
                const nextDept = e.target.value;
                const allowedSubIds = new Set(
                  subjects
                    .filter((sub) => (sub.department?._id || sub.department) === nextDept)
                    .map((sub) => sub._id)
                );
                setForm({
                  ...form,
                  department: nextDept,
                  assignedSubjects: form.assignedSubjects.filter((id) => allowedSubIds.has(id))
                });
              }}
            >
              <option value="">Select department</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="staff-desig">Designation</label>
            <input id="staff-desig" required value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="staff-qual">Qualification</label>
            <input id="staff-qual" value={form.qualification} onChange={(e) => setForm({ ...form, qualification: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="staff-phone">Phone</label>
            <input id="staff-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="staff-status">Employment status</label>
            <select id="staff-status" value={form.employmentStatus} onChange={(e) => setForm({ ...form, employmentStatus: e.target.value })}>
              {EMPLOYMENT_STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
            </select>
          </div>
          <div className="form-field full-width">
            <label>Assigned Subjects</label>
            <div className="checkbox-list">
              {subjects
                .filter((sub) => !form.department || (sub.department?._id || sub.department) === form.department)
                .map((sub) => (
                  <label className="checkbox-item" key={sub._id}>
                    <input
                      type="checkbox"
                      checked={form.assignedSubjects.includes(sub._id)}
                      onChange={() => toggleSubject(sub._id)}
                    />
                    <span>{sub.code} — {sub.name}</span>
                  </label>
                ))}
              {subjects.filter((sub) => !form.department || (sub.department?._id || sub.department) === form.department).length === 0 && (
                <span className="subtext">No subjects available for the selected department.</span>
              )}
            </div>
          </div>
        </div>
      </ModalForm>

      <CsvImportModal
        open={importOpen}
        title="Import staff CSV"
        requiredColumns={['name', 'email', 'password', 'employeeId', 'departmentCode', 'designation']}
        onClose={() => setImportOpen(false)}
        onImport={staffApi.importCsv}
        onCompleted={list.reload}
      />
    </section>
  );
}
