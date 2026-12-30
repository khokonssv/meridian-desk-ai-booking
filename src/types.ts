export type LeadStatus =
  | 'New'
  | 'Contacted'
  | 'Qualified'
  | 'Appointment Requested'
  | 'Booked'
  | 'Lost';

export type AppointmentStatus =
  | 'Requested'
  | 'Pending Confirmation'
  | 'Confirmed'
  | 'Rescheduled'
  | 'Cancelled'
  | 'Completed'
  | 'No-show';

export type FollowupStatus =
  | 'Scheduled'
  | 'Pending'
  | 'Sent'
  | 'Paused'
  | 'Opted Out'
  | 'Completed';

export type AutomationStatus = 'Success' | 'Pending' | 'Failed';

export type UserRole = 'admin' | 'manager' | 'staff' | 'doctor';

export type WebhookMode = 'test' | 'production';

export type NavSection =
  | 'dashboard'
  | 'doctors'
  | 'leads'
  | 'appointments'
  | 'time-proposals'
  | 'conversations'
  | 'followups'
  | 'calendar'
  | 'automation-logs'
  | 'settings';

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  doctorId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LeadRecord {
  leadId: string;
  fullName: string;
  email: string;
  phone: string;
  service: string;
  message: string;
  preferredDate: string;
  preferredTime: string;
  timezone: string;
  source: string;
  status: LeadStatus;
  hubspotSynced: boolean;
  acknowledgementEmailSent: boolean;
  webhookMode: 'production' | 'test' | 'manual';
  webhookStatus: AutomationStatus;
  followUpOptOut: boolean;
  followupConsent: boolean;
  followupQueueStatus: 'none' | 'queued' | 'stopped' | 'failed' | 'blocked';
  notes: string;
  lastContactedAt: string;
  doctorId?: string;
  doctorName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppointmentRecord {
  appointmentId: string;
  leadId: string;
  fullName: string;
  email: string;
  phone: string;
  service: string;
  preferredDate: string;
  preferredTime: string;
  timezone: string;
  startAt: string;
  endAt: string;
  calendarId?: string;
  calendarEventId: string;
  calendarEventUrl: string;
  needsCalendarReview?: boolean;
  status: AppointmentStatus;
  bookingConfirmed: boolean;
  notes: string;
  doctorId?: string;
  doctorName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DoctorWorkingHour {
  day: string;
  open: string;
  close: string;
  closed: boolean;
}

export interface DoctorRecord {
  doctorId: string;
  name: string;
  title: string;
  specialty: string;
  qualification: string;
  bio: string;
  active: boolean;
  slotDurationMinutes: number;
  consultationFeeNote: string;
  services: string[];
  categories?: string[];
  photoUrl?: string;
  workingHours: DoctorWorkingHour[];
  linkedUid: string;
  loginEmail?: string;
  googleCalendarId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DoctorSlotStatus = 'booked' | 'requested' | 'blocked';

export interface DoctorSlotRecord {
  slotId: string;
  doctorId: string;
  date: string;
  startAt: string;
  endAt: string;
  status: DoctorSlotStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DoctorMessageCategory =
  | 'Patient Update'
  | 'Follow-up Request'
  | 'Reschedule Request'
  | 'Lab / Referral'
  | 'General Note';

export type DoctorMessageStatus = 'Sent' | 'Read' | 'Completed';

export interface DoctorMessageRecord {
  messageId: string;
  doctorId: string;
  doctorName: string;
  senderRole: 'staff' | 'doctor';
  senderUid: string;
  senderName: string;
  category: DoctorMessageCategory;
  subject: string;
  body: string;
  patientName: string;
  appointmentId: string;
  leadId: string;
  status: DoctorMessageStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type OwnershipMode = 'AI' | 'HUMAN';
export type SenderType = 'CUSTOMER' | 'AI' | 'HUMAN';
export type EscalationEmailStatus =
  | 'none'
  | 'pending'
  | 'sent'
  | 'failed'
  | 'unconfigured'
  | 'no_recipients';

export interface ChatMessage {
  id: string;
  role: 'customer' | 'assistant' | 'staff';
  text: string;
  timestamp: string;
  senderType?: SenderType;
  senderId?: string;
  senderName?: string;
}

export interface ConversationMessageRecord {
  messageId: string;
  conversationId: string;
  sessionId: string;
  senderType: SenderType;
  senderId: string;
  senderName: string;
  message: string;
  replyChannelId?: string;
  handoffCycleId?: string;
  handoffSignal?: 'none' | 'ESCALATE_TO_HUMAN';
  createdAt?: unknown;
}

export interface EscalationEventRecord {
  eventId: string;
  conversationId: string;
  sessionId: string;
  handoffCycleId: string;
  replyChannelId?: string;
  recipients: string[];
  recipientCount?: number;
  escalationCount?: number;
  emailStatus: EscalationEmailStatus;
  reason: string;
  sentAt?: string;
  error?: string;
  createdAt?: unknown;
}

export interface ConversationRecord {
  conversationId: string;
  leadId: string;
  customerName: string;
  customerEmail: string;
  messages: ChatMessage[];
  intent: string;
  readyToBook: boolean;
  shouldEscalate: boolean;
  escalatedReason: string;
  status: 'Active' | 'Qualified' | 'Escalated' | 'Closed';
  source: string;
  sessionId?: string;
  customerPhone?: string;
  service?: string;
  preferredDate?: string;
  preferredTime?: string;
  timezone?: string;
  leadQualified?: boolean;
  appointmentRequested?: boolean;
  bookingConfirmed?: boolean;
  appointmentStatus?: string;
  calendarEventId?: string;
  calendarEventUrl?: string;
  nextAction?: string;
  followupConsent?: boolean;
  followupStatus?: string;
  optedOut?: boolean;
  replyChannelId?: string;
  ownershipMode?: OwnershipMode;
  assignedSupportUserId?: string;
  assignedSupportName?: string;
  handoffStatus?: string;
  lastMessageAt?: string;
  lastEscalationAt?: string;
  escalationCount?: number;
  currentHandoffCycleId?: string;
  escalationEmailStatus?: EscalationEmailStatus;
  escalationEmailError?: string;
  lastEscalationEventId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveReplyMessage {
  id: string;
  role: 'staff';
  text: string;
  timestamp: string;
  senderName?: string;
}

export interface LiveReplyRecord {
  channelId: string;
  messages: LiveReplyMessage[];
  ownershipMode?: OwnershipMode;
  handoffStatus?: string;
  conversationId?: string;
  sessionId?: string;
  handoffCycleId?: string;
  escalationCount?: number;
  escalationEmailStatus?: EscalationEmailStatus;
  assignedSupportName?: string;
  updatedAt?: unknown;
}

export interface FollowupRecord {
  followupId: string;
  leadId: string;
  leadName: string;
  leadEmail: string;
  stepLabel: string;
  scheduledAt: string;
  status: FollowupStatus;
  channel: 'Email' | 'Phone' | 'Manual Note';
  message: string;
  optOut: boolean;
  sentAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AutomationLogRecord {
  executionId: string;
  workflowName: string;
  leadId: string;
  status: AutomationStatus;
  responseMessage: string;
  errorDetails: string;
  payloadSummary: string;
  httpStatus: number;
  endpointType: 'production' | 'test' | 'unconfigured';
  createdAt?: unknown;
}

export interface ServiceItem {
  id: string;
  name: string;
  duration: string;
  priceLabel: string;
  description: string;
}

export interface BusinessHourItem {
  day: string;
  open: string;
  close: string;
  closed: boolean;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface PublicSettings {
  businessName: string;
  description: string;
  locations: string[];
  defaultTimezone: string;
  assistantName: string;
  assistantTone: string;
  bookingPolicy: string;
  cancellationPolicy: string;
  services: ServiceItem[];
  businessHours: BusinessHourItem[];
  faqs: FaqItem[];
  updatedAt?: unknown;
}

export interface BusinessSettings {
  n8nMode: WebhookMode;
  escalationEmail: string;
  escalationEmails?: string[];
  hubspotStatusNote: string;
  emailAlerts: boolean;
  escalationAlerts: boolean;
  dailyDigest: boolean;
  followUpSequenceEnabled: boolean;
  updatedAt?: unknown;
}

export interface IntegrationStatus {
  geminiConfigured: boolean;
  n8nAiChatWebhookConfigured: boolean;
  n8nAiChatWebhookUrl: string;
  n8nEscalationEmailConfigured?: boolean;
  n8nEscalationEmailUrl?: string;
  n8nLeadIntakeConfigured: boolean;
  n8nProductionUrl: string;
  n8nTestUrl: string;
  n8nAvailabilityUrl: string;
  n8nAppointmentBookUrl: string;
  n8nAppointmentRescheduleUrl?: string;
  n8nAppointmentCancelUrl?: string;
  n8nFollowupQueueUrl: string;
  n8nFollowupStopUrl: string;
  n8nAuthHeaderConfigured: boolean;
  n8nCallbackSecretConfigured: boolean;
  followupWebhookConfigured: boolean;
  calendarAvailabilityConfigured: boolean;
  calendarBookConfigured: boolean;
  calendarRescheduleConfigured: boolean;
  calendarCancelConfigured: boolean;
  doctorCalendarsConfigured?: boolean;
  doctorCalendarsCount?: number;
  hubspotNote: string;
  recentCallbackEvents: Array<{
    executionId: string;
    workflowName: string;
    leadId: string;
    status: AutomationStatus;
    responseMessage: string;
    receivedAt: string;
  }>;
  n8nProposalListConfigured?: boolean;
  n8nProposalDecisionConfigured?: boolean;
  n8nProposalApiTokenConfigured?: boolean;
  n8nApiConfigured?: boolean;
  n8nBaseUrlConfigured?: boolean;
  n8nErrorSecretConfigured?: boolean;
}

export interface AvailabilityResponse {
  ok: boolean;
  available: boolean;
  status: string;
  code?: string;
  doctorId?: string;
  canonicalDoctorId?: string;
  doctorName?: string;
  calendarId?: string;
  startAt: string;
  endAt: string;
  bookingConfirmed: false;
  message: string;
  errorDetails?: string;
  executionId: string;
  httpStatus: number;
}

export interface AppointmentBookResponse {
  ok: boolean;
  duplicate: boolean;
  unavailable: boolean;
  bookingConfirmed: boolean;
  partialSuccess?: boolean;
  emailSent?: boolean;
  emailError?: string;
  warning?: string;
  code?: string;
  appointmentStatus: string;
  leadId: string;
  doctorId?: string;
  canonicalDoctorId?: string;
  doctorName?: string;
  calendarId?: string;
  calendarEventId: string;
  calendarEventUrl: string;
  message: string;
  errorDetails?: string;
  executionId: string;
  httpStatus: number;
}

export interface AppointmentRescheduleResponse {
  ok: boolean;
  calendarUpdated: boolean;
  emailSent: boolean;
  partialSuccess?: boolean;
  emailError?: string;
  warning?: string;
  code?: string;
  requestId?: string;
  appointmentId: string;
  doctorId?: string;
  doctorName?: string;
  calendarId?: string;
  calendarEventId: string;
  calendarEventUrl?: string;
  startAt?: string;
  endAt?: string;
  originalAppointmentPreserved?: boolean;
  message: string;
  errorDetails?: string;
  executionId?: string;
  httpStatus?: number;
}

export interface AppointmentCancelResponse {
  ok: boolean;
  cancelled: boolean;
  alreadyCancelled: boolean;
  calendarUpdated: boolean;
  emailSent: boolean;
  partialSuccess?: boolean;
  emailError?: string;
  warning?: string;
  code?: string;
  requestId?: string;
  appointmentId: string;
  doctorId?: string;
  doctorName?: string;
  calendarId?: string;
  calendarEventId: string;
  originalAppointmentPreserved?: boolean;
  message: string;
  errorDetails?: string;
  executionId?: string;
  httpStatus?: number;
}

export interface FollowupQueueResponse {
  ok: boolean;
  queued: boolean;
  leadId: string;
  status: string;
  message: string;
  errorDetails?: string;
  executionId: string;
  httpStatus: number;
}

export interface FollowupStopResponse {
  ok: boolean;
  stopped: boolean;
  leadId: string;
  optedOut: boolean;
  message: string;
  errorDetails?: string;
  executionId: string;
  httpStatus: number;
}

export interface N8nLeadIntakePayload {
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

export interface N8nLeadIntakeResponse {
  ok: boolean;
  executionId: string;
  endpointType: 'production' | 'test';
  endpointUrl: string;
  httpStatus: number;
  crmSaved: boolean;
  acknowledgementEmailSent: boolean;
  leadId: string;
  appointmentStatus: 'requested';
  bookingConfirmed: false;
  message: string;
  errorDetails: string;
  rawResponse?: unknown;
  duplicate?: boolean;
}

export type TimeProposalStatus = 'pending' | 'accepted' | 'rejected' | 'needs_review';
export type TimeProposalDecision = 'accept' | 'reject';

export type TimeProposalErrorCode =
  | 'NOT_CONFIGURED'
  | 'INVALID_CONFIG'
  | 'INVALID_REQUEST'
  | 'NOT_FOUND'
  | 'UNAUTHORIZED'
  | 'ALREADY_PROCESSED'
  | 'ALREADY_PROCESSING'
  | 'CALENDAR_UPDATE_FAILED'
  | 'INVALID_CALENDAR_ID'
  | 'DATE_CONFLICT'
  | 'EMAIL_FAILED'
  | 'N8N_UNAVAILABLE';

export interface TimeProposalRecord {
  id: string;
  leadId: string;
  customerName: string;
  customerEmail: string;
  phone: string;
  service: string;
  originalStart: string;
  originalEnd: string;
  proposedStart: string;
  proposedEnd: string;
  timeZone: string;
  receivedAt: string;
  notes: string;
  calendarId?: string;
  calendarIdValid?: boolean;
  calendarIdError?: string;
  calendarEventId: string;
  calendarEventIdValid?: boolean;
  calendarEventUrl: string;
  hasDateConflict?: boolean;
  dateConflictNote?: string;
  subjectProposedStart?: string;
  bodyProposedStart?: string;
  calendarProposedStart?: string;
  status: TimeProposalStatus;
  parseStatus: string;
  parseNote: string;
  failedNode?: string;
  googleApiError?: string;
  decidedAt: string;
  decidedBy: string;
}

export interface TimeProposalDiagnostics {
  n8nSucceeded: boolean;
  httpStatus: number;
  wrapperType: string;
  receivedCount: number;
  normalizedCount: number;
  filteredCount: number;
  filteredReasons: Record<string, number>;
}

export interface TimeProposalsListResponse {
  ok: boolean;
  configured: boolean;
  code?: TimeProposalErrorCode;
  executionId?: string;
  httpStatus?: number;
  proposals: TimeProposalRecord[];
  diagnostics?: TimeProposalDiagnostics;
  error?: string;
}

export interface TimeProposalDecisionResponse {
  ok: boolean;
  configured: boolean;
  partialSuccess?: boolean;
  code?: TimeProposalErrorCode;
  executionId?: string;
  httpStatus?: number;
  proposalId?: string;
  status?: TimeProposalStatus;
  calendarUpdated: boolean;
  emailSent: boolean;
  originalAppointmentPreserved?: boolean;
  calendarEventId?: string;
  calendarEventUrl?: string;
  updatedStart?: string;
  updatedEnd?: string;
  failedNode?: string;
  googleApiError?: string;
  message?: string;
  warning?: string;
  error?: string;
}

export type N8nExecutionStatus =
  | 'success'
  | 'error'
  | 'running'
  | 'waiting'
  | 'canceled'
  | 'unknown';

export interface N8nWorkflowOption {
  id: string;
  name: string;
  active?: boolean;
  source: 'registry' | 'n8n' | 'known';
  idSource?: 'verified' | 'env' | 'n8n_exact_name' | 'unresolved';
}

export interface N8nExecutionRecord {
  executionId: string;
  executionUrl: string;
  workflowId: string;
  workflowName: string;
  status: N8nExecutionStatus;
  rawStatus: string;
  startedAt: string;
  stoppedAt: string;
  durationMs: number | null;
  failedNode: string;
  errorSummary: string;
  source: 'n8n_api' | 'error_trigger';
}

export interface N8nExecutionDetail extends N8nExecutionRecord {
  errorMessage: string;
  errorDescription: string;
  errorStack: string;
  mode: string;
}

export interface N8nExecutionSummary {
  total: number;
  successful: number;
  failed: number;
  running: number;
  waiting: number;
  successRate?: number | null;
}

export interface N8nAutomationLogsResponse {
  ok: boolean;
  configured: boolean;
  code?:
    | 'NOT_CONFIGURED'
    | 'UNAUTHORIZED'
    | 'N8N_UNAVAILABLE'
    | 'INVALID_CONFIG'
    | 'REGISTRY_UNAVAILABLE';
  summary: N8nExecutionSummary;
  executions: N8nExecutionRecord[];
  capturedErrors: N8nExecutionRecord[];
  workflows: N8nWorkflowOption[];
  pagination: {
    limit: number;
    nextCursor: string | null;
    hasMore: boolean;
    totalCount?: number;
  };
  unresolvedWorkflows?: string[];
  error?: string;
}

export interface N8nExecutionDetailResponse {
  ok: boolean;
  configured: boolean;
  code?:
    | 'NOT_CONFIGURED'
    | 'UNAUTHORIZED'
    | 'NOT_FOUND'
    | 'N8N_UNAVAILABLE'
    | 'INVALID_REQUEST'
    | 'REGISTRY_UNAVAILABLE';
  execution?: N8nExecutionDetail;
  error?: string;
}

