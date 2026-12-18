import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../../integrations/supabase/supabase.service';
import type { AuthorizedUnit } from '../../common/utils/unit-scope';

/**
 * @class UsersService
 * @description Servicio encargado de la gestión de usuarios y su vinculación con Supabase Auth.
 * Proporciona métodos para buscar identidades internas basadas en el ID único de Supabase
 * y resolver las Unidades Operativas autorizadas del usuario (multi-unidad nacional).
 */
@Injectable()
export class UsersService {
  constructor(private readonly supabase: SupabaseService) { }

  async findBySupabaseUserId(supabaseUserId: string) {

    const client = this.supabase.getAdminClient();

    const { data, error } = await client
      .from('users')
      .select('*, units(uninom)')
      .eq('supabase_user_id', supabaseUserId)
      .single();

    if (error && error.code !== 'PGRST116') {
      throw error;
    }

    return data ?? null;
  }

  /**
   * Resuelve todas las Unidades Operativas autorizadas para un usuario interno:
   * - super_admin: todas las unidades registradas en public.units.
   * - otros roles: UNION(users.unit_id, unit_technicians.unit_id WHERE is_active = true).
   */
  async resolveAuthorizedUnits(internalUser: {
    email?: string | null;
    role?: string | null;
    unit_id?: string | number | null;
    units?: { uninom?: string | null } | null;
  }): Promise<AuthorizedUnit[]> {
    if (!internalUser) return [];

    const client = this.supabase.getAdminClient();
    const role = (internalUser.role || '').trim().toLowerCase();

    if (role === 'super_admin') {
      const { data: allUnits, error } = await client
        .from('units')
        .select('id, uninom')
        .order('id', { ascending: true });

      if (!error && Array.isArray(allUnits) && allUnits.length > 0) {
        return allUnits.map((u: any) => ({
          id: String(u.id),
          name: (u.uninom || `Unidad ${u.id}`).trim(),
        }));
      }
    }

    const unitMap = new Map<string, string>();
    if (internalUser.unit_id !== null && internalUser.unit_id !== undefined) {
      const primaryId = String(internalUser.unit_id).trim();
      if (primaryId) {
        unitMap.set(primaryId, internalUser.units?.uninom?.trim() || '');
      }
    }

    const email = internalUser.email?.trim();
    if (email) {
      const { data: employees, error: empError } = await client
        .from('employees')
        .select('id')
        .ilike('email', email);

      const employeeIds =
        !empError && Array.isArray(employees)
          ? employees.map((e: any) => e.id).filter((id: any) => id !== null && id !== undefined)
          : [];

      if (employeeIds.length > 0) {
        const { data: techRows, error: techError } = await client
          .from('unit_technicians')
          .select('unit_id, units(id, uninom)')
          .in('employee_id', employeeIds)
          .eq('is_active', true);

        if (!techError && Array.isArray(techRows)) {
          for (const row of techRows as any[]) {
            if (row.unit_id === null || row.unit_id === undefined) continue;
            const id = String(row.unit_id).trim();
            if (!id) continue;
            const joinedUnit = Array.isArray(row.units) ? row.units[0] : row.units;
            const name = joinedUnit?.uninom?.trim() || unitMap.get(id) || '';
            unitMap.set(id, name);
          }
        }
      }
    }

    const missingNameIds = Array.from(unitMap.entries())
      .filter(([, name]) => !name)
      .map(([id]) => id);

    if (missingNameIds.length > 0) {
      const { data: unitRows, error: unitError } = await client
        .from('units')
        .select('id, uninom')
        .in('id', missingNameIds)
        .order('id', { ascending: true });

      if (!unitError && Array.isArray(unitRows)) {
        for (const u of unitRows as any[]) {
          const id = String(u.id);
          unitMap.set(id, (u.uninom || `Unidad ${id}`).trim());
        }
      }
    }

    return Array.from(unitMap.entries())
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([id, name]) => ({
        id,
        name: name || `Unidad ${id}`,
      }));
  }

  /**
   * @method createFromSupabase
   * @description Registra un nuevo usuario en la base de datos interna a partir de un payload de Supabase.
   * Nota: Este método se mantiene por compatibilidad, aunque la política actual prefiere la gestión centralizada en SAI.
   * 
   * @param {Object} payload - Datos básicos del usuario.
   * @param {string} payload.supabaseUserId - ID del proveedor de identidad.
   * @param {string} payload.email - Correo electrónico institucional.
   * @param {number} [payload.areaId] - ID opcional de la unidad/área inicial.
   * @returns {Promise<any>} El registro creado.
   */
  async createFromSupabase(payload: {
    supabaseUserId: string;
    email: string;
    areaId?: number;
  }) {
    const client = this.supabase.getAdminClient();

    const { data, error } = await client
      .from('users')
      .insert({
        supabase_user_id: payload.supabaseUserId,
        email: payload.email,
        role: 'user',
        unit_id: payload.areaId ?? null, // Map legacy areaId to unit_id for now
      })
      .select()
      .single();

    if (error) {
      throw error;
    }

    return data;
  }
}
