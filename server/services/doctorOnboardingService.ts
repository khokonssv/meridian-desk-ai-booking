import { z } from 'zod';
import { postJsonWebhook } from './webhookClient.ts';

export const DEFAULT_N8N_DOCTOR_ONBOARDING_PROD_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook/doctor-onboarding';
export const DEFAULT_N8N_DOCTOR_ONBOARDING_TEST_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook-test/doctor-onboarding';

export function getDoctorOnboardingUrl(mode: 'production' | 'test' = 'production'): string {
  if (mode === 'test') {
    return (
      process.env.N8N_DOCTOR_ONBOARDING_TEST_URL?.trim() ||
      DEFAULT_N8N_DOCTOR_ONBOARDING_TEST_URL
    );
  }
  return (
    process.env.N8N_DOCTOR_ONBOARDING_URL?.trim() ||
    DEFAULT_N8N_DOCTOR_ONBOARDING_PROD_URL
  );
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isValidHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const doctorOnboardingSchema = z.object({
  event: z.enum(['doctor_created', 'doctor_credentials_updated']),
  clinicName: z.string().trim().min(1).max(160),
  doctorId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  doctorName: z.string().trim().min(2).max(120),
  title: z.string().trim().max(60).default(''),
  specialty: z.string().trim().max(120).default(''),
  bio: z.string().trim().max(1500).default(''),
  email: z.string().trim().email().max(200),
  username: z.string().trim().email().max(200).optional(),
  portalUrl: z
    .string()
    .trim()
    .min(8)
    .max(500)
    .refine(isValidHttpUrl, 'portalUrl must be a valid http(s) URL.'),
  passwordSetupUrl: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .refine(
      (val) => !val || isValidHttpsUrl(val),
      'passwordSetupUrl must be a valid HTTPS URL when provided.',
    ),
  mode: z.enum(['production', 'test']).optional().default('production'),
  sentAt: z.string().trim().max(40).optional(),
});

export interface DoctorOnboardingResult {
  statusCode: number;
  body: {
    success: boolean;
    emailSent: boolean;
    doctorId: string;
    httpStatus: number;
    executionId: string;
    endpointType: 'production' | 'test';
    message: string;
    error?: string;
  };
}

function sanitizeDiagnosticMessage(raw: string): string {
  // Never leak URLs with query tokens (e.g. password reset links) into logs or UI status.
  return raw
    .replace(/https?:\/\/\S+/gi, (match) => {
      try {
        const parsed = new URL(match);
        return `${parsed.origin}${parsed.pathname}`;
      } catch {
        return '[redacted-url]';
      }
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
}

function resolveHttpsPortalUrl(rawPortalUrl: string): string | null {
  try {
    const parsed = new URL(rawPortalUrl);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Fall through to APP_URL fallback
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && isValidHttpUrl(appUrl)) {
    try {
      const normalized = new URL(appUrl);
      if (normalized.protocol === 'https:') {
        normalized.pathname = '/doctor';
        normalized.search = '';
        normalized.hash = '';
        return normalized.toString();
      }
    } catch {
      // Ignore invalid APP_URL
    }
  }
  return null;
}

export async function sendDoctorOnboardingWebhook(
  data: z.infer<typeof doctorOnboardingSchema>,
): Promise<DoctorOnboardingResult> {
  const mode = data.mode || 'production';
  const targetUrl = getDoctorOnboardingUrl(mode);
  const sentAt =
    data.sentAt && !Number.isNaN(Date.parse(data.sentAt))
      ? new Date(data.sentAt).toISOString()
      : new Date().toISOString();
  const cleanEmail = data.email.trim();
  const portalUrl = resolveHttpsPortalUrl(data.portalUrl);

  if (!portalUrl) {
    return {
      statusCode: 400,
      body: {
        success: false,
        emailSent: false,
        doctorId: data.doctorId,
        httpStatus: 400,
        executionId: 'invalid_portal_url',
        endpointType: mode,
        message: 'portalUrl must use HTTPS (or configure an HTTPS APP_URL on the server).',
        error: 'portalUrl must use HTTPS (or configure an HTTPS APP_URL on the server).',
      },
    };
  }

  const validPasswordSetupUrl =
    data.passwordSetupUrl && isValidHttpsUrl(data.passwordSetupUrl)
      ? data.passwordSetupUrl
      : undefined;

  // Security: strictly construct outbound payload without any plaintext password
  // and without any placeholder/fake passwordSetupUrl (Starter Tier compatible).
  const outgoingPayload: Record<string, string> = {
    event: data.event,
    clinicName: data.clinicName.trim(),
    doctorId: data.doctorId,
    doctorName: data.doctorName,
    title: data.title ?? '',
    specialty: data.specialty ?? '',
    bio: data.bio ?? '',
    email: cleanEmail,
    username: data.username?.trim() || cleanEmail,
    portalUrl,
    sentAt,
    ...(validPasswordSetupUrl ? { passwordSetupUrl: validPasswordSetupUrl } : {}),
  };

  const result = await postJsonWebhook(targetUrl, outgoingPayload, {
    timeoutMs: 15_000,
    maxRetries: 0,
    executionPrefix: 'doc_onboard',
  });

  const bodySuccess = result.parsedBody?.success;
  const bodyEmailSent = result.parsedBody?.emailSent;
  const emailSent =
    result.ok && bodySuccess !== false && bodyEmailSent !== false;

  const rawRemoteError =
    (typeof result.parsedBody?.error === 'string' && result.parsedBody.error.trim()) ||
    (typeof result.parsedBody?.message === 'string' && result.parsedBody.message.trim()) ||
    result.errorDetails ||
    (result.httpStatus ? `n8n webhook returned HTTP ${result.httpStatus}.` : 'Unable to reach n8n webhook.');
  const remoteError = sanitizeDiagnosticMessage(rawRemoteError);

  const rawRemoteMessage =
    typeof result.parsedBody?.message === 'string' && result.parsedBody.message.trim()
      ? result.parsedBody.message.trim()
      : emailSent
        ? 'Doctor onboarding email sent'
        : remoteError;
  const remoteMessage = sanitizeDiagnosticMessage(rawRemoteMessage);

  // Safe server-side diagnostic log (never logs passwords, secrets, tokens, or reset URLs).
  console.info(
    JSON.stringify({
      type: 'doctor_onboarding_webhook',
      event: data.event,
      clinicName: outgoingPayload.clinicName,
      doctorId: data.doctorId,
      doctorName: data.doctorName,
      email: cleanEmail,
      endpointType: mode,
      httpStatus: result.httpStatus,
      success: emailSent,
      responseMessage: emailSent ? remoteMessage : remoteError,
      executionId: result.executionId,
    }),
  );

  if (!emailSent) {
    return {
      statusCode: result.httpStatus === 400 || result.httpStatus === 401 ? result.httpStatus : 500,
      body: {
        success: false,
        emailSent: false,
        doctorId: data.doctorId,
        httpStatus: result.httpStatus,
        executionId: result.executionId,
        endpointType: mode,
        message: remoteError,
        error: remoteError,
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      emailSent: true,
      doctorId: data.doctorId,
      httpStatus: result.httpStatus,
      executionId: result.executionId,
      endpointType: mode,
      message: remoteMessage,
    },
  };
}
