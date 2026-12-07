import { billingService } from '@/services/billing.service';

export interface BulkRenewCustomerInfo {
  id: string;
  name?: string;
  code?: string;
  billAmount?: number;
}

export interface BulkRenewProgressItem {
  customerId: string;
  label: string;
  code?: string;
  success: boolean;
  message: string;
  expiryDate?: string;
  amount?: number;
}

export interface BulkRenewProgressState {
  isOpen: boolean;
  status: 'running' | 'completed' | 'stopped';
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  currentBatchIndex: number;
  totalBatches: number;
  currentLabel?: string;
  items: BulkRenewProgressItem[];
}

export interface RunChunkedBulkRenewParams {
  customerIds: string[];
  customerLookup?: Map<string, BulkRenewCustomerInfo>;
  billingCycle: 'Monthly' | 'Day-based';
  noOfMonth?: number;
  selectedDays?: number;
  sendSms?: boolean;
  renewAsReseller?: boolean;
  isCreditDue?: boolean;
  shouldStop?: () => boolean;
  onProgress: (state: BulkRenewProgressState) => void;
}

export function getBulkRenewChunkSize(totalCount: number): number {
  if (totalCount <= 5) return 1;
  if (totalCount <= 200) return 5;
  return 10;
}

export async function runChunkedBulkRenew({
  customerIds,
  customerLookup,
  billingCycle,
  noOfMonth,
  selectedDays,
  sendSms = false,
  renewAsReseller = false,
  isCreditDue = false,
  shouldStop,
  onProgress,
}: RunChunkedBulkRenewParams): Promise<BulkRenewProgressState> {
  const uniqueIds = Array.from(new Set(customerIds.map(String).filter(Boolean)));
  const total = uniqueIds.length;
  const chunkSize = getBulkRenewChunkSize(total);

  const chunks: string[][] = [];
  for (let i = 0; i < total; i += chunkSize) {
    chunks.push(uniqueIds.slice(i, i + chunkSize));
  }

  const totalBatches = chunks.length;
  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  let allItems: BulkRenewProgressItem[] = [];
  let stopped = false;

  const formatLabel = (id: string) => {
    const info = customerLookup?.get(id);
    if (info?.name && info?.code) return `${info.name} (#${info.code})`;
    if (info?.name) return info.name;
    if (info?.code) return `#${info.code}`;
    return `Customer #${id}`;
  };

  for (let batchIdx = 0; batchIdx < chunks.length; batchIdx++) {
    if (shouldStop?.()) {
      stopped = true;
      break;
    }

    const batchIds = chunks[batchIdx];
    const batchLabels = batchIds.slice(0, 2).map(formatLabel);
    const currentLabel =
      batchIds.length > 2
        ? `${batchLabels.join(', ')} +${batchIds.length - 2} more`
        : batchLabels.join(', ');

    onProgress({
      isOpen: true,
      status: 'running',
      total,
      processed,
      succeeded,
      failed,
      currentBatchIndex: batchIdx + 1,
      totalBatches,
      currentLabel,
      items: allItems,
    });

    try {
      const payload: {
        customer_ids: string[];
        billing_cycle?: 'Monthly' | 'Day-based';
        no_of_month?: number;
        selected_days?: number;
        send_sms?: boolean;
        renew_as_reseller?: boolean;
        is_credit_due?: boolean;
      } = {
        customer_ids: batchIds,
        billing_cycle: billingCycle,
        send_sms: sendSms,
        renew_as_reseller: renewAsReseller,
        is_credit_due: isCreditDue,
      };

      if (billingCycle === 'Day-based' && selectedDays && selectedDays > 0) {
        payload.selected_days = selectedDays;
      } else {
        payload.no_of_month = noOfMonth && noOfMonth > 0 ? noOfMonth : 1;
      }

      const res = await billingService.bulkRenewServices(payload);
      const returnedResults = Array.isArray(res?.results) ? res.results : [];
      const resultMap = new Map(returnedResults.map((r) => [String(r.customerId), r]));

      const batchItems: BulkRenewProgressItem[] = batchIds.map((cid) => {
        const r = resultMap.get(cid);
        const info = customerLookup?.get(cid);
        if (r) {
          return {
            customerId: cid,
            label: formatLabel(cid),
            code: info?.code,
            success: Boolean(r.success),
            message: r.message || (r.success ? 'Renewed successfully' : 'Renewal failed'),
            expiryDate: r.expiryDate,
            amount: r.amount,
          };
        }
        const ok = Boolean(res?.success);
        return {
          customerId: cid,
          label: formatLabel(cid),
          code: info?.code,
          success: ok,
          message: ok ? 'Renewed successfully' : res?.message || 'Renewal failed',
        };
      });

      for (const item of batchItems) {
        if (item.success) succeeded += 1;
        else failed += 1;
      }
      processed += batchIds.length;
      allItems = [...batchItems.reverse(), ...allItems].slice(0, 150);
    } catch (err: any) {
      const errMsg =
        err?.response?.data?.message ||
        err?.message ||
        'Batch renewal request failed';

      const failedBatchItems: BulkRenewProgressItem[] = batchIds.map((cid) => ({
        customerId: cid,
        label: formatLabel(cid),
        code: customerLookup?.get(cid)?.code,
        success: false,
        message: errMsg,
      }));

      failed += batchIds.length;
      processed += batchIds.length;
      allItems = [...failedBatchItems.reverse(), ...allItems].slice(0, 150);
    }
  }

  const finalState: BulkRenewProgressState = {
    isOpen: true,
    status: stopped ? 'stopped' : 'completed',
    total,
    processed,
    succeeded,
    failed,
    currentBatchIndex: stopped ? Math.min(totalBatches, Math.ceil(processed / chunkSize)) : totalBatches,
    totalBatches,
    currentLabel: undefined,
    items: allItems,
  };

  onProgress(finalState);
  return finalState;
}
