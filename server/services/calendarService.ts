import { z } from 'zod';
import { postJsonWebhook } from './webhookClient.ts';

export const DEFAULT_AVAILABILITY_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook/appointment-availability';

export function getCalendarAvailabilityUrl(): string {
  return process.env.N8N_CALENDAR_AVAILABILITY_URL?.trim() || DEFAULT_AVAILABILITY_URL;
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

  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        available: false,
        status: 'invalid',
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

  const result = await postJsonWebhook(
    url,
    {
      startAt: input.startAt,
      endAt: input.endAt,
      timezone: input.timezone,
      customerName: input.customerName || 'Guest',
      service: input.service,
      ...(input.doctorId ? { doctorId: input.doctorId } : {}),
      ...(input.doctorName ? { doctorName: input.doctorName } : {}),
    },
    {
      timeoutMs: 15_000,
      maxRetries: 1, // Safe read-only availability check may retry once on transient 502-504
      executionPrefix: 'avail',
    },
  );

  const parsed = result.parsedBody;
  const available = Boolean(
    result.ok && parsed && parsed.available === true && parsed.status !== 'unavailable',
  );
  const status = !result.ok
    ? 'error'
    : available
      ? 'available'
      : typeof parsed?.status === 'string'
        ? parsed.status
        : 'unavailable';

  const message =
    typeof parsed?.message === 'string' && parsed.message.trim()
      ? parsed.message.trim()
      : !result.ok
        ? 'Unable to verify live Google Calendar availability right now.'
        : available
          ? 'That time is currently available. Availability is not a confirmed booking.'
          : 'That time is unavailable. Please choose another date or time.';

  return {
    statusCode: result.ok ? 200 : 502,
    body: {
      ok: result.ok,
      available,
      status,
      startAt: typeof parsed?.startAt === 'string' ? parsed.startAt : input.startAt,
      endAt: typeof parsed?.endAt === 'string' ? parsed.endAt : input.endAt,
      bookingConfirmed: false as const, // Availability check NEVER confirms a booking
      message,
      errorDetails: result.errorDetails,
      executionId: result.executionId,
      httpStatus: result.httpStatus,
      endpointUrl: url,
      rawResponse: parsed ?? (result.rawText ? result.rawText.slice(0, 1000) : null),
    },
  };
}
