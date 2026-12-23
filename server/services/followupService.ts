import { z } from 'zod';
import { postJsonWebhook } from './webhookClient.ts';

export const DEFAULT_FOLLOWUP_QUEUE_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook/appointment-followup-queue';
export const DEFAULT_FOLLOWUP_STOP_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook/appointment-followup-stop';

export function getFollowupQueueUrl(): string {
  return (
    process.env.N8N_FOLLOWUP_QUEUE_URL?.trim() ||
    process.env.N8N_FOLLOWUP_WEBHOOK_URL?.trim() ||
    DEFAULT_FOLLOWUP_QUEUE_URL
  );
}

export function getFollowupStopUrl(): string {
  return process.env.N8N_FOLLOWUP_STOP_URL?.trim() || DEFAULT_FOLLOWUP_STOP_URL;
}

export const followupQueueSchema = z.object({
  leadId: z.string().min(3).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  email: z.string().trim().email().max(200),
  firstName: z.string().trim().min(1).max(80),
  service: z.string().trim().min(1).max(120),
  appointmentStatus: z.string().trim().min(1).max(60).default('requested'),
  followupConsent: z.boolean(),
});

export const followupStopSchema = z.object({
  leadId: z.string().min(3).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  optedOut: z.boolean().default(true),
});

export async function queueFollowup(input: z.infer<typeof followupQueueSchema>) {
  const url = getFollowupQueueUrl();

  // Enforce strict rule: NEVER queue without explicit customer consent
  if (input.followupConsent !== true) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        queued: false,
        leadId: input.leadId,
        status: 'blocked_no_consent',
        message: 'Follow-ups can only be queued with explicit customer consent.',
        errorDetails: 'followupConsent must be true.',
        executionId: `flw_blk_${Date.now()}`,
        httpStatus: 400,
        endpointUrl: url,
      },
    };
  }

  // Enforce strict rule: NEVER queue a confirmed appointment
  if (input.appointmentStatus.trim().toLowerCase() === 'confirmed') {
    return {
      statusCode: 400,
      body: {
        ok: false,
        queued: false,
        leadId: input.leadId,
        status: 'blocked_confirmed',
        message: 'Follow-ups cannot be queued for confirmed appointments.',
        errorDetails: 'appointmentStatus is confirmed.',
        executionId: `flw_conf_${Date.now()}`,
        httpStatus: 400,
        endpointUrl: url,
      },
    };
  }

  const result = await postJsonWebhook(
    url,
    {
      leadId: input.leadId,
      email: input.email,
      firstName: input.firstName,
      service: input.service,
      appointmentStatus: input.appointmentStatus.toLowerCase(),
      followupConsent: true,
    },
    {
      timeoutMs: 15_000,
      maxRetries: 0,
      executionPrefix: 'flwq',
    },
  );

  const parsed = result.parsedBody;
  const queued = Boolean(
    result.ok && parsed?.ok !== false && parsed?.queued !== false,
  );

  const message =
    typeof parsed?.message === 'string' && parsed.message.trim()
      ? parsed.message.trim()
      : queued
        ? 'Follow-up sequence queued through n8n.'
        : 'Unable to confirm follow-up queueing with n8n.';

  return {
    statusCode: result.ok ? 200 : 502,
    body: {
      ok: result.ok,
      queued,
      leadId: input.leadId,
      status: queued ? 'queued' : 'failed',
      message,
      errorDetails: result.errorDetails,
      executionId: result.executionId,
      httpStatus: result.httpStatus,
      endpointUrl: url,
      rawResponse: parsed ?? (result.rawText ? result.rawText.slice(0, 1000) : null),
    },
  };
}

export async function stopFollowup(input: z.infer<typeof followupStopSchema>) {
  const url = getFollowupStopUrl();

  const result = await postJsonWebhook(
    url,
    {
      leadId: input.leadId,
      optedOut: true,
    },
    {
      timeoutMs: 15_000,
      maxRetries: 1, // Stop/opt-out is idempotent and safe to retry once on transient 502-504
      executionPrefix: 'flws',
    },
  );

  const parsed = result.parsedBody;
  const stopped = Boolean(result.ok && parsed?.ok !== false);

  const message =
    typeof parsed?.message === 'string' && parsed.message.trim()
      ? parsed.message.trim()
      : stopped
        ? 'Further automated follow-ups stopped in n8n.'
        : 'Unable to confirm stop request with n8n follow-up workflow.';

  return {
    statusCode: result.ok ? 200 : 502,
    body: {
      ok: result.ok,
      stopped,
      leadId: input.leadId,
      optedOut: true,
      message,
      errorDetails: result.errorDetails,
      executionId: result.executionId,
      httpStatus: result.httpStatus,
      endpointUrl: url,
      rawResponse: parsed ?? (result.rawText ? result.rawText.slice(0, 1000) : null),
    },
  };
}
