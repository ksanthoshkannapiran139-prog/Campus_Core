import { useState } from 'react';
import { Upload } from 'lucide-react';
import { ModalForm } from './ModalForm.jsx';
import { getApiErrorMessage } from '../../hooks/useResourceList.js';

export function CsvImportModal({
  open,
  title,
  requiredColumns,
  onClose,
  onImport,
  onCompleted
}) {
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState(null);

  function handleClose() {
    setCsvText('');
    setFileName('');
    setError('');
    setSummary(null);
    onClose();
  }

  async function handleFileChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setError('');
    setSummary(null);
    const text = await file.text();
    setCsvText(text);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!csvText.trim()) {
      setError('Please select a CSV file or paste CSV content.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const result = await onImport(csvText);
      setSummary(result);
      if (result.importedCount > 0) {
        onCompleted?.();
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'CSV import failed.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalForm
      open={open}
      title={title}
      onClose={handleClose}
      onSubmit={handleSubmit}
      submitLabel="Import CSV"
      submitting={submitting}
      error={error}
    >
      <div className="form-grid">
        <div className="form-field full-width">
          <p className="subtext" style={{ margin: 0 }}>
            Required CSV headers: <code>{requiredColumns.join(', ')}</code>
          </p>
        </div>

        <div className="form-field full-width">
          <label htmlFor="csv-file-input">Upload .csv file</label>
          <input id="csv-file-input" type="file" accept=".csv,text/csv" onChange={handleFileChange} />
          {fileName && <span className="subtext">Selected: {fileName}</span>}
        </div>

        <div className="form-field full-width">
          <label htmlFor="csv-text-input">Or paste CSV data</label>
          <textarea
            id="csv-text-input"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={requiredColumns.join(',')}
          />
        </div>
      </div>

      {summary && (
        <div style={{ marginTop: 16 }}>
          <div className="alert-banner alert-success">
            <span>
              <Upload size={15} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
              Processed {summary.totalRows} row(s): <strong>{summary.importedCount}</strong> imported,{' '}
              <strong>{summary.failedCount}</strong> failed.
            </span>
          </div>

          {summary.errors?.length > 0 && (
            <div className="table-scroll" style={{ maxHeight: 180, border: '1px solid var(--status-danger-border)', borderRadius: 8 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Identifier</th>
                    <th>Error</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.errors.map((errItem, idx) => (
                    <tr key={`${errItem.row}-${idx}`}>
                      <td>{errItem.row}</td>
                      <td>{errItem.identifier}</td>
                      <td style={{ color: 'var(--status-danger-text)' }}>{errItem.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </ModalForm>
  );
}
