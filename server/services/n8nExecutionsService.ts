import { z } from 'zod';
import { isSafeExternalUrl } from './webhookClient.ts';

export type N8nExecutionStatus =
  | 'success'
  | 'error'
  | 'running'
  | 'waiting'
  | 'canceled'
  | 'unknown';

export interface N8nWorkflowOption {
  id: string;
  name: string;
  active?: boolean;
  source: 'n8n' | 'known';
}

export interface N8nExecutionRecord {
  executionId: string;
  executionUrl: string;
  workflowId: string;
  workflowName: string;
  status: N8nExecutionStatus;
  rawStatus: string;
  startedAt: string;
  stoppedAt: string;
  durationMs: number | null;
  failedNode: string;
  errorSummary: string;
  source: 'n8n_api' | 'error_trigger';
}

export interface N8nExecutionDetail extends N8nExecutionRecord {
  errorMessage: string;
  errorDescription: string;
  errorStack: string;
  mode: string;
}

export interface N8nExecutionSummary {
  total: number;
  successful: number;
  failed: number;
  running: number;
  waiting: number;
}

export const KNOWN_MERIDIAN_WORKFLOW_NAMES = [
  'AI Lead Intake & Appointment Confirmation API',
  'Appointment Availability & Booking API',
  'Appointment Lead Follow-up Automation',
  'Gemini AI Lead & Appointment Assistant API',
  'Meridian Desk - Calendar Time Proposal Intake',
  'Meridian Desk - List Time Proposals API',
  'Meridian Desk - Process Time Proposal Decision API',
  'Meridian Desk - Doctor Portal Onboarding Email',
  'Healthcare Customer Support - Facebook Messenger',
] as const;

const DEFAULT_N8N_BASE_URL = 'https://parvj.sg-node8n.serverdoor.com';

export function getN8nBaseUrl(): string {
  const explicit = process.env.N8N_BASE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const leadUrl = process.env.N8N_LEAD_INTAKE_PROD_URL?.trim();
  if (leadUrl) {
    try {
      return new URL(leadUrl).origin;
    } catch {
      // Fall through to default origin.
    }
  }
  return DEFAULT_N8N_BASE_URL;
}

export function getN8nApiKey(): string {
  return process.env.N8N_API_KEY?.trim() || '';
}

export function isN8nBaseUrlConfigured(): boolean {
  return Boolean(process.env.N8N_BASE_URL?.trim());
}

export function isN8nApiConfigured(): boolean {
  return Boolean(getN8nApiKey());
}

export function getN8nErrorSecret(): string {
  return (
    process.env.N8N_ERROR_WEBHOOK_SECRET?.trim() ||
    process.env.N8N_CALLBACK_SECRET?.trim() ||
    ''
  );
}

export function isN8nErrorSecretConfigured(): boolean {
  return Boolean(getN8nErrorSecret());
}

/**
 * Scrubs sensitive customer details and credentials before logging or returning error strings.
 */
export function redactSensitiveText(input: unknown, maxLength = 2000): string {
  if (typeof input !== 'string') return '';
  let text = input
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/(api[_-]?key|token|secret|password)\s*[:=]\s*["']?[^\s"',;}]+["']?/gi, '$1=[REDACTED]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, (match) => {
      // Avoid redacting plain ISO dates like 2026-12-26 or short execution IDs.
      if (/^\d{4}-\d{2}-\d{2}$/.test(match.trim())) return match;
      return '[REDACTED_PHONE]';
    });
  if (text.length > maxLength) {
    text = `${text.slice(0, maxLength)}…`;
  }
  return text.trim();
}

function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function buildExecutionUrl(baseUrl: string, workflowId: string, executionId: string): string {
  if (!baseUrl || !executionId) return '';
  const safeBase = sanitizeHttpUrl(baseUrl);
  if (!safeBase) return '';
  if (workflowId) {
    return `${safeBase.replace(/\/+$/, '')}/workflow/${encodeURIComponent(workflowId)}/executions/${encodeURIComponent(executionId)}`;
  }
  return `${safeBase.replace(/\/+$/, '')}/executions/${encodeURIComponent(executionId)}`;
}

function normalizeStatus(rawStatus: unknown, finished?: unknown): N8nExecutionStatus {
  const s = typeof rawStatus === 'string' ? rawStatus.trim().toLowerCase() : '';
  if (s === 'success' || s === 'succeeded' || s === 'completed') return 'success';
  if (s === 'error' || s === 'failed' || s === 'crashed') return 'error';
  if (s === 'running' || s === 'new') return 'running';
  if (s === 'waiting') return 'waiting';
  if (s === 'canceled' || s === 'cancelled') return 'canceled';
  if (finished === true) return 'success';
  if (finished === false) return 'running';
  return 'unknown';
}

function computeDurationMs(startedAt: string, stoppedAt: string): number | null {
  if (!startedAt || !stoppedAt) return null;
  const start = new Date(startedAt).getTime();
  const stop = new Date(stoppedAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(stop) || stop < start) return null;
  return stop - start;
}

export const executionIdParamSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid execution ID format.');

export const n8nLogsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().trim().max(512).optional().default(''),
  workflowId: z.string().trim().max(128).optional().default(''),
  workflowName: z.string().trim().max(200).optional().default(''),
  status: z
    .enum(['all', 'success', 'error', 'running', 'waiting', 'canceled'])
    .optional()
    .default('all'),
  startDate: z.string().trim().max(40).optional().default(''),
  endDate: z.string().trim().max(40).optional().default(''),
});

export const n8nErrorTriggerSchema = z.object({
  workflowName: z.string().trim().min(1).max(200),
  workflowId: z.string().trim().max(128).optional().default(''),
  executionId: z.string().trim().min(1).max(128),
  executionUrl: z.string().trim().max(500).optional().default(''),
  failedNode: z.string().trim().max(200).optional().default(''),
  errorMessage: z.string().trim().min(1).max(4000),
  errorDescription: z.string().trim().max(4000).optional().default(''),
  errorStack: z.string().trim().max(4000).optional().default(''),
  timestamp: z.string().trim().max(60).optional().default(''),
});

// In-memory store for deduplicated Error Trigger captures (no customer PII stored).
const MAX_CAPTURED_ERRORS = 200;
const capturedErrorMap = new Map<string, N8nExecutionDetail>();
const capturedErrorOrder: string[] = [];

export function recordCapturedError(input: z.infer<typeof n8nErrorTriggerSchema>): {
  duplicate: boolean;
  record: N8nExecutionDetail;
} {
  const workflowId = input.workflowId.trim();
  const workflowName = redactSensitiveText(input.workflowName, 200);
  const executionId = input.executionId.trim();
  const failedNode = redactSensitiveText(input.failedNode, 200);
  const dedupeKey = `${workflowId || workflowName.toLowerCase()}::${executionId}::${failedNode.toLowerCase()}`;

  const existing = capturedErrorMap.get(dedupeKey);
  if (existing) {
    return { duplicate: true, record: existing };
  }

  const startedAt =
    input.timestamp && !Number.isNaN(new Date(input.timestamp).getTime())
      ? new Date(input.timestamp).toISOString()
      : new Date().toISOString();
  const baseUrl = getN8nBaseUrl();
  const executionUrl =
    sanitizeHttpUrl(input.executionUrl) || buildExecutionUrl(baseUrl, workflowId, executionId);
  const errorMessage = redactSensitiveText(input.errorMessage, 2000);
  const errorDescription = redactSensitiveText(input.errorDescription, 2000);
  const errorStack = redactSensitiveText(input.errorStack, 3000);

  const record: N8nExecutionDetail = {
    executionId,
    executionUrl,
    workflowId,
    workflowName,
    status: 'error',
    rawStatus: 'error',
    startedAt,
    stoppedAt: startedAt,
    durationMs: null,
    failedNode,
    errorSummary: errorMessage.slice(0, 220),
    errorMessage,
    errorDescription,
    errorStack,
    mode: 'error_trigger',
    source: 'error_trigger',
  };

  capturedErrorMap.set(dedupeKey, record);
  capturedErrorOrder.unshift(dedupeKey);

  while (capturedErrorOrder.length > MAX_CAPTURED_ERRORS) {
    const oldest = capturedErrorOrder.pop();
    if (oldest) capturedErrorMap.delete(oldest);
  }

  return { duplicate: false, record };
}

export function getCapturedErrorLogs(filters?: {
  workflowId?: string;
  workflowName?: string;
  status?: string;
  startDate?: string;
  endDate?: string;
}): N8nExecutionRecord[] {
  const startMs =
    filters?.startDate && !Number.isNaN(new Date(filters.startDate).getTime())
      ? new Date(filters.startDate).getTime()
      : null;
  const endMs =
    filters?.endDate && !Number.isNaN(new Date(filters.endDate).getTime())
      ? (() => {
          const d = new Date(filters.endDate);
          if (/^\d{4}-\d{2}-\d{2}$/.test(filters.endDate.trim())) {
            d.setUTCHours(23, 59, 59, 999);
          }
          return d.getTime();
        })()
      : null;

  const list: N8nExecutionRecord[] = [];
  for (const key of capturedErrorOrder) {
    const item = capturedErrorMap.get(key);
    if (!item) continue;
    if (filters?.status && filters.status !== 'all' && filters.status !== 'error') continue;
    if (filters?.workflowId && item.workflowId !== filters.workflowId) continue;
    if (
      filters?.workflowName &&
      item.workflowName.toLowerCase() !== filters.workflowName.toLowerCase()
    ) {
      continue;
    }
    const ts = new Date(item.startedAt).getTime();
    if (startMs !== null && !Number.isNaN(ts) && ts < startMs) continue;
    if (endMs !== null && !Number.isNaN(ts) && ts > endMs) continue;

    list.push({
      executionId: item.executionId,
      executionUrl: item.executionUrl,
      workflowId: item.workflowId,
      workflowName: item.workflowName,
      status: item.status,
      rawStatus: item.rawStatus,
      startedAt: item.startedAt,
      stoppedAt: item.stoppedAt,
      durationMs: item.durationMs,
      failedNode: item.failedNode,
      errorSummary: item.errorSummary,
      source: item.source,
    });
  }
  return list;
}

export function findCapturedErrorByExecutionId(executionId: string): N8nExecutionDetail | null {
  for (const key of capturedErrorOrder) {
    const item = capturedErrorMap.get(key);
    if (item && item.executionId === executionId) {
      return item;
    }
  }
  return null;
}

// Cache workflow metadata briefly to reduce load on n8n during dashboard refreshes.
let cachedWorkflows: { expiresAt: number; list: N8nWorkflowOption[] } | null = null;
const WORKFLOW_CACHE_TTL_MS = 60_000;

function mergeWorkflowOptions(remote: N8nWorkflowOption[]): N8nWorkflowOption[] {
  const byNameLower = new Map<string, N8nWorkflowOption>();
  for (const wf of remote) {
    byNameLower.set(wf.name.toLowerCase(), wf);
  }
  const merged = [...remote];
  for (const knownName of KNOWN_MERIDIAN_WORKFLOW_NAMES) {
    if (!byNameLower.has(knownName.toLowerCase())) {
      merged.push({ id: '', name: knownName, source: 'known' });
    }
  }
  return merged.sort((a, b) => a.name.localeCompare(b.name));
}

async function fetchN8nWorkflows(baseUrl: string, apiKey: string): Promise<N8nWorkflowOption[]> {
  if (cachedWorkflows && cachedWorkflows.expiresAt > Date.now()) {
    return cachedWorkflows.list;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${baseUrl}/api/v1/workflows?limit=250`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-N8N-API-KEY': apiKey,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return mergeWorkflowOptions([]);
    const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
    const raw = Array.isArray(json.data) ? json.data : [];
    const list: N8nWorkflowOption[] = raw
      .map((wf) => ({
        id: typeof wf.id === 'string' || typeof wf.id === 'number' ? String(wf.id) : '',
        name: typeof wf.name === 'string' ? wf.name.trim() : '',
        active: typeof wf.active === 'boolean' ? wf.active : undefined,
        source: 'n8n' as const,
      }))
      .filter((wf) => Boolean(wf.name));
    const merged = mergeWorkflowOptions(list);
    cachedWorkflows = { expiresAt: Date.now() + WORKFLOW_CACHE_TTL_MS, list: merged };
    return merged;
  } catch {
    clearTimeout(timer);
    return mergeWorkflowOptions([]);
  }
}

function summarizeExecutions(list: N8nExecutionRecord[]): N8nExecutionSummary {
  const summary: N8nExecutionSummary = {
    total: list.length,
    successful: 0,
    failed: 0,
    running: 0,
    waiting: 0,
  };
  for (const item of list) {
    if (item.status === 'success') summary.successful += 1;
    else if (item.status === 'error') summary.failed += 1;
    else if (item.status === 'running') summary.running += 1;
    else if (item.status === 'waiting') summary.waiting += 1;
  }
  return summary;
}

function extractExecutionError(rawExec: Record<string, unknown>): {
  failedNode: string;
  errorMessage: string;
  errorDescription: string;
  errorStack: string;
} {
  const data = rawExec.data && typeof rawExec.data === 'object'
    ? (rawExec.data as Record<string, unknown>)
    : null;
  const resultData =
    data?.resultData && typeof data.resultData === 'object'
      ? (data.resultData as Record<string, unknown>)
      : null;
  const errObj =
    resultData?.error && typeof resultData.error === 'object'
      ? (resultData.error as Record<string, unknown>)
      : null;
  const nodeObj =
    errObj?.node && typeof errObj.node === 'object'
      ? (errObj.node as Record<string, unknown>)
      : null;

  let failedNode =
    (typeof nodeObj?.name === 'string' && nodeObj.name.trim()) ||
    (typeof resultData?.lastNodeExecuted === 'string' && resultData.lastNodeExecuted.trim()) ||
    (typeof rawExec.failedNode === 'string' && rawExec.failedNode.trim()) ||
    '';

  let errorMessage =
    (typeof errObj?.message === 'string' && errObj.message) ||
    (typeof rawExec.errorMessage === 'string' && rawExec.errorMessage) ||
    '';
  let errorDescription =
    (typeof errObj?.description === 'string' && errObj.description) || '';
  let errorStack = typeof errObj?.stack === 'string' ? errObj.stack : '';

  // Scan runData for a node-level error if top-level resultData.error is absent.
  if (!errorMessage && resultData?.runData && typeof resultData.runData === 'object') {
    const runData = resultData.runData as Record<string, unknown>;
    for (const [nodeName, runs] of Object.entries(runData)) {
      if (!Array.isArray(runs)) continue;
      for (const run of runs) {
        if (!run || typeof run !== 'object') continue;
        const r = run as Record<string, unknown>;
        if (r.error && typeof r.error === 'object') {
          const ne = r.error as Record<string, unknown>;
          if (!failedNode) failedNode = nodeName;
          if (typeof ne.message === 'string') errorMessage = ne.message;
          if (typeof ne.description === 'string' && !errorDescription) {
            errorDescription = ne.description;
          }
          if (typeof ne.stack === 'string' && !errorStack) errorStack = ne.stack;
          break;
        }
      }
      if (errorMessage) break;
    }
  }

  return {
    failedNode: redactSensitiveText(failedNode, 200),
    errorMessage: redactSensitiveText(errorMessage, 2000),
    errorDescription: redactSensitiveText(errorDescription, 2000),
    errorStack: redactSensitiveText(errorStack, 3000),
  };
}

export async function listN8nExecutions(query: z.infer<typeof n8nLogsQuerySchema>) {
  const apiKey = getN8nApiKey();
  const baseUrl = getN8nBaseUrl();
  const capturedErrors = getCapturedErrorLogs(query);

  if (!apiKey) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: false,
        code: 'NOT_CONFIGURED' as const,
        summary: summarizeExecutions(capturedErrors),
        executions: [] as N8nExecutionRecord[],
        capturedErrors,
        workflows: mergeWorkflowOptions([]),
        pagination: {
          limit: query.limit,
          nextCursor: null,
          hasMore: false,
        },
        error:
          'Historical n8n execution retrieval is not configured. Set N8N_API_KEY (and optionally N8N_BASE_URL) on the server to monitor live executions.',
      },
    };
  }

  if (!isSafeExternalUrl(baseUrl)) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: false,
        code: 'INVALID_CONFIG' as const,
        summary: summarizeExecutions(capturedErrors),
        executions: [] as N8nExecutionRecord[],
        capturedErrors,
        workflows: mergeWorkflowOptions([]),
        pagination: {
          limit: query.limit,
          nextCursor: null,
          hasMore: false,
        },
        error: 'Configured N8N_BASE_URL is invalid or not permitted.',
      },
    };
  }

  const workflows = await fetchN8nWorkflows(baseUrl, apiKey);
  const workflowNameById = new Map<string, string>();
  let resolvedWorkflowId = query.workflowId;
  for (const wf of workflows) {
    if (wf.id) {
      workflowNameById.set(wf.id, wf.name);
      if (
        !resolvedWorkflowId &&
        query.workflowName &&
        wf.name.toLowerCase() === query.workflowName.toLowerCase()
      ) {
        resolvedWorkflowId = wf.id;
      }
    }
  }

  const params = new URLSearchParams();
  params.set('limit', String(query.limit));
  params.set('includeData', 'false');
  if (query.cursor) params.set('cursor', query.cursor);
  if (resolvedWorkflowId) params.set('workflowId', resolvedWorkflowId);
  if (query.status !== 'all') {
    params.set('status', query.status);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const res = await fetch(`${baseUrl}/api/v1/executions?${params.toString()}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-N8N-API-KEY': apiKey,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    const rawText = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }

    if (res.status === 401 || res.status === 403) {
      return {
        statusCode: 502,
        body: {
          ok: false,
          configured: true,
          code: 'UNAUTHORIZED' as const,
          summary: summarizeExecutions(capturedErrors),
          executions: [] as N8nExecutionRecord[],
          capturedErrors,
          workflows,
          pagination: { limit: query.limit, nextCursor: null, hasMore: false },
          error: 'n8n rejected N8N_API_KEY. Verify your n8n API key on the server.',
        },
      };
    }

    if (!res.ok) {
      return {
        statusCode: 502,
        body: {
          ok: false,
          configured: true,
          code: 'N8N_UNAVAILABLE' as const,
          summary: summarizeExecutions(capturedErrors),
          executions: [] as N8nExecutionRecord[],
          capturedErrors,
          workflows,
          pagination: { limit: query.limit, nextCursor: null, hasMore: false },
          error:
            (typeof parsed?.message === 'string' && redactSensitiveText(parsed.message, 400)) ||
            `n8n executions API returned HTTP ${res.status}.`,
        },
      };
    }

    const rawList = Array.isArray(parsed?.data) ? (parsed.data as Array<Record<string, unknown>>) : [];
    const startMs =
      query.startDate && !Number.isNaN(new Date(query.startDate).getTime())
        ? new Date(query.startDate).getTime()
        : null;
    const endMs =
      query.endDate && !Number.isNaN(new Date(query.endDate).getTime())
        ? (() => {
            const d = new Date(query.endDate);
            if (/^\d{4}-\d{2}-\d{2}$/.test(query.endDate.trim())) {
              d.setUTCHours(23, 59, 59, 999);
            }
            return d.getTime();
          })()
        : null;

    const executions: N8nExecutionRecord[] = [];
    for (const rawExec of rawList) {
      const executionId =
        typeof rawExec.id === 'string' || typeof rawExec.id === 'number'
          ? String(rawExec.id)
          : '';
      if (!executionId) continue;
      const workflowId =
        typeof rawExec.workflowId === 'string' || typeof rawExec.workflowId === 'number'
          ? String(rawExec.workflowId)
          : '';
      const workflowData =
        rawExec.workflowData && typeof rawExec.workflowData === 'object'
          ? (rawExec.workflowData as Record<string, unknown>)
          : null;
      const workflowName =
        (typeof workflowData?.name === 'string' && workflowData.name.trim()) ||
        workflowNameById.get(workflowId) ||
        (workflowId ? `Workflow ${workflowId}` : 'Unknown Workflow');

      if (
        !resolvedWorkflowId &&
        query.workflowName &&
        workflowName.toLowerCase() !== query.workflowName.toLowerCase()
      ) {
        continue;
      }

      const startedAt = typeof rawExec.startedAt === 'string' ? rawExec.startedAt : '';
      const stoppedAt = typeof rawExec.stoppedAt === 'string' ? rawExec.stoppedAt : '';
      const ts = startedAt ? new Date(startedAt).getTime() : NaN;
      if (startMs !== null && !Number.isNaN(ts) && ts < startMs) continue;
      if (endMs !== null && !Number.isNaN(ts) && ts > endMs) continue;

      const status = normalizeStatus(rawExec.status, rawExec.finished);
      const captured = findCapturedErrorByExecutionId(executionId);
      const extracted = extractExecutionError(rawExec);
      const failedNode = extracted.failedNode || captured?.failedNode || '';
      const errorSummary = (extracted.errorMessage || captured?.errorSummary || '').slice(0, 220);

      executions.push({
        executionId,
        executionUrl: buildExecutionUrl(baseUrl, workflowId, executionId),
        workflowId,
        workflowName,
        status,
        rawStatus: typeof rawExec.status === 'string' ? rawExec.status : status,
        startedAt,
        stoppedAt,
        durationMs: computeDurationMs(startedAt, stoppedAt),
        failedNode,
        errorSummary,
        source: 'n8n_api',
      });
    }

    const nextCursor =
      typeof parsed?.nextCursor === 'string' && parsed.nextCursor.trim()
        ? parsed.nextCursor.trim()
        : null;

    return {
      statusCode: 200,
      body: {
        ok: true,
        configured: true,
        summary: summarizeExecutions(executions),
        executions,
        capturedErrors,
        workflows,
        pagination: {
          limit: query.limit,
          nextCursor,
          hasMore: Boolean(nextCursor),
        },
      },
    };
  } catch (err) {
    clearTimeout(timer);
    const timedOut = err instanceof Error && err.name === 'AbortError';
    return {
      statusCode: 502,
      body: {
        ok: false,
        configured: true,
        code: 'N8N_UNAVAILABLE' as const,
        summary: summarizeExecutions(capturedErrors),
        executions: [] as N8nExecutionRecord[],
        capturedErrors,
        workflows,
        pagination: { limit: query.limit, nextCursor: null, hasMore: false },
        error: timedOut
          ? 'Timed out while loading execution history from n8n.'
          : 'Unable to reach the n8n REST API.',
      },
    };
  }
}

export async function getN8nExecutionDetails(executionId: string) {
  const apiKey = getN8nApiKey();
  const baseUrl = getN8nBaseUrl();
  const captured = findCapturedErrorByExecutionId(executionId);

  if (!apiKey) {
    if (captured) {
      return {
        statusCode: 200,
        body: {
          ok: true,
          configured: false,
          execution: captured,
        },
      };
    }
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: false,
        code: 'NOT_CONFIGURED' as const,
        error: 'Set N8N_API_KEY on the server to retrieve full n8n execution details.',
      },
    };
  }

  if (!isSafeExternalUrl(baseUrl)) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: false,
        code: 'N8N_UNAVAILABLE' as const,
        error: 'Configured N8N_BASE_URL is invalid or not permitted.',
      },
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(
      `${baseUrl}/api/v1/executions/${encodeURIComponent(executionId)}?includeData=true`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'X-N8N-API-KEY': apiKey,
        },
        signal: controller.signal,
      },
    );
    clearTimeout(timer);

    if (res.status === 404) {
      if (captured) {
        return {
          statusCode: 200,
          body: { ok: true, configured: true, execution: captured },
        };
      }
      return {
        statusCode: 404,
        body: {
          ok: false,
          configured: true,
          code: 'NOT_FOUND' as const,
          error: 'Execution not found in n8n.',
        },
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        statusCode: 502,
        body: {
          ok: false,
          configured: true,
          code: 'UNAUTHORIZED' as const,
          error: 'n8n rejected N8N_API_KEY. Verify your n8n API key on the server.',
        },
      };
    }

    if (!res.ok) {
      if (captured) {
        return {
          statusCode: 200,
          body: { ok: true, configured: true, execution: captured },
        };
      }
      return {
        statusCode: 502,
        body: {
          ok: false,
          configured: true,
          code: 'N8N_UNAVAILABLE' as const,
          error: `n8n execution details returned HTTP ${res.status}.`,
        },
      };
    }

    const rawExec = (await res.json()) as Record<string, unknown>;
    const workflowId =
      typeof rawExec.workflowId === 'string' || typeof rawExec.workflowId === 'number'
        ? String(rawExec.workflowId)
        : '';
    const workflows = await fetchN8nWorkflows(baseUrl, apiKey);
    const rawWorkflowData =
      rawExec.workflowData && typeof rawExec.workflowData === 'object'
        ? (rawExec.workflowData as Record<string, unknown>)
        : null;
    const workflowName: string =
      (typeof rawWorkflowData?.name === 'string' && rawWorkflowData.name.trim()) ||
      workflows.find((w) => w.id === workflowId)?.name ||
      captured?.workflowName ||
      (workflowId ? `Workflow ${workflowId}` : 'Unknown Workflow');

    const startedAt = typeof rawExec.startedAt === 'string' ? rawExec.startedAt : '';
    const stoppedAt = typeof rawExec.stoppedAt === 'string' ? rawExec.stoppedAt : '';
    const extracted = extractExecutionError(rawExec);
    const status = normalizeStatus(rawExec.status, rawExec.finished);
    const failedNode = extracted.failedNode || captured?.failedNode || '';
    const errorMessage = extracted.errorMessage || captured?.errorMessage || '';
    const errorDescription = extracted.errorDescription || captured?.errorDescription || '';
    const errorStack = extracted.errorStack || captured?.errorStack || '';

    const detail: N8nExecutionDetail = {
      executionId,
      executionUrl: buildExecutionUrl(baseUrl, workflowId, executionId),
      workflowId,
      workflowName,
      status,
      rawStatus: typeof rawExec.status === 'string' ? rawExec.status : status,
      startedAt,
      stoppedAt,
      durationMs: computeDurationMs(startedAt, stoppedAt),
      failedNode,
      errorSummary: errorMessage.slice(0, 220),
      errorMessage,
      errorDescription,
      errorStack,
      mode: typeof rawExec.mode === 'string' ? rawExec.mode : '',
      source: 'n8n_api',
    };

    return {
      statusCode: 200,
      body: {
        ok: true,
        configured: true,
        execution: detail,
      },
    };
  } catch (err) {
    clearTimeout(timer);
    if (captured) {
      return {
        statusCode: 200,
        body: { ok: true, configured: true, execution: captured },
      };
    }
    const timedOut = err instanceof Error && err.name === 'AbortError';
    return {
      statusCode: 502,
      body: {
        ok: false,
        configured: true,
        code: 'N8N_UNAVAILABLE' as const,
        error: timedOut
          ? 'Timed out while retrieving execution details from n8n.'
          : 'Unable to reach the n8n REST API.',
      },
    };
  }
}
