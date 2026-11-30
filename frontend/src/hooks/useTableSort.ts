import { useMemo, useState, useCallback } from 'react';

export type SortDirection = 'asc' | 'desc' | null;

export interface SortState {
  key: string;
  direction: SortDirection;
}

export interface UseTableSortOptions<T> {
  initialKey?: string;
  initialDirection?: SortDirection;
  accessors?: Record<string, (row: T) => unknown>;
}

function normalizeSortValue(val: unknown): number | string | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number') return Number.isNaN(val) ? null : val;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed || trimmed === '—' || trimmed === '-') return null;
    // ISO date/datetime strings
    if (/^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?)?/.test(trimmed)) {
      const ts = Date.parse(trimmed);
      if (!Number.isNaN(ts)) return ts;
    }
    // Pure numeric or currency-formatted strings like "৳1,200.50"
    const numericCandidate = trimmed.replace(/[৳$,%\s]/g, '').replace(/,/g, '');
    if (/^-?\d+(?:\.\d+)?$/.test(numericCandidate)) {
      const n = Number(numericCandidate);
      if (!Number.isNaN(n)) return n;
    }
    return trimmed;
  }
  return String(val);
}

export function sortTableRows<T>(
  rows: T[],
  sortConfig: SortState,
  accessors?: Record<string, (row: T) => unknown>,
): T[] {
  if (!sortConfig.key || !sortConfig.direction || rows.length <= 1) {
    return rows;
  }

  const accessor = accessors?.[sortConfig.key];
  const dir = sortConfig.direction === 'asc' ? 1 : -1;

  return [...rows].sort((a, b) => {
    const rawA = accessor ? accessor(a) : (a as Record<string, unknown>)?.[sortConfig.key];
    const rawB = accessor ? accessor(b) : (b as Record<string, unknown>)?.[sortConfig.key];

    const va = normalizeSortValue(rawA);
    const vb = normalizeSortValue(rawB);

    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;

    if (typeof va === 'number' && typeof vb === 'number') {
      return (va - vb) * dir;
    }

    return (
      String(va).localeCompare(String(vb), undefined, {
        numeric: true,
        sensitivity: 'base',
      }) * dir
    );
  });
}

export function useTableSort<T>(rows: T[], options?: UseTableSortOptions<T>) {
  const [sortConfig, setSortConfig] = useState<SortState>({
    key: options?.initialKey ?? '',
    direction: options?.initialDirection ?? null,
  });

  const handleSort = useCallback((key: string) => {
    setSortConfig((prev) => {
      if (prev.key !== key) {
        return { key, direction: 'asc' };
      }
      if (prev.direction === 'asc') {
        return { key, direction: 'desc' };
      }
      if (prev.direction === 'desc') {
        return { key: '', direction: null };
      }
      return { key, direction: 'asc' };
    });
  }, []);

  const sortedRows = useMemo(
    () => sortTableRows(rows, sortConfig, options?.accessors),
    [rows, sortConfig, options?.accessors],
  );

  return {
    sortConfig,
    setSortConfig,
    handleSort,
    sortedRows,
  };
}
