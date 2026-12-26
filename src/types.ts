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
  | 'Cancelled';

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
  calendarEventId: string;
  calendarEventUrl: string;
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

export interface ChatMessage {
  id: string;
  role: 'customer' | 'assistant' | 'staff';
  text: string;
  timestamp: string;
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
  n8nLeadIntakeConfigured: boolean;
  n8nProductionUrl: string;
  n8nTestUrl: string;
  n8nAvailabilityUrl: string;
  n8nAppointmentBookUrl: string;
  n8nFollowupQueueUrl: string;
  n8nFollowupStopUrl: string;
  n8nAuthHeaderConfigured: boolean;
  n8nCallbackSecretConfigured: boolean;
  followupWebhookConfigured: boolean;
  calendarAvailabilityConfigured: boolean;
  calendarBookConfigured: boolean;
  calendarRescheduleConfigured: boolean;
  calendarCancelConfigured: boolean;
  hubspotNote: string;
  recentCallbackEvents: Array<{
    executionId: string;
    workflowName: string;
    leadId: string;
    status: AutomationStatus;
    responseMessage: string;
    receivedAt: string;
  }>;
}

export interface AvailabilityResponse {
  ok: boolean;
  available: boolean;
  status: string;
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
  appointmentStatus: string;
  leadId: string;
  calendarEventId: string;
  calendarEventUrl: string;
  message: string;
  errorDetails?: string;
  executionId: string;
  httpStatus: number;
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
