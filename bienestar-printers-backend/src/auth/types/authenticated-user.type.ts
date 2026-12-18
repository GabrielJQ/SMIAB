import type { SupabaseUser } from './supabase-user.type';
import type { AuthorizedUnit } from '../../common/utils/unit-scope';

/**
 * @interface AuthenticatedUser
 * @description Estructura de contrato final asignada a 'request.user' tras pasar por el SupabaseAuthGuard.
 * Combina la identidad proveniente de GoTrue (Supabase) con la validación interna (Roles y Regiones de SAI).
 */
export interface AuthenticatedUser {
  supabase: SupabaseUser;
  internal: {
    id: string;
    email: string;
    role: string;
    status?: 'active' | 'inactive' | 'suspended';
    unit_id: number | string | null;
    unit_name?: string | null;
    authorized_units?: AuthorizedUnit[];
    authorized_unit_ids?: string[];
    region_id: number | string | null;
    department_id: number | string | null;
  };
  areaId?: string | number | null;
  unitId?: string | number | null;
  unitIds?: string[];
  authorizedUnits?: AuthorizedUnit[];
  departmentId?: string | number | null;
  regionId?: string | number | null;
}
