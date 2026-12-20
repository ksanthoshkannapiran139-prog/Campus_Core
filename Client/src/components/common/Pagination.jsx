export function Pagination({ meta, onPageChange }) {
  if (!meta || meta.total <= 0) return null;

  return (
    <div className="pagination-bar">
      <span>
        Page <strong>{meta.page}</strong> of <strong>{meta.totalPages}</strong> ({meta.total} total)
      </span>
      <div className="pagination-controls">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!meta.hasPrevPage && meta.page <= 1}
          onClick={() => onPageChange(meta.page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!meta.hasNextPage && meta.page >= meta.totalPages}
          onClick={() => onPageChange(meta.page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
