import * as https from 'https';
import * as http from 'http';
import { URL } from 'url';

const PP_ASSIGN_RE =
  /_pp\.([A-Za-z0-9_]+)\s*=\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)")\s*;/g;

export interface CcrxSession {
  baseUrl: string;
  cookies: Map<string, string>;
}

export interface CcrxClientOptions {
  timeoutMs?: number;
  requestDelayMs?: number;
  maxRetries?: number;
}

/**
 * Parses `_pp.<key> = '<value>';` assignments from Kyocera CCRX `.model.htm` responses.
 * Ported from verified `automatitation_remoto_kyocera_2026/src/mfp_migrator/adapters/kyocera_ccrx.py`.
 */
export function parseKyoceraModelProps(jsBody: string): Record<string, string> {
  const props: Record<string, string> = {};
  let match: RegExpExecArray | null;
  PP_ASSIGN_RE.lastIndex = 0;

  while ((match = PP_ASSIGN_RE.exec(jsBody)) !== null) {
    const key = match[1];
    const rawVal = match[2] !== undefined ? match[2] : (match[3] ?? '');
    const unescaped = rawVal
      .replace(/\\\\/g, '\\')
      .replace(/\\'/g, "'")
      .replace(/\\"/g, '"')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"');
    props[key] = unescaped.trim();
  }
  return props;
}

/**
 * Derives homologated Kyocera Admin credentials on-the-fly without persisting or logging plaintext
 * (CONSTITUTION Section 3.2: Admin / <SNMP Serial>).
 */
export function deriveKyoceraAdminCredentials(serialNumber: string): {
  username: string;
  password: string;
} {
  return {
    username: 'Admin',
    password: (serialNumber || '').trim(),
  };
}

/**
 * Pure HTTPS Kyocera Command Center RX (CCRX) client with:
 * - Per-IP exclusive mutex (CONSTITUTION P8: single Admin session per MFP)
 * - Verified warm-up + `/startwlm/login.cgi` (`func=authLogin`) flow
 * - Pacing delay and retries for `KM-MFP-http/V0.0.1`
 * - Guaranteed `authLogout` inside `finally`
 */
export class KyoceraCcrxClient {
  private readonly timeoutMs: number;
  private readonly requestDelayMs: number;
  private readonly maxRetries: number;
  private readonly ipLocks = new Map<string, Promise<void>>();

  constructor(options: CcrxClientOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 12000;
    this.requestDelayMs = options.requestDelayMs ?? 150;
    this.maxRetries = options.maxRetries ?? 2;
  }

  /**
   * Serializes all operations targeting the same MFP IP so Admin sessions never collide.
   */
  async withIpLock<T>(ip: string, fn: () => Promise<T>): Promise<T> {
    const key = ip.trim();
    const prev = this.ipLocks.get(key) ?? Promise.resolve();

    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });

    const tail = prev.then(() => current);
    this.ipLocks.set(key, tail);

    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.ipLocks.get(key) === tail) {
        this.ipLocks.delete(key);
      }
    }
  }

  private async pause(): Promise<void> {
    if (this.requestDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.requestDelayMs));
    }
  }

  private formatCookieHeader(cookies: Map<string, string>): string {
    return Array.from(cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  private absorbSetCookie(
    cookies: Map<string, string>,
    setCookieHeader?: string | string[],
  ): void {
    if (!setCookieHeader) return;
    const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
    for (const raw of list) {
      const firstPart = raw.split(';')[0]?.trim();
      if (!firstPart) continue;
      const eqIdx = firstPart.indexOf('=');
      if (eqIdx > 0) {
        cookies.set(firstPart.slice(0, eqIdx).trim(), firstPart.slice(eqIdx + 1).trim());
      }
    }
  }

  private async requestOnce(
    session: CcrxSession,
    method: 'GET' | 'POST',
    path: string,
    options: { referer?: string; formBody?: Record<string, string> } = {},
  ): Promise<{ statusCode: number; body: string }> {
    const target = new URL(path, session.baseUrl);
    const isHttps = target.protocol === 'https:';
    const transport = isHttps ? https : http;

    const payload = options.formBody
      ? new URLSearchParams(options.formBody).toString()
      : undefined;

    const headers: Record<string, string> = {
      'User-Agent': 'SMIAB-CCRX/1.0',
    };
    const cookieHeader = this.formatCookieHeader(session.cookies);
    if (cookieHeader) headers.Cookie = cookieHeader;
    if (options.referer) headers.Referer = options.referer;
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      headers['Content-Length'] = String(Buffer.byteLength(payload));
      headers.Origin = session.baseUrl;
    }

    return new Promise((resolve, reject) => {
      const req = transport.request(
        target,
        {
          method,
          headers,
          timeout: this.timeoutMs,
          ...(isHttps ? { rejectUnauthorized: false } : {}),
        },
        (res) => {
          this.absorbSetCookie(session.cookies, res.headers['set-cookie']);
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
          res.on('end', () => {
            resolve({
              statusCode: res.statusCode || 0,
              body: Buffer.concat(chunks).toString('utf8'),
            });
          });
        },
      );

      req.on('timeout', () => {
        req.destroy(new Error(`CCRX request timeout after ${this.timeoutMs}ms (${path})`));
      });
      req.on('error', reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  }

  private async requestWithRetry(
    session: CcrxSession,
    method: 'GET' | 'POST',
    path: string,
    options: { referer?: string; formBody?: Record<string, string> } = {},
  ): Promise<{ statusCode: number; body: string }> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        await this.pause();
        return await this.requestOnce(session, method, path, options);
      } catch (err) {
        lastError = err;
        if (attempt < this.maxRetries) {
          await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        }
      }
    }
    throw lastError;
  }

  protected async login(ip: string, serialNumber: string): Promise<CcrxSession> {
    const baseUrl = `https://${ip.trim()}`;
    const session: CcrxSession = { baseUrl, cookies: new Map() };
    const creds = deriveKyoceraAdminCredentials(serialNumber);

    await this.requestWithRetry(session, 'GET', '/');
    await this.requestWithRetry(session, 'GET', '/startwlm/Start_Wlm.htm', {
      referer: `${baseUrl}/`,
    });
    await this.requestWithRetry(
      session,
      'GET',
      '/js/jssrc/model/startwlm/Start_Wlm.model.htm?arg1=&arg2=&arg3=&arg4=&arg5=&arg6=&arg8=&arg9=&arg10=0&arg11=',
      { referer: `${baseUrl}/startwlm/Start_Wlm.htm` },
    );

    const resp = await this.requestWithRetry(session, 'POST', '/startwlm/login.cgi', {
      referer: `${baseUrl}/startwlm/Start_Wlm.htm`,
      formBody: {
        failhtmfile: '/startwlm/Start_Wlm.htm',
        okhtmfile: '/startwlm/Start_Wlm.htm',
        func: 'authLogin',
        arg03_LoginType: '_mode_off',
        arg04_LoginFrom: '_wlm_login',
        hidden: '',
        arg01_UserName: creds.username,
        arg02_Password: creds.password,
        arg05_AccountId: '',
        arg06_DomainName: '',
        Login: 'Login',
      },
    });

    const hasSessionCookie =
      session.cookies.has('cert_id') ||
      session.cookies.has('ID1') ||
      session.cookies.has('level');

    if (resp.statusCode !== 200 || !hasSessionCookie) {
      throw new Error(
        `CCRX auth failed on ${ip} (HTTP ${resp.statusCode}). Check serial credential or active browser Admin session.`,
      );
    }

    return session;
  }

  protected async logout(session: CcrxSession): Promise<void> {
    try {
      await this.requestOnce(session, 'POST', '/startwlm/login.cgi', {
        referer: `${session.baseUrl}/startwlm/login.cgi`,
        formBody: {
          okhtmfile: '/startwlm/Start_Wlm.htm',
          failhtmfile: '/startwlm/Start_Wlm.htm',
          func: 'authLogout',
        },
      });
    } catch {
      // Never propagate logout transport errors; lock must still release cleanly.
    }
  }

  /**
   * Executes an authenticated Admin operation inside the per-IP mutex,
   * guaranteeing `authLogout` in `finally` regardless of success or error.
   */
  async withAdminSession<T>(
    ip: string,
    serialNumber: string,
    action: (session: CcrxSession) => Promise<T>,
  ): Promise<T> {
    return this.withIpLock(ip, async () => {
      const session = await this.login(ip, serialNumber);
      try {
        return await action(session);
      } finally {
        await this.logout(session);
      }
    });
  }

  /**
   * Read-only probe for Kyocera Job Accounting & Job Log model endpoints.
   */
  async probeJobAccountingEndpoints(
    ip: string,
    serialNumber: string,
  ): Promise<{
    reachable: boolean;
    jobAccountingProps: Record<string, string>;
    jobLogProps: Record<string, string>;
  }> {
    return this.withAdminSession(ip, serialNumber, async (session) => {
      // Sequential requests prevent socket resets on fragile KM-MFP-http/V0.0.1 servers
      const acctResp = await this.requestWithRetry(
        session,
        'GET',
        '/js/jssrc/model/manage/JobAccounting.model.htm',
        { referer: `${session.baseUrl}/manage/JobAccounting.htm` },
      ).catch(() => ({ statusCode: 0, body: '' }));

      const logResp = await this.requestWithRetry(
        session,
        'GET',
        '/js/jssrc/model/status/JobStatus_PrintJobLog.model.htm',
        { referer: `${session.baseUrl}/status/JobStatus_PrintJobLog.htm` },
      ).catch(() => ({ statusCode: 0, body: '' }));

      return {
        reachable: acctResp.statusCode === 200 || logResp.statusCode === 200,
        jobAccountingProps:
          acctResp.statusCode === 200 ? parseKyoceraModelProps(acctResp.body) : {},
        jobLogProps:
          logResp.statusCode === 200 ? parseKyoceraModelProps(logResp.body) : {},
      };
    });
  }
}
