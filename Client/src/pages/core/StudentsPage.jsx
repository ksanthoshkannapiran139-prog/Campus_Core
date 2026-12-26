import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Plus, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canManageStructure } from '../../routes/navigation.js';
import {
  batchesApi,
  coursesApi,
  departmentsApi,
  parentsApi,
  sectionsApi,
  studentsApi,
  triggerCsvDownload
} from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';
import { CsvImportModal } from '../../components/common/CsvImportModal.jsx';
import { ExcelImportModal } from '../../components/common/ExcelImportModal.jsx';

const ACADEMIC_STATUSES = ['active', 'graduated', 'suspended', 'dropped'];
const EMPTY_FORM = {
  name: '', email: '', password: '', rollNumber: '', admissionNumber: '',
  section: '', currentSemester: 1, gender: '', phone: '', address: '', academicStatus: 'active'
};

export function StudentsPage() {
  const { user } = useAuth();
  const isStudent = user?.role === 'student';
  const isParent = user?.role === 'parent';
  const isSelfView = isStudent || isParent;

  const canCreate = canManageStructure(user?.role);
  const canEdit = canCreate || user?.role === 'hod';
  const canExport = ['super_admin', 'admin', 'hod'].includes(user?.role);

  const list = useResourceList(
    studentsApi.list,
    { search: '', department: '', course: '', batch: '', section: '', academicStatus: '' },
    !isSelfView
  );

  const [selfData, setSelfData] = useState(null);
  const [selfLoading, setSelfLoading] = useState(isSelfView);
  const [selfError, setSelfError] = useState('');

  const [departments, setDepartments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [batches, setBatches] = useState([]);
  const [sections, setSections] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [excelImportOpen, setExcelImportOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    if (isStudent) {
      setSelfLoading(true);
      studentsApi.getMe()
        .then((stu) => setSelfData([stu]))
        .catch((err) => setSelfError(getApiErrorMessage(err, 'Unable to load student profile.')))
        .finally(() => setSelfLoading(false));
      return;
    }
    if (isParent) {
      setSelfLoading(true);
      parentsApi.getMyStudents()
        .then((mappings) => setSelfData(mappings.map((m) => m.student)))
        .catch((err) => setSelfError(getApiErrorMessage(err, 'Unable to load linked students.')))
        .finally(() => setSelfLoading(false));
      return;
    }

    departmentsApi.list({ limit: 100 }).then((r) => setDepartments(r.items || [])).catch(() => {});
    coursesApi.list({ limit: 100 }).then((r) => setCourses(r.items || [])).catch(() => {});
    batchesApi.list({ limit: 100 }).then((r) => setBatches(r.items || [])).catch(() => {});
    sectionsApi.list({ limit: 100 }).then((r) => setSections(r.items || [])).catch(() => {});
  }, [isStudent, isParent]);

  function openCreate() {
    setEditing(null);
    const firstSec = sections[0];
    setForm({ ...EMPTY_FORM, section: firstSec?._id || '', currentSemester: firstSec?.semester || 1 });
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(row) {
    setEditing(row);
    setForm({
      name: row.user?.name || '',
      email: row.user?.email || '',
      password: '',
      rollNumber: row.rollNumber || '',
      admissionNumber: row.admissionNumber || '',
      section: row.section?._id || row.section || '',
      currentSemester: row.currentSemester || 1,
      gender: row.gender || '',
      phone: row.phone || '',
      address: row.address || '',
      academicStatus: row.academicStatus || 'active'
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      if (editing) {
        await studentsApi.update(editing._id, {
          name: form.name,
          section: form.section,
          currentSemester: Number(form.currentSemester),
          gender: form.gender,
          phone: form.phone,
          address: form.address,
          academicStatus: form.academicStatus
        });
        setNotice(`Student "${form.name}" updated.`);
      } else {
        await studentsApi.create({
          ...form,
          currentSemester: Number(form.currentSemester)
        });
        setNotice(`Student "${form.name}" enrolled.`);
      }
      setModalOpen(false);
      await list.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to save student record.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleExport() {
    setActionError('');
    try {
      const blob = await studentsApi.exportCsv(list.filters);
      triggerCsvDownload(blob, 'campuscore-students.csv');
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to export students CSV.'));
    }
  }

  if (isSelfView) {
    return (
      <section className="dashboard-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">{isParent ? 'Parent Portal' : 'Student Portal'}</p>
            <h1>{isParent ? 'Verified Students' : 'My Student Profile'}</h1>
          </div>
        </div>
        {selfLoading && <div className="card-panel"><div className="panel-state"><span className="spinner" /><span>Loading...</span></div></div>}
        {selfError && <div className="alert-banner alert-error" role="alert">{selfError}</div>}
        {!selfLoading && !selfError && (!selfData || selfData.length === 0) && (
          <div className="card-panel"><div className="panel-state"><strong>No verified student records available.</strong></div></div>
        )}
        {selfData?.length > 0 && (
          <div className="profile-grid">
            {selfData.map((stu) => (
              <article className="profile-card" key={stu._id}>
                <h2>{stu.user?.name} ({stu.rollNumber})</h2>
                <dl className="detail-list">
                  <div className="detail-row"><dt>Admission No</dt><dd>{stu.admissionNumber}</dd></div>
                  <div className="detail-row"><dt>Department</dt><dd>{stu.department?.name}</dd></div>
                  <div className="detail-row"><dt>Course</dt><dd>{stu.course?.name}</dd></div>
                  <div className="detail-row"><dt>Batch / Section</dt><dd>{stu.batch?.name} / Sec {stu.section?.name}</dd></div>
                  <div className="detail-row"><dt>Semester</dt><dd>Semester {stu.currentSemester}</dd></div>
                  <div className="detail-row"><dt>Status</dt><dd><StatusBadge status={stu.academicStatus} /></dd></div>
                </dl>
              </article>
            ))}
          </div>
        )}
      </section>
    );
  }

  const columns = [
    { key: 'rollNumber', label: 'Roll No', render: (row) => <div><strong>{row.rollNumber}</strong><span className="subtext">{row.admissionNumber}</span></div> },
    { key: 'name', label: 'Student', render: (row) => <div><strong>{row.user?.name || '—'}</strong><span className="subtext">{row.user?.email || ''}</span></div> },
    { key: 'course', label: 'Program', render: (row) => <div><span>{row.course?.code || '—'}</span><span className="subtext">{row.batch?.name || ''} • Sec {row.section?.name || '—'}</span></div> },
    { key: 'currentSemester', label: 'Semester', render: (row) => `Sem ${row.currentSemester}` },
    { key: 'academicStatus', label: 'Status', render: (row) => <StatusBadge status={row.academicStatus} /> },
    ...(canEdit
      ? [{
          key: 'actions',
          label: 'Actions',
          render: (row) => <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(row)}>Edit</button>
        }]
      : [])
  ];

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Core Management</p>
          <h1>Students</h1>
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
              <button type="button" className="btn btn-secondary" onClick={() => setExcelImportOpen(true)}>
                <FileSpreadsheet size={16} />
                <span>Import Excel</span>
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setImportOpen(true)}>
                <Upload size={16} />
                <span>Import CSV</span>
              </button>
              <button type="button" className="btn btn-primary" onClick={openCreate}>
                <Plus size={16} />
                <span>Add student</span>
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
          searchPlaceholder="Search roll no, name, email..."
          filters={[
            {
              key: 'department',
              label: 'Departments',
              value: list.filters.department,
              onChange: (val) => list.updateFilter('department', val),
              options: departments.map((d) => ({ value: d._id, label: d.code }))
            },
            {
              key: 'course',
              label: 'Courses',
              value: list.filters.course,
              onChange: (val) => list.updateFilter('course', val),
              options: courses.map((c) => ({ value: c._id, label: c.code }))
            },
            {
              key: 'batch',
              label: 'Batches',
              value: list.filters.batch,
              onChange: (val) => list.updateFilter('batch', val),
              options: batches.map((b) => ({ value: b._id, label: b.name }))
            },
            {
              key: 'section',
              label: 'Sections',
              value: list.filters.section,
              onChange: (val) => list.updateFilter('section', val),
              options: sections.map((s) => ({ value: s._id, label: `Sem ${s.semester} - Sec ${s.name}` }))
            },
            {
              key: 'academicStatus',
              label: 'Status',
              value: list.filters.academicStatus,
              onChange: (val) => list.updateFilter('academicStatus', val),
              options: ACADEMIC_STATUSES.map((s) => ({ value: s, label: s }))
            }
          ]}
          onReset={list.resetFilters}
        />

        <DataTable columns={columns} rows={list.items} loading={list.loading} error={list.error} onRetry={list.reload} />
        <Pagination meta={list.meta} onPageChange={list.setPage} />
      </div>

      <ModalForm
        open={modalOpen}
        title={editing ? 'Edit student profile' : 'Enroll student & user account'}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="stu-name">Full name</label>
            <input id="stu-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="stu-roll">Roll number</label>
            <input id="stu-roll" required disabled={Boolean(editing)} value={form.rollNumber} onChange={(e) => setForm({ ...form, rollNumber: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="stu-adm">Admission number</label>
            <input id="stu-adm" required disabled={Boolean(editing)} value={form.admissionNumber} onChange={(e) => setForm({ ...form, admissionNumber: e.target.value })} />
          </div>
          {!editing && (
            <>
              <div className="form-field">
                <label htmlFor="stu-email">Email</label>
                <input id="stu-email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div className="form-field">
                <label htmlFor="stu-pwd">Initial password (min 8 chars)</label>
                <input id="stu-pwd" type="password" minLength={8} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              </div>
            </>
          )}
          <div className="form-field">
            <label htmlFor="stu-sec">Class &amp; Section</label>
            <select id="stu-sec" required value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })}>
              <option value="">Select section</option>
              {sections.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.course?.code || ''} • {s.batch?.name || ''} • Sem {s.semester} • Sec {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="stu-sem">Current semester</label>
            <input id="stu-sem" type="number" min={1} max={20} required value={form.currentSemester} onChange={(e) => setForm({ ...form, currentSemester: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="stu-phone">Phone</label>
            <input id="stu-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="stu-status">Academic status</label>
            <select id="stu-status" value={form.academicStatus} onChange={(e) => setForm({ ...form, academicStatus: e.target.value })}>
              {ACADEMIC_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="form-field full-width">
            <label htmlFor="stu-address">Address</label>
            <textarea id="stu-address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
        </div>
      </ModalForm>

      <CsvImportModal
        open={importOpen}
        title="Import students CSV"
        requiredColumns={['name', 'email', 'password', 'rollNumber', 'admissionNumber', 'courseCode', 'batchName', 'sectionName', 'semester']}
        onClose={() => setImportOpen(false)}
        onImport={studentsApi.importCsv}
        onCompleted={list.reload}
      />

      <ExcelImportModal
        open={excelImportOpen}
        title="Bulk Student Import (.xlsx)"
        templateFilename="student-import-template.xlsx"
        description="Upload a .xlsx file without passwords. Accounts are provisioned securely on confirmation after preview validation."
        onClose={() => setExcelImportOpen(false)}
        onDownloadTemplate={studentsApi.downloadImportTemplate}
        onPreview={studentsApi.previewExcelImport}
        onConfirm={studentsApi.confirmExcelImport}
        previewColumns={[
          { key: 'rollNumber', label: 'Roll No' },
          { key: 'name', label: 'Student' },
          { key: 'email', label: 'Email' },
          { key: 'courseCode', label: 'Course' },
          { key: 'batchName', label: 'Batch' },
          { key: 'sectionName', label: 'Section' },
          { key: 'semester', label: 'Sem' }
        ]}
        onCompleted={list.reload}
      />
    </section>
  );
}
