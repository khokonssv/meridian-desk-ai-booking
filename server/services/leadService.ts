import { z } from 'zod';
import { postJsonWebhook } from './webhookClient.ts';

export const DEFAULT_N8N_PROD_LEAD_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook/ai-booking-lead-intake';
export const DEFAULT_N8N_TEST_LEAD_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook-test/ai-booking-lead-intake';

export function getLeadIntakeUrl(mode: 'production' | 'test'): string {
  if (mode === 'production') {
    return process.env.N8N_LEAD_INTAKE_PROD_URL?.trim() || DEFAULT_N8N_PROD_LEAD_URL;
  }
  return process.env.N8N_LEAD_INTAKE_TEST_URL?.trim() || DEFAULT_N8N_TEST_LEAD_URL;
}

function cleanOptionalString(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (trimmed.toLowerCase() === 'undefined' || trimmed.toLowerCase() === 'null') {
    return '';
  }
  return trimmed;
}

export const leadIntakeSchema = z.object({
  leadId: z.string().trim().min(3).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  source: z.preprocess(
    (v) => cleanOptionalString(v) || 'website',
    z.string().min(1).max(60),
  ),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.preprocess(cleanOptionalString, z.string().max(40)).optional().default(''),
  category: z.preprocess(cleanOptionalString, z.string().max(120)).optional().default(''),
  service: z.string().trim().min(1).max(120),
  message: z.preprocess(cleanOptionalString, z.string().max(2500)).optional().default(''),
  preferredDate: z.preprocess(cleanOptionalString, z.string().max(20)).optional().default(''),
  preferredTime: z.preprocess(cleanOptionalString, z.string().max(30)).optional().default(''),
  timezone: z.preprocess(
    (v) => cleanOptionalString(v) || 'America/New_York',
    z.string().min(1).max(80),
  ),
  doctorId: z.preprocess(cleanOptionalString, z.string().max(128)).optional().default(''),
  doctorName: z.preprocess(cleanOptionalString, z.string().max(120)).optional().default(''),
  appointmentStatus: z.literal('requested').optional().default('requested'),
  bookingConfirmed: z.literal(false).optional().default(false),
  mode: z.enum(['production', 'test']).default('production'),
  skipDuplicateCheck: z.boolean().optional().default(false),
});

export interface LeadIntakeWebhookPayload {
  leadId: string;
  source: string;
  fullName: string;
  email: string;
  phone: string;
  category: string;
  service: string;
  doctorId: string;
  doctorName: string;
  message: string;
  preferredDate: string;
  preferredTime: string;
  timezone: string;
  appointmentStatus: 'requested';
  bookingConfirmed: false;
}

export function buildLeadIntakePayload(
  data: z.infer<typeof leadIntakeSchema>,
): LeadIntakeWebhookPayload {
  return {
    leadId: cleanOptionalString(data.leadId),
    source: cleanOptionalString(data.source) || 'website',
    fullName: cleanOptionalString(data.fullName),
    email: cleanOptionalString(data.email),
    phone: cleanOptionalString(data.phone),
    category: cleanOptionalString(data.category),
    service: cleanOptionalString(data.service),
    doctorId: cleanOptionalString(data.doctorId),
    doctorName: cleanOptionalString(data.doctorName),
    message: cleanOptionalString(data.message),
    preferredDate: cleanOptionalString(data.preferredDate),
    preferredTime: cleanOptionalString(data.preferredTime),
    timezone: cleanOptionalString(data.timezone) || 'America/New_York',
    appointmentStatus: 'requested',
    bookingConfirmed: false,
  };
}

const recentLeadSubmissions = new Map<string, number>();
const DUPLICATE_WINDOW_MS = 60_000;

function cleanupLeadDuplicates(): void {
  const now = Date.now();
  for (const [key, timestamp] of recentLeadSubmissions.entries()) {
    if (now - timestamp > DUPLICATE_WINDOW_MS) {
      recentLeadSubmissions.delete(key);
    }
  }
}

export async function submitLeadIntake(data: z.infer<typeof leadIntakeSchema>) {
  cleanupLeadDuplicates();
  const targetUrl = getLeadIntakeUrl(data.mode);
  const dedupeKey = `${data.email.toLowerCase()}|${data.service.toLowerCase()}|${data.preferredDate}|${data.preferredTime}`;

  if (!data.skipDuplicateCheck) {
    if (recentLeadSubmissions.has(data.leadId) || recentLeadSubmissions.has(dedupeKey)) {
      return {
        statusCode: 409,
        body: {
          ok: false,
          duplicate: true,
          leadId: data.leadId,
          appointmentStatus: 'requested' as const,
          bookingConfirmed: false as const,
          crmSaved: false,
          acknowledgementEmailSent: false,
          endpointType: data.mode,
          endpointUrl: targetUrl,
          httpStatus: 409,
          executionId: `dup_${Date.now()}`,
          message: 'A matching inquiry was just submitted. Please wait a moment before submitting again.',
          errorDetails: 'Duplicate submission prevented within 60-second window.',
        },
      };
    }
    recentLeadSubmissions.set(data.leadId, Date.now());
    recentLeadSubmissions.set(dedupeKey, Date.now());
  }

  const outgoingPayload = buildLeadIntakePayload(data);

  const result = await postJsonWebhook(targetUrl, outgoingPayload, {
    timeoutMs: 15_000,
    maxRetries: 0,
    executionPrefix: 'lead',
  });

  if (!result.ok) {
    recentLeadSubmissions.delete(data.leadId);
    recentLeadSubmissions.delete(dedupeKey);
  }

  const crmSaved = Boolean(result.parsedBody && result.parsedBody.crmSaved === true);
  const acknowledgementEmailSent = Boolean(
    result.parsedBody && result.parsedBody.acknowledgementEmailSent === true,
  );

  const message = result.ok
    ? result.parsedBody
      ? `Webhook accepted (${result.httpStatus}). CRM saved: ${crmSaved ? 'yes' : 'no'}. Acknowledgement email sent: ${acknowledgementEmailSent ? 'yes' : 'no'}.`
      : `Webhook returned HTTP ${result.httpStatus}: ${(result.rawText || 'Empty response body').slice(0, 300)}`
    : `n8n lead intake webhook returned HTTP ${result.httpStatus || 'Error'}.`;

  return {
    statusCode: result.ok ? 200 : 502,
    body: {
      ok: result.ok,
      executionId: result.executionId,
      endpointType: data.mode,
      endpointUrl: targetUrl,
      httpStatus: result.httpStatus,
      crmSaved,
      acknowledgementEmailSent,
      leadId: data.leadId,
      appointmentStatus: 'requested' as const,
      bookingConfirmed: false as const,
      message,
      errorDetails: result.errorDetails,
      rawResponse: result.parsedBody ?? (result.rawText ? result.rawText.slice(0, 1000) : null),
    },
  };
}
