import type { Dispatch, SetStateAction } from 'react';
import type { BulkDeleteProgressState } from '@/components/common';
import { openDeleteAllCustomersSaasModal } from '@/lib/deleteCustomerModal';
import { customersService } from '@/services/customers.service';
import { formatCustomerIdDisplay } from '@/lib/formatCustomerId';

interface SequentialActionParams {
  mode: 'left' | 'delete' | 'transfer';
  ids: string[];
  customerList: any[];
  setProgress: Dispatch<SetStateAction<BulkDeleteProgressState>>;
  resellerUserId?: string;
  resellerLabel?: string;
  onItemSucceeded?: (customerId: string) => void;
}

/**
 * Process Left / Delete / Transfer to Reseller sequentially one customer at a time and stream live UI progress.
 */
export async function runSequentialCustomerBulkAction({
  mode,
  ids,
  customerList,
  setProgress,
  resellerUserId,
  resellerLabel,
  onItemSucceeded,
}: SequentialActionParams): Promise<{ successCount: number; errors: string[] }> {
  const isLeftMode = mode === 'left';
  const isTransferMode = mode === 'transfer';
  let successCount = 0;
  const errors: string[] = [];

  setProgress({
    isOpen: true,
    mode,
    title: isTransferMode
      ? `Transferring ${ids.length} Customer(s)...`
      : isLeftMode
      ? `Marking ${ids.length} Customer(s) Left...`
      : `Deleting ${ids.length} Customer(s)...`,
    subtitle: isTransferMode
      ? resellerLabel
        ? `Transferring to ${resellerLabel}...`
        : 'Transferring customers to reseller one by one...'
      : isLeftMode
      ? 'Marking customers as Left one by one...'
      : 'Deleting customers one by one...',
    actionLabel: isTransferMode ? 'Transferred' : isLeftMode ? 'Marked Left' : 'Deleted',
    total: ids.length,
    processed: 0,
    succeeded: 0,
    failed: 0,
    recentItems: [],
  });

  try {
    for (const customerId of ids) {
      const targetCustomer = customerList.find(
        (c: any) => String(c.customer_id ?? c.customerId ?? '') === customerId
      );
      const displayName =
        targetCustomer?.name ||
        targetCustomer?.full_name ||
        targetCustomer?.fullName ||
        targetCustomer?.username ||
        'Customer';
      const formattedCode = targetCustomer
        ? formatCustomerIdDisplay(
            String(
              targetCustomer.customer_code ||
                targetCustomer.customerCode ||
                targetCustomer.customer_id ||
                targetCustomer.customerId ||
                ''
            )
          )
        : '';
      const label = targetCustomer
        ? `${displayName}${formattedCode && formattedCode !== '—' ? ` (${formattedCode})` : ''}`
        : customerId;

      setProgress((prev) => ({ ...prev, currentLabel: label }));

      try {
        if (isTransferMode) {
          await customersService.updateCustomer(customerId, { ownerId: resellerUserId });
        } else if (isLeftMode) {
          await customersService.markLeft(customerId);
        } else {
          await customersService.deleteCustomer(customerId);
        }
        successCount += 1;
        onItemSucceeded?.(customerId);
        setProgress((prev) => ({
          ...prev,
          processed: prev.processed + 1,
          succeeded: prev.succeeded + 1,
          recentItems: [
            { id: customerId, label, status: 'success' as const },
            ...(prev.recentItems || []).slice(0, 29),
          ],
        }));
      } catch (e: any) {
        const errMsg = e?.response?.data?.message || e?.message || 'Failed';
        errors.push(`${customerId}: ${errMsg}`);
        setProgress((prev) => ({
          ...prev,
          processed: prev.processed + 1,
          failed: prev.failed + 1,
          recentItems: [
            { id: customerId, label, status: 'failed' as const, error: errMsg },
            ...(prev.recentItems || []).slice(0, 29),
          ],
        }));
      }
    }
  } finally {
    setProgress((prev) => ({ ...prev, isOpen: false, currentLabel: undefined }));
  }

  return { successCount, errors };
}

interface SaasDeleteAllParams {
  selectedIds: string[];
  totalCount: number;
  setProgress: Dispatch<SetStateAction<BulkDeleteProgressState>>;
}

/**
 * SaaS Admin-only bulk/all customer permanent deletion.
 */
export async function runSaasDeleteAllCustomers({
  selectedIds,
  totalCount,
  setProgress,
}: SaasDeleteAllParams): Promise<{ cancelled?: boolean; success: boolean; message: string; deletedCount: number }> {
  const hasSelection = selectedIds.length > 0;
  const targetLabel = hasSelection
    ? `${selectedIds.length} selected customer(s)`
    : `ALL ${totalCount > 0 ? totalCount + ' ' : ''}customers in this ISP`;

  const confirmed = await openDeleteAllCustomersSaasModal(targetLabel);
  if (!confirmed) {
    return { cancelled: true, success: false, message: '', deletedCount: 0 };
  }

  setProgress({
    isOpen: true,
    mode: 'delete',
    title: 'Deleting Customers (SaaS Admin)...',
    subtitle: 'Deleting customers at once on server, please wait...',
    actionLabel: 'Deleted',
    total: hasSelection ? selectedIds.length : Math.max(1, totalCount),
    processed: 0,
    succeeded: 0,
    failed: 0,
    currentLabel: targetLabel,
    recentItems: [],
  });

  try {
    const res = await customersService.deleteAllCustomers(
      hasSelection ? { customerIds: selectedIds } : { deleteAll: true }
    );
    return {
      success: Boolean(res.success),
      message: res.message || `Deleted ${res.deletedCount} customer(s).`,
      deletedCount: res.deletedCount ?? 0,
    };
  } catch (e: any) {
    return {
      success: false,
      message: e?.response?.data?.message || e?.message || 'Failed to delete customers',
      deletedCount: 0,
    };
  } finally {
    setProgress((prev) => ({ ...prev, isOpen: false, currentLabel: undefined }));
  }
}
