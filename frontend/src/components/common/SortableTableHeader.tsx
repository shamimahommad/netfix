import type { KeyboardEvent, ReactNode } from 'react';
import type { SortState } from '@/hooks/useTableSort';

interface SortableTableHeaderProps {
  label: ReactNode;
  sortKey: string;
  currentSort: SortState;
  onSort: (key: string) => void;
  align?: 'left' | 'center' | 'right';
  className?: string;
  children?: ReactNode;
}

export default function SortableTableHeader({
  label,
  sortKey,
  currentSort,
  onSort,
  align = 'left',
  className = '',
  children,
}: SortableTableHeaderProps) {
  const isActive = currentSort.key === sortKey && currentSort.direction !== null;
  const direction = isActive ? currentSort.direction : null;

  const handleKeyDown = (e: KeyboardEvent<HTMLTableCellElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSort(sortKey);
    }
  };

  const alignClass =
    align === 'right'
      ? 'text-right justify-end'
      : align === 'center'
        ? 'text-center justify-center'
        : 'text-left justify-between';

  return (
    <th
      onClick={() => onSort(sortKey)}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      role="columnheader"
      aria-sort={isActive ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`cursor-pointer select-none transition-colors group hover:bg-blue-500/10 dark:hover:bg-blue-500/10 ${className}`}
    >
      <div className={`flex items-center gap-1.5 ${alignClass}`}>
        <span className="inline-flex items-center gap-1.5">
          {children}
          {label}
        </span>
        <span
          className={`inline-flex items-center shrink-0 transition-all duration-200 ${
            isActive
              ? 'text-blue-600 dark:text-blue-400 opacity-100'
              : 'text-gray-400 dark:text-gray-500 opacity-45 group-hover:opacity-100'
          }`}
        >
          {direction === 'asc' ? (
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
            </svg>
          ) : direction === 'desc' ? (
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          ) : (
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
            </svg>
          )}
        </span>
      </div>
    </th>
  );
}
