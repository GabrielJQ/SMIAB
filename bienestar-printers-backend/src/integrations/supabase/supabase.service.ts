import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { ConfigService } from '@nestjs/config';
import WebSocket from 'ws';

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 3;

@Injectable()
export class SupabaseService implements OnModuleInit {
  private adminClient: SupabaseClient;
  private readonly logger = new Logger(SupabaseService.name);

  constructor(private readonly configService: ConfigService) {}

  onModuleInit() {
    const url = this.configService.get<string>('SUPABASE_URL');
    const serviceRoleKey = this.configService.get<string>(
      'SUPABASE_SERVICE_ROLE_KEY',
    );
    const rawTimeout = this.configService.get<string>('SUPABASE_TIMEOUT_MS');
    const rawRetries = this.configService.get<string>('SUPABASE_MAX_RETRIES');
    const timeoutMs = rawTimeout ? Number(rawTimeout) : DEFAULT_TIMEOUT_MS;
    const maxRetries = rawRetries ? Number(rawRetries) : DEFAULT_MAX_RETRIES;

    if (!url || !serviceRoleKey) {
      throw new Error('Supabase environment variables missing');
    }

    this.adminClient = createClient(url, serviceRoleKey, {
      auth: {
        persistSession: false,
      },
      realtime: {
        transport: WebSocket as any,
      },
      global: {
        fetch: this.createFetchWithRetry(timeoutMs, maxRetries),
      },
    });
  }

  private createFetchWithRetry(
    timeoutMs: number,
    maxRetries: number,
  ): typeof fetch {
    return async (input: RequestInfo | URL, init?: RequestInit) => {
      let lastError: Error | null = null;

      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        try {
          const response = await fetch(input, {
            ...init,
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          return response;
        } catch (error) {
          clearTimeout(timeoutId);
          lastError = error instanceof Error ? error : new Error(String(error));

          if (this.isNetworkError(error) && attempt < maxRetries) {
            const delay = Math.pow(2, attempt) * 1000;
            this.logger.warn(
              `Supabase request failed (attempt ${attempt + 1}/${maxRetries + 1}), retrying in ${delay}ms: ${lastError.message}`,
            );
            await new Promise((resolve) => setTimeout(resolve, delay));
            continue;
          }

          throw error;
        }
      }

      throw lastError ?? new Error('Supabase request failed');
    };
  }

  private isNetworkError(error: unknown): boolean {
    if (error instanceof TypeError) return true;
    if (error instanceof DOMException && error.name === 'AbortError') return true;
    if (error instanceof Error) {
      const msg = error.message ?? '';
      if (
        msg.includes('UND_ERR_CONNECT_TIMEOUT') ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT') ||
        msg.includes('ENOTFOUND') ||
        msg.includes('ECONNREFUSED')
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * @method getAdminClient
   * @description Retorna una instancia unificada de acceso pleno (Service Role) a Supabase.
   */
  getAdminClient(): SupabaseClient {
    return this.adminClient;
  }
}
