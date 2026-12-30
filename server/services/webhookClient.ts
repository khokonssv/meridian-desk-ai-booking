import crypto from 'node:crypto';

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function createExecutionId(prefix = 'exec'): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

export interface WebhookCallResult {
  ok: boolean;
  httpStatus: number;
  parsedBody: Record<string, unknown> | null;
  rawJson?: unknown;
  rawText: string;
  errorDetails: string;
  executionId: string;
  timedOut: boolean;
  durationMs: number;
  failureStage?: 'config_url' | 'config_auth' | 'webhook_auth' | 'upstream_http' | 'timeout' | 'network' | 'upstream_ok_false';
}

export async function postJsonWebhook(
  url: string,
  payload: unknown,
  options: {
    timeoutMs?: number;
    maxRetries?: number; // Only set >0 for safe idempotent checks like availability
    executionPrefix?: string;
    extraHeaders?: Record<string, string>;
    requireWebhookSecret?: boolean;
  } = {},
): Promise<WebhookCallResult> {
  const executionId = createExecutionId(options.executionPrefix || 'exec');
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxRetries = options.maxRetries ?? 0;
  const startedAt = Date.now();

  if (!isSafeExternalUrl(url)) {
    return {
      ok: false,
      httpStatus: 0,
      parsedBody: null,
      rawJson: null,
      rawText: '',
      errorDetails: 'Webhook URL is invalid or not permitted.',
      executionId,
      timedOut: false,
      durationMs: Date.now() - startedAt,
      failureStage: 'config_url',
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...options.extraHeaders,
  };
  const webhookSecret = process.env.N8N_WEBHOOK_SECRET?.trim();
  if (options.requireWebhookSecret && !webhookSecret) {
    return {
      ok: false,
      httpStatus: 0,
      parsedBody: null,
      rawJson: null,
      rawText: '',
      errorDetails: 'Server environment variable N8N_WEBHOOK_SECRET is not configured.',
      executionId,
      timedOut: false,
      durationMs: Date.now() - startedAt,
      failureStage: 'config_auth',
    };
  }
  if (webhookSecret) {
    headers['X-Webhook-Secret'] = webhookSecret;
  }

  let attempt = 0;
  while (true) {
    attempt += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);

      const rawText = await response.text();
      let rawJson: unknown = null;
      let parsedBody: Record<string, unknown> | null = null;
      if (rawText.trim()) {
        try {
          rawJson = JSON.parse(rawText);
          if (rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson)) {
            parsedBody = rawJson as Record<string, unknown>;
          }
        } catch {
          rawJson = null;
          parsedBody = null;
        }
      }

      const isTransient = response.status >= 502 && response.status <= 504;
      if (isTransient && attempt <= maxRetries) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
        continue;
      }

      const upstreamOkFalse = parsedBody ? parsedBody.ok === false : false;
      const ok = response.ok && !upstreamOkFalse;
      const failureStage: WebhookCallResult['failureStage'] = ok
        ? undefined
        : response.status === 401 || response.status === 403
          ? 'webhook_auth'
          : !response.ok
            ? 'upstream_http'
            : 'upstream_ok_false';
      const errorDetails = ok
        ? ''
        : (
            (typeof parsedBody?.message === 'string' && parsedBody.message) ||
            rawText ||
            response.statusText ||
            `HTTP ${response.status}`
          ).slice(0, 600);

      return {
        ok,
        httpStatus: response.status,
        parsedBody,
        rawJson,
        rawText,
        errorDetails,
        executionId,
        timedOut: false,
        durationMs: Date.now() - startedAt,
        ...(failureStage ? { failureStage } : {}),
      };
    } catch (err) {
      clearTimeout(timer);
      const timedOut = err instanceof Error && err.name === 'AbortError';
      if (attempt <= maxRetries) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
        continue;
      }
      return {
        ok: false,
        httpStatus: 0,
        parsedBody: null,
        rawJson: null,
        rawText: '',
        errorDetails: timedOut
          ? `Webhook request timed out after ${Math.round(timeoutMs / 1000)} seconds.`
          : err instanceof Error
            ? err.message
            : 'Unable to reach webhook endpoint.',
        executionId,
        timedOut,
        durationMs: Date.now() - startedAt,
        failureStage: timedOut ? 'timeout' : 'network',
      };
    }
  }
}
