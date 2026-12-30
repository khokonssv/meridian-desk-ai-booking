import { z } from 'zod';
import {
  isValidGoogleCalendarIdFormat,
  resolveDoctorCalendar,
} from '../config/doctorCalendars.ts';
import { postJsonWebhook } from './webhookClient.ts';

export const DEFAULT_AVAILABILITY_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook/appointment-availability';
const AVAILABILITY_WORKFLOW_NAME = 'Appointment Availability & Booking API';

function normalizeBaseUrl(raw?: string): string {
  return (raw || '').trim().replace(/\/+$/, '');
}

export function getCalendarAvailabilityUrl(): string {
  const explicit = process.env.N8N_CALENDAR_AVAILABILITY_URL?.trim();
  if (explicit) return explicit;
  const baseUrl = normalizeBaseUrl(process.env.N8N_BASE_URL);
  if (baseUrl) return `${baseUrl}/webhook/appointment-availability`;
  return DEFAULT_AVAILABILITY_URL;
}

export function isValidIanaTimezone(timezone: string): boolean {
  const clean = (timezone || '').trim();
  if (!clean) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: clean });
    return true;
  } catch {
    return false;
  }
}

/**
 * Unwraps legitimate n8n webhook response wrappers without accepting arbitrary or ambiguous payloads.
 * Supports:
 *   - Plain object: { ok: true, available: true, ... }
 *   - Single-item array: [{ ok: true, available: true, ... }]
 *   - n8n item wrapper: { json: { ... } } or [{ json: { ... } }]
 *   - Nested data/body/result wrapper (max depth 3)
 */
export function unwrapN8nAvailabilityPayload(raw: unknown): Record<string, unknown> | null {
  let current: unknown = raw;
  for (let depth = 0; depth < 3; depth += 1) {
    if (Array.isArray(current)) {
      if (current.length !== 1) return null;
      current = current[0];
      continue;
    }
    if (!current || typeof current !== 'object') return null;
    const obj = current as Record<string, unknown>;
    if (
      typeof obj.available === 'boolean' ||
      obj.ok === false ||
      (typeof obj.status === 'string' &&
        ['error', 'failed', 'invalid'].includes(obj.status.trim().toLowerCase()))
    ) {
      return obj;
    }
    if ('json' in obj && obj.json && typeof obj.json === 'object') {
      current = obj.json;
      continue;
    }
    if ('data' in obj && obj.data && typeof obj.data === 'object') {
      current = obj.data;
      continue;
    }
    if ('body' in obj && obj.body && typeof obj.body === 'object') {
      current = obj.body;
      continue;
    }
    if ('result' in obj && obj.result && typeof obj.result === 'object') {
      current = obj.result;
      continue;
    }
    return obj;
  }
  return current && typeof current === 'object' && !Array.isArray(current)
    ? (current as Record<string, unknown>)
    : null;
}

export const availabilityRequestSchema = z.object({
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  timezone: z.string().trim().min(1).max(80).default('America/New_York'),
  customerName: z.string().trim().max(120).default('Guest'),
  service: z.string().trim().min(1).max(120),
  doctorId: z.string().trim().max(128).optional().default(''),
  doctorName: z.string().trim().max(120).optional().default(''),
});

export async function checkAvailability(input: z.infer<typeof availabilityRequestSchema>) {
  const url = getCalendarAvailabilityUrl();
  const startMs = Date.parse(input.startAt);
  const endMs = Date.parse(input.endAt);

  if (!isValidIanaTimezone(input.timezone)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        available: false,
        status: 'invalid',
        code: 'INVALID_TIMEZONE',
        startAt: input.startAt,
        endAt: input.endAt,
        bookingConfirmed: false as const,
        message: 'Please select a valid timezone.',
        errorDetails: 'Invalid IANA timezone.',
        executionId: `avail_tz_${Date.now()}`,
        httpStatus: 400,
      },
    };
  }

  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        available: false,
        status: 'invalid',
        code: 'INVALID_RANGE',
        startAt: input.startAt,
        endAt: input.endAt,
        bookingConfirmed: false as const,
        message: 'End time must be after start time.',
        errorDetails: 'Invalid startAt/endAt range.',
        executionId: `avail_invalid_${Date.now()}`,
        httpStatus: 400,
      },
    };
  }

  if (!input.doctorId.trim() && !input.doctorName.trim()) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        available: false,
        status: 'invalid_doctor',
        code: 'DOCTOR_REQUIRED',
        startAt: input.startAt,
        endAt: input.endAt,
        bookingConfirmed: false as const,
        message: 'Please select a doctor before checking availability.',
        errorDetails: 'doctorId or doctorName is required.',
        executionId: `avail_nodoctor_${Date.now()}`,
        httpStatus: 400,
      },
    };
  }

  const resolvedDoctor = resolveDoctorCalendar({
    doctorId: input.doctorId,
    doctorName: input.doctorName,
  });

  if (!resolvedDoctor) {
    console.warn('[availability] verification failed', {
      executionId: `avail_baddoc_${Date.now()}`,
      workflowName: AVAILABILITY_WORKFLOW_NAME,
      doctorId: input.doctorId || '',
      httpStatus: 400,
      errorCode: 'INVALID_DOCTOR',
      failureStage: 'doctor_resolution',
      durationMs: 0,
    });
    return {
      statusCode: 400,
      body: {
        ok: false,
        available: false,
        status: 'invalid_doctor',
        code: 'INVALID_DOCTOR',
        startAt: input.startAt,
        endAt: input.endAt,
        bookingConfirmed: false as const,
        message:
          'The selected doctor is not linked to an active Google Calendar. Please choose an active clinic doctor.',
        errorDetails: 'No active Google Calendar mapping found for the selected doctor.',
        executionId: `avail_baddoc_${Date.now()}`,
        httpStatus: 400,
      },
    };
  }

  if (!isValidGoogleCalendarIdFormat(resolvedDoctor.calendarId)) {
    console.warn('[availability] verification failed', {
      executionId: `avail_badcal_${Date.now()}`,
      workflowName: AVAILABILITY_WORKFLOW_NAME,
      doctorId: resolvedDoctor.canonicalDoctorId,
      httpStatus: 500,
      errorCode: 'MISSING_CALENDAR_ID',
      failureStage: 'calendar_config',
      durationMs: 0,
    });
    return {
      statusCode: 500,
      body: {
        ok: false,
        available: false,
        status: 'error',
        code: 'MISSING_CALENDAR_ID',
        doctorId: resolvedDoctor.doctorId,
        doctorName: resolvedDoctor.doctorName,
        startAt: input.startAt,
        endAt: input.endAt,
        bookingConfirmed: false as const,
        message: "We couldn't verify this appointment time right now. Please try again.",
        errorDetails: 'Selected doctor is missing a valid Google Calendar ID configuration.',
        executionId: `avail_badcal_${Date.now()}`,
        httpStatus: 500,
      },
    };
  }

  const result = await postJsonWebhook(
    url,
    {
      doctorId: resolvedDoctor.canonicalDoctorId,
      doctorName: resolvedDoctor.doctorName,
      calendarId: resolvedDoctor.calendarId,
      startAt: input.startAt,
      endAt: input.endAt,
      timezone: input.timezone,
      customerName: input.customerName || 'Guest',
      service: input.service,
    },
    {
      timeoutMs: 15_000,
      maxRetries: 1, // Safe read-only availability check may retry once on transient 502-504
      executionPrefix: 'avail',
      requireWebhookSecret: true,
    },
  );

  if (result.failureStage === 'config_auth') {
    console.warn('[availability] verification failed', {
      executionId: result.executionId,
      workflowName: AVAILABILITY_WORKFLOW_NAME,
      doctorId: resolvedDoctor.canonicalDoctorId,
      httpStatus: 0,
      errorCode: 'MISSING_WEBHOOK_SECRET',
      failureStage: 'config_auth',
      durationMs: result.durationMs,
    });
    return {
      statusCode: 500,
      body: {
        ok: false,
        available: false,
        status: 'error',
        code: 'MISSING_WEBHOOK_SECRET',
        doctorId: resolvedDoctor.doctorId,
        doctorName: resolvedDoctor.doctorName,
        calendarId: resolvedDoctor.calendarId,
        startAt: input.startAt,
        endAt: input.endAt,
        bookingConfirmed: false as const,
        message: "We couldn't verify this appointment time right now. Please try again.",
        errorDetails: 'Server environment variable N8N_WEBHOOK_SECRET is not configured.',
        executionId: result.executionId,
        httpStatus: 500,
      },
    };
  }

  if (result.failureStage === 'config_url') {
    console.warn('[availability] verification failed', {
      executionId: result.executionId,
      workflowName: AVAILABILITY_WORKFLOW_NAME,
      doctorId: resolvedDoctor.canonicalDoctorId,
      httpStatus: 0,
      errorCode: 'INVALID_WEBHOOK_URL',
      failureStage: 'config_url',
      durationMs: result.durationMs,
    });
    return {
      statusCode: 500,
      body: {
        ok: false,
        available: false,
        status: 'error',
        code: 'INVALID_WEBHOOK_URL',
        doctorId: resolvedDoctor.doctorId,
        doctorName: resolvedDoctor.doctorName,
        calendarId: resolvedDoctor.calendarId,
        startAt: input.startAt,
        endAt: input.endAt,
        bookingConfirmed: false as const,
        message: "We couldn't verify this appointment time right now. Please try again.",
        errorDetails: 'Configured N8N_BASE_URL or N8N_CALENDAR_AVAILABILITY_URL is invalid.',
        executionId: result.executionId,
        httpStatus: 500,
      },
    };
  }

  const parsed = unwrapN8nAvailabilityPayload(result.rawJson ?? result.parsedBody);
  const parsedStatus = typeof parsed?.status === 'string' ? parsed.status.trim().toLowerCase() : '';
  const isUpstreamErrorStatus = ['error', 'failed', 'invalid'].includes(parsedStatus);
  const isUpstreamOkFalse = parsed?.ok === false;
  const hasValidPayload = Boolean(
    parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      typeof parsed.available === 'boolean' &&
      !isUpstreamErrorStatus &&
      !isUpstreamOkFalse,
  );
  const checkOk = result.ok && hasValidPayload;
  const isAuthFailure = result.httpStatus === 401 || result.httpStatus === 403;

  const available = Boolean(
    checkOk && parsed && parsed.available === true && parsedStatus !== 'unavailable',
  );
  const status = !checkOk
    ? 'error'
    : available
      ? 'available'
      : parsedStatus || 'unavailable';

  let code: string | undefined;
  let errorDetails = '';
  let failureStage: string | undefined = result.failureStage;
  let message: string;

  if (!checkOk) {
    if (isAuthFailure) {
      code = 'WEBHOOK_AUTH_FAILED';
      failureStage = 'webhook_auth';
      errorDetails = `Availability webhook authentication failed (HTTP ${result.httpStatus}).`;
      message = "We couldn't verify this appointment time right now. Please try again.";
    } else if (result.timedOut) {
      code = 'AVAILABILITY_TIMEOUT';
      failureStage = 'timeout';
      errorDetails = 'Availability webhook request timed out.';
      message = "We couldn't verify this appointment time right now. Please try again.";
    } else if (result.httpStatus === 0) {
      code = 'AVAILABILITY_UNREACHABLE';
      failureStage = 'network';
      errorDetails = 'Unable to reach the availability webhook endpoint.';
      message = "We couldn't verify this appointment time right now. Please try again.";
    } else if (isUpstreamOkFalse || isUpstreamErrorStatus) {
      code = 'AVAILABILITY_CHECK_FAILED';
      failureStage = 'upstream_status';
      errorDetails = 'Availability webhook reported an execution error.';
      message = "We couldn't verify this appointment time right now. Please try again.";
    } else if (result.ok && !hasValidPayload) {
      code = 'INVALID_RESPONSE';
      failureStage = 'response_parse';
      errorDetails = 'Availability webhook returned an invalid or incomplete response.';
      message = "We couldn't verify this appointment time right now. Please try again.";
    } else {
      code = 'AVAILABILITY_CHECK_FAILED';
      failureStage = failureStage || 'upstream_http';
      errorDetails = result.httpStatus
        ? `Availability webhook returned HTTP ${result.httpStatus}.`
        : 'Availability webhook returned an error.';
      message = "We couldn't verify this appointment time right now. Please try again.";
    }

    console.warn('[availability] verification failed', {
      executionId: result.executionId,
      workflowName: AVAILABILITY_WORKFLOW_NAME,
      doctorId: resolvedDoctor.canonicalDoctorId,
      httpStatus: result.httpStatus,
      errorCode: code,
      failureStage,
      durationMs: result.durationMs,
    });
  } else if (typeof parsed?.message === 'string' && parsed.message.trim()) {
    message = parsed.message.trim();
  } else if (available) {
    message = `${resolvedDoctor.doctorName} is currently available for that time. Availability is not a confirmed booking.`;
  } else {
    message = `${resolvedDoctor.doctorName} is unavailable for that time. Please choose another date or time.`;
  }

  return {
    statusCode: checkOk ? 200 : 502,
    body: {
      ok: checkOk,
      available,
      status,
      ...(code ? { code } : {}),
      doctorId: resolvedDoctor.doctorId,
      canonicalDoctorId: resolvedDoctor.canonicalDoctorId,
      doctorName: resolvedDoctor.doctorName,
      calendarId: resolvedDoctor.calendarId,
      startAt: typeof parsed?.startAt === 'string' ? parsed.startAt : input.startAt,
      endAt: typeof parsed?.endAt === 'string' ? parsed.endAt : input.endAt,
      bookingConfirmed: false as const, // Availability check NEVER confirms a booking
      message,
      errorDetails,
      executionId: result.executionId,
      httpStatus: result.httpStatus,
      ...(checkOk ? { endpointUrl: url, rawResponse: parsed } : {}),
    },
  };
}
