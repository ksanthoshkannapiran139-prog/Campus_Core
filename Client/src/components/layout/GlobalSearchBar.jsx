import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { CORE_ROUTE_ROLES } from '../../routes/navigation.js';
import { globalSearch } from '../../services/searchService.js';
import { getApiErrorMessage } from '../../hooks/useResourceList.js';

const GROUP_LABELS = [
  { key: 'students', label: 'Students' },
  { key: 'staff', label: 'Staff & Faculty' },
  { key: 'departments', label: 'Departments' },
  { key: 'courses', label: 'Courses' },
  { key: 'subjects', label: 'Subjects' }
];

export function resolveSearchResultPath(item, role) {
  if (!item) return '/dashboard';
  const searchToken = encodeURIComponent(
    item.rollNumber || item.employeeId || item.code || item.title || ''
  );

  switch (item.type) {
    case 'student':
      if (role === 'parent') return '/core/parents';
      if (role === 'student') return '/profile';
      return `/core/students?search=${searchToken}`;
    case 'staff':
      return CORE_ROUTE_ROLES.staff.includes(role)
        ? `/core/staff?search=${searchToken}`
        : '/academic/timetable';
    case 'department':
      if (CORE_ROUTE_ROLES.departments.includes(role)) {
        return `/core/departments?search=${searchToken}`;
      }
      if (role === 'parent') return '/core/parents';
      return role === 'student' ? '/profile' : '/academic/timetable';
    case 'course':
      return CORE_ROUTE_ROLES.courses.includes(role)
        ? `/core/courses?search=${searchToken}`
        : '/academic/timetable';
    case 'subject':
      return CORE_ROUTE_ROLES.subjects.includes(role)
        ? `/core/subjects?search=${searchToken}`
        : '/academic/timetable';
    default:
      return '/dashboard';
  }
}

export function GlobalSearchBar({ onResultSelect } = {}) {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const requestSeqRef = useRef(0);

  const trimmedQuery = query.trim();

  useEffect(() => {
    function handleOutsideClick(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    if (trimmedQuery.length === 0) {
      requestSeqRef.current += 1;
      setResults(null);
      setError('');
      setLoading(false);
      setIsOpen(false);
      setActiveIndex(-1);
      return undefined;
    }

    if (trimmedQuery.length < 2) {
      requestSeqRef.current += 1;
      setResults(null);
      setError('');
      setLoading(false);
      setActiveIndex(-1);
      return undefined;
    }

    const requestId = ++requestSeqRef.current;
    setLoading(true);
    setError('');
    setIsOpen(true);

    const timer = setTimeout(() => {
      globalSearch({ q: trimmedQuery, limit: 5 })
        .then((data) => {
          if (requestSeqRef.current !== requestId) return;
          setResults(data);
          setActiveIndex(-1);
        })
        .catch((err) => {
          if (requestSeqRef.current !== requestId) return;
          setResults(null);
          setError(getApiErrorMessage(err, 'Unable to complete search.'));
        })
        .finally(() => {
          if (requestSeqRef.current === requestId) {
            setLoading(false);
          }
        });
    }, 280);

    return () => clearTimeout(timer);
  }, [trimmedQuery]);

  const flatItems = useMemo(() => {
    if (!results?.groups) return [];
    const items = [];
    for (const group of GROUP_LABELS) {
      const groupItems = results.groups[group.key]?.items || [];
      for (const item of groupItems) {
        items.push({ ...item, groupKey: group.key });
      }
    }
    return items;
  }, [results]);

  function handleSelect(item) {
    const path = resolveSearchResultPath(item, user?.role);
    setIsOpen(false);
    setActiveIndex(-1);
    onResultSelect?.();
    navigate(path);
  }

  function handleClear() {
    requestSeqRef.current += 1;
    setQuery('');
    setResults(null);
    setError('');
    setLoading(false);
    setIsOpen(false);
    setActiveIndex(-1);
    inputRef.current?.focus();
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      if (isOpen) {
        setIsOpen(false);
        setActiveIndex(-1);
      } else if (query) {
        handleClear();
      }
      return;
    }

    if (!isOpen || flatItems.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatItems.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? flatItems.length - 1 : prev - 1));
    } else if (event.key === 'Enter' && activeIndex >= 0 && flatItems[activeIndex]) {
      event.preventDefault();
      handleSelect(flatItems[activeIndex]);
    }
  }

  let runningIndex = -1;

  return (
    <div className="global-search-wrap" ref={containerRef}>
      <div className="search-box">
        <Search size={17} aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-label="Search"
          aria-expanded={isOpen}
          aria-controls="global-search-listbox"
          aria-activedescendant={activeIndex >= 0 ? `search-opt-${activeIndex}` : undefined}
          placeholder="Search CampusCore"
          value={query}
          onFocus={() => {
            if (trimmedQuery.length >= 1) setIsOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (e.target.value.trim().length >= 1) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
        />
        {query && (
          <button
            type="button"
            className="global-search-clear"
            aria-label="Clear search"
            onClick={handleClear}
          >
            <X size={14} />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          id="global-search-listbox"
          className="global-search-dropdown"
          role="listbox"
          aria-label="Global search results"
        >
          {trimmedQuery.length === 1 && (
            <div className="global-search-state">Type at least 2 characters to search...</div>
          )}

          {trimmedQuery.length >= 2 && loading && (
            <div className="global-search-state" role="status">
              <span className="spinner" aria-hidden="true" />
              <span>Searching...</span>
            </div>
          )}

          {trimmedQuery.length >= 2 && !loading && error && (
            <div className="global-search-state global-search-error" role="alert">
              {error}
            </div>
          )}

          {trimmedQuery.length >= 2 && !loading && !error && results && results.totalResults === 0 && (
            <div className="global-search-state">
              No matching records found for &ldquo;{trimmedQuery}&rdquo;.
            </div>
          )}

          {trimmedQuery.length >= 2 && !loading && !error && results && results.totalResults > 0 && (
            <div className="global-search-groups">
              {GROUP_LABELS.map((group) => {
                const groupData = results.groups[group.key];
                const items = groupData?.items || [];
                if (items.length === 0) return null;

                return (
                  <div className="global-search-group" key={group.key}>
                    <div className="global-search-group-header">
                      <span>{group.label}</span>
                      <span>
                        {groupData.hasMore ? `${items.length} of ${groupData.total}` : groupData.total}
                      </span>
                    </div>
                    {items.map((item) => {
                      runningIndex += 1;
                      const idx = runningIndex;
                      const isActive = idx === activeIndex;
                      return (
                        <button
                          key={`${item.type}-${item.id}`}
                          id={`search-opt-${idx}`}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          className={`global-search-item ${isActive ? 'active' : ''}`}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => handleSelect(item)}
                        >
                          <strong>{item.title}</strong>
                          {item.subtitle && <span>{item.subtitle}</span>}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
