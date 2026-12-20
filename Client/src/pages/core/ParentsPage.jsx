import { useEffect, useState } from 'react';
import { Link2, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canManageStructure, canVerifyParentMappings } from '../../routes/navigation.js';
import { parentsApi, studentsApi } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const RELATIONSHIPS = ['father', 'mother', 'guardian'];
const EMPTY_PARENT_FORM = { name: '', email: '', password: '', phone: '', occupation: '', address: '' };

export function ParentsPage() {
  const { user } = useAuth();
  const isParent = user?.role === 'parent';
  const canCreate = canManageStructure(user?.role);
  const canVerify = canVerifyParentMappings(user?.role);

  const list = useResourceList(parentsApi.list, { search: '', verificationStatus: '' }, !isParent);

  const [myStudents, setMyStudents] = useState([]);
  const [myLoading, setMyLoading] = useState(isParent);
  const [myError, setMyError] = useState('');

  const [studentsOptions, setStudentsOptions] = useState([]);
  const [parentModalOpen, setParentModalOpen] = useState(false);
  const [parentForm, setParentForm] = useState(EMPTY_PARENT_FORM);

  const [mappingModalParent, setMappingModalParent] = useState(null);
  const [mappingForm, setMappingForm] = useState({ student: '', relationship: 'father', isPrimary: false });

  const [verifyModal, setVerifyModal] = useState(null);
  const [verifyForm, setVerifyForm] = useState({ verificationStatus: 'verified', remarks: '' });

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (isParent) {
      setMyLoading(true);
      parentsApi.getMyStudents()
        .then((items) => setMyStudents(items))
        .catch((err) => setMyError(getApiErrorMessage(err, 'Unable to load verified linked students.')))
        .finally(() => setMyLoading(false));
      return;
    }
    if (canCreate) {
      studentsApi.list({ limit: 100 }).then((r) => setStudentsOptions(r.items || [])).catch(() => {});
    }
  }, [isParent, canCreate]);

  async function handleCreateParent(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      await parentsApi.create(parentForm);
      setNotice(`Parent account "${parentForm.name}" created.`);
      setParentModalOpen(false);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to create parent profile.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddMapping(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      await parentsApi.addMapping(mappingModalParent._id, mappingForm);
      setNotice('Student mapping added with pending verification.');
      setMappingModalParent(null);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to add mapping.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyMapping(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      await parentsApi.verifyMapping(verifyModal.parentId, verifyModal.mappingId, verifyForm);
      setNotice(`Mapping marked as ${verifyForm.verificationStatus}.`);
      setVerifyModal(null);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to update verification status.'));
    } finally {
      setSubmitting(false);
    }
  }

  if (isParent) {
    return (
      <section className="dashboard-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">Parent Portal</p>
            <h1>Verified Linked Students</h1>
          </div>
        </div>
        {myLoading && <div className="card-panel"><div className="panel-state"><span className="spinner" /><span>Loading...</span></div></div>}
        {myError && <div className="alert-banner alert-error" role="alert">{myError}</div>}
        {!myLoading && !myError && myStudents.length === 0 && (
          <div className="card-panel">
            <div className="panel-state">
              <strong>No verified student mappings yet</strong>
              <p style={{ margin: 0 }}>Only institution-verified parent-student relationships are displayed.</p>
            </div>
          </div>
        )}
        {myStudents.length > 0 && (
          <div className="profile-grid">
            {myStudents.map((entry) => (
              <article className="profile-card" key={entry.mappingId}>
                <h2>{entry.student?.user?.name} ({entry.student?.rollNumber})</h2>
                <dl className="detail-list">
                  <div className="detail-row"><dt>Relationship</dt><dd style={{ textTransform: 'capitalize' }}>{entry.relationship}</dd></div>
                  <div className="detail-row"><dt>Department</dt><dd>{entry.student?.department?.name}</dd></div>
                  <div className="detail-row"><dt>Course</dt><dd>{entry.student?.course?.name}</dd></div>
                  <div className="detail-row"><dt>Batch / Section</dt><dd>{entry.student?.batch?.name} / Sec {entry.student?.section?.name}</dd></div>
                  <div className="detail-row"><dt>Verification</dt><dd><StatusBadge status="verified" /></dd></div>
                </dl>
              </article>
            ))}
          </div>
        )}
      </section>
    );
  }

  const columns = [
    { key: 'name', label: 'Parent', render: (row) => <div><strong>{row.user?.name || '—'}</strong><span className="subtext">{row.user?.email || ''}</span></div> },
    { key: 'phone', label: 'Contact', render: (row) => <div><span>{row.phone || '—'}</span><span className="subtext">{row.occupation || ''}</span></div> },
    {
      key: 'linkedStudents',
      label: 'Linked Students & Verification',
      render: (row) => (
        <div style={{ display: 'grid', gap: 6 }}>
          {(row.linkedStudents || []).length === 0 && <span className="subtext">No linked students</span>}
          {(row.linkedStudents || []).map((m) => (
            <div key={m._id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <span>
                <strong>{m.student?.rollNumber || 'Student'}</strong> ({m.student?.user?.name || ''}, {m.relationship})
              </span>
              <StatusBadge status={m.verificationStatus} />
              {canVerify && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setFormError('');
                    setVerifyForm({ verificationStatus: m.verificationStatus === 'verified' ? 'rejected' : 'verified', remarks: m.remarks || '' });
                    setVerifyModal({ parentId: row._id, mappingId: m._id, studentRoll: m.student?.rollNumber });
                  }}
                >
                  Review
                </button>
              )}
            </div>
          ))}
        </div>
      )
    },
    ...(canCreate
      ? [{
          key: 'actions',
          label: 'Actions',
          render: (row) => (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setFormError('');
                setMappingForm({ student: studentsOptions[0]?._id || '', relationship: 'father', isPrimary: false });
                setMappingModalParent(row);
              }}
            >
              <Link2 size={14} />
              <span>Link student</span>
            </button>
          )
        }]
      : [])
  ];

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Core Management</p>
          <h1>Parents &amp; Verified Mappings</h1>
        </div>
        {canCreate && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setParentForm(EMPTY_PARENT_FORM);
              setFormError('');
              setParentModalOpen(true);
            }}
          >
            <Plus size={16} />
            <span>Add parent</span>
          </button>
        )}
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}

      <div className="card-panel">
        <FilterBar
          searchValue={list.filters.search}
          onSearchChange={(val) => list.updateFilter('search', val)}
          searchPlaceholder="Search parent name, email, phone..."
          filters={[
            {
              key: 'verificationStatus',
              label: 'Verification',
              value: list.filters.verificationStatus,
              onChange: (val) => list.updateFilter('verificationStatus', val),
              options: [
                { value: 'pending', label: 'Pending' },
                { value: 'verified', label: 'Verified' },
                { value: 'rejected', label: 'Rejected' }
              ]
            }
          ]}
          onReset={list.resetFilters}
        />

        <DataTable columns={columns} rows={list.items} loading={list.loading} error={list.error} onRetry={list.reload} />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      <ModalForm
        open={parentModalOpen}
        title="Create parent & user account"
        onClose={() => setParentModalOpen(false)}
        onSubmit={handleCreateParent}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="par-name">Full name</label>
            <input id="par-name" required value={parentForm.name} onChange={(e) => setParentForm({ ...parentForm, name: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="par-email">Email</label>
            <input id="par-email" type="email" required value={parentForm.email} onChange={(e) => setParentForm({ ...parentForm, email: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="par-pwd">Initial password (min 8 chars)</label>
            <input id="par-pwd" type="password" minLength={8} required value={parentForm.password} onChange={(e) => setParentForm({ ...parentForm, password: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="par-phone">Phone</label>
            <input id="par-phone" value={parentForm.phone} onChange={(e) => setParentForm({ ...parentForm, phone: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="par-occ">Occupation</label>
            <input id="par-occ" value={parentForm.occupation} onChange={(e) => setParentForm({ ...parentForm, occupation: e.target.value })} />
          </div>
          <div className="form-field full-width">
            <label htmlFor="par-addr">Address</label>
            <textarea id="par-addr" value={parentForm.address} onChange={(e) => setParentForm({ ...parentForm, address: e.target.value })} />
          </div>
        </div>
      </ModalForm>

      <ModalForm
        open={Boolean(mappingModalParent)}
        title={`Link student to ${mappingModalParent?.user?.name || 'Parent'}`}
        onClose={() => setMappingModalParent(null)}
        onSubmit={handleAddMapping}
        submitLabel="Add pending mapping"
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field full-width">
            <label htmlFor="map-student">Student</label>
            <select id="map-student" required value={mappingForm.student} onChange={(e) => setMappingForm({ ...mappingForm, student: e.target.value })}>
              <option value="">Select student</option>
              {studentsOptions.map((s) => (
                <option key={s._id} value={s._id}>{s.rollNumber} — {s.user?.name}</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="map-rel">Relationship</label>
            <select id="map-rel" value={mappingForm.relationship} onChange={(e) => setMappingForm({ ...mappingForm, relationship: e.target.value })}>
              {RELATIONSHIPS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
        </div>
      </ModalForm>

      <ModalForm
        open={Boolean(verifyModal)}
        title={`Verify mapping (${verifyModal?.studentRoll || ''})`}
        onClose={() => setVerifyModal(null)}
        onSubmit={handleVerifyMapping}
        submitLabel="Save decision"
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="ver-status">Decision</label>
            <select id="ver-status" value={verifyForm.verificationStatus} onChange={(e) => setVerifyForm({ ...verifyForm, verificationStatus: e.target.value })}>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
          <div className="form-field full-width">
            <label htmlFor="ver-remarks">Verification remarks</label>
            <textarea id="ver-remarks" value={verifyForm.remarks} onChange={(e) => setVerifyForm({ ...verifyForm, remarks: e.target.value })} />
          </div>
        </div>
      </ModalForm>
    </section>
  );
}
