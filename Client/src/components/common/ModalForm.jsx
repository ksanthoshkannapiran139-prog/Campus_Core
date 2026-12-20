import { useEffect } from 'react';
import { X } from 'lucide-react';

export function ModalForm({
  open,
  title,
  onClose,
  onSubmit,
  submitLabel = 'Save',
  submitting = false,
  error = '',
  children,
  hideFooter = false
}) {
  useEffect(() => {
    if (!open) return undefined;
    function onKeyDown(event) {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  return (
    <div className="modal-overlay" role="presentation" onClick={(e) => e.target === e.currentTarget && !submitting && onClose()}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-header">
          <h2 id="modal-title">{title}</h2>
          <button type="button" className="icon-button" aria-label="Close modal" onClick={onClose} disabled={submitting}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={onSubmit}>
          <div className="modal-body">
            {error && <div className="alert-banner alert-error" role="alert">{error}</div>}
            {children}
          </div>

          {!hideFooter && (
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Saving...' : submitLabel}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
