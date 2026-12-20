import { Search } from 'lucide-react';

export function FilterBar({
  searchValue = '',
  onSearchChange,
  searchPlaceholder = 'Search...',
  filters = [],
  onReset,
  actions
}) {
  return (
    <div className="filter-bar">
      <div className="filter-inputs">
        {onSearchChange && (
          <div className="filter-search">
            <Search size={16} />
            <input
              type="search"
              aria-label={searchPlaceholder}
              placeholder={searchPlaceholder}
              value={searchValue}
              onChange={(event) => onSearchChange(event.target.value)}
            />
          </div>
        )}

        {filters.map((filter) => (
          <select
            key={filter.key}
            aria-label={filter.label}
            className="filter-select"
            value={filter.value ?? ''}
            onChange={(event) => filter.onChange(event.target.value)}
          >
            <option value="">{filter.placeholder || `All ${filter.label}`}</option>
            {(filter.options || []).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        ))}

        {onReset && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onReset}>
            Reset
          </button>
        )}
      </div>

      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}
