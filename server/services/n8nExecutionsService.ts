import { z } from 'zod';
import {
  MERIDIAN_DESK_WORKFLOW_REGISTRY,
  normalizeWorkflowNameForExactMatch,
  resolveMeridianRegistry,
  validateMeridianWorkflowRegistry,
  type RemoteN8nWorkflowSummary,
  type ResolvedMeridianRegistry,
} from '../config/meridianWorkflowRegistry.ts';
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
  source: 'registry';
  idSource?: 'verified' | 'env' | 'n8n_exact_name' | 'unresolved';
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
  successRate: number | null;
}

export const KNOWN_MERIDIAN_WORKFLOW_NAMES = MERIDIAN_DESK_WORKFLOW_REGISTRY.map(
  (wf) => wf.name,
);

const DEFAULT_N8N_BASE_URL = 'https://parvj.sg-node8n.serverdoor.com';
const MAX_EXECUTION_PAGES_PER_WORKFLOW = 5;
const EXECUTIONS_FETCH_PAGE_SIZE = 100;
const MAX_WORKFLOW_LIST_PAGES = 4;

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

function parseDateBounds(startDate?: string, endDate?: string): {
  startMs: number | null;
  endMs: number | null;
} {
  const startMs =
    startDate && !Number.isNaN(new Date(startDate).getTime())
      ? new Date(startDate).getTime()
      : null;
  const endMs =
    endDate && !Number.isNaN(new Date(endDate).getTime())
      ? (() => {
          const d = new Date(endDate);
          if (/^\d{4}-\d{2}-\d{2}$/.test(endDate.trim())) {
            d.setUTCHours(23, 59, 59, 999);
          }
          return d.getTime();
        })()
      : null;
  return { startMs, endMs };
}

function parseOffsetCursor(cursor?: string): number {
  if (!cursor) return 0;
  const trimmed = cursor.trim();
  const match = trimmed.match(/^(?:offset:)?(\d+)$/);
  if (!match) return 0;
  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

function emptySummary(): N8nExecutionSummary {
  return {
    total: 0,
    successful: 0,
    failed: 0,
    running: 0,
    waiting: 0,
    successRate: null,
  };
}

function summarizeExecutions(list: N8nExecutionRecord[]): N8nExecutionSummary {
  const summary: N8nExecutionSummary = emptySummary();
  summary.total = list.length;
  for (const item of list) {
    if (item.status === 'success') summary.successful += 1;
    else if (item.status === 'error') summary.failed += 1;
    else if (item.status === 'running') summary.running += 1;
    else if (item.status === 'waiting') summary.waiting += 1;
  }
  const completed = summary.successful + summary.failed;
  summary.successRate =
    completed > 0
      ? Math.round((summary.successful / completed) * 100)
      : summary.total > 0
        ? Math.round((summary.successful / summary.total) * 100)
        : null;
  return summary;
}

function toWorkflowOptions(resolved: ResolvedMeridianRegistry): N8nWorkflowOption[] {
  return resolved.workflows.map((wf) => ({
    id: wf.id,
    name: wf.name,
    active: wf.active,
    source: 'registry',
    idSource: wf.idSource,
  }));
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

/**
 * Returns only captured Error Trigger records whose exact workflowId is registered
 * in the Meridian Desk workflow registry.
 */
export function getCapturedErrorLogs(
  allowedWorkflowIds: Set<string>,
  workflowNameById: Map<string, string>,
  filters?: {
    workflowId?: string;
    workflowName?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
  },
): N8nExecutionRecord[] {
  if (allowedWorkflowIds.size === 0) return [];
  const { startMs, endMs } = parseDateBounds(filters?.startDate, filters?.endDate);
  const filterNameNorm = filters?.workflowName
    ? normalizeWorkflowNameForExactMatch(filters.workflowName)
    : '';

  const list: N8nExecutionRecord[] = [];
  for (const key of capturedErrorOrder) {
    const item = capturedErrorMap.get(key);
    if (!item) continue;
    // Strict project-level isolation: never expose errors from unregistered workflow IDs.
    if (!item.workflowId || !allowedWorkflowIds.has(item.workflowId)) continue;
    if (filters?.status && filters.status !== 'all' && filters.status !== 'error') continue;
    if (filters?.workflowId && item.workflowId !== filters.workflowId) continue;

    const canonicalName = workflowNameById.get(item.workflowId) || item.workflowName;
    if (
      filterNameNorm &&
      normalizeWorkflowNameForExactMatch(canonicalName) !== filterNameNorm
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
      workflowName: canonicalName,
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

export function findCapturedErrorByExecutionId(
  executionId: string,
  allowedWorkflowIds: Set<string>,
): N8nExecutionDetail | null {
  if (allowedWorkflowIds.size === 0) return null;
  for (const key of capturedErrorOrder) {
    const item = capturedErrorMap.get(key);
    if (
      item &&
      item.executionId === executionId &&
      item.workflowId &&
      allowedWorkflowIds.has(item.workflowId)
    ) {
      return item;
    }
  }
  return null;
}

// Cache resolved remote workflow metadata briefly per baseUrl to reduce load on n8n.
let cachedRemoteWorkflows: {
  baseUrl: string;
  expiresAt: number;
  list: RemoteN8nWorkflowSummary[];
} | null = null;
const WORKFLOW_CACHE_TTL_MS = 60_000;

async function fetchRemoteN8nWorkflows(
  baseUrl: string,
  apiKey: string,
): Promise<RemoteN8nWorkflowSummary[]> {
  if (
    cachedRemoteWorkflows &&
    cachedRemoteWorkflows.baseUrl === baseUrl &&
    cachedRemoteWorkflows.expiresAt > Date.now()
  ) {
    return cachedRemoteWorkflows.list;
  }

  const collected: RemoteN8nWorkflowSummary[] = [];
  let cursor = '';

  for (let page = 0; page < MAX_WORKFLOW_LIST_PAGES; page += 1) {
    const params = new URLSearchParams();
    params.set('limit', '250');
    if (cursor) params.set('cursor', cursor);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(`${baseUrl}/api/v1/workflows?${params.toString()}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'X-N8N-API-KEY': apiKey,
        },
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) break;

      const json = (await res.json()) as {
        data?: Array<Record<string, unknown>>;
        nextCursor?: string | null;
      };
      const raw = Array.isArray(json.data) ? json.data : [];
      for (const wf of raw) {
        const id =
          typeof wf.id === 'string' || typeof wf.id === 'number' ? String(wf.id).trim() : '';
        const name = typeof wf.name === 'string' ? wf.name.trim() : '';
        if (!id || !name) continue;
        const homeProject =
          wf.homeProject && typeof wf.homeProject === 'object'
            ? (wf.homeProject as Record<string, unknown>)
            : null;
        const projectId =
          (typeof homeProject?.id === 'string' && homeProject.id.trim()) ||
          (typeof wf.projectId === 'string' && wf.projectId.trim()) ||
          undefined;
        collected.push({
          id,
          name,
          active: typeof wf.active === 'boolean' ? wf.active : undefined,
          projectId,
        });
      }

      const next = typeof json.nextCursor === 'string' ? json.nextCursor.trim() : '';
      if (!next) break;
      cursor = next;
    } catch {
      clearTimeout(timer);
      break;
    }
  }

  if (collected.length > 0) {
    cachedRemoteWorkflows = {
      baseUrl,
      expiresAt: Date.now() + WORKFLOW_CACHE_TTL_MS,
      list: collected,
    };
  }
  return collected;
}

async function getResolvedMeridianRegistry(
  baseUrl?: string,
  apiKey?: string,
): Promise<ResolvedMeridianRegistry> {
  const preCheck = validateMeridianWorkflowRegistry();
  if (!preCheck.valid) {
    return {
      valid: false,
      error: preCheck.reason || 'Meridian Desk workflow registry is unavailable.',
      workflows: [],
      allowedIds: new Set(),
      nameById: new Map(),
      unresolvedNames: [],
    };
  }

  const remote =
    baseUrl && apiKey && isSafeExternalUrl(baseUrl)
      ? await fetchRemoteN8nWorkflows(baseUrl, apiKey)
      : [];

  const resolved = resolveMeridianRegistry(remote);
  if (resolved.valid && resolved.unresolvedNames.length > 0) {
    console.warn('[automation-logs] Unresolved Meridian Desk workflow IDs', {
      unresolvedCount: resolved.unresolvedNames.length,
      unresolvedNames: resolved.unresolvedNames,
    });
  }
  return resolved;
}

function extractExecutionError(rawExec: Record<string, unknown>): {
  failedNode: string;
  errorMessage: string;
  errorDescription: string;
  errorStack: string;
} {
  const data =
    rawExec.data && typeof rawExec.data === 'object'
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

interface SingleWorkflowFetchResult {
  ok: boolean;
  unauthorized: boolean;
  timedOut: boolean;
  error: string;
  records: N8nExecutionRecord[];
}

async function fetchExecutionsForRegisteredWorkflow(input: {
  baseUrl: string;
  apiKey: string;
  workflowId: string;
  allowedIds: Set<string>;
  nameById: Map<string, string>;
  status: string;
  startMs: number | null;
  endMs: number | null;
}): Promise<SingleWorkflowFetchResult> {
  // Defense-in-depth: refuse to query any workflow ID outside the Meridian Desk registry.
  if (!input.allowedIds.has(input.workflowId)) {
    return { ok: true, unauthorized: false, timedOut: false, error: '', records: [] };
  }

  const records: N8nExecutionRecord[] = [];
  let cursor = '';

  for (let page = 0; page < MAX_EXECUTION_PAGES_PER_WORKFLOW; page += 1) {
    const params = new URLSearchParams();
    params.set('limit', String(EXECUTIONS_FETCH_PAGE_SIZE));
    params.set('includeData', 'false');
    params.set('workflowId', input.workflowId);
    if (cursor) params.set('cursor', cursor);
    if (input.status !== 'all') {
      params.set('status', input.status);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(`${input.baseUrl}/api/v1/executions?${params.toString()}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'X-N8N-API-KEY': input.apiKey,
        },
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          unauthorized: true,
          timedOut: false,
          error: 'n8n rejected N8N_API_KEY. Verify your n8n API key on the server.',
          records: [],
        };
      }

      const rawText = await res.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        parsed = null;
      }

      if (!res.ok) {
        return {
          ok: false,
          unauthorized: false,
          timedOut: false,
          error:
            (typeof parsed?.message === 'string' && redactSensitiveText(parsed.message, 400)) ||
            `n8n executions API returned HTTP ${res.status}.`,
          records,
        };
      }

      const rawList = Array.isArray(parsed?.data)
        ? (parsed.data as Array<Record<string, unknown>>)
        : [];
      let reachedBeforeStart = false;

      for (const rawExec of rawList) {
        const executionId =
          typeof rawExec.id === 'string' || typeof rawExec.id === 'number'
            ? String(rawExec.id)
            : '';
        if (!executionId) continue;

        const execWorkflowId =
          typeof rawExec.workflowId === 'string' || typeof rawExec.workflowId === 'number'
            ? String(rawExec.workflowId).trim()
            : '';
        // Strict post-fetch allowlist verification — never trust upstream filtering alone.
        if (!execWorkflowId || !input.allowedIds.has(execWorkflowId)) continue;

        const startedAt = typeof rawExec.startedAt === 'string' ? rawExec.startedAt : '';
        const stoppedAt = typeof rawExec.stoppedAt === 'string' ? rawExec.stoppedAt : '';
        const ts = startedAt ? new Date(startedAt).getTime() : NaN;

        if (input.startMs !== null && !Number.isNaN(ts) && ts < input.startMs) {
          reachedBeforeStart = true;
          continue;
        }
        if (input.endMs !== null && !Number.isNaN(ts) && ts > input.endMs) {
          continue;
        }

        const status = normalizeStatus(rawExec.status, rawExec.finished);
        const captured = findCapturedErrorByExecutionId(executionId, input.allowedIds);
        const extracted = extractExecutionError(rawExec);
        const failedNode = extracted.failedNode || captured?.failedNode || '';
        const errorSummary = (extracted.errorMessage || captured?.errorSummary || '').slice(0, 220);

        records.push({
          executionId,
          executionUrl: buildExecutionUrl(input.baseUrl, execWorkflowId, executionId),
          workflowId: execWorkflowId,
          workflowName: input.nameById.get(execWorkflowId) || `Workflow ${execWorkflowId}`,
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
          : '';
      if (!nextCursor || reachedBeforeStart || rawList.length === 0) break;
      cursor = nextCursor;
    } catch (err) {
      clearTimeout(timer);
      const timedOut = err instanceof Error && err.name === 'AbortError';
      return {
        ok: false,
        unauthorized: false,
        timedOut,
        error: timedOut
          ? 'Timed out while loading execution history from n8n.'
          : 'Unable to reach the n8n REST API.',
        records,
      };
    }
  }

  return { ok: true, unauthorized: false, timedOut: false, error: '', records };
}

export async function listN8nExecutions(query: z.infer<typeof n8nLogsQuerySchema>) {
  const apiKey = getN8nApiKey();
  const baseUrl = getN8nBaseUrl();

  // Fail closed if the Meridian Desk workflow registry is invalid or unavailable.
  const preCheck = validateMeridianWorkflowRegistry();
  if (!preCheck.valid) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: Boolean(apiKey),
        code: 'REGISTRY_UNAVAILABLE' as const,
        summary: emptySummary(),
        executions: [] as N8nExecutionRecord[],
        capturedErrors: [] as N8nExecutionRecord[],
        workflows: [] as N8nWorkflowOption[],
        pagination: {
          limit: query.limit,
          nextCursor: null,
          hasMore: false,
          totalCount: 0,
        },
        error: preCheck.reason || 'Meridian Desk workflow registry could not be loaded.',
      },
    };
  }

  if (!apiKey) {
    const registry = await getResolvedMeridianRegistry();
    const capturedErrors = getCapturedErrorLogs(registry.allowedIds, registry.nameById, query);
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: false,
        code: 'NOT_CONFIGURED' as const,
        summary: summarizeExecutions(capturedErrors),
        executions: [] as N8nExecutionRecord[],
        capturedErrors,
        workflows: toWorkflowOptions(registry),
        pagination: {
          limit: query.limit,
          nextCursor: null,
          hasMore: false,
          totalCount: 0,
        },
        unresolvedWorkflows: registry.unresolvedNames,
        error:
          'Historical n8n execution retrieval is not configured. Set N8N_API_KEY (and optionally N8N_BASE_URL) on the server to monitor live executions.',
      },
    };
  }

  if (!isSafeExternalUrl(baseUrl)) {
    const registry = await getResolvedMeridianRegistry();
    const capturedErrors = getCapturedErrorLogs(registry.allowedIds, registry.nameById, query);
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: false,
        code: 'INVALID_CONFIG' as const,
        summary: summarizeExecutions(capturedErrors),
        executions: [] as N8nExecutionRecord[],
        capturedErrors,
        workflows: toWorkflowOptions(registry),
        pagination: {
          limit: query.limit,
          nextCursor: null,
          hasMore: false,
          totalCount: 0,
        },
        unresolvedWorkflows: registry.unresolvedNames,
        error: 'Configured N8N_BASE_URL is invalid or not permitted.',
      },
    };
  }

  const registry = await getResolvedMeridianRegistry(baseUrl, apiKey);
  if (!registry.valid) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: true,
        code: 'REGISTRY_UNAVAILABLE' as const,
        summary: emptySummary(),
        executions: [] as N8nExecutionRecord[],
        capturedErrors: [] as N8nExecutionRecord[],
        workflows: [] as N8nWorkflowOption[],
        pagination: {
          limit: query.limit,
          nextCursor: null,
          hasMore: false,
          totalCount: 0,
        },
        error: registry.error || 'Meridian Desk workflow registry could not be loaded.',
      },
    };
  }

  const workflowOptions = toWorkflowOptions(registry);
  const capturedErrors = getCapturedErrorLogs(registry.allowedIds, registry.nameById, query);

  // Determine exact registered target workflow IDs — NEVER query unfiltered n8n executions.
  let targetWorkflowIds: string[] = [];
  if (query.workflowId) {
    if (!registry.allowedIds.has(query.workflowId)) {
      return {
        statusCode: 200,
        body: {
          ok: true,
          configured: true,
          summary: emptySummary(),
          executions: [] as N8nExecutionRecord[],
          capturedErrors: [] as N8nExecutionRecord[],
          workflows: workflowOptions,
          pagination: {
            limit: query.limit,
            nextCursor: null,
            hasMore: false,
            totalCount: 0,
          },
          unresolvedWorkflows: registry.unresolvedNames,
        },
      };
    }
    targetWorkflowIds = [query.workflowId];
  } else if (query.workflowName) {
    const requestedNorm = normalizeWorkflowNameForExactMatch(query.workflowName);
    const match = registry.workflows.find(
      (wf) => wf.id && normalizeWorkflowNameForExactMatch(wf.name) === requestedNorm,
    );
    if (!match) {
      return {
        statusCode: 200,
        body: {
          ok: true,
          configured: true,
          summary: emptySummary(),
          executions: [] as N8nExecutionRecord[],
          capturedErrors: [] as N8nExecutionRecord[],
          workflows: workflowOptions,
          pagination: {
            limit: query.limit,
            nextCursor: null,
            hasMore: false,
            totalCount: 0,
          },
          unresolvedWorkflows: registry.unresolvedNames,
        },
      };
    }
    targetWorkflowIds = [match.id];
  } else {
    targetWorkflowIds = Array.from(registry.allowedIds);
  }

  if (targetWorkflowIds.length === 0) {
    return {
      statusCode: 200,
      body: {
        ok: true,
        configured: true,
        summary: emptySummary(),
        executions: [] as N8nExecutionRecord[],
        capturedErrors: [] as N8nExecutionRecord[],
        workflows: workflowOptions,
        pagination: {
          limit: query.limit,
          nextCursor: null,
          hasMore: false,
          totalCount: 0,
        },
        unresolvedWorkflows: registry.unresolvedNames,
      },
    };
  }

  const { startMs, endMs } = parseDateBounds(query.startDate, query.endDate);
  const fetchResults = await Promise.all(
    targetWorkflowIds.map((wfId) =>
      fetchExecutionsForRegisteredWorkflow({
        baseUrl,
        apiKey,
        workflowId: wfId,
        allowedIds: registry.allowedIds,
        nameById: registry.nameById,
        status: query.status,
        startMs,
        endMs,
      }),
    ),
  );

  const unauthorizedResult = fetchResults.find((r) => r.unauthorized);
  if (unauthorizedResult) {
    return {
      statusCode: 502,
      body: {
        ok: false,
        configured: true,
        code: 'UNAUTHORIZED' as const,
        summary: summarizeExecutions(capturedErrors),
        executions: [] as N8nExecutionRecord[],
        capturedErrors,
        workflows: workflowOptions,
        pagination: { limit: query.limit, nextCursor: null, hasMore: false, totalCount: 0 },
        unresolvedWorkflows: registry.unresolvedNames,
        error: unauthorizedResult.error,
      },
    };
  }

  const anySucceeded = fetchResults.some((r) => r.ok);
  if (!anySucceeded) {
    const firstErr = fetchResults.find((r) => !r.ok);
    return {
      statusCode: 502,
      body: {
        ok: false,
        configured: true,
        code: 'N8N_UNAVAILABLE' as const,
        summary: summarizeExecutions(capturedErrors),
        executions: [] as N8nExecutionRecord[],
        capturedErrors,
        workflows: workflowOptions,
        pagination: { limit: query.limit, nextCursor: null, hasMore: false, totalCount: 0 },
        unresolvedWorkflows: registry.unresolvedNames,
        error: firstErr?.error || 'Unable to reach the n8n REST API.',
      },
    };
  }

  // Merge, deduplicate, and re-verify strict allowlist membership.
  const deduped = new Map<string, N8nExecutionRecord>();
  for (const result of fetchResults) {
    for (const rec of result.records) {
      if (!registry.allowedIds.has(rec.workflowId)) continue;
      if (!deduped.has(rec.executionId)) {
        deduped.set(rec.executionId, rec);
      }
    }
  }

  const allFiltered = Array.from(deduped.values()).sort((a, b) => {
    const tA = a.startedAt ? new Date(a.startedAt).getTime() : 0;
    const tB = b.startedAt ? new Date(b.startedAt).getTime() : 0;
    if (tB !== tA) return tB - tA;
    const numA = Number(a.executionId);
    const numB = Number(b.executionId);
    if (Number.isFinite(numA) && Number.isFinite(numB) && numB !== numA) {
      return numB - numA;
    }
    return b.executionId.localeCompare(a.executionId);
  });

  // Compute summary over the ENTIRE filtered Meridian Desk dataset, not just the visible page.
  const summary = summarizeExecutions(allFiltered);
  const offset = parseOffsetCursor(query.cursor);
  const pageExecutions = allFiltered.slice(offset, offset + query.limit);
  const nextOffset = offset + query.limit;
  const hasMore = nextOffset < allFiltered.length;
  const nextCursor = hasMore ? `offset:${nextOffset}` : null;

  return {
    statusCode: 200,
    body: {
      ok: true,
      configured: true,
      summary,
      executions: pageExecutions,
      capturedErrors,
      workflows: workflowOptions,
      pagination: {
        limit: query.limit,
        nextCursor,
        hasMore,
        totalCount: allFiltered.length,
      },
      unresolvedWorkflows: registry.unresolvedNames,
    },
  };
}

export async function getN8nExecutionDetails(executionId: string) {
  const apiKey = getN8nApiKey();
  const baseUrl = getN8nBaseUrl();

  const preCheck = validateMeridianWorkflowRegistry();
  if (!preCheck.valid) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: Boolean(apiKey),
        code: 'REGISTRY_UNAVAILABLE' as const,
        error: preCheck.reason || 'Meridian Desk workflow registry could not be loaded.',
      },
    };
  }

  const registry = await getResolvedMeridianRegistry(
    apiKey ? baseUrl : undefined,
    apiKey || undefined,
  );
  if (!registry.valid) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: Boolean(apiKey),
        code: 'REGISTRY_UNAVAILABLE' as const,
        error: registry.error || 'Meridian Desk workflow registry could not be loaded.',
      },
    };
  }

  const captured = findCapturedErrorByExecutionId(executionId, registry.allowedIds);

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
        cache: 'no-store',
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
          error: 'Execution not found in Meridian Desk.',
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
        ? String(rawExec.workflowId).trim()
        : '';

    // Strict project-level isolation: never return execution details for another project.
    if (!workflowId || !registry.allowedIds.has(workflowId)) {
      return {
        statusCode: 404,
        body: {
          ok: false,
          configured: true,
          code: 'NOT_FOUND' as const,
          error: 'Execution not found in Meridian Desk.',
        },
      };
    }

    const workflowName = registry.nameById.get(workflowId) || `Workflow ${workflowId}`;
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
