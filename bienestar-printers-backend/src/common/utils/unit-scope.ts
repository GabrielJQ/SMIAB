import { ForbiddenException } from '@nestjs/common';

export interface AuthorizedUnit {
  id: string;
  name: string;
}

export type UnitScope = string | string[];

export function normalizeUnitIds(scope?: UnitScope | null): string[] {
  if (!scope) return [];
  const raw = Array.isArray(scope) ? scope : [scope];
  const seen = new Set<string>();
  for (const item of raw) {
    if (item === null || item === undefined) continue;
    const trimmed = String(item).trim();
    if (trimmed) seen.add(trimmed);
  }
  return Array.from(seen);
}

export function resolveAuthorizedUnitIds(user?: {
  unitIds?: string[];
  unitId?: string;
  areaId?: string;
} | null): string[] {
  if (!user) return [];
  const fromArray = normalizeUnitIds(user.unitIds);
  if (fromArray.length > 0) return fromArray;
  const fallback = normalizeUnitIds(user.unitId || user.areaId);
  return fallback;
}

export function resolveRequestedUnitIds(
  user?: {
    unitIds?: string[];
    unitId?: string;
    areaId?: string;
  } | null,
  requestedUnitId?: string | null,
): string[] {
  const authorized = resolveAuthorizedUnitIds(user);
  if (authorized.length === 0) {
    throw new ForbiddenException('El usuario no tiene una unidad asignada');
  }

  const trimmed = requestedUnitId?.trim();
  if (!trimmed || trimmed.toLowerCase() === 'all') {
    return authorized;
  }

  if (!authorized.includes(trimmed)) {
    throw new ForbiddenException('No tienes acceso a la unidad solicitada');
  }

  return [trimmed];
}
