import type {
  AppointmentBookResponse,
  AppointmentCancelResponse,
  AppointmentRescheduleResponse,
  AvailabilityResponse,
  EscalationEmailStatus,
  FollowupQueueResponse,
  FollowupStopResponse,
  IntegrationStatus,
  OwnershipMode,
  N8nAutomationLogsResponse,
  N8nExecutionDetailResponse,
  N8nLeadIntakeResponse,
  PublicSettings,
  TimeProposalDecision,
  TimeProposalDecisionResponse,
  TimeProposalsListResponse,
  WebhookMode,
} from '../types';

export interface SubmitLeadIntakeRequest {
  leadId: string;
  source: string;
  fullName: string;
  email: string;
  phone: string;
  category?: string;
  service: string;
  message: string;
  preferredDate: string;
  preferredTime: string;
  timezone: string;
  doctorId?: string;
  doctorName?: string;
  appointmentStatus?: 'requested';
  bookingConfirmed?: false;
  mode: WebhookMode;
  skipDuplicateCheck?: boolean;
}

function cleanOptionalText(value: string | undefined | null): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed.toLowerCase() === 'undefined' || trimmed.toLowerCase() === 'null') {
    return '';
  }
  return trimmed;
}

export async function submitLeadToN8n(
  payload: SubmitLeadIntakeRequest,
): Promise<N8nLeadIntakeResponse> {
  const normalizedBody = {
    leadId: cleanOptionalText(payload.leadId),
    source: cleanOptionalText(payload.source) || 'website',
    fullName: cleanOptionalText(payload.fullName),
    email: cleanOptionalText(payload.email),
    phone: cleanOptionalText(payload.phone),
    category: cleanOptionalText(payload.category),
    service: cleanOptionalText(payload.service),
    doctorId: cleanOptionalText(payload.doctorId),
    doctorName: cleanOptionalText(payload.doctorName),
    message: cleanOptionalText(payload.message),
    preferredDate: cleanOptionalText(payload.preferredDate),
    preferredTime: cleanOptionalText(payload.preferredTime),
    timezone: cleanOptionalText(payload.timezone) || 'America/New_York',
    appointmentStatus: 'requested' as const,
    bookingConfirmed: false as const,
    mode: payload.mode,
    ...(payload.skipDuplicateCheck ? { skipDuplicateCheck: true } : {}),
  };

  const response = await fetch('/api/n8n/lead-intake', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(normalizedBody),
  });

  const data = (await response.json()) as N8nLeadIntakeResponse & { error?: string };
  if (!response.ok && !data.executionId) {
    throw new Error(data.error || `Request failed with HTTP ${response.status}`);
  }
  return data;
}

export async function checkAppointmentAvailability(
  payload: {
    startAt: string;
    endAt: string;
    timezone: string;
    customerName: string;
    service: string;
    doctorId?: string;
    doctorName?: string;
  },
  options?: { signal?: AbortSignal },
): Promise<AvailabilityResponse> {
  const response = await fetch('/api/calendar/availability', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: options?.signal,
  });

  const rawText = await response.text();
  let parsed: unknown = null;
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error(
        'We received an invalid response while checking live calendar availability.',
      );
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(
      response.ok
        ? 'We received an invalid response while checking live calendar availability.'
        : `Unable to verify live calendar availability right now (HTTP ${response.status}).`,
    );
  }

  const data = parsed as Partial<AvailabilityResponse> & { error?: string };
  if (!response.ok && !data.executionId) {
    throw new Error(
      typeof data.error === 'string' && data.error.trim()
        ? data.error.trim()
        : `Unable to verify live calendar availability right now (HTTP ${response.status}).`,
    );
  }

  if (typeof data.ok !== 'boolean' || typeof data.available !== 'boolean') {
    throw new Error(
      'We received an invalid response while checking live calendar availability.',
    );
  }

  return data as AvailabilityResponse;
}

export async function fetchDoctorCalendarMappings(idToken: string): Promise<
  Array<{
    key: string;
    defaultDoctorId: string;
    canonicalDoctorId: string;
    doctorName: string;
    calendarId: string;
    aliases: string[];
    colorKey?: string;
  }>
> {
  const response = await fetch('/api/calendar/doctor-mappings', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = (await response.json()) as {
    ok?: boolean;
    error?: string;
    mappings?: Array<{
      key: string;
      defaultDoctorId: string;
      canonicalDoctorId: string;
      doctorName: string;
      calendarId: string;
      aliases: string[];
      colorKey?: string;
    }>;
  };
  if (!response.ok || !Array.isArray(data.mappings)) {
    throw new Error(data.error || `Failed to load doctor calendar mappings (HTTP ${response.status})`);
  }
  return data.mappings;
}

export async function bookAppointmentViaN8n(payload: {
  leadId: string;
  fullName: string;
  email: string;
  phone: string;
  service: string;
  notes: string;
  startAt: string;
  endAt: string;
  timezone: string;
  source: string;
  doctorId?: string;
  doctorName?: string;
}): Promise<AppointmentBookResponse> {
  const response = await fetch('/api/appointments/book', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await response.json()) as AppointmentBookResponse & { error?: string };
  if (!response.ok && !data.executionId) {
    throw new Error(data.error || `Booking failed (HTTP ${response.status})`);
  }
  return data;
}

export async function rescheduleAppointmentViaN8n(
  idToken: string,
  payload: {
    appointmentId: string;
    leadId?: string;
    doctorId?: string;
    doctorName?: string;
    calendarId?: string;
    calendarEventId: string;
    requestId?: string;
    startAt: string;
    endAt: string;
    timezone: string;
    fullName: string;
    email: string;
    phone?: string;
    service?: string;
    notes?: string;
  },
): Promise<AppointmentRescheduleResponse> {
  const response = await fetch('/api/appointments/reschedule', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => ({}))) as AppointmentRescheduleResponse & {
    error?: string;
  };
  if (!response.ok && !data.message && !data.error) {
    throw new Error(`Reschedule failed (HTTP ${response.status})`);
  }
  return {
    ...data,
    ok: Boolean(response.ok && data.ok),
    calendarUpdated: Boolean(data.calendarUpdated),
    emailSent: Boolean(data.emailSent),
    appointmentId: data.appointmentId || payload.appointmentId,
    calendarEventId: data.calendarEventId || payload.calendarEventId,
    message: data.message || data.error || `Reschedule failed (HTTP ${response.status})`,
    httpStatus: data.httpStatus ?? response.status,
  };
}

export async function cancelAppointmentViaN8n(
  idToken: string,
  payload: {
    appointmentId: string;
    leadId?: string;
    doctorId?: string;
    doctorName?: string;
    calendarId?: string;
    calendarEventId: string;
    requestId?: string;
    cancellationReason: string;
    reason?: string;
    fullName: string;
    email: string;
    phone?: string;
    service?: string;
    startAt?: string;
    endAt?: string;
    timezone?: string;
  },
): Promise<AppointmentCancelResponse> {
  const response = await fetch('/api/appointments/cancel', {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => ({}))) as AppointmentCancelResponse & {
    error?: string;
  };
  if (!response.ok && !data.message && !data.error) {
    throw new Error(`Cancellation failed (HTTP ${response.status})`);
  }
  return {
    ...data,
    ok: Boolean(response.ok && data.ok),
    cancelled: Boolean(data.cancelled),
    alreadyCancelled: Boolean(data.alreadyCancelled),
    calendarUpdated: Boolean(data.calendarUpdated),
    emailSent: Boolean(data.emailSent),
    appointmentId: data.appointmentId || payload.appointmentId,
    calendarEventId: data.calendarEventId || payload.calendarEventId,
    message: data.message || data.error || `Cancellation failed (HTTP ${response.status})`,
    httpStatus: data.httpStatus ?? response.status,
  };
}

export async function queueFollowupViaN8n(payload: {
  leadId: string;
  email: string;
  firstName: string;
  service: string;
  appointmentStatus: string;
  followupConsent: boolean;
}): Promise<FollowupQueueResponse> {
  const response = await fetch('/api/followups/queue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await response.json()) as FollowupQueueResponse & { error?: string };
  if (!response.ok && !data.executionId) {
    throw new Error(data.error || `Follow-up queue failed (HTTP ${response.status})`);
  }
  return data;
}

export async function stopFollowupViaN8n(payload: {
  leadId: string;
  optedOut?: boolean;
}): Promise<FollowupStopResponse> {
  const response = await fetch('/api/followups/stop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ leadId: payload.leadId, optedOut: payload.optedOut ?? true }),
  });
  const data = (await response.json()) as FollowupStopResponse & { error?: string };
  if (!response.ok && !data.executionId) {
    throw new Error(data.error || `Stop follow-up failed (HTTP ${response.status})`);
  }
  return data;
}

export interface AiChatCustomerInfo {
  fullName: string;
  email: string;
  phone: string;
  service: string;
  preferredDate: string;
  preferredTime: string;
  timezone: string;
}

export interface EscalationEmailDispatchSummary {
  eventId: string;
  conversationId: string;
  handoffCycleId: string;
  recipients: string[];
  recipientSource: 'admin_sync' | 'firestore' | 'env' | 'none';
  configured: boolean;
  emailSent: boolean;
  emailStatus: EscalationEmailStatus;
  httpStatus: number;
  executionId: string;
  createdAt: string;
  sentAt: string;
  error: string;
  duplicateSuppressed: boolean;
}

export interface AiChatResponse {
  ok: boolean;
  success: boolean;
  provider?: string;
  executionId?: string;
  httpStatus?: number;
  sessionId: string;
  leadId: string;
  reply: string;
  intent: string;
  leadQualified: boolean;
  appointmentRequested: boolean;
  bookingConfirmed: boolean;
  appointmentStatus: string;
  calendarEventId: string;
  calendarEventUrl: string;
  customer: AiChatCustomerInfo;
  nextAction: string;
  readyToBook: boolean;
  shouldEscalate: boolean;
  escalatedReason: string;
  suggestedFollowUp: string;
  errorDetails?: string;
  ownershipMode?: OwnershipMode;
  aiSuppressed?: boolean;
  handoffTriggered?: boolean;
  handoffCycleId?: string;
  escalationCount?: number;
  handoffStatus?: string;
  escalationEmail?: EscalationEmailDispatchSummary | null;
}

export interface AiAgentChatRequest {
  sessionId: string;
  conversationId?: string;
  replyChannelId?: string;
  ownershipMode?: OwnershipMode;
  leadId: string;
  message: string;
  customer: {
    fullName: string;
    email: string;
    phone: string;
    service: string;
  };
  timezone: string;
  appointmentDurationMinutes: number;
  knowledgeBase: PublicSettings;
  conversationHistory: Array<{ role: 'customer' | 'assistant' | 'staff'; text: string }>;
  provider?: 'n8n' | 'gemini-server';
}

export async function sendAiAgentMessage(
  payload: AiAgentChatRequest,
): Promise<AiChatResponse> {
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId: payload.sessionId,
      ...(payload.conversationId ? { conversationId: payload.conversationId } : {}),
      ...(payload.replyChannelId ? { replyChannelId: payload.replyChannelId } : {}),
      ...(payload.ownershipMode ? { ownershipMode: payload.ownershipMode } : {}),
      leadId: payload.leadId,
      message: payload.message,
      customer: payload.customer,
      timezone: payload.timezone,
      provider: payload.provider || 'n8n',
      businessContext: {
        businessName: payload.knowledgeBase.businessName,
        services: payload.knowledgeBase.services.map((s) => ({
          name: s.name,
          duration: s.duration,
          priceLabel: s.priceLabel,
          description: s.description,
        })),
        appointmentDurationMinutes: payload.appointmentDurationMinutes || 60,
      },
      conversationHistory: payload.conversationHistory.slice(-30).map((m) => ({
        role: m.role,
        text: m.text,
      })),
    }),
  });

  const data = (await response.json()) as AiChatResponse & { error?: string };
  if (!response.ok || data.success === false) {
    throw new Error(data.error || 'Unable to reach AI booking assistant.');
  }
  return data;
}

export async function sendAiChatMessage(
  messages: Array<{ role: 'customer' | 'assistant' | 'staff'; text: string }>,
  knowledgeBase: PublicSettings,
  options?: {
    sessionId?: string;
    conversationId?: string;
    replyChannelId?: string;
    ownershipMode?: OwnershipMode;
    leadId?: string;
    customer?: { fullName: string; email: string; phone: string; service: string };
    timezone?: string;
    appointmentDurationMinutes?: number;
  },
): Promise<AiChatResponse> {
  const trimmed = messages.slice(-30);
  const latest = trimmed[trimmed.length - 1]?.text || '';
  const history = trimmed.slice(0, -1);
  return sendAiAgentMessage({
    sessionId: options?.sessionId || `sess_staff_${Date.now()}`,
    conversationId: options?.conversationId,
    replyChannelId: options?.replyChannelId,
    ownershipMode: options?.ownershipMode,
    leadId: options?.leadId || '',
    message: latest,
    customer: options?.customer || {
      fullName: '',
      email: '',
      phone: '',
      service: knowledgeBase.services[0]?.name || '',
    },
    timezone: options?.timezone || knowledgeBase.defaultTimezone || 'America/New_York',
    appointmentDurationMinutes: options?.appointmentDurationMinutes || 60,
    knowledgeBase,
    conversationHistory: history,
    provider: 'n8n',
  });
}

export interface DoctorOnboardingRequest {
  event: 'doctor_created' | 'doctor_credentials_updated';
  clinicName: string;
  doctorId: string;
  doctorName: string;
  title: string;
  specialty: string;
  bio: string;
  email: string;
  username: string;
  portalUrl: string;
  mode?: 'production' | 'test';
  sentAt?: string;
}

export interface DoctorOnboardingResponse {
  success: boolean;
  emailSent: boolean;
  doctorId?: string;
  httpStatus?: number;
  executionId?: string;
  endpointType?: 'production' | 'test';
  message?: string;
  error?: string;
}

export async function sendDoctorOnboardingToN8n(
  payload: DoctorOnboardingRequest,
  idToken: string,
): Promise<DoctorOnboardingResponse> {
  const response = await fetch('/api/n8n/doctor-onboarding', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      event: payload.event,
      clinicName: payload.clinicName,
      doctorId: payload.doctorId,
      doctorName: payload.doctorName,
      title: payload.title,
      specialty: payload.specialty,
      bio: payload.bio,
      email: payload.email,
      username: payload.username,
      portalUrl: payload.portalUrl,
      mode: payload.mode || 'production',
      sentAt: payload.sentAt || new Date().toISOString(),
    }),
  });

  const data = (await response.json().catch(() => ({}))) as DoctorOnboardingResponse;
  return {
    success: Boolean(response.ok && data.success && data.emailSent),
    emailSent: Boolean(response.ok && data.emailSent),
    doctorId: data.doctorId || payload.doctorId,
    httpStatus: data.httpStatus ?? response.status,
    executionId: data.executionId,
    endpointType: data.endpointType || payload.mode || 'production',
    message: data.message,
    error:
      data.error ||
      (!response.ok ? `Request failed with HTTP ${response.status}` : undefined),
  };
}

export async function fetchIntegrationStatus(): Promise<IntegrationStatus> {
  const response = await fetch('/api/integrations/status');
  if (!response.ok) {
    throw new Error(`Unable to fetch integration status (HTTP ${response.status})`);
  }
  return (await response.json()) as IntegrationStatus;
}

export async function fetchAdminTimeProposals(
  idToken: string,
): Promise<TimeProposalsListResponse> {
  const response = await fetch('/api/admin/time-proposals', {
    method: 'GET',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      'Cache-Control': 'no-cache',
      Authorization: `Bearer ${idToken}`,
    },
  });

  const rawText = await response.text();
  let parseFailed = false;
  let data: Partial<TimeProposalsListResponse> = {};
  if (rawText.trim()) {
    try {
      const parsed: unknown = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        data = parsed as Partial<TimeProposalsListResponse>;
      } else {
        parseFailed = true;
      }
    } catch {
      parseFailed = true;
    }
  } else {
    parseFailed = true;
  }

  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      configured: data.configured ?? true,
      code: 'UNAUTHORIZED',
      httpStatus: response.status,
      proposals: [],
      diagnostics: data.diagnostics,
      error: data.error || 'Only verified administrators can view appointment time proposals.',
    };
  }
  if (data.code === 'NOT_CONFIGURED' || data.code === 'INVALID_CONFIG' || data.configured === false) {
    return {
      ok: false,
      configured: false,
      code: data.code || 'NOT_CONFIGURED',
      httpStatus: response.status,
      proposals: [],
      diagnostics: data.diagnostics,
      error: data.error || 'Appointment Time Proposals integration is not configured yet.',
    };
  }
  if (!response.ok || parseFailed || data.ok === false || !Array.isArray(data.proposals)) {
    return {
      ok: false,
      configured: data.configured ?? true,
      code: data.code || 'N8N_UNAVAILABLE',
      httpStatus: response.status,
      proposals: [],
      diagnostics: data.diagnostics,
      error:
        data.error ||
        (parseFailed
          ? `Server returned an invalid response while loading proposals (HTTP ${response.status}).`
          : !Array.isArray(data.proposals)
            ? 'Server response did not include a proposals array.'
            : `Failed to load proposals (HTTP ${response.status}).`),
    };
  }
  return {
    ok: true,
    configured: true,
    executionId: data.executionId,
    httpStatus: data.httpStatus ?? response.status,
    proposals: data.proposals,
    diagnostics: data.diagnostics,
  };
}

export async function submitAdminTimeProposalDecision(
  proposalId: string,
  decision: TimeProposalDecision,
  idToken: string,
): Promise<TimeProposalDecisionResponse> {
  const response = await fetch(
    `/api/admin/time-proposals/${encodeURIComponent(proposalId)}/decision`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        proposalId,
        decision,
      }),
    },
  );

  const data = (await response.json().catch(() => ({}))) as Partial<TimeProposalDecisionResponse>;
  return {
    ok: Boolean(response.ok && data.ok !== false),
    configured: data.configured ?? true,
    partialSuccess: Boolean(data.partialSuccess),
    code:
      data.code ||
      (response.status === 401 || response.status === 403 ? 'UNAUTHORIZED' : undefined),
    executionId: data.executionId,
    httpStatus: data.httpStatus ?? response.status,
    proposalId: data.proposalId || proposalId,
    status: data.status,
    calendarUpdated: Boolean(data.calendarUpdated),
    emailSent: Boolean(data.emailSent),
    ...(data.originalAppointmentPreserved !== undefined
      ? { originalAppointmentPreserved: Boolean(data.originalAppointmentPreserved) }
      : {}),
    ...(data.calendarEventId ? { calendarEventId: data.calendarEventId } : {}),
    ...(data.calendarEventUrl ? { calendarEventUrl: data.calendarEventUrl } : {}),
    ...(data.updatedStart ? { updatedStart: data.updatedStart } : {}),
    ...(data.updatedEnd ? { updatedEnd: data.updatedEnd } : {}),
    ...(data.failedNode ? { failedNode: data.failedNode } : {}),
    ...(data.googleApiError ? { googleApiError: data.googleApiError } : {}),
    message: data.message,
    warning: data.warning,
    error:
      data.error ||
      (!response.ok ? `Request failed with HTTP ${response.status}.` : undefined),
  };
}

export async function fetchAdminAutomationLogs(
  idToken: string,
  params: {
    limit?: number;
    cursor?: string;
    workflowId?: string;
    workflowName?: string;
    status?: 'all' | 'success' | 'error' | 'running' | 'waiting' | 'canceled';
    startDate?: string;
    endDate?: string;
  } = {},
): Promise<N8nAutomationLogsResponse> {
  const qs = new URLSearchParams();
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.cursor) qs.set('cursor', params.cursor);
  if (params.workflowId) qs.set('workflowId', params.workflowId);
  if (params.workflowName) qs.set('workflowName', params.workflowName);
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);

  const query = qs.toString();
  const response = await fetch(`/api/admin/automation-logs${query ? `?${query}` : ''}`, {
    method: 'GET',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      'Cache-Control': 'no-cache',
      Authorization: `Bearer ${idToken}`,
    },
  });

  const data = (await response.json().catch(() => ({}))) as Partial<N8nAutomationLogsResponse>;
  const emptySummary = {
    total: 0,
    successful: 0,
    failed: 0,
    running: 0,
    waiting: 0,
    successRate: null,
  };
  return {
    ok: Boolean(response.ok && data.ok !== false),
    configured: data.configured ?? response.status !== 503,
    code:
      data.code ||
      (response.status === 401 || response.status === 403 ? 'UNAUTHORIZED' : undefined),
    summary: data.summary || emptySummary,
    executions: Array.isArray(data.executions) ? data.executions : [],
    capturedErrors: Array.isArray(data.capturedErrors) ? data.capturedErrors : [],
    workflows: Array.isArray(data.workflows) ? data.workflows : [],
    pagination: data.pagination || {
      limit: params.limit || 25,
      nextCursor: null,
      hasMore: false,
      totalCount: 0,
    },
    unresolvedWorkflows: Array.isArray(data.unresolvedWorkflows) ? data.unresolvedWorkflows : [],
    error:
      data.error ||
      (!response.ok ? `Failed to load automation logs (HTTP ${response.status}).` : undefined),
  };
}

export async function fetchAdminExecutionDetail(
  executionId: string,
  idToken: string,
): Promise<N8nExecutionDetailResponse> {
  const response = await fetch(
    `/api/admin/automation-logs/${encodeURIComponent(executionId)}`,
    {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache',
        Authorization: `Bearer ${idToken}`,
      },
    },
  );
  const data = (await response.json().catch(() => ({}))) as Partial<N8nExecutionDetailResponse>;
  return {
    ok: Boolean(response.ok && data.ok !== false),
    configured: data.configured ?? true,
    code:
      data.code ||
      (response.status === 401 || response.status === 403 ? 'UNAUTHORIZED' : undefined),
    execution: data.execution,
    error:
      data.error ||
      (!response.ok ? `Failed to load execution details (HTTP ${response.status}).` : undefined),
  };
}

// ---------- Human Support Handoff & Escalation API ----------

export interface HandoffEscalateResponse {
  ok: boolean;
  ownershipMode: OwnershipMode;
  handoffCycleId: string;
  escalationCount: number;
  handoffTriggered: boolean;
  duplicateEscalationSuppressed: boolean;
  reply: string;
  escalationEmail: EscalationEmailDispatchSummary | null;
  error?: string;
}

export async function escalateConversationViaApi(
  payload: {
    conversationId: string;
    sessionId: string;
    replyChannelId?: string;
    clinicName: string;
    customerName: string;
    customerEmail: string;
    customerPhone?: string;
    latestMessage: string;
    reason?: string;
    conversationHistory: Array<{ role: 'customer' | 'assistant' | 'staff'; text: string; timestamp?: string }>;
  },
  idToken?: string,
): Promise<HandoffEscalateResponse> {
  const response = await fetch('/api/handoff/escalate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => ({}))) as HandoffEscalateResponse;
  if (!response.ok || !data.ok) {
    throw new Error(data.error || 'Unable to escalate conversation to human support.');
  }
  return data;
}

export async function notifyStaffHandoffReply(
  payload: {
    conversationId: string;
    sessionId: string;
    replyChannelId?: string;
    message: string;
  },
  idToken: string,
): Promise<{
  ok: boolean;
  ownershipMode: OwnershipMode;
  handoffCycleId: string;
  assignedSupportUserId: string;
  assignedSupportEmail: string;
  timestamp: string;
}> {
  const response = await fetch('/api/handoff/reply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    ownershipMode: OwnershipMode;
    handoffCycleId: string;
    assignedSupportUserId: string;
    assignedSupportEmail: string;
    timestamp: string;
  };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || 'Unable to record staff reply on the server.');
  }
  return { ...data, ok: true };
}

export async function returnConversationToAiViaApi(
  payload: {
    conversationId: string;
    sessionId: string;
    replyChannelId?: string;
  },
  idToken: string,
): Promise<{
  ok: boolean;
  ownershipMode: OwnershipMode;
  escalationCount: number;
  handoffStatus: string;
  returnedAt: string;
  returnedBy: string;
}> {
  const response = await fetch('/api/handoff/return-to-ai', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    ownershipMode: OwnershipMode;
    escalationCount: number;
    handoffStatus: string;
    returnedAt: string;
    returnedBy: string;
  };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || 'Unable to return conversation to AI Assistant.');
  }
  return { ...data, ok: true };
}

export async function fetchServerEscalationRecipients(
  idToken: string,
): Promise<{
  ok: boolean;
  recipients: string[];
  source: string;
  webhookConfigured: boolean;
}> {
  const response = await fetch('/api/handoff/recipients', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    recipients?: string[];
    source?: string;
    webhookConfigured?: boolean;
    error?: string;
  };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || 'Unable to load escalation recipients.');
  }
  return {
    ok: true,
    recipients: Array.isArray(data.recipients) ? data.recipients : [],
    source: data.source || 'none',
    webhookConfigured: Boolean(data.webhookConfigured),
  };
}

export async function syncEscalationRecipientsToServer(
  payload: { escalationEmail?: string; escalationEmails: string[] },
  idToken: string,
): Promise<{
  ok: boolean;
  recipients: string[];
  escalationEmail: string;
  updatedAt: string;
}> {
  const response = await fetch('/api/handoff/recipients', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    recipients?: string[];
    escalationEmail?: string;
    updatedAt?: string;
    error?: string;
  };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || 'Unable to sync escalation recipients to server.');
  }
  return {
    ok: true,
    recipients: Array.isArray(data.recipients) ? data.recipients : [],
    escalationEmail: data.escalationEmail || '',
    updatedAt: data.updatedAt || new Date().toISOString(),
  };
}
