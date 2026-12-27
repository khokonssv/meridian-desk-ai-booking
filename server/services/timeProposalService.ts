import { z } from 'zod';
import { createExecutionId, isSafeExternalUrl } from './webhookClient.ts';

export type TimeProposalStatus = 'pending' | 'accepted' | 'rejected' | 'needs_review';
export type TimeProposalDecision = 'accept' | 'reject';

export interface NormalizedTimeProposal {
  id: string;
  leadId: string;
  customerName: string;
  customerEmail: string;
  phone: string;
  service: string;
  originalStart: string;
  originalEnd: string;
  proposedStart: string;
  proposedEnd: string;
  timeZone: string;
  receivedAt: string;
  notes: string;
  calendarId: string;
  calendarIdValid: boolean;
  calendarIdError: string;
  calendarEventId: string;
  calendarEventIdValid: boolean;
  calendarEventUrl: string;
  hasDateConflict: boolean;
  dateConflictNote: string;
  subjectProposedStart: string;
  bodyProposedStart: string;
  calendarProposedStart: string;
  status: TimeProposalStatus;
  parseStatus: string;
  parseNote: string;
  failedNode: string;
  googleApiError: string;
  decidedAt: string;
  decidedBy: string;
}

export interface TimeProposalDiagnostics {
  n8nSucceeded: boolean;
  httpStatus: number;
  wrapperType: string;
  receivedCount: number;
  normalizedCount: number;
  filteredCount: number;
  filteredReasons: Record<string, number>;
}

export const proposalIdParamSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid proposal ID format.');

export const proposalDecisionSchema = z.object({
  proposalId: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
  decision: z.enum(['accept', 'reject']),
});

export function getProposalListWebhookUrl(): string {
  return process.env.N8N_PROPOSAL_LIST_WEBHOOK_URL?.trim() || '';
}

export function getProposalDecisionWebhookUrl(): string {
  return process.env.N8N_PROPOSAL_DECISION_WEBHOOK_URL?.trim() || '';
}

export function isProposalApiTokenConfigured(): boolean {
  return Boolean(process.env.N8N_PROPOSAL_API_TOKEN?.trim());
}

export function isProposalListConfigured(): boolean {
  return Boolean(getProposalListWebhookUrl());
}

export function isProposalDecisionConfigured(): boolean {
  return Boolean(getProposalDecisionWebhookUrl());
}

function buildProposalHeaders(includeJsonContentType = false): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  const apiToken = process.env.N8N_PROPOSAL_API_TOKEN?.trim();
  if (apiToken) {
    headers.Authorization = `Bearer ${apiToken}`;
  }
  const webhookSecret = process.env.N8N_WEBHOOK_SECRET?.trim();
  if (webhookSecret) {
    headers['X-Webhook-Secret'] = webhookSecret;
  }
  return headers;
}

function cleanString(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed.toLowerCase() === 'undefined' || trimmed.toLowerCase() === 'null') {
    return '';
  }
  return trimmed;
}

/**
 * Parses an ISO-8601 timestamp string (preserving explicit UTC offsets such as +06:00)
 * into epoch milliseconds using Date.parse(), returning null if missing or non-finite.
 */
export function parseIsoTimestampMs(value: string): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Accepts both string and numeric IDs (n8n Data Tables return numeric row IDs like `2`).
 */
function cleanId(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return cleanString(value);
}

/**
 * Validates that a Google Calendar ID is either "primary" or includes a full domain
 * (rejects truncated IDs such as "...@g" or "...@group").
 */
export function isValidGoogleCalendarId(calendarId: string): boolean {
  const clean = calendarId.trim();
  if (!clean) return false;
  if (clean.toLowerCase() === 'primary') return true;
  if (/\s/.test(clean)) return false;
  return /^[^@\s]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(clean);
}

/**
 * Validates that a Google Calendar event ID is present and structurally complete.
 */
export function isValidGoogleCalendarEventId(eventId: string): boolean {
  const clean = eventId.trim();
  if (!clean) return false;
  return /^[A-Za-z0-9_-]{5,1024}$/.test(clean);
}

function areDifferentDateSources(a: string, b: string): boolean {
  if (!a || !b) return false;
  const da = new Date(a);
  const db = new Date(b);
  if (!Number.isNaN(da.getTime()) && !Number.isNaN(db.getTime())) {
    // Flag conflict when timestamps differ by more than 1 minute (e.g., Feb 4 vs Apr 7).
    return Math.abs(da.getTime() - db.getTime()) > 60_000;
  }
  return a.trim().toLowerCase() !== b.trim().toLowerCase();
}

function sanitizeSafeUrl(value: unknown): string {
  const raw = cleanString(value);
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function normalizeStatus(rawStatus: unknown, parseStatus: string): TimeProposalStatus {
  const status = cleanString(rawStatus).toLowerCase().replace(/[\s-]+/g, '_');
  if (status === 'accepted' || status === 'approved') return 'accepted';
  if (status === 'rejected' || status === 'declined') return 'rejected';
  if (
    status === 'needs_review' ||
    status === 'review' ||
    status === 'manual_review' ||
    status === 'parse_error' ||
    status === 'failed'
  ) {
    return 'needs_review';
  }
  const parseNorm = parseStatus.toLowerCase().replace(/[\s-]+/g, '_');
  if (parseNorm && parseNorm !== 'ready' && parseNorm !== 'ok' && parseNorm !== 'parsed') {
    return 'needs_review';
  }
  return 'pending';
}

const COLLECTION_KEYS = ['proposals', 'rows', 'items', 'results', 'data'] as const;
const ENVELOPE_KEYS = ['body', 'data', 'json'] as const;
const PROPOSAL_STATUS_VALUES = new Set([
  'pending',
  'accepted',
  'approved',
  'rejected',
  'declined',
  'needs_review',
  'review',
  'manual_review',
  'parse_error',
]);

function hasDirectRecordId(obj: Record<string, unknown>): boolean {
  return (
    cleanId(obj.id ?? obj.proposalId ?? obj.proposal_id ?? obj.rowId ?? obj.row_id).length > 0
  );
}

function looksLikeProposalRecord(obj: Record<string, unknown>): boolean {
  if (!hasDirectRecordId(obj)) return false;

  const rawStatus = cleanString(obj.status).toLowerCase().replace(/[\s-]+/g, '_');
  if (rawStatus && PROPOSAL_STATUS_VALUES.has(rawStatus)) return true;

  return Boolean(
    obj.proposedStart !== undefined ||
      obj.proposedStartAt !== undefined ||
      obj.proposed_start !== undefined ||
      obj.proposed_start_at !== undefined ||
      obj.originalStart !== undefined ||
      obj.originalStartAt !== undefined ||
      obj.original_start !== undefined ||
      obj.original_start_at !== undefined ||
      obj.customerName !== undefined ||
      obj.customer_name !== undefined ||
      obj.patientName !== undefined ||
      obj.patient_name !== undefined ||
      obj.customerEmail !== undefined ||
      obj.customer_email !== undefined ||
      obj.patientEmail !== undefined ||
      obj.patient_email !== undefined ||
      obj.leadId !== undefined ||
      obj.lead_id !== undefined ||
      obj.calendarEventId !== undefined ||
      obj.calendar_event_id !== undefined ||
      obj.subjectProposedStart !== undefined ||
      obj.bodyProposedStart !== undefined ||
      obj.calendarProposedStart !== undefined ||
      obj.hasDateConflict !== undefined,
  );
}

interface ExtractedProposalEnvelope {
  rows: unknown[];
  wrapperType: string;
  explicitOkFalse: boolean;
  envelopeError: string;
  unrecognized: boolean;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function unwrapSingleEnvelope(
  node: unknown,
  path: string,
  depth: number,
  seen: WeakSet<object>,
): ExtractedProposalEnvelope | null {
  if (depth > 4 || node === null || node === undefined) return null;

  if (Array.isArray(node)) {
    // Check for array-wrapped envelopes returned by n8n "All Incoming Items", e.g.:
    // [{ ok: true, proposals: [...] }] or [{ json: { ok: true, proposals: [...] } }]
    if (node.length === 0) {
      return {
        rows: [],
        wrapperType: path ? `${path}.array_empty` : 'array.empty',
        explicitOkFalse: false,
        envelopeError: '',
        unrecognized: false,
      };
    }

    const allEnvelopesWithoutId = node.every((item) => {
      if (!isObjectRecord(item)) return false;
      const target = isObjectRecord(item.json) ? item.json : item;
      if (hasDirectRecordId(target)) return false;
      return (
        COLLECTION_KEYS.some((k) => Array.isArray(target[k])) ||
        ENVELOPE_KEYS.some((k) => isObjectRecord(target[k])) ||
        target.ok === false
      );
    });

    if (allEnvelopesWithoutId) {
      const mergedRows: unknown[] = [];
      let wrapperLabel = '';
      let explicitOkFalse = false;
      let envelopeError = '';

      for (const item of node) {
        if (!isObjectRecord(item) || seen.has(item)) continue;
        const hasJsonWrapper = isObjectRecord(item.json);
        if (hasJsonWrapper) {
          seen.add(item);
        }
        const itemPath = hasJsonWrapper
          ? path
            ? `${path}.array.json`
            : 'array.json'
          : path
            ? `${path}.array`
            : 'array';
        const inner = hasJsonWrapper ? item.json : item;
        const sub = unwrapSingleEnvelope(inner, itemPath, depth + 1, seen);
        if (sub && !sub.unrecognized) {
          if (!wrapperLabel) wrapperLabel = sub.wrapperType;
          if (sub.explicitOkFalse) {
            explicitOkFalse = true;
            if (!envelopeError && sub.envelopeError) envelopeError = sub.envelopeError;
          }
          mergedRows.push(...sub.rows);
        }
      }

      if (wrapperLabel || explicitOkFalse) {
        return {
          rows: mergedRows,
          wrapperType: wrapperLabel || (path ? `${path}.array_envelope` : 'array.envelope'),
          explicitOkFalse,
          envelopeError,
          unrecognized: false,
        };
      }
    }

    const hasJsonItems = node.some((item) => isObjectRecord(item) && isObjectRecord(item.json));
    return {
      rows: node,
      wrapperType: path
        ? `${path}.${hasJsonItems ? 'array_json_items' : 'array'}`
        : hasJsonItems
          ? 'array.json_items'
          : 'array.direct',
      explicitOkFalse: false,
      envelopeError: '',
      unrecognized: false,
    };
  }

  if (!isObjectRecord(node)) return null;
  if (seen.has(node)) return null;
  seen.add(node);

  const explicitOkFalse = node.ok === false;
  const envelopeError = explicitOkFalse
    ? (typeof node.error === 'string' && node.error.trim()) ||
      (typeof node.message === 'string' && node.message.trim()) ||
      ''
    : '';

  // 1. Prefer explicit collection arrays on the current object (e.g. { ok: true, proposals: [...] }).
  for (const key of COLLECTION_KEYS) {
    const candidate = node[key];
    if (Array.isArray(candidate)) {
      return {
        rows: candidate,
        wrapperType: path ? `${path}.${key}` : `object.${key}`,
        explicitOkFalse,
        envelopeError,
        unrecognized: false,
      };
    }
  }

  // 2. Unwrap known object wrappers with bounded depth (e.g. { body: { ok: true, proposals: [...] } },
  //    { data: { ok: true, proposals: [...] } }, { json: { ... } }).
  for (const key of ENVELOPE_KEYS) {
    const candidate = node[key];
    if (isObjectRecord(candidate) || Array.isArray(candidate)) {
      const nextPath = path ? `${path}.${key}` : `object.${key}`;
      const sub = unwrapSingleEnvelope(candidate, nextPath, depth + 1, seen);
      if (sub && !sub.unrecognized) {
        return {
          rows: sub.rows,
          wrapperType: sub.wrapperType,
          explicitOkFalse: explicitOkFalse || sub.explicitOkFalse,
          envelopeError: envelopeError || sub.envelopeError,
          unrecognized: false,
        };
      }
    }
  }

  if (explicitOkFalse) {
    return {
      rows: [],
      wrapperType: path ? `${path}.error` : 'object.error',
      explicitOkFalse: true,
      envelopeError,
      unrecognized: false,
    };
  }

  // 3. Single-row object fallback ONLY when it resembles a real proposal record (never arbitrary metadata).
  if (looksLikeProposalRecord(node)) {
    return {
      rows: [node],
      wrapperType: path ? `${path}.single_proposal` : 'object.single_proposal',
      explicitOkFalse: false,
      envelopeError: '',
      unrecognized: false,
    };
  }

  return {
    rows: [],
    wrapperType: path ? `${path}.unrecognized` : 'object.unrecognized',
    explicitOkFalse: false,
    envelopeError: '',
    unrecognized: true,
  };
}

function extractProposalEnvelope(parsed: unknown): ExtractedProposalEnvelope {
  if (parsed === null || parsed === undefined) {
    return {
      rows: [],
      wrapperType: 'empty',
      explicitOkFalse: false,
      envelopeError: '',
      unrecognized: false,
    };
  }
  const seen = new WeakSet<object>();
  const result = unwrapSingleEnvelope(parsed, '', 0, seen);
  if (result) return result;
  return {
    rows: [],
    wrapperType: typeof parsed,
    explicitOkFalse: false,
    envelopeError: '',
    unrecognized: true,
  };
}

function parseJsonSafely(rawText: string): { value: unknown; parseError: boolean; doubleEncoded: boolean } {
  const trimmed = rawText.trim();
  if (!trimmed) return { value: null, parseError: false, doubleEncoded: false };
  try {
    const first: unknown = JSON.parse(trimmed);
    if (typeof first === 'string') {
      const inner = first.trim();
      if (inner.startsWith('{') || inner.startsWith('[')) {
        try {
          return { value: JSON.parse(inner), parseError: false, doubleEncoded: true };
        } catch {
          return { value: first, parseError: true, doubleEncoded: false };
        }
      }
      return { value: first, parseError: false, doubleEncoded: false };
    }
    return { value: first, parseError: false, doubleEncoded: false };
  } catch {
    return { value: null, parseError: true, doubleEncoded: false };
  }
}

export function normalizeProposalWithReason(raw: unknown): {
  proposal: NormalizedTimeProposal | null;
  filteredReason?: 'not_object' | 'missing_id';
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { proposal: null, filteredReason: 'not_object' };
  }
  const wrapper = raw as Record<string, unknown>;
  // Unwrap standard n8n item wrapper ({ json: { ... } }) if returned directly by a Data Table node.
  const rec =
    wrapper.json && typeof wrapper.json === 'object' && !Array.isArray(wrapper.json)
      ? (wrapper.json as Record<string, unknown>)
      : wrapper;
  const id = cleanId(rec.id ?? rec.proposalId ?? rec.proposal_id ?? rec.rowId ?? rec.row_id);
  if (!id) {
    return { proposal: null, filteredReason: 'missing_id' };
  }

  const parseStatus = cleanString(rec.parseStatus ?? rec.parse_status) || 'ready';
  const proposedStart = cleanString(
    rec.proposedStart ?? rec.proposedStartAt ?? rec.proposed_start ?? rec.proposed_start_at,
  );
  const proposedEnd = cleanString(
    rec.proposedEnd ?? rec.proposedEndAt ?? rec.proposed_end ?? rec.proposed_end_at,
  );
  const calendarId = cleanString(
    rec.calendarId ?? rec.calendar_id ?? rec.googleCalendarId ?? rec.google_calendar_id,
  );
  const calendarEventId = cleanString(
    rec.calendarEventId ?? rec.calendar_event_id ?? rec.eventId ?? rec.event_id,
  );

  // Preserve independent source timestamps for conflict inspection.
  const subjectProposedStart = cleanString(
    rec.subjectProposedStart ?? rec.subject_proposed_start ?? rec.emailSubjectStart ?? rec.subject_start,
  );
  const bodyProposedStart = cleanString(
    rec.bodyProposedStart ?? rec.body_proposed_start ?? rec.emailBodyStart ?? rec.body_start,
  );
  const calendarProposedStart = cleanString(
    rec.calendarProposedStart ?? rec.calendar_proposed_start ?? rec.eidProposedStart ?? rec.ics_proposed_start,
  );

  const explicitConflict = rec.hasDateConflict === true || rec.has_date_conflict === true || rec.dateConflict === true || rec.date_conflict === true;
  const sourceConflict =
    areDifferentDateSources(subjectProposedStart, bodyProposedStart) ||
    areDifferentDateSources(subjectProposedStart, calendarProposedStart) ||
    areDifferentDateSources(bodyProposedStart, calendarProposedStart);
  const hasDateConflict = explicitConflict || sourceConflict;

  const calendarIdValid = calendarId ? isValidGoogleCalendarId(calendarId) : false;
  const calendarEventIdValid = calendarEventId
    ? isValidGoogleCalendarEventId(calendarEventId)
    : false;

  const notesList: string[] = [];
  const rawParseNote = cleanString(
    rec.parseNote ??
      rec.parse_note ??
      rec.parseError ??
      rec.parse_error ??
      rec.reviewReason ??
      rec.review_reason,
  );
  if (rawParseNote) notesList.push(rawParseNote);

  let calendarIdError = '';
  if (!calendarId) {
    calendarIdError = 'Missing Google Calendar ID.';
  } else if (!calendarIdValid) {
    calendarIdError = `Incomplete Google Calendar ID ("${calendarId}"). Expected a full domain such as "@group.calendar.google.com".`;
    if (!rawParseNote.toLowerCase().includes('calendar id')) {
      notesList.push(calendarIdError);
    }
  }
  if (calendarEventId && !calendarEventIdValid) {
    const msg = `Incomplete or invalid Google Calendar Event ID ("${calendarEventId}").`;
    if (!calendarIdError) calendarIdError = msg;
    notesList.push(msg);
  }

  let dateConflictNote = cleanString(rec.dateConflictNote ?? rec.date_conflict_note);
  if (hasDateConflict && !dateConflictNote) {
    const parts = [
      subjectProposedStart ? `Subject: ${subjectProposedStart}` : '',
      bodyProposedStart ? `Body: ${bodyProposedStart}` : '',
      calendarProposedStart ? `Calendar Event: ${calendarProposedStart}` : '',
    ].filter(Boolean);
    dateConflictNote =
      parts.length > 0
        ? `Conflicting proposed dates detected (${parts.join(' vs ')}). Manual review required.`
        : 'Conflicting proposed dates detected across email sources. Manual review required.';
  }
  if (hasDateConflict && !notesList.some((n) => n.toLowerCase().includes('conflict'))) {
    notesList.push(dateConflictNote);
  }

  let status = normalizeStatus(rec.status, parseStatus);

  // Flag pending proposals for manual review if required timestamps, Calendar ID, Event ID, or date consistency fail.
  const propStartMs = parseIsoTimestampMs(proposedStart);
  const propEndMs = parseIsoTimestampMs(proposedEnd);
  const hasValidProposedRange =
    propStartMs !== null && propEndMs !== null && propEndMs > propStartMs;

  if (
    status === 'pending' &&
    (!hasValidProposedRange ||
      (calendarId && !calendarIdValid) ||
      (calendarEventId && !calendarEventIdValid) ||
      hasDateConflict)
  ) {
    status = 'needs_review';
  }

  return {
    proposal: {
      id,
      leadId: cleanId(rec.leadId ?? rec.lead_id),
      customerName:
        cleanString(
          rec.customerName ??
            rec.customer_name ??
            rec.patientName ??
            rec.patient_name ??
            rec.fullName ??
            rec.full_name,
        ) || 'Unknown Patient',
      customerEmail: cleanString(
        rec.customerEmail ?? rec.customer_email ?? rec.patientEmail ?? rec.patient_email ?? rec.email,
      ),
      phone: cleanString(
        rec.phone ?? rec.customerPhone ?? rec.customer_phone ?? rec.patientPhone ?? rec.patient_phone,
      ),
      service: cleanString(rec.service ?? rec.treatment),
      originalStart: cleanString(
        rec.originalStart ?? rec.originalStartAt ?? rec.original_start ?? rec.original_start_at,
      ),
      originalEnd: cleanString(
        rec.originalEnd ?? rec.originalEndAt ?? rec.original_end ?? rec.original_end_at,
      ),
      proposedStart,
      proposedEnd,
      timeZone: cleanString(rec.timeZone ?? rec.timezone ?? rec.time_zone) || 'Asia/Dhaka',
      receivedAt: cleanString(
        rec.receivedAt ??
          rec.received_at ??
          rec.proposalReceivedAt ??
          rec.proposal_received_at ??
          rec.createdAt ??
          rec.created_at,
      ),
      notes: cleanString(rec.notes ?? rec.patientNotes ?? rec.patient_notes ?? rec.message),
      calendarId,
      calendarIdValid,
      calendarIdError,
      calendarEventId,
      calendarEventIdValid,
      calendarEventUrl: sanitizeSafeUrl(
        rec.calendarEventUrl ??
          rec.calendar_event_url ??
          rec.eventUrl ??
          rec.event_url ??
          rec.htmlLink,
      ),
      hasDateConflict,
      dateConflictNote,
      subjectProposedStart,
      bodyProposedStart,
      calendarProposedStart,
      status,
      parseStatus,
      parseNote: notesList.join(' '),
      failedNode: cleanString(rec.failedNode ?? rec.failed_node),
      googleApiError: cleanString(
        rec.googleApiError ?? rec.google_api_error ?? rec.errorDetails ?? rec.error_details ?? rec.lastError ?? rec.last_error,
      ),
      decidedAt: cleanString(rec.decidedAt ?? rec.decided_at ?? rec.updatedAt ?? rec.updated_at),
      decidedBy: cleanString(rec.decidedBy ?? rec.decided_by),
    },
  };
}

export function normalizeProposal(raw: unknown): NormalizedTimeProposal | null {
  return normalizeProposalWithReason(raw).proposal;
}

function extractErrorMessage(parsed: Record<string, unknown> | null, rawText: string, status: number): string {
  const fromBody =
    (typeof parsed?.error === 'string' && parsed.error.trim()) ||
    (typeof parsed?.message === 'string' && parsed.message.trim()) ||
    '';
  if (fromBody) return fromBody.slice(0, 500);
  if (rawText.trim()) return rawText.trim().slice(0, 500);
  return `n8n returned HTTP ${status || 'Error'}.`;
}

// Tracks in-flight decision requests per proposal ID to prevent duplicate concurrent forwards.
const inFlightDecisions = new Set<string>();

export async function listTimeProposals() {
  const listUrl = getProposalListWebhookUrl();
  const executionId = createExecutionId('prop_list');

  if (!listUrl) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: false,
        code: 'NOT_CONFIGURED' as const,
        executionId,
        proposals: [] as NormalizedTimeProposal[],
        error:
          'Appointment Time Proposals integration is not configured. Set N8N_PROPOSAL_LIST_WEBHOOK_URL, N8N_PROPOSAL_DECISION_WEBHOOK_URL, and N8N_PROPOSAL_API_TOKEN on the server.',
      },
    };
  }

  if (!isSafeExternalUrl(listUrl)) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: false,
        code: 'INVALID_CONFIG' as const,
        executionId,
        proposals: [] as NormalizedTimeProposal[],
        error: 'Configured N8N_PROPOSAL_LIST_WEBHOOK_URL is invalid or not permitted.',
      },
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(listUrl, {
      method: 'GET',
      headers: {
        ...buildProposalHeaders(false),
        'Cache-Control': 'no-cache',
      },
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);

    const rawText = await response.text();
    const jsonResult = parseJsonSafely(rawText);
    const rawJson = jsonResult.value;
    const parsed = isObjectRecord(rawJson) ? rawJson : null;
    const envelope = extractProposalEnvelope(rawJson);
    const wrapperType = jsonResult.parseError
      ? 'invalid_json'
      : jsonResult.doubleEncoded
        ? `double_json.${envelope.wrapperType}`
        : envelope.wrapperType;

    if (response.status === 401 || response.status === 403) {
      const diagnostics: TimeProposalDiagnostics = {
        n8nSucceeded: false,
        httpStatus: response.status,
        wrapperType,
        receivedCount: 0,
        normalizedCount: 0,
        filteredCount: 0,
        filteredReasons: {},
      };
      console.warn('[time-proposals] list unauthorized', diagnostics);
      return {
        statusCode: 502,
        body: {
          ok: false,
          configured: true,
          code: 'UNAUTHORIZED' as const,
          executionId,
          httpStatus: response.status,
          proposals: [] as NormalizedTimeProposal[],
          diagnostics,
          error: 'n8n rejected the proposal API credentials. Verify N8N_PROPOSAL_API_TOKEN on the server.',
        },
      };
    }

    if (!response.ok || envelope.explicitOkFalse || (parsed && parsed.ok === false)) {
      const diagnostics: TimeProposalDiagnostics = {
        n8nSucceeded: false,
        httpStatus: response.status,
        wrapperType,
        receivedCount: 0,
        normalizedCount: 0,
        filteredCount: 0,
        filteredReasons: {},
      };
      console.warn('[time-proposals] list upstream error', diagnostics);
      return {
        statusCode: 502,
        body: {
          ok: false,
          configured: true,
          code: 'N8N_UNAVAILABLE' as const,
          executionId,
          httpStatus: response.status,
          proposals: [] as NormalizedTimeProposal[],
          diagnostics,
          error: envelope.envelopeError || extractErrorMessage(parsed, rawText, response.status),
        },
      };
    }

    if (jsonResult.parseError) {
      const diagnostics: TimeProposalDiagnostics = {
        n8nSucceeded: false,
        httpStatus: response.status,
        wrapperType: 'invalid_json',
        receivedCount: 0,
        normalizedCount: 0,
        filteredCount: 0,
        filteredReasons: {},
      };
      console.warn('[time-proposals] list invalid json', diagnostics);
      return {
        statusCode: 502,
        body: {
          ok: false,
          configured: true,
          code: 'N8N_UNAVAILABLE' as const,
          executionId,
          httpStatus: response.status,
          proposals: [] as NormalizedTimeProposal[],
          diagnostics,
          error: 'n8n returned a non-JSON response while listing proposals.',
        },
      };
    }

    const filteredReasons: Record<string, number> = {};
    const dedupedById = new Map<string, NormalizedTimeProposal>();
    let filteredCount = 0;

    for (const rawRow of envelope.rows) {
      const { proposal, filteredReason } = normalizeProposalWithReason(rawRow);
      if (proposal) {
        if (dedupedById.has(proposal.id)) {
          filteredCount += 1;
          filteredReasons.duplicate_id = (filteredReasons.duplicate_id || 0) + 1;
          const prev = dedupedById.get(proposal.id)!;
          const prevTs = new Date(prev.decidedAt || prev.receivedAt || 0).getTime() || 0;
          const currTs = new Date(proposal.decidedAt || proposal.receivedAt || 0).getTime() || 0;
          if (currTs >= prevTs) {
            dedupedById.set(proposal.id, proposal);
          }
        } else {
          dedupedById.set(proposal.id, proposal);
        }
      } else {
        filteredCount += 1;
        const key = filteredReason || 'unknown';
        filteredReasons[key] = (filteredReasons[key] || 0) + 1;
      }
    }

    const proposals = Array.from(dedupedById.values());

    if (envelope.unrecognized) {
      filteredReasons.unrecognized_wrapper = 1;
    }

    const diagnostics: TimeProposalDiagnostics = {
      n8nSucceeded: true,
      httpStatus: response.status,
      wrapperType,
      receivedCount: envelope.rows.length,
      normalizedCount: proposals.length,
      filteredCount,
      filteredReasons,
    };

    if (filteredCount > 0 || envelope.unrecognized) {
      console.warn('[time-proposals] list completed with filtered/unrecognized data', diagnostics);
    } else {
      console.info('[time-proposals] list ok', diagnostics);
    }

    return {
      statusCode: 200,
      body: {
        ok: true,
        configured: true,
        executionId,
        httpStatus: response.status,
        proposals,
        diagnostics,
      },
    };
  } catch (err) {
    clearTimeout(timer);
    const timedOut = err instanceof Error && err.name === 'AbortError';
    const diagnostics: TimeProposalDiagnostics = {
      n8nSucceeded: false,
      httpStatus: 0,
      wrapperType: timedOut ? 'timeout' : 'network_error',
      receivedCount: 0,
      normalizedCount: 0,
      filteredCount: 0,
      filteredReasons: {},
    };
    console.warn('[time-proposals] list failed', diagnostics);
    return {
      statusCode: 502,
      body: {
        ok: false,
        configured: true,
        code: 'N8N_UNAVAILABLE' as const,
        executionId,
        proposals: [] as NormalizedTimeProposal[],
        diagnostics,
        error: timedOut
          ? 'Timed out while loading proposals from n8n.'
          : 'Unable to reach the n8n proposals endpoint.',
      },
    };
  }
}

export async function submitTimeProposalDecision(input: {
  proposalId: string;
  decision: TimeProposalDecision;
  decidedByEmail: string;
}) {
  const decisionUrl = getProposalDecisionWebhookUrl();
  const executionId = createExecutionId('prop_dec');

  if (!decisionUrl) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: false,
        code: 'NOT_CONFIGURED' as const,
        executionId,
        proposalId: input.proposalId,
        status: 'pending' as TimeProposalStatus,
        calendarUpdated: false,
        emailSent: false,
        error:
          'Appointment Time Proposal decision endpoint is not configured. Set N8N_PROPOSAL_DECISION_WEBHOOK_URL and N8N_PROPOSAL_API_TOKEN on the server.',
      },
    };
  }

  if (!isSafeExternalUrl(decisionUrl)) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        configured: false,
        code: 'INVALID_CONFIG' as const,
        executionId,
        proposalId: input.proposalId,
        status: 'pending' as TimeProposalStatus,
        calendarUpdated: false,
        emailSent: false,
        error: 'Configured N8N_PROPOSAL_DECISION_WEBHOOK_URL is invalid or not permitted.',
      },
    };
  }

  if (inFlightDecisions.has(input.proposalId)) {
    return {
      statusCode: 409,
      body: {
        ok: false,
        configured: true,
        code: 'ALREADY_PROCESSING' as const,
        executionId,
        proposalId: input.proposalId,
        status: 'pending' as TimeProposalStatus,
        calendarUpdated: false,
        emailSent: false,
        error: 'A decision for this proposal is already being processed. Please wait.',
      },
    };
  }

  // Before accepting or rejecting, verify the latest proposal row if the list webhook is configured
  // so missing proposals, already-decided rows, incomplete Event/Calendar IDs, invalid timestamps,
  // or conflicting dates can never mutate Google Calendar.
  if (isProposalListConfigured()) {
    const freshList = await listTimeProposals();
    if (freshList.body.ok) {
      const target = freshList.body.proposals.find((p) => p.id === input.proposalId);
      if (!target) {
        return {
          statusCode: 404,
          body: {
            ok: false,
            configured: true,
            code: 'NOT_FOUND' as const,
            executionId,
            proposalId: input.proposalId,
            status: 'needs_review' as TimeProposalStatus,
            calendarUpdated: false,
            emailSent: false,
            originalAppointmentPreserved: true,
            error: 'Proposal record was not found. Refresh the proposals list and try again.',
          },
        };
      }
      if (target.status === 'accepted' || target.status === 'rejected') {
        return {
          statusCode: 409,
          body: {
            ok: false,
            configured: true,
            code: 'ALREADY_PROCESSED' as const,
            executionId,
            proposalId: input.proposalId,
            status: target.status,
            calendarUpdated: target.status === 'accepted',
            emailSent: false,
            error: `This proposal has already been ${target.status}.`,
          },
        };
      }
      if (input.decision === 'accept') {
        if (target.hasDateConflict) {
          return {
            statusCode: 422,
            body: {
              ok: false,
              configured: true,
              code: 'DATE_CONFLICT' as const,
              executionId,
              proposalId: input.proposalId,
              status: 'needs_review' as TimeProposalStatus,
              calendarUpdated: false,
              emailSent: false,
              originalAppointmentPreserved: true,
              error:
                target.dateConflictNote ||
                'Cannot accept automatically because the proposed date sources conflict. Manual review required.',
            },
          };
        }
        const propStartMs = parseIsoTimestampMs(target.proposedStart);
        const propEndMs = parseIsoTimestampMs(target.proposedEnd);
        if (propStartMs === null || propEndMs === null || propEndMs <= propStartMs) {
          return {
            statusCode: 422,
            body: {
              ok: false,
              configured: true,
              code: 'INVALID_REQUEST' as const,
              executionId,
              proposalId: input.proposalId,
              status: 'needs_review' as TimeProposalStatus,
              calendarUpdated: false,
              emailSent: false,
              originalAppointmentPreserved: true,
              error:
                'Cannot accept without valid proposed start and end timestamps (end time must be after start time).',
            },
          };
        }
        if (target.calendarId && !target.calendarIdValid) {
          return {
            statusCode: 422,
            body: {
              ok: false,
              configured: true,
              code: 'INVALID_CALENDAR_ID' as const,
              executionId,
              proposalId: input.proposalId,
              status: 'needs_review' as TimeProposalStatus,
              calendarUpdated: false,
              emailSent: false,
              originalAppointmentPreserved: true,
              error:
                target.calendarIdError ||
                'Cannot accept with an incomplete or invalid Google Calendar ID.',
            },
          };
        }
        if (!target.calendarEventId || !target.calendarEventIdValid) {
          return {
            statusCode: 422,
            body: {
              ok: false,
              configured: true,
              code: 'INVALID_CALENDAR_ID' as const,
              executionId,
              proposalId: input.proposalId,
              status: 'needs_review' as TimeProposalStatus,
              calendarUpdated: false,
              emailSent: false,
              originalAppointmentPreserved: true,
              error: target.calendarEventId
                ? `Cannot accept with an incomplete or invalid Google Calendar Event ID ("${target.calendarEventId}").`
                : 'Cannot accept because the original Google Calendar Event ID is missing.',
            },
          };
        }
      }
    }
  }

  inFlightDecisions.add(input.proposalId);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  const idempotencyKey = `prop_${input.proposalId}_${input.decision}`;

  try {
    const response = await fetch(decisionUrl, {
      method: 'POST',
      headers: buildProposalHeaders(true),
      body: JSON.stringify({
        proposalId: input.proposalId,
        decision: input.decision,
        decidedByEmail: input.decidedByEmail,
        decidedAt: new Date().toISOString(),
        idempotencyKey,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const rawText = await response.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      const json: unknown = rawText ? JSON.parse(rawText) : null;
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        parsed = json as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }

    const calendarUpdated = Boolean(parsed?.calendarUpdated === true);
    const emailSent = Boolean(parsed?.emailSent === true);
    const reportedStatus = cleanString(parsed?.status).toLowerCase();
    const failedNode = cleanString(parsed?.failedNode ?? parsed?.failed_node);
    const googleApiError = cleanString(
      parsed?.googleApiError ?? parsed?.google_api_error ?? parsed?.errorDetails ?? parsed?.error_details,
    );
    const errorMsg = extractErrorMessage(parsed, rawText, response.status);
    const alreadyProcessed =
      response.status === 409 ||
      parsed?.alreadyProcessed === true ||
      /already\s+(processed|accepted|rejected|decided)/i.test(errorMsg);

    if (alreadyProcessed) {
      return {
        statusCode: 409,
        body: {
          ok: false,
          configured: true,
          code: 'ALREADY_PROCESSED' as const,
          executionId,
          httpStatus: response.status,
          proposalId: input.proposalId,
          status:
            reportedStatus === 'accepted' || reportedStatus === 'rejected'
              ? (reportedStatus as TimeProposalStatus)
              : ('needs_review' as TimeProposalStatus),
          calendarUpdated,
          emailSent,
          error: errorMsg || 'This proposal has already been processed.',
        },
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        statusCode: 502,
        body: {
          ok: false,
          configured: true,
          code: 'UNAUTHORIZED' as const,
          executionId,
          httpStatus: response.status,
          proposalId: input.proposalId,
          status: 'pending' as TimeProposalStatus,
          calendarUpdated: false,
          emailSent: false,
          error: 'n8n rejected the proposal API credentials. Verify N8N_PROPOSAL_API_TOKEN on the server.',
        },
      };
    }

    if (input.decision === 'accept') {
      const updatedEventId = cleanString(
        parsed?.calendarEventId ?? parsed?.calendar_event_id ?? parsed?.eventId ?? parsed?.event_id,
      );
      const updatedEventUrl = sanitizeSafeUrl(
        parsed?.calendarEventUrl ??
          parsed?.calendar_event_url ??
          parsed?.eventUrl ??
          parsed?.event_url ??
          parsed?.htmlLink,
      );
      const updatedStart = cleanString(
        parsed?.updatedStart ??
          parsed?.updated_start ??
          parsed?.newStart ??
          parsed?.proposedStart ??
          parsed?.proposed_start,
      );
      const updatedEnd = cleanString(
        parsed?.updatedEnd ??
          parsed?.updated_end ??
          parsed?.newEnd ??
          parsed?.proposedEnd ??
          parsed?.proposed_end,
      );
      const updatedMeta = {
        ...(updatedEventId ? { calendarEventId: updatedEventId } : {}),
        ...(updatedEventUrl ? { calendarEventUrl: updatedEventUrl } : {}),
        ...(updatedStart ? { updatedStart } : {}),
        ...(updatedEnd ? { updatedEnd } : {}),
      };

      // Never mark accepted unless Calendar update actually succeeded.
      if (!calendarUpdated) {
        const reportedCode = cleanString(parsed?.code).toUpperCase();
        const mappedCode =
          reportedCode === 'DATE_CONFLICT'
            ? ('DATE_CONFLICT' as const)
            : reportedCode === 'INVALID_CALENDAR_ID'
              ? ('INVALID_CALENDAR_ID' as const)
              : reportedCode === 'INVALID_REQUEST'
                ? ('INVALID_REQUEST' as const)
                : ('CALENDAR_UPDATE_FAILED' as const);
        const detailedError =
          googleApiError && !errorMsg.includes(googleApiError)
            ? `${errorMsg} (${googleApiError})`
            : errorMsg;
        return {
          statusCode: response.status >= 400 && response.status < 500 ? response.status : 502,
          body: {
            ok: false,
            configured: true,
            code: mappedCode,
            executionId,
            httpStatus: response.status,
            proposalId: input.proposalId,
            status: 'needs_review' as TimeProposalStatus,
            calendarUpdated: false,
            emailSent,
            originalAppointmentPreserved: true,
            ...(failedNode ? { failedNode } : {}),
            ...(googleApiError ? { googleApiError } : {}),
            error:
              detailedError ||
              'Google Calendar update failed. The original appointment was preserved and the proposal is marked needs_review.',
          },
        };
      }

      // Calendar updated succeeded, but patient email failed — preserve Accepted state and report separately.
      if (!emailSent) {
        return {
          statusCode: 200,
          body: {
            ok: true,
            configured: true,
            partialSuccess: true,
            code: 'EMAIL_FAILED' as const,
            executionId,
            httpStatus: response.status,
            proposalId: input.proposalId,
            status: 'accepted' as TimeProposalStatus,
            calendarUpdated: true,
            emailSent: false,
            ...updatedMeta,
            message:
              'The Google Calendar event was updated and the proposal is Accepted, but the patient confirmation email failed to send. Do not repeat the Calendar update blindly.',
            warning: errorMsg || 'Patient confirmation email failed to send.',
          },
        };
      }

      if (!response.ok || (parsed && parsed.ok === false)) {
        return {
          statusCode: 502,
          body: {
            ok: false,
            configured: true,
            code: 'N8N_UNAVAILABLE' as const,
            executionId,
            httpStatus: response.status,
            proposalId: input.proposalId,
            status: 'accepted' as TimeProposalStatus,
            calendarUpdated: true,
            emailSent: true,
            ...updatedMeta,
            error: errorMsg,
          },
        };
      }

      return {
        statusCode: 200,
        body: {
          ok: true,
          configured: true,
          partialSuccess: false,
          executionId,
          httpStatus: response.status,
          proposalId: input.proposalId,
          status: 'accepted' as TimeProposalStatus,
          calendarUpdated: true,
          emailSent: true,
          ...updatedMeta,
          message:
            'Proposed time accepted. The existing Google Calendar event was updated and a confirmation email was sent.',
        },
      };
    }

    // Reject path: never modify the original Google Calendar event.
    if (!response.ok || (parsed && parsed.ok === false)) {
      const wasRejected = reportedStatus === 'rejected';
      return {
        statusCode: wasRejected ? 200 : 502,
        body: {
          ok: wasRejected,
          configured: true,
          partialSuccess: wasRejected && !emailSent,
          code: wasRejected && !emailSent ? ('EMAIL_FAILED' as const) : ('N8N_UNAVAILABLE' as const),
          executionId,
          httpStatus: response.status,
          proposalId: input.proposalId,
          status: wasRejected ? ('rejected' as TimeProposalStatus) : ('pending' as TimeProposalStatus),
          calendarUpdated: false,
          emailSent,
          ...(wasRejected
            ? {
                message:
                  'Proposal marked Rejected without changing the original Calendar event, but the patient email failed to send.',
                warning: errorMsg || 'Patient notification email failed to send.',
              }
            : {
                error: errorMsg || 'Unable to reject the proposal right now.',
              }),
        },
      };
    }

    if (!emailSent) {
      return {
        statusCode: 200,
        body: {
          ok: true,
          configured: true,
          partialSuccess: true,
          code: 'EMAIL_FAILED' as const,
          executionId,
          httpStatus: response.status,
          proposalId: input.proposalId,
          status: 'rejected' as TimeProposalStatus,
          calendarUpdated: false,
          emailSent: false,
          message:
            'Proposal rejected and original Google Calendar event left unchanged, but the patient notification email failed to send.',
          warning: errorMsg || 'Patient notification email failed to send.',
        },
      };
    }

    return {
      statusCode: 200,
      body: {
        ok: true,
        configured: true,
        partialSuccess: false,
        executionId,
        httpStatus: response.status,
        proposalId: input.proposalId,
        status: 'rejected' as TimeProposalStatus,
        calendarUpdated: false,
        emailSent: true,
        message:
          'Proposal rejected. The original Google Calendar event was left unchanged and the patient was notified.',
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
        executionId,
        proposalId: input.proposalId,
        status: 'pending' as TimeProposalStatus,
        calendarUpdated: false,
        emailSent: false,
        error: timedOut
          ? 'Timed out waiting for the n8n decision workflow. Refresh the proposals list before retrying to avoid duplicate updates.'
          : 'Unable to reach the n8n decision workflow.',
      },
    };
  } finally {
    inFlightDecisions.delete(input.proposalId);
  }
}
