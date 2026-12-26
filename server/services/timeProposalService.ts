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

function extractProposalRows(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (!parsed || typeof parsed !== 'object') return [];
  const obj = parsed as Record<string, unknown>;

  for (const key of ['proposals', 'rows', 'items', 'data', 'results', 'body']) {
    const candidate = obj[key];
    if (Array.isArray(candidate)) return candidate;
    if (candidate && typeof candidate === 'object') {
      const nested = candidate as Record<string, unknown>;
      for (const nestedKey of ['proposals', 'rows', 'items', 'data', 'results']) {
        if (Array.isArray(nested[nestedKey])) {
          return nested[nestedKey] as unknown[];
        }
      }
    }
  }

  // Handle a single Data Table row object returned directly.
  const hasDirectId =
    obj.id !== undefined ||
    obj.proposalId !== undefined ||
    obj.proposal_id !== undefined ||
    obj.rowId !== undefined ||
    obj.row_id !== undefined;
  if (hasDirectId) {
    return [obj];
  }
  return [];
}

export function normalizeProposal(raw: unknown): NormalizedTimeProposal | null {
  if (!raw || typeof raw !== 'object') return null;
  const wrapper = raw as Record<string, unknown>;
  // Unwrap standard n8n item wrapper ({ json: { ... } }) if returned directly by a Data Table node.
  const rec =
    wrapper.json && typeof wrapper.json === 'object' && !Array.isArray(wrapper.json)
      ? (wrapper.json as Record<string, unknown>)
      : wrapper;
  const id = cleanId(rec.id ?? rec.proposalId ?? rec.proposal_id ?? rec.rowId ?? rec.row_id);
  if (!id) return null;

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
  if (
    status === 'pending' &&
    (!proposedStart ||
      !proposedEnd ||
      (calendarId && !calendarIdValid) ||
      (calendarEventId && !calendarEventIdValid) ||
      hasDateConflict)
  ) {
    status = 'needs_review';
  }

  return {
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
    timeZone: cleanString(rec.timeZone ?? rec.timezone ?? rec.time_zone) || 'UTC',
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
  };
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
    let rawJson: unknown = null;
    let parsed: Record<string, unknown> | null = null;
    try {
      rawJson = rawText ? JSON.parse(rawText) : null;
      if (rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson)) {
        parsed = rawJson as Record<string, unknown>;
      } else if (Array.isArray(rawJson)) {
        parsed = { ok: true, proposals: rawJson };
      }
    } catch {
      rawJson = null;
      parsed = null;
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
          proposals: [] as NormalizedTimeProposal[],
          error: 'n8n rejected the proposal API credentials. Verify N8N_PROPOSAL_API_TOKEN on the server.',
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
          proposals: [] as NormalizedTimeProposal[],
          error: extractErrorMessage(parsed, rawText, response.status),
        },
      };
    }

    const rawList = extractProposalRows(rawJson);
    const proposals = rawList
      .map(normalizeProposal)
      .filter((item): item is NormalizedTimeProposal => item !== null);

    return {
      statusCode: 200,
      body: {
        ok: true,
        configured: true,
        executionId,
        httpStatus: response.status,
        proposals,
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
        proposals: [] as NormalizedTimeProposal[],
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

  // Before accepting, double-check the latest proposal row if the list webhook is configured
  // so incomplete Calendar IDs, invalid Event IDs, or conflicting dates cannot reach Google Calendar.
  if (input.decision === 'accept' && isProposalListConfigured()) {
    const freshList = await listTimeProposals();
    if (freshList.body.ok) {
      const target = freshList.body.proposals.find((p) => p.id === input.proposalId);
      if (target) {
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
        if (target.calendarEventId && !target.calendarEventIdValid) {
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
              error: `Cannot accept with an incomplete or invalid Google Calendar Event ID ("${target.calendarEventId}").`,
            },
          };
        }
      }
    }
  }

  inFlightDecisions.add(input.proposalId);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);

  try {
    const response = await fetch(decisionUrl, {
      method: 'POST',
      headers: buildProposalHeaders(true),
      body: JSON.stringify({
        proposalId: input.proposalId,
        decision: input.decision,
        decidedByEmail: input.decidedByEmail,
        decidedAt: new Date().toISOString(),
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
      // Never mark accepted unless Calendar update actually succeeded.
      if (!calendarUpdated) {
        const detailedError =
          googleApiError && !errorMsg.includes(googleApiError)
            ? `${errorMsg} (${googleApiError})`
            : errorMsg;
        return {
          statusCode: 502,
          body: {
            ok: false,
            configured: true,
            code: 'CALENDAR_UPDATE_FAILED' as const,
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
