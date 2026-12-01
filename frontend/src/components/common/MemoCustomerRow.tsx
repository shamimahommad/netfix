import { memo } from 'react';
import type { ReactElement } from 'react';

export interface MemoCustomerRowProps<T = any> {
  customer: T;
  rowIdx: number;
  startIndex: number;
  type: string;
  isSelected: boolean;
  isActionOpen: boolean;
  renderRow: (
    customer: T,
    rowIdx: number,
    isSelected: boolean,
    isActionOpen: boolean
  ) => ReactElement;
}

function areCustomerRowPropsEqual<T>(
  prev: MemoCustomerRowProps<T>,
  next: MemoCustomerRowProps<T>
): boolean {
  return (
    prev.customer === next.customer &&
    prev.rowIdx === next.rowIdx &&
    prev.startIndex === next.startIndex &&
    prev.type === next.type &&
    prev.isSelected === next.isSelected &&
    prev.isActionOpen === next.isActionOpen
  );
}

/**
 * Prevents O(N) full-table re-renders on checkbox toggles across 1000+ rows.
 */
export const MemoCustomerRow = memo(function MemoCustomerRow<T>({
  customer,
  rowIdx,
  isSelected,
  isActionOpen,
  renderRow,
}: MemoCustomerRowProps<T>) {
  return renderRow(customer, rowIdx, isSelected, isActionOpen);
}, areCustomerRowPropsEqual) as <T>(props: MemoCustomerRowProps<T>) => ReactElement;
