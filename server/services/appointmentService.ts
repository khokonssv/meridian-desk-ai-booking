import { z } from 'zod';
import { postJsonWebhook } from './webhookClient.ts';

export const DEFAULT_APPOINTMENT_BOOK_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook/appointment-book';

export function getAppointmentBookUrl(): string {
  return process.env.N8N_APPOINTMENT_BOOK_URL?.trim() || DEFAULT_APPOINTMENT_BOOK_URL;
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

// Prevent duplicate booking mutations for the same lead + slot within 2 minutes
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

export async function bookAppointment(input: z.infer<typeof appointmentBookSchema>) {
  cleanupBookings();
  const url = getAppointmentBookUrl();
  const slotKey = `${input.leadId}|${input.startAt}|${input.endAt}`;

  if (inFlightBookings.has(slotKey) || completedBookings.has(slotKey)) {
    return {
      statusCode: 409,
      body: {
        ok: false,
        duplicate: true,
        unavailable: false,
        bookingConfirmed: false,
        appointmentStatus: 'requested',
        leadId: input.leadId,
        calendarEventId: '',
        calendarEventUrl: '',
        message: 'A booking request for this exact slot was already submitted. Please wait or choose another time.',
        errorDetails: 'Duplicate booking prevented.',
        executionId: `book_dup_${Date.now()}`,
        httpStatus: 409,
        endpointUrl: url,
      },
    };
  }

  inFlightBookings.add(slotKey);
  try {
    const result = await postJsonWebhook(
      url,
      {
        leadId: input.leadId,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        service: input.service,
        notes: input.notes,
        startAt: input.startAt,
        endAt: input.endAt,
        timezone: input.timezone,
        source: input.source,
        ...(input.doctorId ? { doctorId: input.doctorId } : {}),
        ...(input.doctorName ? { doctorName: input.doctorName } : {}),
      },
      {
        timeoutMs: 20_000,
        maxRetries: 0, // Never automatically retry booking writes
        executionPrefix: 'book',
      },
    );

    const parsed = result.parsedBody;
    const isConflict = result.httpStatus === 409;

    const calendarEventId =
      typeof parsed?.calendarEventId === 'string' ? parsed.calendarEventId.trim() : '';
    const calendarEventUrl =
      typeof parsed?.calendarEventUrl === 'string' ? parsed.calendarEventUrl.trim() : '';

    // Strictly confirm ONLY when webhook returns ok:true, bookingConfirmed:true, AND a calendarEventId
    const bookingConfirmed = Boolean(
      result.ok && parsed?.ok === true && parsed?.bookingConfirmed === true && calendarEventId.length > 0,
    );

    if (bookingConfirmed) {
      completedBookings.set(slotKey, Date.now());
    }

    const message =
      typeof parsed?.message === 'string' && parsed.message.trim()
        ? parsed.message.trim()
        : isConflict
          ? 'That time slot is no longer available. Please select another date or time.'
          : bookingConfirmed
            ? 'Appointment confirmed and added to Google Calendar.'
            : 'Unable to confirm the appointment on Google Calendar right now.';

    const statusCode = isConflict ? 409 : bookingConfirmed ? 200 : result.ok ? 200 : 502;

    return {
      statusCode,
      body: {
        ok: result.ok && !isConflict,
        duplicate: false,
        unavailable: isConflict,
        bookingConfirmed,
        appointmentStatus: bookingConfirmed ? 'confirmed' : isConflict ? 'unavailable' : 'requested',
        leadId: typeof parsed?.leadId === 'string' ? parsed.leadId : input.leadId,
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
    inFlightBookings.delete(slotKey);
  }
}
