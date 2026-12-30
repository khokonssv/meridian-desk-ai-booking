import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import {
  getLeadIntakeUrl,
  leadIntakeSchema,
  submitLeadIntake,
} from './services/leadService.ts';
import {
  availabilityRequestSchema,
  checkAvailability,
  getCalendarAvailabilityUrl,
} from './services/calendarService.ts';
import {
  appointmentBookSchema,
  bookAppointment,
  getAppointmentBookUrl,
} from './services/appointmentService.ts';
import {
  appointmentCancelSchema,
  appointmentRescheduleSchema,
  cancelAppointment,
  getAppointmentCancelUrl,
  getAppointmentRescheduleUrl,
  rescheduleAppointment,
} from './services/rescheduleCancelService.ts';
import {
  listConfiguredDoctorCalendars,
  listDoctorCalendarMappings,
} from './config/doctorCalendars.ts';
import {
  followupQueueSchema,
  followupStopSchema,
  getFollowupQueueUrl,
  getFollowupStopUrl,
  queueFollowup,
  stopFollowup,
} from './services/followupService.ts';
import {
  aiChatSchema,
  getAiChatWebhookUrl,
  isGeminiConfigured,
  runAiChat,
} from './services/aiChatService.ts';
import {
  doctorOnboardingSchema,
  getDoctorOnboardingUrl,
  sendDoctorOnboardingWebhook,
} from './services/doctorOnboardingService.ts';
import {
  isProposalApiTokenConfigured,
  isProposalDecisionConfigured,
  isProposalListConfigured,
  listTimeProposals,
  proposalDecisionSchema,
  proposalIdParamSchema,
  submitTimeProposalDecision,
} from './services/timeProposalService.ts';
import {
  executionIdParamSchema,
  getN8nErrorSecret,
  getN8nExecutionDetails,
  isN8nApiConfigured,
  isN8nBaseUrlConfigured,
  isN8nErrorSecretConfigured,
  listN8nExecutions,
  n8nErrorTriggerSchema,
  n8nLogsQuerySchema,
  recordCapturedError,
} from './services/n8nExecutionsService.ts';
import {
  verifyVerifiedAdminRequest,
  verifyVerifiedStaffOrAdminRequest,
} from './services/firebaseAuthVerify.ts';
import {
  getEscalationEmailWebhookUrl,
  handoffEscalateSchema,
  handoffRecipientsSchema,
  handoffReplySchema,
  handoffReturnToAiSchema,
  initiateHumanHandoff,
  markConversationReturnedToAi,
  markStaffAssignedToConversation,
  normalizeEscalationRecipients,
  resolveServerEscalationRecipients,
  setConfiguredEscalationRecipients,
} from './services/handoffService.ts';

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const recentCallbackEvents: Array<{
  executionId: string;
  workflowName: string;
  leadId: string;
  status: 'Success' | 'Pending' | 'Failed';
  responseMessage: string;
  receivedAt: string;
}> = [];

const n8nEventCallbackSchema = z.object({
  executionId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  workflowName: z.string().min(1).max(120),
  leadId: z.string().max(128).default(''),
  status: z.enum(['Success', 'Pending', 'Failed']),
  responseMessage: z.string().max(2000).default(''),
});

export const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// Integration status (public URLs & booleans only, never secrets)
app.get('/api/integrations/status', (_req: Request, res: Response) => {
  res.json({
    geminiConfigured: isGeminiConfigured(),
    n8nAiChatWebhookConfigured: Boolean(getAiChatWebhookUrl()),
    n8nAiChatWebhookUrl: getAiChatWebhookUrl(),
    n8nLeadIntakeConfigured: true,
    n8nProductionUrl: getLeadIntakeUrl('production'),
    n8nTestUrl: getLeadIntakeUrl('test'),
    n8nAvailabilityUrl: getCalendarAvailabilityUrl(),
    n8nAppointmentBookUrl: getAppointmentBookUrl(),
    n8nAppointmentRescheduleUrl: getAppointmentRescheduleUrl(),
    n8nAppointmentCancelUrl: getAppointmentCancelUrl(),
    n8nFollowupQueueUrl: getFollowupQueueUrl(),
    n8nFollowupStopUrl: getFollowupStopUrl(),
    n8nDoctorOnboardingConfigured: true,
    n8nDoctorOnboardingUrl: getDoctorOnboardingUrl('production'),
    n8nEscalationEmailConfigured: Boolean(getEscalationEmailWebhookUrl()),
    n8nEscalationEmailUrl: getEscalationEmailWebhookUrl(),
    n8nProposalListConfigured: isProposalListConfigured(),
    n8nProposalDecisionConfigured: isProposalDecisionConfigured(),
    n8nProposalApiTokenConfigured: isProposalApiTokenConfigured(),
    n8nApiConfigured: isN8nApiConfigured(),
    n8nBaseUrlConfigured: isN8nBaseUrlConfigured(),
    n8nErrorSecretConfigured: isN8nErrorSecretConfigured(),
    n8nAuthHeaderConfigured: Boolean(process.env.N8N_WEBHOOK_SECRET?.trim()),
    n8nCallbackSecretConfigured: Boolean(process.env.N8N_CALLBACK_SECRET?.trim()),
    followupWebhookConfigured: true,
    calendarAvailabilityConfigured: true,
    calendarBookConfigured: true,
    calendarRescheduleConfigured: Boolean(getAppointmentRescheduleUrl()),
    calendarCancelConfigured: Boolean(getAppointmentCancelUrl()),
    doctorCalendarsConfigured: listConfiguredDoctorCalendars().every((d) => d.configured),
    doctorCalendarsCount: listConfiguredDoctorCalendars().length,
    hubspotNote:
      'HubSpot contact sync runs inside your n8n lead-intake workflow and is reflected by the crmSaved field returned by the webhook.',
    recentCallbackEvents: recentCallbackEvents.slice(0, 20),
  });
});

// A. Lead Intake Integration
app.post('/api/n8n/lead-intake', async (req: Request, res: Response) => {
  const parsed = leadIntakeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const out = await submitLeadIntake(parsed.data);
  res.status(out.statusCode).json(out.body);
});

// B0. Canonical Doctor-to-Calendar Mappings (Read-only, Verified Staff / Admin Only)
app.get('/api/calendar/doctor-mappings', async (req: Request, res: Response) => {
  const authResult = await verifyVerifiedStaffOrAdminRequest(
    req,
    'view doctor calendar mappings',
  );
  if (!authResult.ok) {
    res.status(authResult.statusCode).json({
      ok: false,
      code: 'UNAUTHORIZED',
      error: authResult.error,
    });
    return;
  }

  res.status(200).json({
    ok: true,
    mappings: listDoctorCalendarMappings(),
  });
});

// B. Google Calendar Availability Integration
app.post('/api/calendar/availability', async (req: Request, res: Response) => {
  const parsed = availabilityRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      available: false,
      status: 'invalid',
      error: 'Validation failed',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const out = await checkAvailability(parsed.data);
  res.status(out.statusCode).json(out.body);
});

app.get('/api/calendar/availability', async (req: Request, res: Response) => {
  const parsed = availabilityRequestSchema.safeParse({
    startAt: req.query.startAt,
    endAt: req.query.endAt,
    timezone: req.query.timezone || 'America/New_York',
    customerName: req.query.customerName || 'Guest',
    service: req.query.service || 'Consultation',
    doctorId: typeof req.query.doctorId === 'string' ? req.query.doctorId : '',
    doctorName: typeof req.query.doctorName === 'string' ? req.query.doctorName : '',
  });
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      available: false,
      status: 'invalid',
      error: 'Provide valid ISO startAt, endAt, timezone, and service query parameters.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const out = await checkAvailability(parsed.data);
  res.status(out.statusCode).json(out.body);
});

// C. Appointment Booking Integration
app.post('/api/appointments/book', async (req: Request, res: Response) => {
  const parsed = appointmentBookSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      bookingConfirmed: false,
      appointmentStatus: 'requested',
      error: 'Validation failed',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const out = await bookAppointment(parsed.data);
  res.status(out.statusCode).json(out.body);
});

// C2. Appointment Reschedule (Verified Staff / Admin Only)
app.patch('/api/appointments/reschedule', async (req: Request, res: Response) => {
  const authResult = await verifyVerifiedStaffOrAdminRequest(req, 'reschedule appointments');
  if (!authResult.ok) {
    res.status(authResult.statusCode).json({
      ok: false,
      calendarUpdated: false,
      emailSent: false,
      code: 'UNAUTHORIZED',
      error: authResult.error,
      message: authResult.error,
    });
    return;
  }

  const parsed = appointmentRescheduleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      calendarUpdated: false,
      emailSent: false,
      code: 'INVALID_REQUEST',
      error: 'Validation failed for reschedule request.',
      message: 'Please provide valid appointment, doctor, event ID, and ISO start/end times.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const out = await rescheduleAppointment(parsed.data);
  res.status(out.statusCode).json(out.body);
});

// C3. Appointment Cancellation (Verified Staff / Admin Only, Idempotent)
app.delete('/api/appointments/cancel', async (req: Request, res: Response) => {
  const authResult = await verifyVerifiedStaffOrAdminRequest(req, 'cancel appointments');
  if (!authResult.ok) {
    res.status(authResult.statusCode).json({
      ok: false,
      cancelled: false,
      alreadyCancelled: false,
      calendarUpdated: false,
      emailSent: false,
      code: 'UNAUTHORIZED',
      error: authResult.error,
      message: authResult.error,
    });
    return;
  }

  const parsed = appointmentCancelSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      cancelled: false,
      alreadyCancelled: false,
      calendarUpdated: false,
      emailSent: false,
      code: 'INVALID_REQUEST',
      error: 'Validation failed for cancellation request.',
      message: 'Please provide valid appointment, event ID, and patient details.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const out = await cancelAppointment(parsed.data);
  res.status(out.statusCode).json(out.body);
});

// D. Automated Follow-Up Queue Integration
app.post('/api/followups/queue', async (req: Request, res: Response) => {
  const parsed = followupQueueSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      queued: false,
      error: 'Validation failed',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const out = await queueFollowup(parsed.data);
  res.status(out.statusCode).json(out.body);
});

// E. Stop Follow-Up Integration
app.post('/api/followups/stop', async (req: Request, res: Response) => {
  const parsed = followupStopSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      stopped: false,
      error: 'Validation failed',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const out = await stopFollowup(parsed.data);
  res.status(out.statusCode).json(out.body);
});

// Backwards-compatible manual send alias -> queues only if consented
app.post('/api/followups/send', async (req: Request, res: Response) => {
  const leadName = String(req.body?.leadName || '').trim();
  const firstName = leadName.split(/\s+/)[0] || 'Customer';
  const parsed = followupQueueSchema.safeParse({
    leadId: req.body?.leadId,
    email: req.body?.leadEmail || req.body?.email,
    firstName,
    service: req.body?.service || 'Consultation',
    appointmentStatus: req.body?.appointmentStatus || 'requested',
    followupConsent: req.body?.followupConsent === true,
  });
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      configured: true,
      delivered: false,
      message: 'Explicit customer consent and valid lead details are required to queue a follow-up.',
    });
    return;
  }
  const out = await queueFollowup(parsed.data);
  res.status(out.statusCode).json({
    ok: out.body.ok,
    configured: true,
    delivered: out.body.queued,
    message: out.body.message,
  });
});

// F. Gemini AI Agent Integration (N8N_AI_CHAT_WEBHOOK_URL if set, else built-in server Gemini)
app.post('/api/ai/chat', async (req: Request, res: Response) => {
  const parsed = aiChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid chat request payload.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const out = await runAiChat(parsed.data);
  res.status(out.statusCode).json(out.body);
});

// G. Doctor Portal Onboarding Email Webhook (Verified Admin Only, Starter-Tier Compatible)
app.post('/api/n8n/doctor-onboarding', async (req: Request, res: Response) => {
  const authResult = await verifyVerifiedAdminRequest(req);
  if (!authResult.ok) {
    res.status(authResult.statusCode).json({
      success: false,
      emailSent: false,
      error: authResult.error,
    });
    return;
  }

  const parsed = doctorOnboardingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      emailSent: false,
      error: 'Validation failed for doctor onboarding payload.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  try {
    const out = await sendDoctorOnboardingWebhook(parsed.data);
    res.status(out.statusCode).json(out.body);
  } catch (err) {
    console.error('Unexpected doctor onboarding webhook error:', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({
      success: false,
      emailSent: false,
      doctorId: parsed.data.doctorId,
      error: 'Unexpected server error while sending doctor onboarding email.',
    });
  }
});

// H. Appointment Time Proposals (Verified Admin Only)
app.get('/api/admin/time-proposals', async (req: Request, res: Response) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
  });
  const authResult = await verifyVerifiedAdminRequest(
    req,
    'manage appointment time proposals',
  );
  if (!authResult.ok) {
    res.status(authResult.statusCode).json({
      ok: false,
      configured: isProposalListConfigured(),
      code: 'UNAUTHORIZED',
      proposals: [],
      error: authResult.error,
    });
    return;
  }

  try {
    const out = await listTimeProposals();
    res.status(out.statusCode).json(out.body);
  } catch (err) {
    console.error(
      'Unexpected error listing time proposals:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    res.status(500).json({
      ok: false,
      configured: isProposalListConfigured(),
      code: 'N8N_UNAVAILABLE',
      proposals: [],
      error: 'Unexpected server error while loading appointment time proposals.',
    });
  }
});

app.post('/api/admin/time-proposals/:id/decision', async (req: Request, res: Response) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
  });
  const authResult = await verifyVerifiedAdminRequest(
    req,
    'manage appointment time proposals',
  );
  if (!authResult.ok) {
    res.status(authResult.statusCode).json({
      ok: false,
      configured: isProposalDecisionConfigured(),
      code: 'UNAUTHORIZED',
      calendarUpdated: false,
      emailSent: false,
      error: authResult.error,
    });
    return;
  }

  const idParsed = proposalIdParamSchema.safeParse(req.params.id);
  if (!idParsed.success) {
    res.status(400).json({
      ok: false,
      configured: isProposalDecisionConfigured(),
      code: 'INVALID_REQUEST',
      calendarUpdated: false,
      emailSent: false,
      error: 'Invalid proposal ID.',
    });
    return;
  }

  const bodyParsed = proposalDecisionSchema.safeParse(req.body);
  if (!bodyParsed.success) {
    res.status(400).json({
      ok: false,
      configured: isProposalDecisionConfigured(),
      code: 'INVALID_REQUEST',
      calendarUpdated: false,
      emailSent: false,
      error: 'Decision must be either "accept" or "reject".',
      details: bodyParsed.error.flatten().fieldErrors,
    });
    return;
  }

  if (bodyParsed.data.proposalId && bodyParsed.data.proposalId !== idParsed.data) {
    res.status(400).json({
      ok: false,
      configured: isProposalDecisionConfigured(),
      code: 'INVALID_REQUEST',
      calendarUpdated: false,
      emailSent: false,
      error: 'Proposal ID in request body does not match route parameter.',
    });
    return;
  }

  try {
    const out = await submitTimeProposalDecision({
      proposalId: idParsed.data,
      decision: bodyParsed.data.decision,
      decidedByEmail: authResult.email,
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) {
    console.error(
      'Unexpected error deciding time proposal:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    res.status(500).json({
      ok: false,
      configured: isProposalDecisionConfigured(),
      code: 'N8N_UNAVAILABLE',
      proposalId: idParsed.data,
      calendarUpdated: false,
      emailSent: false,
      error: 'Unexpected server error while processing the proposal decision.',
    });
  }
});

// I. Centralized Automation Logs (Verified Admin Only)
app.get('/api/admin/automation-logs', async (req: Request, res: Response) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
  });
  const authResult = await verifyVerifiedAdminRequest(req, 'view automation logs');
  if (!authResult.ok) {
    res.status(authResult.statusCode).json({
      ok: false,
      configured: isN8nApiConfigured(),
      code: 'UNAUTHORIZED',
      summary: { total: 0, successful: 0, failed: 0, running: 0, waiting: 0, successRate: null },
      executions: [],
      capturedErrors: [],
      workflows: [],
      pagination: { limit: 25, nextCursor: null, hasMore: false, totalCount: 0 },
      error: authResult.error,
    });
    return;
  }

  const parsed = n8nLogsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      configured: isN8nApiConfigured(),
      code: 'INVALID_REQUEST',
      summary: { total: 0, successful: 0, failed: 0, running: 0, waiting: 0, successRate: null },
      executions: [],
      capturedErrors: [],
      workflows: [],
      pagination: { limit: 25, nextCursor: null, hasMore: false, totalCount: 0 },
      error: 'Invalid automation logs query parameters.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  try {
    const out = await listN8nExecutions(parsed.data);
    res.status(out.statusCode).json(out.body);
  } catch (err) {
    console.error(
      'Unexpected error listing n8n executions:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    res.status(500).json({
      ok: false,
      configured: isN8nApiConfigured(),
      code: 'N8N_UNAVAILABLE',
      summary: { total: 0, successful: 0, failed: 0, running: 0, waiting: 0, successRate: null },
      executions: [],
      capturedErrors: [],
      workflows: [],
      pagination: { limit: parsed.data.limit, nextCursor: null, hasMore: false, totalCount: 0 },
      error: 'Unexpected server error while loading automation logs.',
    });
  }
});

app.get('/api/admin/automation-logs/:executionId', async (req: Request, res: Response) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
  });
  const authResult = await verifyVerifiedAdminRequest(req, 'view automation log details');
  if (!authResult.ok) {
    res.status(authResult.statusCode).json({
      ok: false,
      configured: isN8nApiConfigured(),
      code: 'UNAUTHORIZED',
      error: authResult.error,
    });
    return;
  }

  const idParsed = executionIdParamSchema.safeParse(req.params.executionId);
  if (!idParsed.success) {
    res.status(400).json({
      ok: false,
      configured: isN8nApiConfigured(),
      code: 'INVALID_REQUEST',
      error: 'Invalid execution ID.',
    });
    return;
  }

  try {
    const out = await getN8nExecutionDetails(idParsed.data);
    res.status(out.statusCode).json(out.body);
  } catch (err) {
    console.error(
      'Unexpected error loading n8n execution details:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    res.status(500).json({
      ok: false,
      configured: isN8nApiConfigured(),
      code: 'N8N_UNAVAILABLE',
      error: 'Unexpected server error while loading execution details.',
    });
  }
});

// J. Centralized n8n Error Trigger Intake (Secret-Protected, Deduplicated, PII-Redacted)
app.post('/api/n8n/error-logs', (req: Request, res: Response) => {
  const secret = getN8nErrorSecret();
  if (!secret) {
    res.status(503).json({
      ok: false,
      error:
        'Error log webhook secret is not configured. Set N8N_ERROR_WEBHOOK_SECRET or N8N_CALLBACK_SECRET on the server.',
    });
    return;
  }

  const provided = String(req.headers['x-webhook-secret'] || '').trim();
  if (!provided || !timingSafeEquals(secret, provided)) {
    res.status(401).json({ ok: false, error: 'Unauthorized error log webhook signature.' });
    return;
  }

  const parsed = n8nErrorTriggerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Invalid n8n error trigger payload.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const saved = recordCapturedError(parsed.data);
  res.status(saved.duplicate ? 200 : 201).json({
    ok: true,
    duplicate: saved.duplicate,
    executionId: saved.record.executionId,
    workflowName: saved.record.workflowName,
  });
});

// Inbound n8n execution event callback receiver
app.post('/api/n8n/events', (req: Request, res: Response) => {
  const secret = process.env.N8N_CALLBACK_SECRET?.trim();
  if (secret) {
    const provided = String(req.headers['x-webhook-secret'] || '');
    if (!provided || !timingSafeEquals(secret, provided)) {
      res.status(401).json({ ok: false, error: 'Unauthorized callback signature.' });
      return;
    }
  }

  const parsed = n8nEventCallbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid execution event payload.' });
    return;
  }

  recentCallbackEvents.unshift({
    ...parsed.data,
    receivedAt: new Date().toISOString(),
  });
  if (recentCallbackEvents.length > 50) {
    recentCallbackEvents.length = 50;
  }

  res.json({ ok: true, recorded: true });
});

// I. Human Support Handoff & Escalation System
app.post('/api/handoff/escalate', async (req: Request, res: Response) => {
  const parsed = handoffEscalateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Invalid escalation payload.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  // Only pass Bearer token when caller is a verified staff/admin user so the server can read
  // private `settings/business` recipients without elevated IAM credentials.
  let staffIdToken: string | undefined;
  const authHeader = String(req.headers.authorization || '').trim();
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (bearerMatch?.[1]) {
    const authCheck = await verifyVerifiedStaffOrAdminRequest(req, 'escalate conversations');
    if (authCheck.ok) {
      staffIdToken = bearerMatch[1].trim();
    }
  }

  const out = await initiateHumanHandoff({
    sessionId: parsed.data.sessionId,
    conversationId: parsed.data.conversationId,
    replyChannelId: parsed.data.replyChannelId,
    clinicName: parsed.data.clinicName,
    customerName: parsed.data.customerName,
    customerEmail: parsed.data.customerEmail,
    customerPhone: parsed.data.customerPhone,
    latestMessage: parsed.data.latestMessage,
    conversationHistory: parsed.data.conversationHistory,
    reason: parsed.data.reason,
    staffIdToken,
  });

  res.status(200).json({
    ok: true,
    ownershipMode: out.ownershipMode,
    handoffCycleId: out.handoffCycleId,
    escalationCount: out.escalationCount,
    handoffTriggered: out.handoffTriggered,
    duplicateEscalationSuppressed: out.duplicateEscalationSuppressed,
    reply: out.reply,
    escalationEmail: out.emailDispatch,
  });
});

app.post('/api/handoff/reply', async (req: Request, res: Response) => {
  const authResult = await verifyVerifiedStaffOrAdminRequest(
    req,
    'reply to human support conversations',
  );
  if (!authResult.ok) {
    res.status(authResult.statusCode).json({ ok: false, error: authResult.error });
    return;
  }

  const parsed = handoffReplySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Invalid staff reply payload.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const state = markStaffAssignedToConversation({
    sessionId: parsed.data.sessionId,
    conversationId: parsed.data.conversationId,
    replyChannelId: parsed.data.replyChannelId,
    staffUserId: authResult.uid,
  });

  res.status(200).json({
    ok: true,
    ownershipMode: state.ownershipMode,
    handoffCycleId: state.handoffCycleId,
    assignedSupportUserId: authResult.uid,
    assignedSupportEmail: authResult.email,
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/handoff/return-to-ai', async (req: Request, res: Response) => {
  const authResult = await verifyVerifiedStaffOrAdminRequest(
    req,
    'return conversations to the AI assistant',
  );
  if (!authResult.ok) {
    res.status(authResult.statusCode).json({ ok: false, error: authResult.error });
    return;
  }

  const parsed = handoffReturnToAiSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Invalid return-to-AI payload.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const state = markConversationReturnedToAi({
    sessionId: parsed.data.sessionId,
    conversationId: parsed.data.conversationId,
    replyChannelId: parsed.data.replyChannelId,
  });

  res.status(200).json({
    ok: true,
    ownershipMode: state.ownershipMode,
    escalationCount: state.escalationCount,
    handoffStatus: 'AI assistant active',
    returnedAt: new Date().toISOString(),
    returnedBy: authResult.uid,
  });
});

app.get('/api/handoff/recipients', async (req: Request, res: Response) => {
  const authResult = await verifyVerifiedStaffOrAdminRequest(
    req,
    'view human escalation recipients',
  );
  if (!authResult.ok) {
    res.status(authResult.statusCode).json({ ok: false, error: authResult.error });
    return;
  }

  const authHeader = String(req.headers.authorization || '').trim();
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  const resolved = await resolveServerEscalationRecipients(bearerMatch?.[1]?.trim());

  res.status(200).json({
    ok: true,
    recipients: resolved.emails,
    source: resolved.source,
    webhookConfigured: Boolean(getEscalationEmailWebhookUrl()),
  });
});

app.put('/api/handoff/recipients', async (req: Request, res: Response) => {
  const authResult = await verifyVerifiedAdminRequest(
    req,
    'update human escalation email recipients',
  );
  if (!authResult.ok) {
    res.status(authResult.statusCode).json({ ok: false, error: authResult.error });
    return;
  }

  const parsed = handoffRecipientsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Invalid escalation recipients payload.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const { emails, invalid } = normalizeEscalationRecipients({
    escalationEmail: parsed.data.escalationEmail,
    escalationEmails: parsed.data.escalationEmails,
  });

  if (invalid.length > 0) {
    res.status(400).json({
      ok: false,
      error: `Invalid email address(es): ${invalid.join(', ')}`,
      invalid,
    });
    return;
  }

  const saved = setConfiguredEscalationRecipients(emails);
  res.status(200).json({
    ok: true,
    recipients: saved,
    escalationEmail: saved[0] || '',
    updatedAt: new Date().toISOString(),
  });
});

export default app;
