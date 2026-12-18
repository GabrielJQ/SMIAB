import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthenticatedUser } from '../types/authenticated-user.type';

/**
 * @decorator CurrentUser
 * @description Decorador de parámetro para extraer el usuario autenticado del objeto Request.
 * Permite obtener el objeto de sesión completo o una propiedad específica (ej: 'internal').
 * 
 * Cuando se solicita la propiedad 'internal', el decorador normaliza los identificadores 
 * de ubicación (areaId, unitId, departmentId, regionId) para facilitar su uso en el resto del sistema.
 * 
 * @param {keyof AuthenticatedUser | undefined} key - Propiedad específica a extraer del usuario.
 * @param {ExecutionContext} ctx - Contexto de ejecución de NestJS.
 */
export const CurrentUser = createParamDecorator(
  (key: keyof AuthenticatedUser | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser;

    if (!user) return null;

    if (key === 'internal' && user.internal) {
      const unitIds =
        user.unitIds?.length
          ? user.unitIds
          : user.internal.authorized_unit_ids?.length
            ? user.internal.authorized_unit_ids
            : user.internal.unit_id !== null && user.internal.unit_id !== undefined
              ? [user.internal.unit_id.toString()]
              : [];
      const authorizedUnits =
        user.authorizedUnits || user.internal.authorized_units || [];
      const primaryUnitId =
        user.internal.unit_id?.toString() || unitIds[0];

      return {
        ...user.internal,
        areaId:
          user.internal.department_id?.toString() ||
          primaryUnitId,
        unitId: primaryUnitId,
        unitIds,
        authorizedUnits,
        departmentId: user.internal.department_id?.toString(),
        regionId: user.internal.region_id?.toString(),
      };
    }

    return key ? user[key] : user;
  },
);
