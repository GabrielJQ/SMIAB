export type ReconciliationStatus =
  | 'OK'
  | 'REORDER_SOON'
  | 'EARLY_REQUEST_MISMATCH'
  | 'UNTRACKED_SURPLUS';

export interface ReconciliationInput {
  sheetsDelivered: number;
  counterAtDelivery: number;
  currentCounter: number;
  wasteSheetsReported?: number;
  deviceSerialAtDelivery?: string | null;
  currentDeviceSerial?: string | null;
  isEarlyReplacementRequest?: boolean;
  reorderThresholdRatio?: number;
  earlyRequestMinAccountedRatio?: number;
  untrackedSurplusRatio?: number;
}

export interface ReconciliationResult {
  sheetsDelivered: number;
  sheetsConsumed: number;
  wasteSheetsReported: number;
  sheetsAccounted: number;
  estimatedRemaining: number;
  unjustifiedGap: number;
  accountedRatio: number;
  counterResetDetected: boolean;
  status: ReconciliationStatus;
}

/**
 * Pure reconciliation engine for physical paper boxes (default 1 box = 5,000 sheets)
 * versus observed SNMP counters and declared waste.
 * Reference: ADR-003.
 */
export function reconcileBoxDelivery(
  input: ReconciliationInput,
): ReconciliationResult {
  const sheetsDelivered = Math.max(0, Number(input.sheetsDelivered) || 0);
  const counterAtDelivery = Math.max(0, Number(input.counterAtDelivery) || 0);
  const currentCounter = Math.max(0, Number(input.currentCounter) || 0);
  const wasteSheetsReported = Math.max(0, Number(input.wasteSheetsReported) || 0);

  const reorderThresholdRatio = input.reorderThresholdRatio ?? 0.2;
  const earlyRequestMinAccountedRatio = input.earlyRequestMinAccountedRatio ?? 0.75;
  const untrackedSurplusRatio = input.untrackedSurplusRatio ?? 0.1;

  const serialChanged =
    Boolean(input.deviceSerialAtDelivery) &&
    Boolean(input.currentDeviceSerial) &&
    input.deviceSerialAtDelivery!.trim() !== input.currentDeviceSerial!.trim();

  const counterResetDetected =
    counterAtDelivery > 0 && currentCounter < counterAtDelivery;

  const sheetsConsumed =
    counterResetDetected || (serialChanged && currentCounter < counterAtDelivery)
      ? currentCounter
      : Math.max(0, currentCounter - counterAtDelivery);

  const sheetsAccounted = sheetsConsumed + wasteSheetsReported;
  const estimatedRemaining = sheetsDelivered - sheetsAccounted;
  const unjustifiedGap = Math.max(0, estimatedRemaining);
  const accountedRatio =
    sheetsDelivered > 0 ? sheetsAccounted / sheetsDelivered : 0;

  let status: ReconciliationStatus = 'OK';
  if (
    input.isEarlyReplacementRequest &&
    sheetsDelivered > 0 &&
    accountedRatio < earlyRequestMinAccountedRatio
  ) {
    status = 'EARLY_REQUEST_MISMATCH';
  } else if (
    sheetsDelivered > 0 &&
    sheetsAccounted > sheetsDelivered * (1 + untrackedSurplusRatio)
  ) {
    status = 'UNTRACKED_SURPLUS';
  } else if (
    sheetsDelivered > 0 &&
    estimatedRemaining <= sheetsDelivered * reorderThresholdRatio
  ) {
    status = 'REORDER_SOON';
  }

  return {
    sheetsDelivered,
    sheetsConsumed,
    wasteSheetsReported,
    sheetsAccounted,
    estimatedRemaining,
    unjustifiedGap,
    accountedRatio: Number(accountedRatio.toFixed(4)),
    counterResetDetected,
    status,
  };
}
