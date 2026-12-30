import crypto from 'node:crypto';
import { z } from 'zod';
import {
  isHistoricalSharedCalendar,
  isValidGoogleCalendarIdFormat,
  resolveDoctorCalendar,
  resolveDoctorCalendarByCalendarId,
} from '../config/doctorCalendars.ts';
import { postJsonWebhook } from './webhookClient.ts';

export const DEFAULT_APPOINTMENT_RESCHEDULE_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook/appointment-reschedule';

export const DEFAULT_APPOINTMENT_CANCEL_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook/appointment-cancel';

export function getAppointmentRescheduleUrl(): string {
  return (
    process.env.N8N_APPOINTMENT_RESCHEDULE_URL?.trim() ||
    process.env.CALENDAR_RESCHEDULE_WEBHOOK_URL?.trim() ||
    DEFAULT_APPOINTMENT_RESCHEDULE_URL
  );
}

export function getAppointmentCancelUrl(): string {
  return (
    process.env.N8N_APPOINTMENT_CANCEL_URL?.trim() ||
    process.env.CALENDAR_CANCEL_WEBHOOK_URL?.trim() ||
    DEFAULT_APPOINTMENT_CANCEL_URL
  );
}

export const appointmentRescheduleSchema = z.object({
  appointmentId: z.string().trim().min(3).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  leadId: z.string().trim().max(128).optional().default(''),
  doctorId: z.string().trim().max(128).optional().default(''),
  doctorName: z.string().trim().max(120).optional().default(''),
  calendarId: z.string().trim().max(200).optional().default(''),
  calendarEventId: z.string().trim().min(5).max(200),
  requestId: z.string().trim().max(128).optional().default(''),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  timezone: z.string().trim().min(1).max(80).default('America/New_York'),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(40).optional().default(''),
  service: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(2000).optional().default(''),
});

export const appointmentCancelSchema = z.object({
  appointmentId: z.string().trim().min(3).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  leadId: z.string().trim().max(128).optional().default(''),
  doctorId: z.string().trim().max(128).optional().default(''),
  doctorName: z.string().trim().max(120).optional().default(''),
  calendarId: z.string().trim().max(200).optional().default(''),
  calendarEventId: z.string().trim().min(5).max(200),
  requestId: z.string().trim().max(128).optional().default(''),
  cancellationReason: z.string().trim().min(1, 'Cancellation reason is required.').max(1000),
  reason: z.string().trim().max(1000).optional().default(''),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(40).optional().default(''),
  service: z.string().trim().max(120).optional().default(''),
  startAt: z.string().trim().max(50).optional().default(''),
  endAt: z.string().trim().max(50).optional().default(''),
  timezone: z.string().trim().max(80).optional().default('America/New_York'),
});

const inFlightReschedules = new Set<string>();
const inFlightCancels = new Set<string>();

interface CachedCancellation {
  timestamp: number;
  calendarId: string;
  calendarEventId: string;
  doctorId: string;
  doctorName: string;
  emailSent: boolean;
  executionId: string;
}

const completedCancels = new Map<string, CachedCancellation>();
const CANCEL_IDEMPOTENCY_WINDOW_MS = 10 * 60_000;

function cleanupCancels(): void {
  const now = Date.now();
  for (const [key, entry] of completedCancels.entries()) {
    if (now - entry.timestamp > CANCEL_IDEMPOTENCY_WINDOW_MS) {
      completedCancels.delete(key);
    }
  }
}

export function resetRescheduleCancelGuardsForTests(): void {
  inFlightReschedules.clear();
  inFlightCancels.clear();
  completedCancels.clear();
}

function makeRequestId(prefix: string, provided?: string): string {
  const clean = (provided || '').trim();
  if (clean) return clean;
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

export async function rescheduleAppointment(input: z.infer<typeof appointmentRescheduleSchema>) {
  const url = getAppointmentRescheduleUrl();
  const requestId = makeRequestId('resch', input.requestId);
  const startMs = Date.parse(input.startAt);
  const endMs = Date.parse(input.endAt);

  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        calendarUpdated: false,
        emailSent: false,
        code: 'INVALID_RANGE',
        requestId,
        appointmentId: input.appointmentId,
        calendarId: input.calendarId || '',
        calendarEventId: input.calendarEventId,
        message: 'End time must be after start time.',
        errorDetails: 'Invalid startAt/endAt range.',
        executionId: `resch_invalid_${Date.now()}`,
        httpStatus: 400,
      },
    };
  }

  const resolvedDoctor =
    resolveDoctorCalendar({ doctorId: input.doctorId, doctorName: input.doctorName }) ||
    (input.calendarId ? resolveDoctorCalendarByCalendarId(input.calendarId) : null);

  const storedValidCalendarId =
    input.calendarId && isValidGoogleCalendarIdFormat(input.calendarId)
      ? input.calendarId.trim()
      : '';

  // For existing events, update the calendar where the event currently lives (stored valid ID),
  // otherwise use the doctor's verified Google Calendar ID.
  const effectiveCalendarId = storedValidCalendarId || resolvedDoctor?.calendarId || '';
  if (!effectiveCalendarId) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        calendarUpdated: false,
        emailSent: false,
        code: 'INVALID_DOCTOR_OR_CALENDAR',
        requestId,
        appointmentId: input.appointmentId,
        calendarId: '',
        calendarEventId: input.calendarEventId,
        message:
          'This appointment does not have a verified doctor or Google Calendar mapping. Please assign an active doctor or review it manually.',
        errorDetails: `Unable to resolve calendarId for doctorId="${input.doctorId}", doctorName="${input.doctorName}".`,
        executionId: `resch_baddoc_${Date.now()}`,
        httpStatus: 400,
      },
    };
  }

  const effectiveDoctorId = input.doctorId || resolvedDoctor?.doctorId || '';
  const effectiveDoctorName = resolvedDoctor?.doctorName || input.doctorName || '';
  const dedupeKey = `${input.appointmentId}|${input.startAt}|${input.endAt}`;

  if (inFlightReschedules.has(dedupeKey)) {
    return {
      statusCode: 409,
      body: {
        ok: false,
        calendarUpdated: false,
        emailSent: false,
        code: 'ALREADY_PROCESSING',
        requestId,
        appointmentId: input.appointmentId,
        doctorId: effectiveDoctorId,
        doctorName: effectiveDoctorName,
        calendarId: effectiveCalendarId,
        calendarEventId: input.calendarEventId,
        message: 'A reschedule request for this appointment and time is already in progress.',
        errorDetails: 'Duplicate concurrent reschedule prevented.',
        executionId: `resch_dup_${Date.now()}`,
        httpStatus: 409,
      },
    };
  }

  inFlightReschedules.add(dedupeKey);
  try {
    const result = await postJsonWebhook(
      url,
      {
        requestId,
        appointmentId: input.appointmentId,
        leadId: input.leadId,
        doctorId: effectiveDoctorId,
        doctorName: effectiveDoctorName,
        calendarId: effectiveCalendarId,
        ...(resolvedDoctor &&
        storedValidCalendarId &&
        resolvedDoctor.calendarId !== storedValidCalendarId
          ? { targetCalendarId: resolvedDoctor.calendarId }
          : {}),
        calendarEventId: input.calendarEventId,
        startAt: input.startAt,
        endAt: input.endAt,
        timezone: input.timezone,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        service: input.service,
        notes: input.notes,
        legacyCalendar: isHistoricalSharedCalendar(effectiveCalendarId),
      },
      {
        timeoutMs: 20_000,
        maxRetries: 0,
        executionPrefix: 'resch',
      },
    );

    const parsed = result.parsedBody;
    const isConflict = result.httpStatus === 409;
    const calendarUpdated = Boolean(
      result.ok &&
        parsed?.ok !== false &&
        (parsed?.calendarUpdated === true || parsed?.rescheduled === true),
    );
    const explicitEmailFailed =
      calendarUpdated &&
      (parsed?.emailSent === false ||
        String(parsed?.code || '').toUpperCase() === 'EMAIL_FAILED');
    const emailSent = calendarUpdated ? !explicitEmailFailed : false;
    const emailError = explicitEmailFailed
      ? (typeof parsed?.emailError === 'string' && parsed.emailError.trim()) ||
        (typeof parsed?.warning === 'string' && parsed.warning.trim()) ||
        'Reschedule confirmation email could not be sent.'
      : '';

    const updatedEventId =
      typeof parsed?.calendarEventId === 'string' && parsed.calendarEventId.trim()
        ? parsed.calendarEventId.trim()
        : input.calendarEventId;
    const updatedEventUrl =
      typeof parsed?.calendarEventUrl === 'string' ? parsed.calendarEventUrl.trim() : '';
    const updatedCalendarId =
      typeof parsed?.calendarId === 'string' && parsed.calendarId.trim()
        ? parsed.calendarId.trim()
        : effectiveCalendarId;
    const updatedStartAt =
      typeof parsed?.startAt === 'string' && parsed.startAt.trim()
        ? parsed.startAt.trim()
        : input.startAt;
    const updatedEndAt =
      typeof parsed?.endAt === 'string' && parsed.endAt.trim()
        ? parsed.endAt.trim()
        : input.endAt;

    const message = explicitEmailFailed
      ? 'Google Calendar event was rescheduled, but the patient notification email failed to send.'
      : typeof parsed?.message === 'string' && parsed.message.trim()
        ? parsed.message.trim()
        : isConflict
          ? 'The requested time slot is unavailable on Google Calendar.'
          : calendarUpdated
            ? 'Appointment rescheduled in Google Calendar.'
            : 'Google Calendar could not reschedule this appointment. Existing appointment was preserved.';

    const statusCode = isConflict ? 409 : calendarUpdated ? 200 : 502;

    return {
      statusCode,
      body: {
        ok: calendarUpdated,
        calendarUpdated,
        emailSent,
        partialSuccess: explicitEmailFailed,
        ...(emailError ? { emailError, warning: emailError } : {}),
        ...(explicitEmailFailed
          ? { code: 'EMAIL_FAILED' }
          : !calendarUpdated
            ? { code: isConflict ? 'SLOT_UNAVAILABLE' : 'CALENDAR_UPDATE_FAILED' }
            : {}),
        requestId,
        appointmentId: input.appointmentId,
        doctorId: effectiveDoctorId,
        doctorName: effectiveDoctorName,
        calendarId: updatedCalendarId,
        calendarEventId: updatedEventId,
        calendarEventUrl: updatedEventUrl,
        startAt: updatedStartAt,
        endAt: updatedEndAt,
        originalAppointmentPreserved: !calendarUpdated,
        message,
        errorDetails: result.errorDetails,
        executionId: result.executionId,
        httpStatus: result.httpStatus,
      },
    };
  } finally {
    inFlightReschedules.delete(dedupeKey);
  }
}

export async function cancelAppointment(input: z.infer<typeof appointmentCancelSchema>) {
  cleanupCancels();
  const url = getAppointmentCancelUrl();
  const requestId = makeRequestId('cancel', input.requestId);

  const resolvedDoctor =
    resolveDoctorCalendar({ doctorId: input.doctorId, doctorName: input.doctorName }) ||
    (input.calendarId ? resolveDoctorCalendarByCalendarId(input.calendarId) : null);

  const storedValidCalendarId =
    input.calendarId && isValidGoogleCalendarIdFormat(input.calendarId)
      ? input.calendarId.trim()
      : '';

  const effectiveCalendarId = storedValidCalendarId || resolvedDoctor?.calendarId || '';
  if (!effectiveCalendarId) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        cancelled: false,
        alreadyCancelled: false,
        calendarUpdated: false,
        emailSent: false,
        code: 'INVALID_DOCTOR_OR_CALENDAR',
        requestId,
        appointmentId: input.appointmentId,
        calendarId: '',
        calendarEventId: input.calendarEventId,
        message:
          'This appointment does not have a verified doctor or Google Calendar mapping. Please review it manually before cancelling.',
        errorDetails: `Unable to resolve calendarId for doctorId="${input.doctorId}", doctorName="${input.doctorName}".`,
        executionId: `cancel_baddoc_${Date.now()}`,
        httpStatus: 400,
      },
    };
  }

  const effectiveDoctorId = input.doctorId || resolvedDoctor?.doctorId || '';
  const effectiveDoctorName = resolvedDoctor?.doctorName || input.doctorName || '';

  // Idempotent repeat cancellation check (by appointmentId or requestId)
  const cached =
    completedCancels.get(`appt:${input.appointmentId}`) ||
    (input.requestId ? completedCancels.get(`req:${input.requestId}`) : undefined);
  if (cached) {
    return {
      statusCode: 200,
      body: {
        ok: true,
        cancelled: true,
        alreadyCancelled: true,
        calendarUpdated: true,
        emailSent: cached.emailSent,
        partialSuccess: false,
        requestId,
        appointmentId: input.appointmentId,
        doctorId: cached.doctorId || effectiveDoctorId,
        doctorName: cached.doctorName || effectiveDoctorName,
        calendarId: cached.calendarId || effectiveCalendarId,
        calendarEventId: cached.calendarEventId || input.calendarEventId,
        message: 'This appointment was already cancelled in Google Calendar.',
        errorDetails: '',
        executionId: cached.executionId,
        httpStatus: 200,
      },
    };
  }

  const lockKey = `appt:${input.appointmentId}`;
  if (inFlightCancels.has(lockKey)) {
    return {
      statusCode: 409,
      body: {
        ok: false,
        cancelled: false,
        alreadyCancelled: false,
        calendarUpdated: false,
        emailSent: false,
        code: 'ALREADY_PROCESSING',
        requestId,
        appointmentId: input.appointmentId,
        doctorId: effectiveDoctorId,
        doctorName: effectiveDoctorName,
        calendarId: effectiveCalendarId,
        calendarEventId: input.calendarEventId,
        message: 'A cancellation request for this appointment is already being processed.',
        errorDetails: 'Concurrent duplicate cancellation prevented.',
        executionId: `cancel_dup_${Date.now()}`,
        httpStatus: 409,
      },
    };
  }

  inFlightCancels.add(lockKey);
  try {
    const result = await postJsonWebhook(
      url,
      {
        requestId,
        appointmentId: input.appointmentId,
        leadId: input.leadId,
        doctorId: effectiveDoctorId,
        doctorName: effectiveDoctorName,
        calendarId: effectiveCalendarId,
        calendarEventId: input.calendarEventId,
        cancellationReason: input.cancellationReason,
        reason: input.cancellationReason,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        service: input.service,
        startAt: input.startAt,
        endAt: input.endAt,
        timezone: input.timezone,
        legacyCalendar: isHistoricalSharedCalendar(effectiveCalendarId),
      },
      {
        timeoutMs: 20_000,
        maxRetries: 0,
        executionPrefix: 'cancel',
      },
    );

    const parsed = result.parsedBody;
    const rawMsg = (
      (typeof parsed?.message === 'string' && parsed.message) ||
      result.errorDetails ||
      ''
    ).trim();

    const alreadyCancelled = Boolean(
      parsed?.alreadyCancelled === true ||
        result.httpStatus === 410 ||
        (result.httpStatus === 404 && /event|not\s+found|already\s+cancel/i.test(rawMsg)) ||
        /already\s+(cancelled|canceled|deleted)/i.test(rawMsg),
    );

    const cancelled = Boolean(
      alreadyCancelled ||
        (result.ok &&
          parsed?.ok !== false &&
          (parsed?.cancelled === true ||
            parsed?.canceled === true ||
            parsed?.deleted === true ||
            parsed?.calendarUpdated === true)),
    );

    const explicitEmailFailed =
      cancelled &&
      !alreadyCancelled &&
      (parsed?.emailSent === false ||
        String(parsed?.code || '').toUpperCase() === 'EMAIL_FAILED');
    const emailSent = cancelled ? (alreadyCancelled ? Boolean(parsed?.emailSent) : !explicitEmailFailed) : false;
    const emailError = explicitEmailFailed
      ? (typeof parsed?.emailError === 'string' && parsed.emailError.trim()) ||
        (typeof parsed?.warning === 'string' && parsed.warning.trim()) ||
        'Cancellation confirmation email could not be sent.'
      : '';

    if (cancelled) {
      const entry: CachedCancellation = {
        timestamp: Date.now(),
        calendarId: effectiveCalendarId,
        calendarEventId: input.calendarEventId,
        doctorId: effectiveDoctorId,
        doctorName: effectiveDoctorName,
        emailSent,
        executionId: result.executionId,
      };
      completedCancels.set(`appt:${input.appointmentId}`, entry);
      if (input.requestId) {
        completedCancels.set(`req:${input.requestId}`, entry);
      }
    }

    const message = alreadyCancelled
      ? 'This appointment was already cancelled in Google Calendar.'
      : explicitEmailFailed
        ? 'Google Calendar event was cancelled, but the cancellation confirmation email failed to send.'
        : rawMsg ||
          (cancelled
            ? 'Appointment cancelled and removed from Google Calendar.'
            : 'Google Calendar could not cancel this appointment. Existing appointment was preserved.');

    return {
      statusCode: cancelled ? 200 : 502,
      body: {
        ok: cancelled,
        cancelled,
        alreadyCancelled,
        calendarUpdated: cancelled,
        emailSent,
        partialSuccess: explicitEmailFailed,
        ...(emailError ? { emailError, warning: emailError } : {}),
        ...(explicitEmailFailed
          ? { code: 'EMAIL_FAILED' }
          : !cancelled
            ? { code: 'CALENDAR_CANCEL_FAILED' }
            : {}),
        requestId,
        appointmentId: input.appointmentId,
        doctorId: effectiveDoctorId,
        doctorName: effectiveDoctorName,
        calendarId: effectiveCalendarId,
        calendarEventId: input.calendarEventId,
        originalAppointmentPreserved: !cancelled,
        message,
        errorDetails: cancelled ? '' : result.errorDetails,
        executionId: result.executionId,
        httpStatus: result.httpStatus,
      },
    };
  } finally {
    inFlightCancels.delete(lockKey);
  }
}
