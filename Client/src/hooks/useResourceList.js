import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

export function getApiErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  return error?.response?.data?.message || error?.message || fallback;
}

export function useResourceList(fetchFn, initialFilters = {}, enabled = true) {
  const [searchParams] = useSearchParams();
  const supportsSearchFilter = Object.prototype.hasOwnProperty.call(initialFilters, 'search');
  const urlSearch = supportsSearchFilter ? (searchParams.get('search') || '') : '';
  const prevUrlSearchRef = useRef(urlSearch);

  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 20, totalPages: 1, hasNextPage: false, hasPrevPage: false });
  const [filters, setFilters] = useState(() =>
    urlSearch ? { ...initialFilters, search: urlSearch } : initialFilters
  );
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(Boolean(enabled));
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supportsSearchFilter) return;
    if (prevUrlSearchRef.current !== urlSearch) {
      prevUrlSearchRef.current = urlSearch;
      setPage(1);
      setFilters((prev) => ({ ...prev, search: urlSearch }));
    }
  }, [supportsSearchFilter, urlSearch]);

  const load = useCallback(async () => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await fetchFn({ ...filters, page });
      setItems(result.items || []);
      setMeta(result.meta || { total: 0, page: 1, limit: 20, totalPages: 1 });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load records.'));
    } finally {
      setLoading(false);
    }
  }, [fetchFn, filters, page, enabled]);

  useEffect(() => {
    load();
  }, [load]);

  function updateFilter(key, value) {
    setPage(1);
    setFilters((prev) => ({ ...prev, [key]: value }));
  }

  function resetFilters() {
    setPage(1);
    setFilters(initialFilters);
  }

  return {
    items,
    meta,
    filters,
    page,
    loading,
    error,
    setPage,
    updateFilter,
    resetFilters,
    reload: load
  };
}
