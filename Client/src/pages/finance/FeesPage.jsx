import { useCallback, useEffect, useState } from 'react';
import { Layers, Plus, RefreshCw, Tag } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { canGrantFeeWaiver, canManageFees } from '../../routes/navigation.js';
import { feesApi } from '../../services/feeService.js';
import { batchesApi, coursesApi, sectionsApi, studentsApi } from '../../services/coreService.js';
import { getApiErrorMessage, useResourceList } from '../../hooks/useResourceList.js';
import { FilterBar } from '../../components/common/FilterBar.jsx';
import { DataTable } from '../../components/common/DataTable.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { ModalForm } from '../../components/common/ModalForm.jsx';

const formatCurrency = (amount) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(
    Number(amount || 0)
  );

export function FeesPage() {
  const { user } = useAuth();
  const isStudentOrParent = user?.role === 'student' || user?.role === 'parent';
  const canManage = canManageFees(user?.role);
  const canWaive = canGrantFeeWaiver(user?.role);

  const [activeTab, setActiveTab] = useState('invoices');
  const [summary, setSummary] = useState(null);

  const invoiceFetchFn = isStudentOrParent ? feesApi.listMyInvoices : feesApi.listInvoices;
  const invoiceList = useResourceList(invoiceFetchFn, { search: '', status: '', academicYear: '' });
  const structureList = useResourceList(
    feesApi.listStructures,
    { search: '', academicYear: '' },
    !isStudentOrParent
  );

  const [categories, setCategories] = useState([]);
  const [courses, setCourses] = useState([]);
  const [batches, setBatches] = useState([]);
  const [sections, setSections] = useState([]);
  const [studentsOptions, setStudentsOptions] = useState([]);
  const [studentSearch, setStudentSearch] = useState('');

  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [catForm, setCatForm] = useState({ name: '', code: '', description: '' });

  const [structureModalOpen, setStructureModalOpen] = useState(false);
  const [structForm, setStructForm] = useState({
    code: '',
    name: '',
    academicYear: '2026-2027',
    course: '',
    batch: '',
    semester: 1,
    defaultDueDate: '',
    items: [{ category: '', amount: '', description: '' }]
  });

  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [cancelModalInvoice, setCancelModalInvoice] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [invForm, setInvForm] = useState({
    student: '',
    feeStructure: '',
    academicYear: '2026-2027',
    semester: 1,
    dueDate: '',
    notes: ''
  });

  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState({
    feeStructure: '',
    batch: '',
    section: '',
    semester: '',
    dueDate: '',
    notes: ''
  });

  const [waiverInvoice, setWaiverInvoice] = useState(null);
  const [waiverForm, setWaiverForm] = useState({ amount: '', reason: '' });
  const [detailInvoice, setDetailInvoice] = useState(null);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const reloadSummaryAndMetadata = useCallback(async () => {
    try {
      const sum = await feesApi.getSummary();
      setSummary(sum);
    } catch {
      setSummary(null);
    }
    if (!isStudentOrParent) {
      feesApi.listCategories().then(setCategories).catch(() => {});
      if (canManage) {
        coursesApi.list({ limit: 100 }).then((r) => setCourses(r.items || [])).catch(() => {});
        batchesApi.list({ limit: 100 }).then((r) => setBatches(r.items || [])).catch(() => {});
        sectionsApi.list({ limit: 100 }).then((r) => setSections(r.items || [])).catch(() => {});
      }
    }
  }, [isStudentOrParent, canManage]);

  useEffect(() => {
    reloadSummaryAndMetadata();
  }, [reloadSummaryAndMetadata]);

  useEffect(() => {
    if (!invoiceModalOpen || !canManage) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      studentsApi
        .list({ search: studentSearch.trim() || undefined, academicStatus: 'active', limit: 50 })
        .then((r) => {
          if (!active) return;
          const items = r.items || [];
          setStudentsOptions(items);
          setInvForm((prev) => ({
            ...prev,
            student: items.some((s) => s._id === prev.student) ? prev.student : (items[0]?._id || '')
          }));
        })
        .catch(() => {
          if (active) setStudentsOptions([]);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [invoiceModalOpen, canManage, studentSearch]);

  async function handleCreateCategory(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      await feesApi.createCategory(catForm);
      setNotice(`Fee category "${catForm.code.toUpperCase()}" created.`);
      setCategoryModalOpen(false);
      await reloadSummaryAndMetadata();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to create fee category.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateStructure(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      await feesApi.createStructure({
        ...structForm,
        batch: structForm.batch || null,
        semester: structForm.semester ? Number(structForm.semester) : null,
        defaultDueDate: structForm.defaultDueDate || null,
        items: structForm.items.map((item) => ({
          category: item.category,
          amount: Number(item.amount),
          description: item.description
        }))
      });
      setNotice(`Fee structure "${structForm.code.toUpperCase()}" created.`);
      setStructureModalOpen(false);
      await structureList.reload();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to create fee structure.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateInvoice(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      await feesApi.createInvoice({
        student: invForm.student,
        feeStructure: invForm.feeStructure,
        academicYear: invForm.academicYear,
        semester: Number(invForm.semester),
        dueDate: invForm.dueDate,
        notes: invForm.notes
      });
      setNotice('Fee invoice issued.');
      setInvoiceModalOpen(false);
      await Promise.all([invoiceList.reload(), reloadSummaryAndMetadata()]);
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to issue fee invoice.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBulkInvoices(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      const result = await feesApi.bulkCreateInvoices({
        feeStructure: bulkForm.feeStructure,
        batch: bulkForm.batch,
        section: bulkForm.section || undefined,
        semester: bulkForm.semester ? Number(bulkForm.semester) : undefined,
        dueDate: bulkForm.dueDate,
        notes: bulkForm.notes
      });
      setNotice(
        `Bulk issuance complete: ${result.createdCount} invoice(s) created, ${result.skippedCount} skipped.`
      );
      setBulkModalOpen(false);
      await Promise.all([invoiceList.reload(), reloadSummaryAndMetadata()]);
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to bulk issue fee invoices.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApplyWaiver(event) {
    event.preventDefault();
    if (!waiverInvoice) return;
    setSubmitting(true);
    setFormError('');
    try {
      const updated = await feesApi.applyWaiver(waiverInvoice._id, {
        amount: Number(waiverForm.amount),
        reason: waiverForm.reason
      });
      setNotice(`Applied waiver to ${updated.invoiceNumber}. Remaining dues: ${formatCurrency(updated.outstandingAmount)}.`);
      setWaiverInvoice(null);
      await Promise.all([invoiceList.reload(), reloadSummaryAndMetadata()]);
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to apply fee waiver.'));
    } finally {
      setSubmitting(false);
    }
  }

  function handleCancelInvoice(row) {
    setFormError('');
    setCancelReason('');
    setCancelModalInvoice(row);
  }

  async function executeCancelInvoice(event) {
    event.preventDefault();
    if (!cancelModalInvoice) return;
    setSubmitting(true);
    setActionError('');
    setFormError('');
    setNotice('');
    try {
      await feesApi.cancelInvoice(cancelModalInvoice._id, { reason: cancelReason });
      setNotice(`Invoice ${cancelModalInvoice.invoiceNumber} cancelled.`);
      setCancelModalInvoice(null);
      await Promise.all([invoiceList.reload(), reloadSummaryAndMetadata()]);
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Unable to cancel invoice.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSyncOverdue() {
    setActionError('');
    setNotice('');
    try {
      const res = await feesApi.syncOverdue();
      setNotice(`Overdue status sync complete (${res.updatedCount} invoice(s) updated).`);
      await Promise.all([invoiceList.reload(), reloadSummaryAndMetadata()]);
    } catch (err) {
      setActionError(getApiErrorMessage(err, 'Unable to sync overdue invoices.'));
    }
  }

  const invoiceColumns = [
    {
      key: 'invoiceNumber',
      label: 'Invoice',
      render: (row) => (
        <div>
          <strong>{row.invoiceNumber}</strong>
          <span className="subtext">{row.feeStructure?.code || 'Custom'} • {row.academicYear} Sem {row.semester}</span>
        </div>
      )
    },
    {
      key: 'student',
      label: 'Student',
      render: (row) => (
        <div>
          <strong>{row.student?.user?.name || '—'}</strong>
          <span className="subtext">{row.student?.rollNumber} • {row.course?.code}</span>
        </div>
      )
    },
    {
      key: 'amounts',
      label: 'Billed / Waived',
      render: (row) => (
        <div>
          <strong>{formatCurrency(row.grossAmount)}</strong>
          <span className="subtext">Waived: {formatCurrency(row.waiverAmount)}</span>
        </div>
      )
    },
    {
      key: 'outstanding',
      label: 'Outstanding Dues',
      render: (row) => <strong>{formatCurrency(row.outstandingAmount)}</strong>
    },
    {
      key: 'dueDate',
      label: 'Due Date',
      render: (row) => new Date(row.dueDate).toLocaleDateString()
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => <StatusBadge status={row.effectiveStatus || row.status} />
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (row) => (
        <div className="row-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDetailInvoice(row)}>
            Details
          </button>
          {canWaive && row.status !== 'cancelled' && Number(row.outstandingAmount) > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setFormError('');
                setWaiverForm({ amount: '', reason: '' });
                setWaiverInvoice(row);
              }}
            >
              Waiver
            </button>
          )}
          {canManage && row.status !== 'cancelled' && (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => handleCancelInvoice(row)}>
              Cancel
            </button>
          )}
        </div>
      )
    }
  ];

  const structureColumns = [
    {
      key: 'code',
      label: 'Structure',
      render: (row) => (
        <div>
          <strong>{row.code}</strong>
          <span className="subtext">{row.name}</span>
        </div>
      )
    },
    {
      key: 'course',
      label: 'Program / Year',
      render: (row) => (
        <div>
          <strong>{row.course?.code}</strong>
          <span className="subtext">{row.academicYear}{row.semester ? ` • Sem ${row.semester}` : ''}</span>
        </div>
      )
    },
    {
      key: 'items',
      label: 'Categories',
      render: (row) => (row.items || []).map((i) => `${i.categoryName}: ${formatCurrency(i.amount)}`).join(' • ')
    },
    {
      key: 'totalAmount',
      label: 'Total Fee',
      render: (row) => <strong>{formatCurrency(row.totalAmount)}</strong>
    },
    {
      key: 'isActive',
      label: 'Status',
      render: (row) => <StatusBadge status={String(row.isActive)} />
    }
  ];

  return (
    <section className="dashboard-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Fees &amp; Dues (Payment-Free Scope)</p>
          <h1>Fees, Invoices &amp; Waivers</h1>
        </div>
        {canManage && (
          <div className="page-actions">
            <button type="button" className="btn btn-secondary" onClick={handleSyncOverdue}>
              <RefreshCw size={15} />
              <span>Sync Overdue</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setFormError('');
                setBulkForm({
                  feeStructure: structureList.items[0]?._id || '',
                  batch: batches[0]?._id || '',
                  section: '',
                  semester: '',
                  dueDate: '',
                  notes: ''
                });
                setBulkModalOpen(true);
              }}
            >
              <Layers size={15} />
              <span>Bulk Issue Invoices</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setFormError('');
                setStudentSearch('');
                setInvForm({
                  student: '',
                  feeStructure: structureList.items[0]?._id || '',
                  academicYear: '2026-2027',
                  semester: 1,
                  dueDate: '',
                  notes: ''
                });
                setInvoiceModalOpen(true);
              }}
            >
              <Plus size={16} />
              <span>Issue Invoice</span>
            </button>
          </div>
        )}
      </div>

      {notice && <div className="alert-banner alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert-banner alert-error" role="alert">{actionError}</div>}

      {summary && (
        <div className="metrics-grid" style={{ marginBottom: 18 }}>
          <article className="metric-card">
            <span className="metric-label">Active Invoices</span>
            <strong className="metric-value">{summary.totalInvoices}</strong>
            <span className="metric-helper">Overdue: {summary.overdueCount} • Waived: {summary.waivedCount}</span>
          </article>
          <article className="metric-card">
            <span className="metric-label">Total Gross Billed</span>
            <strong className="metric-value">{formatCurrency(summary.totalGrossAmount)}</strong>
            <span className="metric-helper">Across non-cancelled invoices</span>
          </article>
          <article className="metric-card">
            <span className="metric-label">Authorized Waivers</span>
            <strong className="metric-value">{formatCurrency(summary.totalWaiverAmount)}</strong>
            <span className="metric-helper">Audited institutional waivers</span>
          </article>
          <article className="metric-card">
            <span className="metric-label">Outstanding Dues</span>
            <strong className="metric-value">{formatCurrency(summary.totalOutstandingDues)}</strong>
            <span className="metric-helper">Overdue dues: {formatCurrency(summary.totalOverdueDues)}</span>
          </article>
        </div>
      )}

      {!isStudentOrParent && (
        <div className="page-actions" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className={`btn ${activeTab === 'invoices' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('invoices')}
          >
            Invoices &amp; Dues
          </button>
          <button
            type="button"
            className={`btn ${activeTab === 'structures' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('structures')}
          >
            Fee Structures
          </button>
          <button
            type="button"
            className={`btn ${activeTab === 'categories' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('categories')}
          >
            Fee Categories
          </button>
        </div>
      )}

      {activeTab === 'invoices' && (
        <div className="card-panel">
          <FilterBar
            searchValue={invoiceList.filters.search}
            onSearchChange={(val) => invoiceList.updateFilter('search', val)}
            searchPlaceholder="Search invoice number or student roll no..."
            filters={[
              {
                key: 'status',
                label: 'Status',
                value: invoiceList.filters.status,
                onChange: (val) => invoiceList.updateFilter('status', val),
                options: [
                  { value: 'issued', label: 'Issued' },
                  { value: 'overdue', label: 'Overdue' },
                  { value: 'waived', label: 'Waived' },
                  { value: 'cancelled', label: 'Cancelled' }
                ]
              }
            ]}
            onReset={invoiceList.resetFilters}
          />
          <DataTable
            columns={invoiceColumns}
            rows={invoiceList.items}
            loading={invoiceList.loading}
            error={invoiceList.error}
            onRetry={invoiceList.reload}
          />
          <Pagination meta={invoiceList.meta} onPageChange={invoiceList.setPage} />
        </div>
      )}

      {activeTab === 'structures' && !isStudentOrParent && (
        <div className="card-panel">
          <div className="filter-bar" style={{ justifyContent: 'space-between' }}>
            <input
              className="filter-select"
              placeholder="Search structure code or name..."
              value={structureList.filters.search}
              onChange={(e) => structureList.updateFilter('search', e.target.value)}
            />
            {canManage && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setFormError('');
                  setStructForm({
                    code: '',
                    name: '',
                    academicYear: '2026-2027',
                    course: courses[0]?._id || '',
                    batch: '',
                    semester: 1,
                    defaultDueDate: '',
                    items: [{ category: categories[0]?._id || '', amount: '', description: '' }]
                  });
                  setStructureModalOpen(true);
                }}
              >
                <Plus size={16} />
                <span>Add Fee Structure</span>
              </button>
            )}
          </div>
          <DataTable
            columns={structureColumns}
            rows={structureList.items}
            loading={structureList.loading}
            error={structureList.error}
            onRetry={structureList.reload}
          />
          <Pagination meta={structureList.meta} onPageChange={structureList.setPage} />
        </div>
      )}

      {activeTab === 'categories' && !isStudentOrParent && (
        <div className="card-panel">
          <div className="filter-bar" style={{ justifyContent: 'space-between' }}>
            <strong>Configured Fee Categories ({categories.length})</strong>
            {canManage && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setFormError('');
                  setCatForm({ name: '', code: '', description: '' });
                  setCategoryModalOpen(true);
                }}
              >
                <Tag size={15} />
                <span>Add Fee Category</span>
              </button>
            )}
          </div>
          <DataTable
            columns={[
              { key: 'code', label: 'Code', render: (row) => <strong>{row.code}</strong> },
              { key: 'name', label: 'Category Name', render: (row) => row.name },
              { key: 'description', label: 'Description', render: (row) => row.description || '—' },
              { key: 'isActive', label: 'Status', render: (row) => <StatusBadge status={String(row.isActive)} /> }
            ]}
            rows={categories}
            loading={false}
          />
        </div>
      )}

      <ModalForm
        open={categoryModalOpen}
        title="Create Fee Category"
        onClose={() => setCategoryModalOpen(false)}
        onSubmit={handleCreateCategory}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="cat-code">Code</label>
            <input id="cat-code" required placeholder="e.g. TUITION" value={catForm.code} onChange={(e) => setCatForm({ ...catForm, code: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="cat-name">Category Name</label>
            <input id="cat-name" required value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} />
          </div>
          <div className="form-field full-width">
            <label htmlFor="cat-desc">Description</label>
            <textarea id="cat-desc" value={catForm.description} onChange={(e) => setCatForm({ ...catForm, description: e.target.value })} />
          </div>
        </div>
      </ModalForm>

      <ModalForm
        open={structureModalOpen}
        title="Create Fee Structure"
        onClose={() => setStructureModalOpen(false)}
        onSubmit={handleCreateStructure}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="fs-code">Code</label>
            <input id="fs-code" required placeholder="e.g. BTCSE-2026-S1" value={structForm.code} onChange={(e) => setStructForm({ ...structForm, code: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="fs-name">Name</label>
            <input id="fs-name" required value={structForm.name} onChange={(e) => setStructForm({ ...structForm, name: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="fs-year">Academic Year</label>
            <input id="fs-year" required value={structForm.academicYear} onChange={(e) => setStructForm({ ...structForm, academicYear: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="fs-course">Course</label>
            <select id="fs-course" required value={structForm.course} onChange={(e) => setStructForm({ ...structForm, course: e.target.value })}>
              <option value="">Select course</option>
              {courses.map((c) => <option key={c._id} value={c._id}>{c.code} — {c.name}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="fs-sem">Semester</label>
            <input id="fs-sem" type="number" min={1} max={20} value={structForm.semester} onChange={(e) => setStructForm({ ...structForm, semester: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="fs-due">Default Due Date</label>
            <input id="fs-due" type="date" value={structForm.defaultDueDate} onChange={(e) => setStructForm({ ...structForm, defaultDueDate: e.target.value })} />
          </div>
          <div className="form-field full-width">
            <label>Fee Line Items</label>
            {structForm.items.map((item, idx) => (
              <div key={idx} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                <select
                  required
                  value={item.category}
                  onChange={(e) => {
                    const next = [...structForm.items];
                    next[idx] = { ...next[idx], category: e.target.value };
                    setStructForm({ ...structForm, items: next });
                  }}
                >
                  <option value="">Select category</option>
                  {categories.map((c) => <option key={c._id} value={c._id}>{c.code} — {c.name}</option>)}
                </select>
                <input
                  type="number"
                  required
                  min={0}
                  step="0.01"
                  placeholder="Amount"
                  value={item.amount}
                  onChange={(e) => {
                    const next = [...structForm.items];
                    next[idx] = { ...next[idx], amount: e.target.value };
                    setStructForm({ ...structForm, items: next });
                  }}
                />
                {structForm.items.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setStructForm({ ...structForm, items: structForm.items.filter((_, i) => i !== idx) })}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                setStructForm({
                  ...structForm,
                  items: [...structForm.items, { category: categories[0]?._id || '', amount: '', description: '' }]
                })
              }
            >
              + Add Line Item
            </button>
          </div>
        </div>
      </ModalForm>

      <ModalForm
        open={invoiceModalOpen}
        title="Issue Single Student Invoice"
        onClose={() => setInvoiceModalOpen(false)}
        onSubmit={handleCreateInvoice}
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field full-width">
            <label htmlFor="inv-stu-search">Search Student</label>
            <input
              id="inv-stu-search"
              type="search"
              placeholder="Search by roll number or name..."
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
            />
          </div>
          <div className="form-field full-width">
            <label htmlFor="inv-student">Student</label>
            <select id="inv-student" required value={invForm.student} onChange={(e) => setInvForm({ ...invForm, student: e.target.value })}>
              <option value="">Select student</option>
              {studentsOptions.map((s) => (
                <option key={s._id} value={s._id}>{s.rollNumber} — {s.user?.name} ({s.course?.code})</option>
              ))}
            </select>
          </div>
          <div className="form-field full-width">
            <label htmlFor="inv-struct">Fee Structure</label>
            <select id="inv-struct" required value={invForm.feeStructure} onChange={(e) => setInvForm({ ...invForm, feeStructure: e.target.value })}>
              <option value="">Select fee structure</option>
              {structureList.items.map((fs) => (
                <option key={fs._id} value={fs._id}>{fs.code} — {fs.name} ({formatCurrency(fs.totalAmount)})</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="inv-due">Due Date</label>
            <input id="inv-due" type="date" required value={invForm.dueDate} onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })} />
          </div>
          <div className="form-field">
            <label htmlFor="inv-sem">Semester</label>
            <input id="inv-sem" type="number" min={1} max={20} required value={invForm.semester} onChange={(e) => setInvForm({ ...invForm, semester: e.target.value })} />
          </div>
        </div>
      </ModalForm>

      <ModalForm
        open={bulkModalOpen}
        title="Bulk Issue Invoices for Batch"
        onClose={() => setBulkModalOpen(false)}
        onSubmit={handleBulkInvoices}
        submitLabel="Generate Batch Invoices"
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field full-width">
            <label htmlFor="blk-struct">Fee Structure</label>
            <select id="blk-struct" required value={bulkForm.feeStructure} onChange={(e) => setBulkForm({ ...bulkForm, feeStructure: e.target.value })}>
              <option value="">Select fee structure</option>
              {structureList.items.map((fs) => (
                <option key={fs._id} value={fs._id}>{fs.code} — {fs.name} ({formatCurrency(fs.totalAmount)})</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="blk-batch">Batch</label>
            <select id="blk-batch" required value={bulkForm.batch} onChange={(e) => setBulkForm({ ...bulkForm, batch: e.target.value, section: '' })}>
              <option value="">Select batch</option>
              {batches.map((b) => <option key={b._id} value={b._id}>{b.course?.code} — {b.name}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="blk-sec">Section (optional)</label>
            <select id="blk-sec" value={bulkForm.section} onChange={(e) => setBulkForm({ ...bulkForm, section: e.target.value })}>
              <option value="">All sections in batch</option>
              {sections
                .filter((s) => !bulkForm.batch || (s.batch?._id || s.batch) === bulkForm.batch)
                .map((s) => <option key={s._id} value={s._id}>Sem {s.semester} - {s.name}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="blk-due">Due Date</label>
            <input id="blk-due" type="date" required value={bulkForm.dueDate} onChange={(e) => setBulkForm({ ...bulkForm, dueDate: e.target.value })} />
          </div>
        </div>
      </ModalForm>

      <ModalForm
        open={Boolean(waiverInvoice)}
        title={`Apply Authorized Fee Waiver (${waiverInvoice?.invoiceNumber || ''})`}
        onClose={() => setWaiverInvoice(null)}
        onSubmit={handleApplyWaiver}
        submitLabel="Approve Waiver"
        submitting={submitting}
        error={formError}
      >
        {waiverInvoice && (
          <div className="form-grid">
            <div className="form-field full-width">
              <span className="subtext">
                Current outstanding dues: <strong>{formatCurrency(waiverInvoice.outstandingAmount)}</strong>
              </span>
            </div>
            <div className="form-field">
              <label htmlFor="waiv-amt">Waiver Amount</label>
              <input
                id="waiv-amt"
                type="number"
                required
                min={0.01}
                max={waiverInvoice.outstandingAmount}
                step="0.01"
                value={waiverForm.amount}
                onChange={(e) => setWaiverForm({ ...waiverForm, amount: e.target.value })}
              />
            </div>
            <div className="form-field full-width">
              <label htmlFor="waiv-reason">Authorization Reason (audited)</label>
              <textarea
                id="waiv-reason"
                required
                minLength={3}
                value={waiverForm.reason}
                onChange={(e) => setWaiverForm({ ...waiverForm, reason: e.target.value })}
              />
            </div>
          </div>
        )}
      </ModalForm>

      <ModalForm
        open={Boolean(detailInvoice)}
        title={`Invoice Details: ${detailInvoice?.invoiceNumber || ''}`}
        onClose={() => setDetailInvoice(null)}
        onSubmit={(e) => {
          e.preventDefault();
          setDetailInvoice(null);
        }}
        submitLabel="Close"
      >
        {detailInvoice && (
          <div style={{ display: 'grid', gap: 16 }}>
            <dl className="detail-list">
              <div className="detail-row"><dt>Student</dt><dd>{detailInvoice.student?.user?.name} ({detailInvoice.student?.rollNumber})</dd></div>
              <div className="detail-row"><dt>Gross Billed</dt><dd>{formatCurrency(detailInvoice.grossAmount)}</dd></div>
              <div className="detail-row"><dt>Total Waived</dt><dd>{formatCurrency(detailInvoice.waiverAmount)}</dd></div>
              <div className="detail-row"><dt>Outstanding Dues</dt><dd><strong>{formatCurrency(detailInvoice.outstandingAmount)}</strong></dd></div>
              <div className="detail-row"><dt>Status</dt><dd><StatusBadge status={detailInvoice.effectiveStatus || detailInvoice.status} /></dd></div>
            </dl>
            <div>
              <strong>Fee Breakdown</strong>
              <ul style={{ marginTop: 6, paddingLeft: 18 }}>
                {(detailInvoice.lineItems || []).map((li, i) => (
                  <li key={i}>{li.label}: {formatCurrency(li.amount)}</li>
                ))}
              </ul>
            </div>
            <div>
              <strong>Waiver Audit History</strong>
              {detailInvoice.waivers?.length > 0 ? (
                <ul style={{ marginTop: 6, paddingLeft: 18 }}>
                  {detailInvoice.waivers.map((w) => (
                    <li key={w._id || w.grantedAt}>
                      {formatCurrency(w.amount)} — {w.reason} ({w.grantedBy?.name || w.grantedByRole}, {new Date(w.grantedAt).toLocaleString()})
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="subtext" style={{ marginTop: 4 }}>No waivers applied.</p>
              )}
            </div>
          </div>
        )}
      </ModalForm>

      <ModalForm
        open={Boolean(cancelModalInvoice)}
        title={`Cancel Invoice (${cancelModalInvoice?.invoiceNumber || ''})`}
        onClose={() => setCancelModalInvoice(null)}
        onSubmit={executeCancelInvoice}
        submitLabel="Confirm Cancellation"
        submitting={submitting}
        error={formError}
      >
        <div className="form-grid">
          <div className="form-field full-width">
            <label htmlFor="cancel-inv-reason">Cancellation reason (optional)</label>
            <textarea
              id="cancel-inv-reason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Duplicate fee issuance"
            />
          </div>
        </div>
      </ModalForm>
    </section>
  );
}
