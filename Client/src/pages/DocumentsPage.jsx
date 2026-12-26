import { useEffect, useState } from 'react';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { canUploadDocuments } from '../routes/navigation.js';
import { filesApi } from '../services/fileService.js';
import { departmentsApi, staffApi, studentsApi, triggerCsvDownload } from '../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../hooks/useResourceList.js';
import { ConfirmDialog } from '../components/common/ConfirmDialog.jsx';
import { FilterBar } from '../components/common/FilterBar.jsx';
import { DataTable } from '../components/common/DataTable.jsx';
import { Pagination } from '../components/common/Pagination.jsx';
import { StatusBadge } from '../components/common/StatusBadge.jsx';
import { ModalForm } from '../components/common/ModalForm.jsx';

const CATEGORY_OPTIONS = [
  { value: 'student_certificate', label: 'Student Certificate' },
  { value: 'student_identity', label: 'Student Identity Document' },
  { value: 'academic_document', label: 'Academic Document' },
  { value: 'staff_certificate', label: 'Staff Certificate' },
  { value: 'staff_employment', label: 'Staff Employment Document' }
];

const OWNER_TYPE_LABELS = {
  student: 'Student',
  staff: 'Staff',
  department: 'Department',
  institution: 'Institution'
};

const MAX_FILE_BYTES = 5 * 1024 * 1024;

function formatFileSize(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function allowedOwnerTypesForCategory(category, role) {
  if (['student_certificate', 'student_identity'].includes(category)) return ['student'];
  if (['staff_certificate', 'staff_employment'].includes(category)) return ['staff'];
  if (role === 'student') return ['student'];
  if (['hod', 'staff'].includes(role)) return ['department', 'student'];
  return ['institution', 'department', 'student'];
}

export function DocumentsPage() {
  const { user } = useAuth();
  const canUpload = canUploadDocuments(user?.role);

  const list = useResourceList(filesApi.list, {
    search: '',
    category: '',
    ownerType: ''
  });

  const [uploadOpen, setUploadOpen] = useState(false);
  const [form, setForm] = useState({
    title: '',
    description: '',
    category: user?.role === 'staff' ? 'academic_document' : 'student_certificate',
    ownerType: user?.role === 'staff' ? 'department' : 'student',
    student: '',
    staff: '',
    department: ''
  });
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [students, setStudents] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [studentSearch, setStudentSearch] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    if (!uploadOpen || !canUpload) return;
    if (['super_admin', 'admin', 'hod'].includes(user?.role)) {
      departmentsApi.list({ limit: 100 }).then((r) => setDepartments(r.items || [])).catch(() => {});
      staffApi.list({ limit: 100 }).then((r) => setStaffList(r.items || [])).catch(() => {});
    } else if (user?.role === 'staff') {
      departmentsApi.list({ limit: 100 }).then((r) => setDepartments(r.items || [])).catch(() => {});
    }
  }, [uploadOpen, canUpload, user?.role]);

  useEffect(() => {
    if (!uploadOpen || !['super_admin', 'admin', 'hod', 'staff'].includes(user?.role) || form.ownerType !== 'student') {
      return undefined;
    }
    let active = true;
    const timer = setTimeout(() => {
      studentsApi
        .list({ search: studentSearch.trim() || undefined, limit: 50 })
        .then((r) => {
          if (!active) return;
          const items = r.items || [];
          setStudents(items);
          setForm((prev) => ({
            ...prev,
            student: items.some((s) => s._id === prev.student) ? prev.student : (items[0]?._id || '')
          }));
        })
        .catch(() => {
          if (active) setStudents([]);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [uploadOpen, user?.role, form.ownerType, studentSearch]);

  function openUploadModal() {
    const defaultCat = user?.role === 'staff' ? 'academic_document' : 'student_certificate';
    const allowedOwners = allowedOwnerTypesForCategory(defaultCat, user?.role);
    setForm({
      title: '',
      description: '',
      category: defaultCat,
      ownerType: allowedOwners[0],
      student: '',
      staff: '',
      department: ''
    });
    setSelectedFile(null);
    setUploadProgress(0);
    setFormError('');
    setUploadOpen(true);
  }

  function handleCategoryChange(nextCategory) {
    const allowed = allowedOwnerTypesForCategory(nextCategory, user?.role);
    setForm((prev) => ({
      ...prev,
      category: nextCategory,
      ownerType: allowed.includes(prev.ownerType) ? prev.ownerType : allowed[0]
    }));
  }

  function canDeleteRow(row) {
    if (['super_admin', 'admin'].includes(user?.role)) return true;
    if (user?.role === 'hod' && row.ownerType !== 'institution') return true;
    if (['staff', 'student'].includes(user?.role)) {
      const uploaderId = row.uploadedBy?._id || row.uploadedBy;
      const currentUserId = user?.id || user?._id;
      return Boolean(uploaderId && currentUserId && String(uploaderId) === String(currentUserId));
    }
    return false;
  }

  async function handleUploadSubmit(event) {
    event.preventDefault();
    setFormError('');

    if (!selectedFile) {
      setFormError('Please select a document file to upload.');
      return;
    }
    if (selectedFile.size > MAX_FILE_BYTES) {
      setFormError('Document size cannot exceed 5 MB.');
      return;
    }

    const fd = new FormData();
    fd.append('file', selectedFile);
    fd.append('title', form.title.trim());
    fd.append('description', form.description.trim());
    fd.append('category', form.category);
    fd.append('ownerType', form.ownerType);

    if (form.ownerType === 'student' && user?.role !== 'student' && form.student) {
      fd.append('student', form.student);
    }
    if (form.ownerType === 'staff' && user?.role !== 'staff' && form.staff) {
      fd.append('staff', form.staff);
    }
    if (form.ownerType === 'department' && form.department) {
      fd.append('department', form.department);
    }

    setSubmitting(true);
    setUploadProgress(0);
    try {
      const created = await filesApi.upload(fd, setUploadProgress);
      setNotice(`Document "${created.title}" uploaded cleanly.`);
      setUploadOpen(false);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to upload document.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDownload(row) {
    setActionError('');
    try {
      const { blob, filename } = await filesApi.download(row._id, row.originalName || 'document');
      triggerCsvDownload(blob, filename);
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to download document.'));
    }
  }

  function handleDelete(row) {
    setDeleteTarget(row);
  }

  async function executeDelete() {
    if (!deleteTarget) return;
    setSubmitting(true);
    setActionError('');
    setNotice('');
    try {
      await filesApi.remove(deleteTarget._id);
      setNotice(`Document "${deleteTarget.title}" deleted.`);
      setDeleteTarget(null);
      await list.reload();
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to delete document.'));
      setDeleteTarget(null);
    } finally {
      setSubmitting(false);
    }
  }

  const availableCategoryOptions = CATEGORY_OPTIONS.filter((opt) => {
    if (user?.role === 'student') {
      return ['student_certificate', 'student_identity', 'academic_document'].includes(opt.value);
    }
    if (user?.role === 'staff') {
      return opt.value !== 'student_identity';
    }
    return true;
  });

  const ownerTypeChoices = allowedOwnerTypesForCategory(form.category, user?.role);

  const columns = [
    {
      key: 'title',
      label: 'Document',
      render: (row) => (
        <div>
          <strong>{row.title}</strong>
          <span className="subtext">
            {row.originalName} • {formatFileSize(row.sizeBytes)}
          </span>
        </div>
      )
    },
    {
      key: 'category',
      label: 'Category',
      render: (row) => <StatusBadge status={row.category} label={row.category.replace(/_/g, ' ')} />
    },
    {
      key: 'owner',
      label: 'Owner / Scope',
      render: (row) => {
        if (row.ownerType === 'student' && row.student) {
          return (
            <div>
              <strong>{row.student.user?.name || row.student.rollNumber}</strong>
              <span className="subtext">{row.student.rollNumber}</span>
            </div>
          );
        }
        if (row.ownerType === 'staff' && row.staff) {
          return (
            <div>
              <strong>{row.staff.user?.name || row.staff.employeeId}</strong>
              <span className="subtext">{row.staff.employeeId}</span>
            </div>
          );
        }
        if (row.ownerType === 'department' && row.department) {
          return (
            <div>
              <strong>{row.department.code}</strong>
              <span className="subtext">{row.department.name}</span>
            </div>
          );
        }
        return 'Institution-wide';
      }
    },
    {
      key: 'uploadedBy',
      label: 'Uploaded',
      render: (row) => (
        <div>
          <span>{row.uploadedBy?.name || '—'}</span>
          <span className="subtext">{new Date(row.createdAt).toLocaleDateString()}</span>
        </div>
      )
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (row) => (
        <div className="row-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleDownload(row)}>
            <Download size={14} />
            <span>Download</span>
          </button>
          {canDeleteRow(row) && (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDelete(row)}>
              <Trash2 size={14} />
              <span>Delete</span>
            </button>
          )}
        </div>
      )
    }
  ];

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Secure Vault</p>
          <h1>Documents &amp; Files</h1>
        </div>
        {canUpload && (
          <button type="button" className="btn btn-primary" onClick={openUploadModal}>
            <Plus size={16} />
            <span>Upload document</span>
          </button>
        )}
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      <div className="card-panel">
        <FilterBar
          searchValue={list.filters.search}
          onSearchChange={(val) => list.updateFilter('search', val)}
          searchPlaceholder="Search title, filename, or description..."
          filters={[
            {
              key: 'category',
              label: 'Category',
              value: list.filters.category,
              onChange: (val) => list.updateFilter('category', val),
              options: CATEGORY_OPTIONS
            },
            {
              key: 'ownerType',
              label: 'Scope',
              value: list.filters.ownerType,
              onChange: (val) => list.updateFilter('ownerType', val),
              options: Object.entries(OWNER_TYPE_LABELS).map(([value, label]) => ({ value, label }))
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
        open={uploadOpen}
        title="Upload Authorized Document"
        onClose={() => !submitting && setUploadOpen(false)}
        onSubmit={handleUploadSubmit}
        submitLabel={submitting ? `Uploading (${uploadProgress}%)...` : 'Upload document'}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field full-width">
            <label htmlFor="doc-title">Document Title</label>
            <input
              id="doc-title"
              required
              minLength={2}
              maxLength={160}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>

          <div className="form-field">
            <label htmlFor="doc-category">Category</label>
            <select
              id="doc-category"
              value={form.category}
              onChange={(e) => handleCategoryChange(e.target.value)}
            >
              {availableCategoryOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="doc-owner">Owner Type</label>
            <select
              id="doc-owner"
              value={form.ownerType}
              onChange={(e) => setForm({ ...form, ownerType: e.target.value })}
            >
              {ownerTypeChoices.map((ot) => (
                <option key={ot} value={ot}>{OWNER_TYPE_LABELS[ot]}</option>
              ))}
            </select>
          </div>

          {form.ownerType === 'student' && user?.role !== 'student' && (
            <>
              <div className="form-field full-width">
                <label htmlFor="doc-stu-search">Search Student</label>
                <input
                  id="doc-stu-search"
                  type="search"
                  placeholder="Search roll number or student name..."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                />
              </div>
              <div className="form-field full-width">
                <label htmlFor="doc-student">Student</label>
                <select
                  id="doc-student"
                  required
                  value={form.student}
                  onChange={(e) => setForm({ ...form, student: e.target.value })}
                >
                  <option value="">Select student</option>
                  {students.map((s) => (
                    <option key={s._id} value={s._id}>{s.rollNumber} — {s.user?.name}</option>
                  ))}
                </select>
              </div>
            </>
          )}

          {form.ownerType === 'staff' && ['super_admin', 'admin', 'hod'].includes(user?.role) && (
            <div className="form-field full-width">
              <label htmlFor="doc-staff">Staff Member</label>
              <select
                id="doc-staff"
                required
                value={form.staff}
                onChange={(e) => setForm({ ...form, staff: e.target.value })}
              >
                <option value="">Select staff member</option>
                {staffList.map((st) => (
                  <option key={st._id} value={st._id}>{st.employeeId} — {st.user?.name}</option>
                ))}
              </select>
            </div>
          )}

          {form.ownerType === 'department' && ['super_admin', 'admin'].includes(user?.role) && (
            <div className="form-field full-width">
              <label htmlFor="doc-dept">Department</label>
              <select
                id="doc-dept"
                required
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
              >
                <option value="">Select department</option>
                {departments.map((d) => (
                  <option key={d._id} value={d._id}>{d.code} — {d.name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="form-field full-width">
            <label htmlFor="doc-desc">Description (optional)</label>
            <textarea
              id="doc-desc"
              maxLength={400}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>

          <div className="form-field full-width">
            <label htmlFor="doc-file">File (PDF, PNG, JPG, WEBP, DOCX, XLSX — Max 5 MB)</label>
            <input
              id="doc-file"
              type="file"
              required
              accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
            />
          </div>

          {submitting && (
            <div className="form-field full-width">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Upload size={14} />
                <span className="subtext">Upload progress: {uploadProgress}%</span>
              </div>
              <progress value={uploadProgress} max={100} style={{ width: '100%' }} />
            </div>
          )}
        </div>
      </ModalForm>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Document Permanently"
        message={deleteTarget ? `Delete "${deleteTarget.title}" permanently from private storage?` : ''}
        confirmLabel="Delete Document"
        submitting={submitting}
        onConfirm={executeDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
