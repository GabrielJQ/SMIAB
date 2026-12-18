export const MAX_LOCAL_ACCOUNTS = 100;
export const MAX_ACCOUNT_ID_DIGITS = 8;
export const VISITOR_ACCOUNT_ID = '99999999';
export const VISITOR_ACCOUNT_NAME = 'VISITANTE_CONTROLADO';
export const DEFAULT_VISITOR_QUOTA = 150;

export interface EmployeeAccountCandidate {
  expediente?: string | null;
  name?: string | null;
  status?: string | null;
  quotaPages?: number | null;
}

export interface ExistingDeviceAccount {
  expediente: string;
  totalPages: number;
  isVisitor?: boolean;
}

export interface PlannedAccount {
  expediente: string;
  accountName: string;
  isVisitor: boolean;
  quotaPages: number | null;
  source: 'department' | 'support' | 'visitor';
}

export interface DeactivationCandidate {
  expediente: string;
  lastTotalPages: number;
  reason: 'EMPLOYEE_BAJA_OR_INACTIVE';
}

export interface SegmentedAccountPlan {
  withinHardwareLimit: boolean;
  maxLocalAccounts: number;
  accountsToProvision: PlannedAccount[];
  accountsToDeactivate: DeactivationCandidate[];
  skippedInvalid: string[];
  overflowWarnings: string[];
}

const VALID_EXPEDIENTE_RE = /^\d{1,8}$/;

export function isValidAccountId(expediente?: string | null): boolean {
  if (!expediente) return false;
  return VALID_EXPEDIENTE_RE.test(expediente.trim());
}

/**
 * Truncates document name metadata to <= 120 chars (CONSTITUTION P6: metadata only, never content).
 */
export function sanitizeDocumentName(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.length > 120 ? cleaned.slice(0, 120) : cleaned;
}

/**
 * Builds a segmented <= 100 local account plan for a Kyocera ECOSYS MA4000wifx
 * using numeric employee expediente (<= 8 digits) + 1 controlled visitor account,
 * and marks inactive/Baja accounts for safe deactivation preserving last counter.
 * Reference: ADR-004.
 */
export function buildSegmentedAccountPlan(input: {
  departmentEmployees: EmployeeAccountCandidate[];
  unitSupportEmployees?: EmployeeAccountCandidate[];
  existingDeviceAccounts?: ExistingDeviceAccount[];
  maxAccounts?: number;
  visitorQuota?: number;
}): SegmentedAccountPlan {
  const maxAccounts = Math.min(
    Math.max(1, input.maxAccounts ?? MAX_LOCAL_ACCOUNTS),
    MAX_LOCAL_ACCOUNTS,
  );
  const visitorQuota = input.visitorQuota ?? DEFAULT_VISITOR_QUOTA;

  const accountMap = new Map<string, PlannedAccount>();
  const skippedInvalid: string[] = [];
  const overflowWarnings: string[] = [];

  const addCandidates = (
    list: EmployeeAccountCandidate[],
    source: 'department' | 'support',
  ) => {
    for (const emp of list) {
      const status = (emp.status || '').trim().toLowerCase();
      if (status && status !== 'activo') continue;

      const rawExp = (emp.expediente || '').trim();
      if (!rawExp) continue;
      if (!isValidAccountId(rawExp)) {
        skippedInvalid.push(rawExp);
        continue;
      }
      if (accountMap.has(rawExp)) continue;

      // Reserve 1 slot for VISITANTE_CONTROLADO
      if (accountMap.size >= maxAccounts - 1) {
        overflowWarnings.push(
          `Límite hardware (${maxAccounts}) alcanzado: expediente ${rawExp} omitido del equipo.`,
        );
        continue;
      }

      accountMap.set(rawExp, {
        expediente: rawExp,
        accountName: (emp.name || `Exp ${rawExp}`).trim().slice(0, 150),
        isVisitor: false,
        quotaPages: emp.quotaPages ?? null,
        source,
      });
    }
  };

  addCandidates(input.departmentEmployees || [], 'department');
  addCandidates(input.unitSupportEmployees || [], 'support');

  // Always add 1 VISITANTE_CONTROLADO account with low quota (ADR-004 H5)
  accountMap.set(VISITOR_ACCOUNT_ID, {
    expediente: VISITOR_ACCOUNT_ID,
    accountName: VISITOR_ACCOUNT_NAME,
    isVisitor: true,
    quotaPages: visitorQuota,
    source: 'visitor',
  });

  const activeSet = new Set(accountMap.keys());
  const accountsToDeactivate: DeactivationCandidate[] = [];

  for (const existing of input.existingDeviceAccounts || []) {
    const exp = (existing.expediente || '').trim();
    if (!exp || existing.isVisitor || exp === VISITOR_ACCOUNT_ID) continue;
    if (!activeSet.has(exp)) {
      accountsToDeactivate.push({
        expediente: exp,
        lastTotalPages: Math.max(0, Number(existing.totalPages) || 0),
        reason: 'EMPLOYEE_BAJA_OR_INACTIVE',
      });
    }
  }

  const accountsToProvision = Array.from(accountMap.values());

  return {
    withinHardwareLimit: accountsToProvision.length <= maxAccounts && overflowWarnings.length === 0,
    maxLocalAccounts: maxAccounts,
    accountsToProvision,
    accountsToDeactivate,
    skippedInvalid,
    overflowWarnings,
  };
}
