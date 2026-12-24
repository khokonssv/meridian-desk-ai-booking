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

export const leadIntakeSchema = z.object({
  leadId: z.string().min(3).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  source: z.string().min(1).max(60).default('website'),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().max(40).default(''),
  service: z.string().trim().min(1).max(120),
  message: z.string().trim().max(2500).default(''),
  preferredDate: z.string().trim().max(20).default(''),
  preferredTime: z.string().trim().max(30).default(''),
  timezone: z.string().trim().max(80).default('America/New_York'),
  doctorId: z.string().trim().max(128).optional().default(''),
  doctorName: z.string().trim().max(120).optional().default(''),
  mode: z.enum(['production', 'test']).default('production'),
  skipDuplicateCheck: z.boolean().optional().default(false),
});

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

  const outgoingPayload = {
    leadId: data.leadId,
    source: data.source,
    fullName: data.fullName,
    email: data.email,
    phone: data.phone,
    service: data.service,
    message: data.message,
    preferredDate: data.preferredDate,
    preferredTime: data.preferredTime,
    timezone: data.timezone,
    ...(data.doctorId ? { doctorId: data.doctorId } : {}),
    ...(data.doctorName ? { doctorName: data.doctorName } : {}),
    appointmentStatus: 'requested' as const,
    bookingConfirmed: false as const,
  };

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
