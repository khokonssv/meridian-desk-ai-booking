import { z } from 'zod';
import { resolveDoctorCalendar } from '../config/doctorCalendars.ts';
import { checkAvailability } from './calendarService.ts';
import { postJsonWebhook } from './webhookClient.ts';

export const DEFAULT_APPOINTMENT_BOOK_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook/appointment-book';

export function getAppointmentBookUrl(): string {
  const explicit = process.env.N8N_APPOINTMENT_BOOK_URL?.trim();
  if (explicit) return explicit;
  const baseUrl = (process.env.N8N_BASE_URL || '').trim().replace(/\/+$/, '');
  if (baseUrl) return `${baseUrl}/webhook/appointment-book`;
  return DEFAULT_APPOINTMENT_BOOK_URL;
}

export const appointmentBookSchema = z.object({
  leadId: z.string().min(3).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(40).default(''),
  service: z.string().trim().min(1).max(120),
  notes: z.string().trim().max(2000).default(''),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  timezone: z.string().trim().min(1).max(80).default('America/New_York'),
  source: z.string().trim().min(1).max(60).default('website'),
  doctorId: z.string().trim().max(128).optional().default(''),
  doctorName: z.string().trim().max(120).optional().default(''),
});

// Prevent duplicate booking mutations for the same lead + slot OR same doctor calendar + slot within 2 minutes
const inFlightBookings = new Set<string>();
const completedBookings = new Map<string, number>();
const DUPLICATE_BOOK_WINDOW_MS = 120_000;

function cleanupBookings(): void {
  const now = Date.now();
  for (const [key, ts] of completedBookings.entries()) {
    if (now - ts > DUPLICATE_BOOK_WINDOW_MS) {
      completedBookings.delete(key);
    }
  }
}

export function resetBookingGuardsForTests(): void {
  inFlightBookings.clear();
  completedBookings.clear();
}

export async function bookAppointment(input: z.infer<typeof appointmentBookSchema>) {
  cleanupBookings();
  const url = getAppointmentBookUrl();

  const startMs = Date.parse(input.startAt);
  const endMs = Date.parse(input.endAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        duplicate: false,
        unavailable: false,
        bookingConfirmed: false,
        appointmentStatus: 'requested',
        code: 'INVALID_RANGE',
        leadId: input.leadId,
        doctorId: input.doctorId || '',
        doctorName: input.doctorName || '',
        calendarId: '',
        calendarEventId: '',
        calendarEventUrl: '',
        message: 'End time must be after start time.',
        errorDetails: 'Invalid startAt/endAt range.',
        executionId: `book_invalid_${Date.now()}`,
        httpStatus: 400,
        endpointUrl: url,
      },
    };
  }

  if (!input.doctorId.trim() && !input.doctorName.trim()) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        duplicate: false,
        unavailable: false,
        bookingConfirmed: false,
        appointmentStatus: 'requested',
        code: 'DOCTOR_REQUIRED',
        leadId: input.leadId,
        doctorId: '',
        doctorName: '',
        calendarId: '',
        calendarEventId: '',
        calendarEventUrl: '',
        message: 'Please select a doctor before booking an appointment.',
        errorDetails: 'doctorId or doctorName is required.',
        executionId: `book_nodoctor_${Date.now()}`,
        httpStatus: 400,
        endpointUrl: url,
      },
    };
  }

  const resolvedDoctor = resolveDoctorCalendar({
    doctorId: input.doctorId,
    doctorName: input.doctorName,
  });

  if (!resolvedDoctor) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        duplicate: false,
        unavailable: false,
        bookingConfirmed: false,
        appointmentStatus: 'requested',
        code: 'INVALID_DOCTOR',
        leadId: input.leadId,
        doctorId: input.doctorId || '',
        doctorName: input.doctorName || '',
        calendarId: '',
        calendarEventId: '',
        calendarEventUrl: '',
        message:
          'The selected doctor is not linked to an active Google Calendar. Please choose an active clinic doctor.',
        errorDetails: `No Google Calendar mapping found for doctorId="${input.doctorId}" doctorName="${input.doctorName}".`,
        executionId: `book_baddoc_${Date.now()}`,
        httpStatus: 400,
        endpointUrl: url,
      },
    };
  }

  const leadSlotKey = `lead:${input.leadId}|${input.startAt}|${input.endAt}`;
  const doctorSlotKey = `doc:${resolvedDoctor.key}|${input.startAt}|${input.endAt}`;

  if (
    inFlightBookings.has(leadSlotKey) ||
    completedBookings.has(leadSlotKey) ||
    inFlightBookings.has(doctorSlotKey) ||
    completedBookings.has(doctorSlotKey)
  ) {
    return {
      statusCode: 409,
      body: {
        ok: false,
        duplicate: true,
        unavailable: false,
        bookingConfirmed: false,
        appointmentStatus: 'requested',
        code: 'DUPLICATE_BOOKING',
        leadId: input.leadId,
        doctorId: resolvedDoctor.doctorId,
        doctorName: resolvedDoctor.doctorName,
        calendarId: resolvedDoctor.calendarId,
        calendarEventId: '',
        calendarEventUrl: '',
        message: `A booking request for ${resolvedDoctor.doctorName} at this exact time was already submitted. Please wait or choose another slot.`,
        errorDetails: 'Duplicate booking prevented.',
        executionId: `book_dup_${Date.now()}`,
        httpStatus: 409,
        endpointUrl: url,
      },
    };
  }

  inFlightBookings.add(leadSlotKey);
  inFlightBookings.add(doctorSlotKey);

  try {
    // Recheck live availability on the selected doctor's calendar right before booking
    const recheck = await checkAvailability({
      startAt: input.startAt,
      endAt: input.endAt,
      timezone: input.timezone,
      customerName: input.fullName,
      service: input.service,
      doctorId: resolvedDoctor.doctorId,
      doctorName: resolvedDoctor.doctorName,
    });

    if (!recheck.body.ok) {
      return {
        statusCode: recheck.statusCode >= 400 ? recheck.statusCode : 502,
        body: {
          ok: false,
          duplicate: false,
          unavailable: false,
          bookingConfirmed: false,
          appointmentStatus: 'requested',
          code: recheck.body.code || 'AVAILABILITY_CHECK_FAILED',
          leadId: input.leadId,
          doctorId: resolvedDoctor.doctorId,
          doctorName: resolvedDoctor.doctorName,
          calendarId: resolvedDoctor.calendarId,
          calendarEventId: '',
          calendarEventUrl: '',
          message:
            recheck.body.message ||
            `Could not re-verify ${resolvedDoctor.doctorName}'s Google Calendar availability before booking.`,
          errorDetails: recheck.body.errorDetails || 'Availability recheck failed.',
          executionId: recheck.body.executionId,
          httpStatus: recheck.body.httpStatus,
          endpointUrl: url,
        },
      };
    }

    if (!recheck.body.available) {
      return {
        statusCode: 409,
        body: {
          ok: false,
          duplicate: false,
          unavailable: true,
          bookingConfirmed: false,
          appointmentStatus: 'unavailable',
          code: 'SLOT_UNAVAILABLE',
          leadId: input.leadId,
          doctorId: resolvedDoctor.doctorId,
          doctorName: resolvedDoctor.doctorName,
          calendarId: resolvedDoctor.calendarId,
          calendarEventId: '',
          calendarEventUrl: '',
          message:
            recheck.body.message ||
            `${resolvedDoctor.doctorName} is no longer available at that time. Please choose another date or time.`,
          errorDetails: 'Slot became unavailable during pre-booking recheck.',
          executionId: recheck.body.executionId,
          httpStatus: 409,
          endpointUrl: url,
        },
      };
    }

    const result = await postJsonWebhook(
      url,
      {
        leadId: input.leadId,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        service: input.service,
        notes: input.notes,
        doctorId: resolvedDoctor.canonicalDoctorId,
        doctorName: resolvedDoctor.doctorName,
        calendarId: resolvedDoctor.calendarId,
        startAt: input.startAt,
        endAt: input.endAt,
        timezone: input.timezone,
        source: input.source,
      },
      {
        timeoutMs: 20_000,
        maxRetries: 0, // Never automatically retry booking writes
        executionPrefix: 'book',
        requireWebhookSecret: true,
      },
    );

    const parsed = result.parsedBody;
    const isConflict = result.httpStatus === 409;

    const calendarEventId =
      typeof parsed?.calendarEventId === 'string' ? parsed.calendarEventId.trim() : '';
    const calendarEventUrl =
      typeof parsed?.calendarEventUrl === 'string' ? parsed.calendarEventUrl.trim() : '';
    const responseCalendarId =
      typeof parsed?.calendarId === 'string' && parsed.calendarId.trim()
        ? parsed.calendarId.trim()
        : resolvedDoctor.calendarId;

    // Strictly confirm ONLY when webhook returns ok:true, bookingConfirmed:true, AND a calendarEventId
    const bookingConfirmed = Boolean(
      result.ok &&
        parsed?.ok === true &&
        parsed?.bookingConfirmed === true &&
        calendarEventId.length > 0,
    );

    // Handle email failure separately when the Google Calendar event was already created successfully
    const explicitEmailFailed =
      bookingConfirmed &&
      (parsed?.emailSent === false ||
        String(parsed?.code || '').toUpperCase() === 'EMAIL_FAILED');
    const emailSent = bookingConfirmed ? !explicitEmailFailed : false;
    const emailError = explicitEmailFailed
      ? (typeof parsed?.emailError === 'string' && parsed.emailError.trim()) ||
        (typeof parsed?.warning === 'string' && parsed.warning.trim()) ||
        'Confirmation email could not be sent.'
      : '';

    if (bookingConfirmed) {
      const now = Date.now();
      completedBookings.set(leadSlotKey, now);
      completedBookings.set(doctorSlotKey, now);
    }

    const message = explicitEmailFailed
      ? `Appointment confirmed on ${resolvedDoctor.doctorName}'s Google Calendar, but the confirmation email could not be sent. Do not rebook this slot.`
      : typeof parsed?.message === 'string' && parsed.message.trim()
        ? parsed.message.trim()
        : isConflict
          ? 'That time slot is no longer available. Please select another date or time.'
          : bookingConfirmed
            ? `Appointment confirmed and added to ${resolvedDoctor.doctorName}'s Google Calendar.`
            : 'Unable to confirm the appointment on Google Calendar right now.';

    const statusCode = isConflict ? 409 : bookingConfirmed ? 200 : result.ok ? 200 : 502;

    return {
      statusCode,
      body: {
        ok: result.ok && !isConflict,
        duplicate: false,
        unavailable: isConflict,
        bookingConfirmed,
        partialSuccess: explicitEmailFailed,
        emailSent,
        ...(emailError ? { emailError, warning: emailError } : {}),
        ...(explicitEmailFailed ? { code: 'EMAIL_FAILED' } : {}),
        appointmentStatus: bookingConfirmed ? 'confirmed' : isConflict ? 'unavailable' : 'requested',
        leadId: typeof parsed?.leadId === 'string' ? parsed.leadId : input.leadId,
        doctorId: resolvedDoctor.doctorId,
        doctorName: resolvedDoctor.doctorName,
        calendarId: responseCalendarId,
        calendarEventId,
        calendarEventUrl,
        message,
        errorDetails: result.errorDetails,
        executionId: result.executionId,
        httpStatus: result.httpStatus,
        endpointUrl: url,
        rawResponse: parsed ?? (result.rawText ? result.rawText.slice(0, 1000) : null),
      },
    };
  } finally {
    inFlightBookings.delete(leadSlotKey);
    inFlightBookings.delete(doctorSlotKey);
  }
}
