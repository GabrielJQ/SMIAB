import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { UsersService } from '../../../src/modules/users/users.service';

// Para mockear correctamente super.canActivate de una clase mixin en TypeScript,
// interceptamos la librería y sobreescribimos la factoría dinámicamente:
let mockAuthGuardResult = true;
jest.mock('@nestjs/passport', () => ({
  AuthGuard: () => {
    return class MockAuthGuard {
      async canActivate() {
        return mockAuthGuardResult;
      }
    };
  },
}));

import { SupabaseAuthGuard } from '../../../src/auth/guards/supabase-auth.guard';

describe('SupabaseAuthGuard', () => {
  let guard: SupabaseAuthGuard;
  let mockUsersService: any;
  let mockContext: ExecutionContext;
  let mockRequest: any;

  beforeEach(() => {
    mockAuthGuardResult = true; // Reiniciar mock para tests normales

    mockUsersService = {
      findBySupabaseUserId: jest.fn(),
    };

    guard = new SupabaseAuthGuard(mockUsersService);

    mockRequest = { user: null };
    mockContext = {
      switchToHttp: () => ({
        getRequest: () => mockRequest,
      }),
    } as any;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('debería arrojar Unauthorized si el JWT interno falla (Passport block)', async () => {
    // Rompemos a propósito la validación base obligando al mock a retornar falso
    mockAuthGuardResult = false;

    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('debería arrojar "El correo es obligatorio" o "Sesión no válida. Vuelve a iniciar sesión" si la data del token viene incompleta', async () => {
    mockRequest.user = { sub: 'auth-123' }; // falta email
    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      'El correo es obligatorio',
    );

    mockRequest.user = { email: 'admin@smiab.com' }; // falta sub
    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      'Sesión no válida. Vuelve a iniciar sesión',
    );
  });

  it('debería arrojar error si el usuario no existe en SAI (Comprobación de Hard Delete)', async () => {
    mockRequest.user = { sub: 'auth-123', email: 'admin@smiab.com' };

    // Devolvemos NULL indicando que la cuenta central SAI fue eliminada o no sincronizada
    mockUsersService.findBySupabaseUserId.mockResolvedValue(null);

    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      'Tu usuario no está registrado en el sistema. Contacta a soporte.',
    );
  });

  it('debería inyectar "internal", "areaId", "unitId" y "unitIds" al request.user permitiendo el acceso multi-unidad', async () => {
    const supabaseUser = { sub: 'auth-123', email: 'lgutierrez@alimentacionbienestar.gob.mx' };
    const internalUser = {
      id: 5,
      email: 'lgutierrez@alimentacionbienestar.gob.mx',
      department_id: 'dep-99',
      unit_id: '4',
      region_id: '2',
      units: { uninom: 'Jalisco' },
    };

    mockRequest.user = supabaseUser;
    mockUsersService.findBySupabaseUserId.mockResolvedValue(internalUser);
    mockUsersService.resolveAuthorizedUnits = jest.fn().mockResolvedValue([
      { id: '4', name: 'Jalisco' },
      { id: '6', name: 'Colima' },
    ]);

    const result = await guard.canActivate(mockContext);

    expect(result).toBe(true);
    expect(mockRequest.user.internal).toEqual(
      expect.objectContaining({
        ...internalUser,
        authorized_unit_ids: ['4', '6'],
      }),
    );
    expect(mockRequest.user.areaId).toBe('dep-99');
    expect(mockRequest.user.unitId).toBe('4');
    expect(mockRequest.user.unitIds).toEqual(['4', '6']);
    expect(mockRequest.user.authorizedUnits).toEqual([
      { id: '4', name: 'Jalisco' },
      { id: '6', name: 'Colima' },
    ]);
  });
});
