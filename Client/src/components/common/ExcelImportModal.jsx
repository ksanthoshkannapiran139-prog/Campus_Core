import { useState } from 'react';
import { CheckCircle2, Download, Upload } from 'lucide-react';
import { ModalForm } from './ModalForm.jsx';
import { getApiErrorMessage } from '../../hooks/useResourceList.js';
import { triggerCsvDownload } from '../../services/coreService.js';

export function ExcelImportModal({
  open,
  title,
  templateFilename,
  description,
  onClose,
  onDownloadTemplate,
  onPreview,
  onConfirm,
  previewColumns = [],
  onCompleted
}) {
  const [file, setFile] = useState(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  function handleClose() {
    setFile(null);
    setPreview(null);
    setResult(null);
    setError('');
    onClose();
  }

  async function handleDownloadTemplate() {
    setDownloadingTemplate(true);
    setError('');
    try {
      const blob = await onDownloadTemplate();
      triggerCsvDownload(blob, templateFilename);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to download Excel template.'));
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function handlePreview(event) {
    event.preventDefault();
    if (!file) {
      setError('Please select a .xlsx Excel file first.');
      return;
    }

    setPreviewing(true);
    setError('');
    setResult(null);
    try {
      const data = await onPreview(file);
      setPreview(data);
    } catch (err) {
      setPreview(null);
      setError(getApiErrorMessage(err, 'Excel validation preview failed.'));
    } finally {
      setPreviewing(false);
    }
  }

  async function handleConfirm() {
    if (!file || !preview || preview.validCount === 0) return;

    setConfirming(true);
    setError('');
    try {
      const summary = await onConfirm(file);
      setResult(summary);
      if (summary.importedCount > 0) {
        onCompleted?.();
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Excel import failed.'));
    } finally {
      setConfirming(false);
    }
  }

  const step2Done = Boolean(preview);
  const step3Done = Boolean(result);

  return (
    <ModalForm
      open={open}
      title={title}
      onClose={handleClose}
      onSubmit={handlePreview}
      submitLabel={previewing ? 'Validating...' : 'Step 1: Preview Import'}
      submitting={previewing}
      error={error}
    >
      <div className="wizard-steps" aria-label="Import progress">
        <div className={`wizard-step ${file ? 'done' : 'active'}`}>1. Select .xlsx File</div>
        <div className={`wizard-step ${step2Done ? 'done' : file ? 'active' : ''}`}>2. Preview Validation</div>
        <div className={`wizard-step ${step3Done ? 'done' : step2Done ? 'active' : ''}`}>3. Confirm Import</div>
      </div>

      <div className="form-grid">
        {description && (
          <div className="form-field full-width">
            <p className="subtext" style={{ margin: 0 }}>{description}</p>
          </div>
        )}

        <div className="form-field full-width" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={downloadingTemplate}
            onClick={handleDownloadTemplate}
          >
            <Download size={14} />
            <span>{downloadingTemplate ? 'Downloading...' : 'Download .xlsx Template'}</span>
          </button>
        </div>

        <div className="form-field full-width">
          <label htmlFor="excel-import-file">Select .xlsx workbook (max 5 MB)</label>
          <input
            id="excel-import-file"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => {
              setFile(e.target.files?.[0] || null);
              setPreview(null);
              setResult(null);
              setError('');
            }}
          />
          {file && <span className="subtext">Selected: {file.name}</span>}
        </div>
      </div>

      {preview && (
        <div style={{ marginTop: 16 }}>
          <div className="summary-strip" style={{ marginBottom: 12 }}>
            <div className="metric-box">
              <span>Total Rows</span>
              <strong>{preview.totalRows ?? 0}</strong>
            </div>
            <div className="metric-box">
              <span>Valid Rows</span>
              <strong>{preview.validCount ?? 0}</strong>
            </div>
            <div className="metric-box">
              <span>Invalid Rows</span>
              <strong>{preview.invalidCount ?? 0}</strong>
            </div>
            {preview.uniqueParentCount !== undefined && (
              <div className="metric-box">
                <span>Unique Parents</span>
                <strong>{preview.uniqueParentCount}</strong>
              </div>
            )}
          </div>

          {preview.validRows?.length > 0 && (
            <div className="table-scroll" style={{ maxHeight: 190, marginBottom: 12 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Row</th>
                    {previewColumns.map((col) => <th key={col.key}>{col.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {preview.validRows.slice(0, 25).map((row) => (
                    <tr key={row.row}>
                      <td>{row.row}</td>
                      {previewColumns.map((col) => (
                        <td key={col.key}>{col.render ? col.render(row) : row[col.key] || '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {preview.errors?.length > 0 && (
            <div className="alert-banner alert-error" style={{ display: 'block', marginBottom: 12 }}>
              <strong>{preview.errors.length} row(s) have validation errors:</strong>
              <ul style={{ margin: '6px 0 0 18px' }}>
                {preview.errors.slice(0, 15).map((err) => (
                  <li key={`${err.row}-${err.identifier}`}>
                    Row {err.row} ({err.identifier}): {err.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {preview.validCount > 0 && !result && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={confirming}
                onClick={handleConfirm}
              >
                <CheckCircle2 size={16} />
                <span>{confirming ? 'Importing...' : `Step 2: Confirm Import (${preview.validCount} valid row(s))`}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {result && (
        <div className="alert-banner alert-success" style={{ marginTop: 14 }}>
          <Upload size={15} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
          <span>
            Imported <strong>{result.importedCount}</strong> record(s) out of {result.totalRows} total row(s)
            {result.failedCount > 0 ? ` (${result.failedCount} skipped with errors)` : ''}.
          </span>
        </div>
      )}
    </ModalForm>
  );
}
