export interface SitDeliveryMetric {
  boxesDelivered: number;
  sheetsDelivered: number;
  sheetsConsumed: number;
  wasteSheetsReported: number;
}

export interface SitMonthlyConsolidationInput {
  year: number;
  month: number; // 1-12
  unitId: string;
  unitName: string;
  activePrintersCount: number;
  deliveries: SitDeliveryMetric[];
  sheetsPerBox?: number;
  seasonalDecJanFactor?: number;
}

export interface SitMonthlyConsolidationResult {
  year: number;
  month: number;
  periodKey: string;
  unitId: string;
  unitName: string;
  activePrintersCount: number;
  deliveriesCount: number;
  boxesDelivered: number;
  sheetsDelivered: number;
  sheetsConsumed: number;
  wasteSheetsReported: number;
  nextMonth: number;
  nextYear: number;
  seasonalFactor: number;
  recommendedBoxesNextMonth: number;
}

export function dedupeEmails(
  rawEmails: Array<string | null | undefined>,
  exclude: Array<string | null | undefined> = [],
): string[] {
  const excluded = new Set(
    exclude
      .map((e) => (e || '').trim().toLowerCase())
      .filter(Boolean),
  );
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of rawEmails) {
    const clean = (raw || '').trim().toLowerCase();
    if (!clean || !clean.includes('@')) continue;
    if (excluded.has(clean) || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
  }
  return result;
}

/**
 * Computes monthly SIT consolidation and next-month box requirement with
 * configurable Dec-Jan seasonal factor (Oficio ALIMENTACIÓN/UAF/GS/SIT/553/2026).
 */
export function buildSitMonthlyConsolidation(
  input: SitMonthlyConsolidationInput,
): SitMonthlyConsolidationResult {
  const sheetsPerBox = input.sheetsPerBox ?? 5000;
  const seasonalDecJanFactor = input.seasonalDecJanFactor ?? 1.25;

  const boxesDelivered = input.deliveries.reduce(
    (sum, d) => sum + Math.max(0, Number(d.boxesDelivered) || 0),
    0,
  );
  const sheetsDelivered = input.deliveries.reduce(
    (sum, d) => sum + Math.max(0, Number(d.sheetsDelivered) || 0),
    0,
  );
  const sheetsConsumed = input.deliveries.reduce(
    (sum, d) => sum + Math.max(0, Number(d.sheetsConsumed) || 0),
    0,
  );
  const wasteSheetsReported = input.deliveries.reduce(
    (sum, d) => sum + Math.max(0, Number(d.wasteSheetsReported) || 0),
    0,
  );

  const nextMonth = input.month === 12 ? 1 : input.month + 1;
  const nextYear = input.month === 12 ? input.year + 1 : input.year;
  const isSeasonalPeak = nextMonth === 12 || nextMonth === 1;
  const seasonalFactor = isSeasonalPeak ? seasonalDecJanFactor : 1;

  const consumptionBasedBoxes =
    sheetsConsumed > 0 ? Math.ceil((sheetsConsumed + wasteSheetsReported) / sheetsPerBox) : 0;
  const baseBoxes = Math.max(boxesDelivered, consumptionBasedBoxes);
  const recommendedBoxesNextMonth =
    baseBoxes > 0 ? Math.ceil(baseBoxes * seasonalFactor) : 0;

  return {
    year: input.year,
    month: input.month,
    periodKey: `${input.year}-${String(input.month).padStart(2, '0')}`,
    unitId: input.unitId,
    unitName: input.unitName,
    activePrintersCount: input.activePrintersCount,
    deliveriesCount: input.deliveries.length,
    boxesDelivered,
    sheetsDelivered,
    sheetsConsumed,
    wasteSheetsReported,
    nextMonth,
    nextYear,
    seasonalFactor,
    recommendedBoxesNextMonth,
  };
}
