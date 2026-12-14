import { Controller, Get, UseGuards } from '@nestjs/common';
import { SupabaseAuthGuard } from './auth/guards/supabase-auth.guard';
import { RolesGuard } from './auth/guards/roles.guard';
import { Roles } from './auth/decorators/roles.decorator';
import { SupabaseService } from './integrations/supabase/supabase.service';

/**
 * @class AppController
 * @description Rutas base y health checks. El diagnóstico de Supabase no expone filas de usuarios.
 */
@Controller()
export class AppController {
  constructor(private readonly supabaseService: SupabaseService) {}

  /**
   * Liveness público: solo confirma que el proceso responde.
   */
  @Get('health')
  health() {
    return { ok: true };
  }

  /**
   * Diagnóstico de conectividad con Supabase.
   * Restringido a administradores; no devuelve filas de la tabla users.
   */
  @Get('health/supabase')
  @UseGuards(SupabaseAuthGuard, RolesGuard)
  @Roles('super_admin', 'admin')
  async testSupabase() {
    const supabase = this.supabaseService.getAdminClient();
    const { error, count } = await supabase
      .from('users')
      .select('id', { count: 'exact', head: true });

    if (error) {
      return { ok: false, message: 'Supabase connection failed' };
    }

    return { ok: true, reachable: true, usersCount: count ?? null };
  }
}
