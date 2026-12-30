import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  query,
} from 'firebase/firestore';
import {
  DEFAULT_BUSINESS_SETTINGS,
  DEFAULT_PUBLIC_SETTINGS,
} from '../data/defaultConfig';
import type {
  AppointmentRecord,
  AppointmentStatus,
  AutomationLogRecord,
  BusinessSettings,
  ChatMessage,
  ConversationMessageRecord,
  ConversationRecord,
  DoctorMessageCategory,
  DoctorMessageRecord,
  DoctorMessageStatus,
  DoctorRecord,
  DoctorSlotRecord,
  DoctorSlotStatus,
  EscalationEmailStatus,
  EscalationEventRecord,
  FollowupRecord,
  FollowupStatus,
  LeadRecord,
  LeadStatus,
  LiveReplyMessage,
  LiveReplyRecord,
  N8nLeadIntakeResponse,
  OwnershipMode,
  PublicSettings,
  SenderType,
  UserProfile,
  UserRole,
} from '../types';
import { buildDeterministicSlotId } from './doctorAvailability';
import { normalizeEscalationEmails } from './escalationRecipients';
import { db, doctorDb, getActiveDb, handleFirestoreError, OperationType } from './firebase';
import { generateId, sanitizeString } from './formatters';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'khokonh819@gmail.com';

// ---------- Public Settings (Non-PII Knowledge Base) ----------
export async function loadPublicSettings(): Promise<PublicSettings> {
  try {
    const snap = await getDoc(doc(getActiveDb(), 'settings', 'public'));
    if (!snap.exists()) return DEFAULT_PUBLIC_SETTINGS;
    return snap.data() as PublicSettings;
  } catch (error) {
    console.warn('Using default public settings:', error);
    return DEFAULT_PUBLIC_SETTINGS;
  }
}

export async function savePublicSettings(settings: PublicSettings): Promise<void> {
  const path = 'settings/public';
  try {
    await setDoc(doc(getActiveDb(), 'settings', 'public'), {
      businessName: sanitizeString(settings.businessName, 120) || 'Service Business',
      description: sanitizeString(settings.description, 1500),
      locations: settings.locations.map((l) => sanitizeString(l, 120)).filter(Boolean).slice(0, 10),
      defaultTimezone: sanitizeString(settings.defaultTimezone, 80) || 'America/New_York',
      assistantName: sanitizeString(settings.assistantName, 80) || 'Assistant',
      assistantTone: sanitizeString(settings.assistantTone, 80) || 'Professional and helpful',
      bookingPolicy: sanitizeString(settings.bookingPolicy, 1500),
      cancellationPolicy: sanitizeString(settings.cancellationPolicy, 1500),
      services: settings.services.slice(0, 30),
      businessHours: settings.businessHours.slice(0, 7),
      faqs: settings.faqs.slice(0, 30),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------- Business Settings (Private Admin Operational Config) ----------
export async function loadBusinessSettings(): Promise<BusinessSettings> {
  const path = 'settings/business';
  try {
    const snap = await getDoc(doc(getActiveDb(), 'settings', 'business'));
    if (!snap.exists()) return DEFAULT_BUSINESS_SETTINGS;
    const raw = snap.data() as BusinessSettings;
    const { emails } = normalizeEscalationEmails({
      escalationEmail: raw.escalationEmail,
      escalationEmails: raw.escalationEmails,
    });
    return {
      ...DEFAULT_BUSINESS_SETTINGS,
      ...raw,
      escalationEmail: emails[0] || sanitizeString(raw.escalationEmail || '', 200),
      escalationEmails: emails,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveBusinessSettings(settings: BusinessSettings): Promise<void> {
  const path = 'settings/business';
  try {
    const { emails } = normalizeEscalationEmails({
      escalationEmail: settings.escalationEmail,
      escalationEmails: settings.escalationEmails,
    });
    await setDoc(doc(getActiveDb(), 'settings', 'business'), {
      n8nMode: settings.n8nMode === 'production' ? 'production' : 'test',
      escalationEmail: sanitizeString(emails[0] || '', 200),
      escalationEmails: emails.slice(0, 20),
      hubspotStatusNote: sanitizeString(settings.hubspotStatusNote, 500),
      emailAlerts: Boolean(settings.emailAlerts),
      escalationAlerts: Boolean(settings.escalationAlerts),
      dailyDigest: Boolean(settings.dailyDigest),
      followUpSequenceEnabled: Boolean(settings.followUpSequenceEnabled),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------- User Profiles & Team Roles ----------
export async function ensureUserProfile(user: {
  uid: string;
  displayName: string | null;
  email: string | null;
}): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(getActiveDb(), 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const email = (user.email || '').trim();
    const isAdminEmail = email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
    const newProfile: UserProfile = {
      uid: user.uid,
      name: sanitizeString(user.displayName || email.split('@')[0] || 'Team Member', 120),
      email: sanitizeString(email, 200),
      role: isAdminEmail ? 'admin' : 'staff',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, newProfile);
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getExistingUserProfile(uid: string): Promise<UserProfile | null> {
  const cleanUid = sanitizeString(uid, 128);
  if (!cleanUid) return null;
  const snap = await getDoc(doc(getActiveDb(), 'users', cleanUid));
  return snap.exists() ? (snap.data() as UserProfile) : null;
}

export async function createDoctorUserProfile(input: {
  uid: string;
  name: string;
  email: string;
  doctorId: string;
}): Promise<void> {
  const cleanUid = sanitizeString(input.uid, 128);
  const path = `users/${cleanUid}`;
  try {
    await setDoc(doc(getActiveDb(), 'users', cleanUid), {
      uid: cleanUid,
      name: sanitizeString(input.name, 120) || 'Doctor',
      email: sanitizeString(input.email, 200),
      role: 'doctor' as UserRole,
      doctorId: sanitizeString(input.doctorId, 128),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listTeamMembers(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(getActiveDb(), path), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateTeamMemberRole(
  uid: string,
  name: string,
  role: UserRole,
  doctorId?: string,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(getActiveDb(), 'users', uid), {
      name: sanitizeString(name, 120),
      role,
      ...(doctorId !== undefined ? { doctorId: sanitizeString(doctorId, 128) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Atomic Public Booking Intake Write (Lead + Appointment + Automation Log) ----------
export async function persistPublicIntakeBatch(input: {
  leadId: string;
  fullName: string;
  email: string;
  phone: string;
  service: string;
  message: string;
  preferredDate: string;
  preferredTime: string;
  timezone: string;
  startAt: string;
  endAt: string;
  source: string;
  followupConsent: boolean;
  followupQueueStatus: 'none' | 'queued' | 'stopped' | 'failed' | 'blocked';
  followUpOptOut: boolean;
  leadStatus: LeadStatus;
  calendarId?: string;
  calendarEventId: string;
  calendarEventUrl: string;
  needsCalendarReview?: boolean;
  bookingConfirmed: boolean;
  doctorId?: string;
  doctorName?: string;
  webhookResult: N8nLeadIntakeResponse;
}): Promise<{ appointmentId: string; executionId: string; slotReserved: boolean }> {
  const appointmentId = generateId('appt');
  const executionId = sanitizeString(input.webhookResult.executionId || generateId('exec'), 128);
  const webhookStatus = input.webhookResult.ok ? 'Success' : 'Failed';
  const confirmed = Boolean(input.bookingConfirmed && input.calendarEventId.trim().length > 0);
  const cleanDoctorId = sanitizeString(input.doctorId || '', 128);
  const cleanDoctorName = sanitizeString(input.doctorName || '', 120);
  const cleanCalendarId = sanitizeString(input.calendarId || '', 200);
  const needsCalendarReview =
    typeof input.needsCalendarReview === 'boolean'
      ? input.needsCalendarReview
      : !cleanDoctorId;

  const leadData: LeadRecord = {
    leadId: sanitizeString(input.leadId, 128),
    fullName: sanitizeString(input.fullName, 120),
    email: sanitizeString(input.email, 200),
    phone: sanitizeString(input.phone, 40),
    service: sanitizeString(input.service, 120),
    message: sanitizeString(input.message, 2500),
    preferredDate: sanitizeString(input.preferredDate, 20),
    preferredTime: sanitizeString(input.preferredTime, 30),
    timezone: sanitizeString(input.timezone, 80) || 'America/New_York',
    source: sanitizeString(input.source, 60) || 'website',
    status: confirmed ? 'Booked' : input.leadStatus,
    hubspotSynced: Boolean(input.webhookResult.crmSaved),
    acknowledgementEmailSent: Boolean(input.webhookResult.acknowledgementEmailSent),
    webhookMode: input.webhookResult.endpointType === 'production' ? 'production' : 'test',
    webhookStatus,
    followUpOptOut: Boolean(input.followUpOptOut || confirmed),
    followupConsent: Boolean(input.followupConsent),
    followupQueueStatus: confirmed ? 'stopped' : input.followupQueueStatus,
    notes: '',
    lastContactedAt: '',
    ...(cleanDoctorId ? { doctorId: cleanDoctorId } : {}),
    ...(cleanDoctorName ? { doctorName: cleanDoctorName } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const appointmentData: AppointmentRecord = {
    appointmentId,
    leadId: leadData.leadId,
    fullName: leadData.fullName,
    email: leadData.email,
    phone: leadData.phone,
    service: leadData.service,
    preferredDate: leadData.preferredDate,
    preferredTime: leadData.preferredTime,
    timezone: leadData.timezone,
    startAt: sanitizeString(input.startAt, 50),
    endAt: sanitizeString(input.endAt, 50),
    ...(cleanCalendarId ? { calendarId: cleanCalendarId } : {}),
    calendarEventId: sanitizeString(input.calendarEventId, 200),
    calendarEventUrl: sanitizeString(input.calendarEventUrl, 600),
    ...(needsCalendarReview ? { needsCalendarReview: true } : {}),
    status: confirmed ? 'Confirmed' : 'Requested',
    bookingConfirmed: confirmed,
    notes: '',
    ...(cleanDoctorId ? { doctorId: cleanDoctorId } : {}),
    ...(cleanDoctorName ? { doctorName: cleanDoctorName } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const logData: AutomationLogRecord = {
    executionId,
    workflowName: confirmed ? 'AI Booking Intake + Google Calendar Book' : 'AI Booking Lead Intake',
    leadId: leadData.leadId,
    status: webhookStatus,
    responseMessage: sanitizeString(input.webhookResult.message || '', 2000),
    errorDetails: sanitizeString(input.webhookResult.errorDetails || '', 2000),
    payloadSummary: sanitizeString(
      `${leadData.fullName} · ${leadData.service}${cleanDoctorName ? ` · ${cleanDoctorName}` : ''} · ${leadData.preferredDate || 'No date'} ${leadData.preferredTime || ''}`.trim(),
      2000,
    ),
    httpStatus: Math.max(0, Math.min(599, Math.floor(input.webhookResult.httpStatus || 0))),
    endpointType: input.webhookResult.endpointType === 'production' ? 'production' : 'test',
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(getActiveDb());
    batch.set(doc(getActiveDb(), 'leads', leadData.leadId), leadData);
    batch.set(doc(getActiveDb(), 'appointments', appointmentId), appointmentData);
    batch.set(doc(getActiveDb(), 'automationLogs', executionId), logData);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'leads+appointments+automationLogs');
  }

  // Reserve a non-PII slot occupancy record so future visitors automatically see this doctor's slot as taken
  let slotReserved = false;
  if (
    cleanDoctorId &&
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(leadData.preferredDate) &&
    appointmentData.startAt.length >= 10 &&
    appointmentData.endAt.length >= 10
  ) {
    const slotId = buildDeterministicSlotId(
      cleanDoctorId,
      leadData.preferredDate,
      leadData.preferredTime,
    );
    const slotRef = doc(getActiveDb(), 'doctorSlots', slotId);
    try {
      const existingSlot = await getDoc(slotRef);
      if (!existingSlot.exists()) {
        await setDoc(slotRef, {
          slotId,
          doctorId: cleanDoctorId,
          date: leadData.preferredDate,
          startAt: appointmentData.startAt,
          endAt: appointmentData.endAt,
          status: confirmed ? 'booked' : 'requested',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        slotReserved = true;
      } else if (confirmed) {
        await updateDoc(slotRef, {
          date: leadData.preferredDate,
          startAt: appointmentData.startAt,
          endAt: appointmentData.endAt,
          status: 'booked',
          updatedAt: serverTimestamp(),
        });
        slotReserved = true;
      }
    } catch (slotErr) {
      // Do not fail the already-saved patient intake if the slot was reserved concurrently
      console.warn('Doctor slot reservation skipped:', slotErr);
    }
  }

  return { appointmentId, executionId, slotReserved };
}

// ---------- Timestamp Sort Helper (avoids requiring composite indexes) ----------
function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'object' && value !== null) {
    if ('toMillis' in value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
      return (value as { toMillis: () => number }).toMillis();
    }
    if ('seconds' in value && typeof (value as { seconds?: unknown }).seconds === 'number') {
      return (value as { seconds: number }).seconds * 1000;
    }
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

// ---------- Leads CRUD ----------
export async function listLeads(): Promise<LeadRecord[]> {
  const path = 'leads';
  try {
    const q = query(collection(getActiveDb(), path), orderBy('createdAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as LeadRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listDoctorLeads(doctorId: string): Promise<LeadRecord[]> {
  const cleanDoctorId = sanitizeString(doctorId, 128);
  if (!cleanDoctorId) return [];
  const path = 'leads';
  try {
    const q = query(collection(getActiveDb(), path), where('doctorId', '==', cleanDoctorId), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as LeadRecord)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createManualLead(input: Omit<LeadRecord, 'createdAt' | 'updatedAt'>): Promise<void> {
  const path = `leads/${input.leadId}`;
  try {
    await setDoc(doc(getActiveDb(), 'leads', input.leadId), {
      leadId: sanitizeString(input.leadId, 128),
      fullName: sanitizeString(input.fullName, 120),
      email: sanitizeString(input.email, 200),
      phone: sanitizeString(input.phone, 40),
      service: sanitizeString(input.service, 120),
      message: sanitizeString(input.message, 2500),
      preferredDate: sanitizeString(input.preferredDate, 20),
      preferredTime: sanitizeString(input.preferredTime, 30),
      timezone: sanitizeString(input.timezone, 80),
      source: sanitizeString(input.source, 60),
      status: input.status,
      hubspotSynced: Boolean(input.hubspotSynced),
      acknowledgementEmailSent: Boolean(input.acknowledgementEmailSent),
      webhookMode: input.webhookMode,
      webhookStatus: input.webhookStatus,
      followUpOptOut: Boolean(input.followUpOptOut),
      followupConsent: Boolean(input.followupConsent),
      followupQueueStatus: input.followupQueueStatus || 'none',
      notes: sanitizeString(input.notes, 2000),
      lastContactedAt: sanitizeString(input.lastContactedAt, 40),
      ...(input.doctorId ? { doctorId: sanitizeString(input.doctorId, 128) } : {}),
      ...(input.doctorName ? { doctorName: sanitizeString(input.doctorName, 120) } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateLead(
  leadId: string,
  updates: Partial<{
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
    webhookStatus: 'Success' | 'Pending' | 'Failed';
    followUpOptOut: boolean;
    followupConsent: boolean;
    followupQueueStatus: 'none' | 'queued' | 'stopped' | 'failed' | 'blocked';
    notes: string;
    lastContactedAt: string;
    doctorId: string;
    doctorName: string;
  }>,
): Promise<void> {
  const path = `leads/${leadId}`;
  try {
    await updateDoc(doc(getActiveDb(), 'leads', leadId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteLead(leadId: string): Promise<void> {
  const path = `leads/${leadId}`;
  try {
    await deleteDoc(doc(getActiveDb(), 'leads', leadId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Appointments CRUD ----------
export async function listAppointments(): Promise<AppointmentRecord[]> {
  const path = 'appointments';
  try {
    const q = query(collection(getActiveDb(), path), orderBy('createdAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AppointmentRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeAppointments(
  onUpdate: (appointments: AppointmentRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const path = 'appointments';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as AppointmentRecord));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    },
  );
}

export async function listDoctorAppointments(doctorId: string): Promise<AppointmentRecord[]> {
  const cleanDoctorId = sanitizeString(doctorId, 128);
  if (!cleanDoctorId) return [];
  const path = 'appointments';
  try {
    const q = query(collection(getActiveDb(), path), where('doctorId', '==', cleanDoctorId), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as AppointmentRecord)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeDoctorAppointments(
  doctorId: string,
  onUpdate: (appointments: AppointmentRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const cleanDoctorId = sanitizeString(doctorId, 128);
  if (!cleanDoctorId) return () => {};
  const path = 'appointments';
  const q = query(collection(doctorDb, path), where('doctorId', '==', cleanDoctorId), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as AppointmentRecord)
        .filter((a) => a.doctorId === cleanDoctorId)
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onUpdate(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    },
  );
}

export function subscribeDoctorSlots(
  doctorId: string,
  onUpdate: (slots: DoctorSlotRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const cleanDoctorId = sanitizeString(doctorId, 128);
  if (!cleanDoctorId) return () => {};
  const path = 'doctorSlots';
  const q = query(collection(doctorDb, path), where('doctorId', '==', cleanDoctorId), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as DoctorSlotRecord)
        .filter((s) => s.doctorId === cleanDoctorId);
      onUpdate(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    },
  );
}

export async function updateAppointment(
  appointmentId: string,
  updates: Partial<{
    preferredDate: string;
    preferredTime: string;
    timezone: string;
    startAt: string;
    endAt: string;
    service: string;
    calendarId: string;
    calendarEventId: string;
    calendarEventUrl: string;
    needsCalendarReview: boolean;
    status: AppointmentStatus;
    bookingConfirmed: boolean;
    notes: string;
    doctorId: string;
    doctorName: string;
  }>,
): Promise<void> {
  const path = `appointments/${appointmentId}`;
  try {
    await updateDoc(doc(getActiveDb(), 'appointments', appointmentId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAppointment(appointmentId: string): Promise<void> {
  const path = `appointments/${appointmentId}`;
  try {
    await deleteDoc(doc(getActiveDb(), 'appointments', appointmentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface AcceptedProposalSyncResult {
  synced: boolean;
  appointmentUpdated: boolean;
  appointmentId?: string;
  leadId?: string;
  preferredDate?: string;
  preferredTime?: string;
  timeZone?: string;
  reason?: 'not_found' | 'invalid_timestamp' | 'terminal_status';
}

export function extractDateTimeInZone(
  isoTimestamp: string,
  timeZone: string,
): { preferredDate: string; preferredTime: string; timeZone: string } | null {
  const trimmed = (isoTimestamp || '').trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;

  const safeZone = (() => {
    const candidate = (timeZone || '').trim() || 'Asia/Dhaka';
    try {
      Intl.DateTimeFormat('en-US', { timeZone: candidate });
      return candidate;
    } catch {
      return 'Asia/Dhaka';
    }
  })();

  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: safeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  if (!parts.year || !parts.month || !parts.day || !parts.hour || !parts.minute) {
    return null;
  }
  const hour = parts.hour === '00' ? '12' : parts.hour.padStart(2, '0');
  const dayPeriod = (parts.dayPeriod || 'AM').toUpperCase();
  return {
    preferredDate: `${parts.year}-${parts.month}-${parts.day}`,
    preferredTime: `${hour}:${parts.minute} ${dayPeriod}`,
    timeZone: safeZone,
  };
}

/**
 * Synchronizes an already-updated Google Calendar event into the matching existing Firestore
 * appointment (and linked lead / doctorSlot occupancy) without ever creating duplicate records.
 */
export async function syncAcceptedProposalToFirestore(input: {
  leadId: string;
  calendarId?: string;
  calendarEventId: string;
  calendarEventUrl: string;
  proposedStart: string;
  proposedEnd: string;
  timeZone: string;
}): Promise<AcceptedProposalSyncResult> {
  const startAt = sanitizeString(input.proposedStart || '', 50);
  const endAt = sanitizeString(input.proposedEnd || '', 50);
  const startMs = Date.parse(startAt);
  const endMs = Date.parse(endAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { synced: false, appointmentUpdated: false, reason: 'invalid_timestamp' };
  }

  const slotParts = extractDateTimeInZone(startAt, input.timeZone || 'Asia/Dhaka');
  if (!slotParts) {
    return { synced: false, appointmentUpdated: false, reason: 'invalid_timestamp' };
  }

  const appointments = await listAppointments();
  const targetEventId = (input.calendarEventId || '').trim();
  const targetLeadId = (input.leadId || '').trim();

  // Match strictly by original Google Calendar Event ID first, then fall back to Lead ID.
  let existing =
    (targetEventId
      ? appointments.find((a) => (a.calendarEventId || '').trim() === targetEventId)
      : undefined) || undefined;

  if (!existing && targetLeadId) {
    const leadMatches = appointments.filter((a) => (a.leadId || '').trim() === targetLeadId);
    existing =
      leadMatches.find(
        (a) =>
          a.status !== 'Cancelled' &&
          a.status !== 'Completed' &&
          a.status !== 'No-show',
      ) || undefined;
  }

  if (!existing) {
    return {
      synced: false,
      appointmentUpdated: false,
      preferredDate: slotParts.preferredDate,
      preferredTime: slotParts.preferredTime,
      timeZone: slotParts.timeZone,
      reason: 'not_found',
    };
  }

  if (existing.status === 'Completed' || existing.status === 'No-show') {
    return {
      synced: false,
      appointmentUpdated: false,
      appointmentId: existing.appointmentId,
      leadId: existing.leadId,
      preferredDate: existing.preferredDate,
      preferredTime: existing.preferredTime,
      timeZone: existing.timezone,
      reason: 'terminal_status',
    };
  }

  const effectiveEventId = sanitizeString(
    (existing.calendarEventId || '').trim() || targetEventId,
    200,
  );
  const effectiveEventUrl = sanitizeString(
    (input.calendarEventUrl || '').trim() || (existing.calendarEventUrl || '').trim(),
    600,
  );
  const confirmed = effectiveEventId.length > 0;
  const preserveConfirmed = Boolean(confirmed && (existing.bookingConfirmed || confirmed));
  const safeTimezone = sanitizeString(slotParts.timeZone, 80);

  const effectiveCalendarId = sanitizeString(
    (input.calendarId || '').trim() || (existing.calendarId || '').trim(),
    200,
  );

  await updateAppointment(existing.appointmentId, {
    preferredDate: sanitizeString(slotParts.preferredDate, 20),
    preferredTime: sanitizeString(slotParts.preferredTime, 30),
    timezone: safeTimezone,
    startAt,
    endAt,
    ...(effectiveCalendarId ? { calendarId: effectiveCalendarId } : {}),
    calendarEventId: effectiveEventId,
    calendarEventUrl: effectiveEventUrl,
    status: 'Rescheduled',
    bookingConfirmed: preserveConfirmed,
  });

  if (existing.leadId) {
    await updateLead(existing.leadId, {
      preferredDate: sanitizeString(slotParts.preferredDate, 20),
      preferredTime: sanitizeString(slotParts.preferredTime, 30),
      timezone: safeTimezone,
      ...(confirmed
        ? {
            status: 'Booked' as LeadStatus,
            followUpOptOut: true,
            followupQueueStatus: 'stopped' as const,
          }
        : {}),
    }).catch((err) => {
      console.warn('Unable to sync accepted proposal to lead record:', err);
    });
  }

  if (existing.doctorId && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(slotParts.preferredDate)) {
    const newSlotId = buildDeterministicSlotId(
      existing.doctorId,
      slotParts.preferredDate,
      slotParts.preferredTime,
    );
    const oldSlotId =
      existing.preferredDate && existing.preferredTime
        ? buildDeterministicSlotId(
            existing.doctorId,
            existing.preferredDate,
            existing.preferredTime,
          )
        : '';

    if (oldSlotId && oldSlotId !== newSlotId) {
      await deleteDoctorSlot(oldSlotId).catch(() => null);
    }

    await createDoctorSlot({
      slotId: newSlotId,
      doctorId: existing.doctorId,
      date: slotParts.preferredDate,
      startAt,
      endAt,
      status: 'booked',
    }).catch((err) => {
      console.warn('Unable to update doctor slot occupancy after proposal acceptance:', err);
    });
  }

  return {
    synced: true,
    appointmentUpdated: true,
    appointmentId: existing.appointmentId,
    leadId: existing.leadId,
    preferredDate: slotParts.preferredDate,
    preferredTime: slotParts.preferredTime,
    timeZone: safeTimezone,
  };
}

// ---------- Conversations CRUD ----------
export async function listConversations(): Promise<ConversationRecord[]> {
  const path = 'conversations';
  try {
    const q = query(collection(getActiveDb(), path), orderBy('updatedAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ConversationRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeConversations(
  onUpdate: (conversations: ConversationRecord[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const path = 'conversations';
  const q = query(collection(getActiveDb(), path), orderBy('updatedAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => d.data() as ConversationRecord));
    },
    (err) => {
      if (onError) onError(err);
      else console.warn('Conversation subscription unavailable:', err.code || err.message);
    },
  );
}

function serializeChatMessage(m: ChatMessage): Record<string, unknown> {
  return {
    id: sanitizeString(m.id, 64),
    role: m.role,
    text: sanitizeString(m.text, 4000),
    timestamp: sanitizeString(m.timestamp, 40),
    ...(m.senderType ? { senderType: m.senderType } : {}),
    ...(m.senderId ? { senderId: sanitizeString(m.senderId, 128) } : {}),
    ...(m.senderName ? { senderName: sanitizeString(m.senderName, 120) } : {}),
  };
}

export async function createConversation(input: {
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
}): Promise<void> {
  const path = `conversations/${input.conversationId}`;
  try {
    const cleanEventId = sanitizeString(input.calendarEventId || '', 200);
    const confirmed = Boolean(input.bookingConfirmed && cleanEventId.length > 0);
    await setDoc(doc(getActiveDb(), 'conversations', input.conversationId), {
      conversationId: sanitizeString(input.conversationId, 128),
      leadId: sanitizeString(input.leadId, 128),
      customerName: sanitizeString(input.customerName, 120),
      customerEmail: sanitizeString(input.customerEmail, 200),
      messages: input.messages.slice(-40).map(serializeChatMessage),
      intent: sanitizeString(input.intent, 120),
      readyToBook: Boolean(input.readyToBook),
      shouldEscalate: Boolean(input.shouldEscalate),
      escalatedReason: sanitizeString(input.escalatedReason, 500),
      status: input.status,
      source: sanitizeString(input.source, 60),
      ...(input.sessionId ? { sessionId: sanitizeString(input.sessionId, 128) } : {}),
      ...(input.customerPhone ? { customerPhone: sanitizeString(input.customerPhone, 40) } : {}),
      ...(input.service ? { service: sanitizeString(input.service, 120) } : {}),
      ...(input.preferredDate ? { preferredDate: sanitizeString(input.preferredDate, 20) } : {}),
      ...(input.preferredTime ? { preferredTime: sanitizeString(input.preferredTime, 30) } : {}),
      ...(input.timezone ? { timezone: sanitizeString(input.timezone, 80) } : {}),
      ...(typeof input.leadQualified === 'boolean' ? { leadQualified: input.leadQualified } : {}),
      ...(typeof input.appointmentRequested === 'boolean'
        ? { appointmentRequested: input.appointmentRequested }
        : {}),
      ...(typeof input.bookingConfirmed === 'boolean' ? { bookingConfirmed: confirmed } : {}),
      ...(input.appointmentStatus
        ? { appointmentStatus: sanitizeString(input.appointmentStatus, 60) }
        : {}),
      ...(cleanEventId ? { calendarEventId: cleanEventId } : {}),
      ...(input.calendarEventUrl
        ? { calendarEventUrl: sanitizeString(input.calendarEventUrl, 600) }
        : {}),
      ...(input.nextAction ? { nextAction: sanitizeString(input.nextAction, 120) } : {}),
      ...(typeof input.followupConsent === 'boolean'
        ? { followupConsent: input.followupConsent }
        : {}),
      ...(input.followupStatus ? { followupStatus: sanitizeString(input.followupStatus, 60) } : {}),
      ...(typeof input.optedOut === 'boolean' ? { optedOut: input.optedOut } : {}),
      ...(input.replyChannelId
        ? { replyChannelId: sanitizeString(input.replyChannelId, 128) }
        : {}),
      ...(input.ownershipMode ? { ownershipMode: input.ownershipMode } : {}),
      ...(typeof input.assignedSupportUserId === 'string'
        ? { assignedSupportUserId: sanitizeString(input.assignedSupportUserId, 128) }
        : {}),
      ...(typeof input.assignedSupportName === 'string'
        ? { assignedSupportName: sanitizeString(input.assignedSupportName, 120) }
        : {}),
      ...(typeof input.handoffStatus === 'string'
        ? { handoffStatus: sanitizeString(input.handoffStatus, 80) }
        : {}),
      ...(input.lastMessageAt ? { lastMessageAt: sanitizeString(input.lastMessageAt, 40) } : {}),
      ...(input.lastEscalationAt
        ? { lastEscalationAt: sanitizeString(input.lastEscalationAt, 40) }
        : {}),
      ...(typeof input.escalationCount === 'number'
        ? { escalationCount: Math.max(0, Math.min(1000, Math.trunc(input.escalationCount))) }
        : {}),
      ...(typeof input.currentHandoffCycleId === 'string'
        ? { currentHandoffCycleId: sanitizeString(input.currentHandoffCycleId, 128) }
        : {}),
      ...(input.escalationEmailStatus
        ? { escalationEmailStatus: input.escalationEmailStatus }
        : {}),
      ...(typeof input.escalationEmailError === 'string'
        ? { escalationEmailError: sanitizeString(input.escalationEmailError, 500) }
        : {}),
      ...(typeof input.lastEscalationEventId === 'string'
        ? { lastEscalationEventId: sanitizeString(input.lastEscalationEventId, 128) }
        : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateConversation(
  conversationId: string,
  updates: Partial<{
    leadId: string;
    customerName: string;
    customerEmail: string;
    messages: ChatMessage[];
    intent: string;
    readyToBook: boolean;
    shouldEscalate: boolean;
    escalatedReason: string;
    status: 'Active' | 'Qualified' | 'Escalated' | 'Closed';
    sessionId: string;
    customerPhone: string;
    service: string;
    preferredDate: string;
    preferredTime: string;
    timezone: string;
    leadQualified: boolean;
    appointmentRequested: boolean;
    bookingConfirmed: boolean;
    appointmentStatus: string;
    calendarEventId: string;
    calendarEventUrl: string;
    nextAction: string;
    followupConsent: boolean;
    followupStatus: string;
    optedOut: boolean;
    replyChannelId: string;
    ownershipMode: OwnershipMode;
    assignedSupportUserId: string;
    assignedSupportName: string;
    handoffStatus: string;
    lastMessageAt: string;
    lastEscalationAt: string;
    escalationCount: number;
    currentHandoffCycleId: string;
    escalationEmailStatus: EscalationEmailStatus;
    escalationEmailError: string;
    lastEscalationEventId: string;
  }>,
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    const clean: Record<string, unknown> = { ...updates };
    if (updates.messages) {
      clean.messages = updates.messages.slice(-40).map(serializeChatMessage);
    }
    if (updates.bookingConfirmed === true && !updates.calendarEventId?.trim()) {
      clean.bookingConfirmed = false;
    }
    if (typeof updates.assignedSupportUserId === 'string') {
      clean.assignedSupportUserId = sanitizeString(updates.assignedSupportUserId, 128);
    }
    if (typeof updates.assignedSupportName === 'string') {
      clean.assignedSupportName = sanitizeString(updates.assignedSupportName, 120);
    }
    if (typeof updates.handoffStatus === 'string') {
      clean.handoffStatus = sanitizeString(updates.handoffStatus, 80);
    }
    if (typeof updates.lastMessageAt === 'string') {
      clean.lastMessageAt = sanitizeString(updates.lastMessageAt, 40);
    }
    if (typeof updates.lastEscalationAt === 'string') {
      clean.lastEscalationAt = sanitizeString(updates.lastEscalationAt, 40);
    }
    if (typeof updates.escalationCount === 'number') {
      clean.escalationCount = Math.max(0, Math.min(1000, Math.trunc(updates.escalationCount)));
    }
    if (typeof updates.currentHandoffCycleId === 'string') {
      clean.currentHandoffCycleId = sanitizeString(updates.currentHandoffCycleId, 128);
    }
    if (typeof updates.escalationEmailError === 'string') {
      clean.escalationEmailError = sanitizeString(updates.escalationEmailError, 500);
    }
    if (typeof updates.lastEscalationEventId === 'string') {
      clean.lastEscalationEventId = sanitizeString(updates.lastEscalationEventId, 128);
    }
    await updateDoc(doc(getActiveDb(), 'conversations', conversationId), {
      ...clean,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Structured Conversation Messages Subcollection ----------
export async function appendConversationMessage(input: {
  messageId?: string;
  conversationId: string;
  sessionId: string;
  senderType: SenderType;
  senderId: string;
  senderName: string;
  message: string;
  replyChannelId?: string;
  handoffCycleId?: string;
  handoffSignal?: 'none' | 'ESCALATE_TO_HUMAN';
}): Promise<string> {
  const messageId = sanitizeString(input.messageId || generateId('msg'), 128);
  const convId = sanitizeString(input.conversationId, 128);
  const path = `conversations/${convId}/messages/${messageId}`;
  try {
    await setDoc(doc(getActiveDb(), 'conversations', convId, 'messages', messageId), {
      messageId,
      conversationId: convId,
      sessionId: sanitizeString(input.sessionId, 128),
      senderType: input.senderType,
      senderId: sanitizeString(input.senderId, 128),
      senderName: sanitizeString(input.senderName, 120),
      message: sanitizeString(input.message, 4000),
      ...(input.replyChannelId
        ? { replyChannelId: sanitizeString(input.replyChannelId, 128) }
        : {}),
      ...(input.handoffCycleId
        ? { handoffCycleId: sanitizeString(input.handoffCycleId, 128) }
        : {}),
      ...(input.handoffSignal ? { handoffSignal: input.handoffSignal } : {}),
      createdAt: serverTimestamp(),
    });
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToConversationMessages(
  conversationId: string,
  onMessages: (messages: ConversationMessageRecord[]) => void,
): () => void {
  if (!conversationId) return () => {};
  const q = query(
    collection(getActiveDb(), 'conversations', conversationId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      onMessages(snap.docs.map((d) => d.data() as ConversationMessageRecord));
    },
    (err) => {
      console.warn('Conversation messages subscription unavailable:', err.code || err.message);
    },
  );
}

// ---------- Escalation Events Collection ----------
export async function recordEscalationEvent(input: {
  eventId?: string;
  conversationId: string;
  sessionId: string;
  handoffCycleId: string;
  replyChannelId?: string;
  recipients: string[];
  escalationCount?: number;
  emailStatus: EscalationEmailStatus;
  reason: string;
  sentAt?: string;
  error?: string;
}): Promise<string> {
  const eventId = sanitizeString(input.eventId || generateId('esc'), 128);
  const path = `escalationEvents/${eventId}`;
  const { emails } = normalizeEscalationEmails({ escalationEmails: input.recipients });
  try {
    await setDoc(doc(getActiveDb(), 'escalationEvents', eventId), {
      eventId,
      conversationId: sanitizeString(input.conversationId, 128),
      sessionId: sanitizeString(input.sessionId, 128),
      handoffCycleId: sanitizeString(input.handoffCycleId, 128),
      ...(input.replyChannelId
        ? { replyChannelId: sanitizeString(input.replyChannelId, 128) }
        : {}),
      recipients: emails.slice(0, 20),
      recipientCount: emails.length,
      ...(typeof input.escalationCount === 'number'
        ? { escalationCount: Math.max(0, Math.min(1000, Math.trunc(input.escalationCount))) }
        : {}),
      emailStatus: input.emailStatus,
      reason: sanitizeString(input.reason || 'Human support requested', 500),
      ...(input.sentAt ? { sentAt: sanitizeString(input.sentAt, 40) } : {}),
      ...(input.error ? { error: sanitizeString(input.error, 500) } : {}),
      createdAt: serverTimestamp(),
    });
    return eventId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToEscalationEvents(
  onEvents: (events: EscalationEventRecord[]) => void,
): () => void {
  const q = query(
    collection(getActiveDb(), 'escalationEvents'),
    orderBy('createdAt', 'desc'),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      onEvents(snap.docs.map((d) => d.data() as EscalationEventRecord));
    },
    (err) => {
      console.warn('Escalation events subscription unavailable:', err.code || err.message);
    },
  );
}

// ---------- Live Staff Reply Channel (Non-PII Real-Time Sync) ----------
export interface LiveHandoffMetadata {
  ownershipMode?: OwnershipMode;
  handoffStatus?: string;
  conversationId?: string;
  sessionId?: string;
  handoffCycleId?: string;
  escalationCount?: number;
  escalationEmailStatus?: EscalationEmailStatus;
  assignedSupportName?: string;
}

export async function publishStaffLiveReply(
  channelId: string,
  allStaffMessages: LiveReplyMessage[],
  metadata?: LiveHandoffMetadata,
): Promise<void> {
  const cleanChannelId = sanitizeString(channelId, 128);
  if (!cleanChannelId || cleanChannelId.length < 32) {
    throw new Error('Invalid reply channel ID.');
  }
  const path = `liveReplies/${cleanChannelId}`;
  try {
    await setDoc(doc(getActiveDb(), 'liveReplies', cleanChannelId), {
      channelId: cleanChannelId,
      messages: allStaffMessages.slice(-40).map((m) => ({
        id: sanitizeString(m.id, 64),
        role: 'staff' as const,
        text: sanitizeString(m.text, 4000),
        timestamp: sanitizeString(m.timestamp, 40),
        ...(m.senderName ? { senderName: sanitizeString(m.senderName, 80) } : {}),
      })),
      ...(metadata?.ownershipMode ? { ownershipMode: metadata.ownershipMode } : {}),
      ...(metadata?.handoffStatus
        ? { handoffStatus: sanitizeString(metadata.handoffStatus, 80) }
        : {}),
      ...(metadata?.conversationId
        ? { conversationId: sanitizeString(metadata.conversationId, 128) }
        : {}),
      ...(metadata?.sessionId ? { sessionId: sanitizeString(metadata.sessionId, 128) } : {}),
      ...(typeof metadata?.handoffCycleId === 'string'
        ? { handoffCycleId: sanitizeString(metadata.handoffCycleId, 128) }
        : {}),
      ...(typeof metadata?.escalationCount === 'number'
        ? { escalationCount: Math.max(0, Math.min(1000, Math.trunc(metadata.escalationCount))) }
        : {}),
      ...(metadata?.escalationEmailStatus
        ? { escalationEmailStatus: metadata.escalationEmailStatus }
        : {}),
      ...(metadata?.assignedSupportName
        ? { assignedSupportName: sanitizeString(metadata.assignedSupportName, 120) }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToLiveStaffReplies(
  channelId: string,
  onReplies: (messages: LiveReplyMessage[]) => void,
  onState?: (state: LiveHandoffMetadata) => void,
): () => void {
  if (!channelId || channelId.length < 32) {
    return () => {};
  }
  const ref = doc(getActiveDb(), 'liveReplies', channelId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as LiveReplyRecord;
      if (Array.isArray(data.messages)) {
        onReplies(
          data.messages.filter(
            (m) => m && m.role === 'staff' && typeof m.text === 'string' && m.text.trim().length > 0,
          ),
        );
      }
      if (onState) {
        onState({
          ownershipMode: data.ownershipMode,
          handoffStatus: data.handoffStatus,
          conversationId: data.conversationId,
          sessionId: data.sessionId,
          handoffCycleId: data.handoffCycleId,
          escalationCount: data.escalationCount,
          escalationEmailStatus: data.escalationEmailStatus,
          assignedSupportName: data.assignedSupportName,
        });
      }
    },
    (err) => {
      // Do not spam errors if doc doesn't exist yet or rules haven't propagated
      console.warn('Live reply subscription unavailable:', err.code || err.message);
    },
  );
}

// ---------- Follow-ups CRUD ----------
export async function listFollowups(): Promise<FollowupRecord[]> {
  const path = 'followups';
  try {
    const q = query(collection(getActiveDb(), path), orderBy('createdAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FollowupRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createFollowup(input: {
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
}): Promise<void> {
  const path = `followups/${input.followupId}`;
  try {
    await setDoc(doc(getActiveDb(), 'followups', input.followupId), {
      followupId: sanitizeString(input.followupId, 128),
      leadId: sanitizeString(input.leadId, 128),
      leadName: sanitizeString(input.leadName, 120),
      leadEmail: sanitizeString(input.leadEmail, 200),
      stepLabel: sanitizeString(input.stepLabel, 80),
      scheduledAt: sanitizeString(input.scheduledAt, 40),
      status: input.status,
      channel: input.channel,
      message: sanitizeString(input.message, 2000),
      optOut: Boolean(input.optOut),
      sentAt: sanitizeString(input.sentAt, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateFollowup(
  followupId: string,
  updates: Partial<{
    stepLabel: string;
    scheduledAt: string;
    status: FollowupStatus;
    channel: 'Email' | 'Phone' | 'Manual Note';
    message: string;
    optOut: boolean;
    sentAt: string;
  }>,
): Promise<void> {
  const path = `followups/${followupId}`;
  try {
    await updateDoc(doc(getActiveDb(), 'followups', followupId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Automation Logs ----------
export async function listAutomationLogs(): Promise<AutomationLogRecord[]> {
  const path = 'automationLogs';
  try {
    const q = query(collection(getActiveDb(), path), orderBy('createdAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AutomationLogRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function recordAutomationLog(input: Omit<AutomationLogRecord, 'createdAt'>): Promise<void> {
  const path = `automationLogs/${input.executionId}`;
  try {
    await setDoc(doc(getActiveDb(), 'automationLogs', input.executionId), {
      executionId: sanitizeString(input.executionId, 128),
      workflowName: sanitizeString(input.workflowName, 120),
      leadId: sanitizeString(input.leadId, 128),
      status: input.status,
      responseMessage: sanitizeString(input.responseMessage, 2000),
      errorDetails: sanitizeString(input.errorDetails, 2000),
      payloadSummary: sanitizeString(input.payloadSummary, 2000),
      httpStatus: Math.max(0, Math.min(599, Math.floor(input.httpStatus || 0))),
      endpointType: input.endpointType,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ---------- Doctors CRUD (Non-PII Profiles & Schedules) ----------
export async function listDoctors(): Promise<DoctorRecord[]> {
  const path = 'doctors';
  try {
    const q = query(collection(getActiveDb(), path), orderBy('name', 'asc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DoctorRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listActiveDoctors(): Promise<DoctorRecord[]> {
  const path = 'doctors';
  try {
    const q = query(collection(getActiveDb(), path), where('active', '==', true), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as DoctorRecord)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    console.warn('Unable to load active doctors:', error);
    return [];
  }
}

export async function getDoctorById(doctorId: string): Promise<DoctorRecord | null> {
  const cleanId = sanitizeString(doctorId, 128);
  if (!cleanId) return null;
  const path = `doctors/${cleanId}`;
  try {
    const snap = await getDoc(doc(getActiveDb(), 'doctors', cleanId));
    return snap.exists() ? (snap.data() as DoctorRecord) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getDoctorByLinkedUid(uid: string): Promise<DoctorRecord | null> {
  const cleanUid = sanitizeString(uid, 128);
  if (!cleanUid) return null;
  const path = 'doctors';
  try {
    const q = query(collection(getActiveDb(), path), where('linkedUid', '==', cleanUid), limit(1));
    const snap = await getDocs(q);
    return snap.empty ? null : (snap.docs[0].data() as DoctorRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveDoctor(
  doctor: Omit<DoctorRecord, 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const cleanId = sanitizeString(doctor.doctorId, 128);
  const path = `doctors/${cleanId}`;
  const allowedCategories = new Set([
    'Preventive & General',
    'Cosmetic',
    'Restorative',
    'Specialty & Urgent',
  ]);
  const cleanCategories = Array.isArray(doctor.categories)
    ? Array.from(
        new Set(
          doctor.categories
            .map((c) => sanitizeString(c, 60))
            .filter((c) => allowedCategories.has(c)),
        ),
      ).slice(0, 10)
    : undefined;
  const rawPhoto = typeof doctor.photoUrl === 'string' ? doctor.photoUrl.trim() : undefined;
  const safePhoto =
    rawPhoto === undefined
      ? undefined
      : rawPhoto === '' ||
          (rawPhoto.length <= 80000 &&
            (rawPhoto.startsWith('https://') ||
              /^data:image\/(jpeg|jpg|png|webp);base64,.+/.test(rawPhoto)))
        ? rawPhoto
        : '';
  const payload = {
    doctorId: cleanId,
    name: sanitizeString(doctor.name, 120),
    title: sanitizeString(doctor.title, 60),
    specialty: sanitizeString(doctor.specialty, 120),
    qualification: sanitizeString(doctor.qualification, 200),
    bio: sanitizeString(doctor.bio, 1500),
    active: Boolean(doctor.active),
    slotDurationMinutes: Math.max(15, Math.min(180, Math.round(doctor.slotDurationMinutes || 60))),
    consultationFeeNote: sanitizeString(doctor.consultationFeeNote, 120),
    services: doctor.services
      .map((s) => sanitizeString(s, 120))
      .filter(Boolean)
      .slice(0, 30),
    ...(cleanCategories !== undefined ? { categories: cleanCategories } : {}),
    ...(safePhoto !== undefined ? { photoUrl: safePhoto } : {}),
    workingHours: doctor.workingHours.slice(0, 7).map((h) => ({
      day: sanitizeString(h.day, 20),
      open: sanitizeString(h.open, 10),
      close: sanitizeString(h.close, 10),
      closed: Boolean(h.closed),
    })),
    linkedUid: sanitizeString(doctor.linkedUid || '', 128),
    ...(doctor.loginEmail !== undefined
      ? { loginEmail: sanitizeString(doctor.loginEmail, 200) }
      : {}),
    ...(doctor.googleCalendarId !== undefined
      ? { googleCalendarId: sanitizeString(doctor.googleCalendarId, 200) }
      : {}),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      await setDoc(doc(getActiveDb(), 'doctors', cleanId), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(getActiveDb(), 'doctors', cleanId), payload);
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateDoctorSchedule(
  doctorId: string,
  updates: Partial<{
    workingHours: DoctorRecord['workingHours'];
    slotDurationMinutes: number;
    active: boolean;
    services: string[];
    bio: string;
    photoUrl: string;
  }>,
): Promise<void> {
  const path = `doctors/${doctorId}`;
  const cleanUpdates = { ...updates };
  if (typeof cleanUpdates.photoUrl === 'string') {
    const trimmed = cleanUpdates.photoUrl.trim();
    cleanUpdates.photoUrl =
      trimmed === '' ||
      (trimmed.length <= 80000 &&
        (trimmed.startsWith('https://') ||
          /^data:image\/(jpeg|jpg|png|webp);base64,.+/.test(trimmed)))
        ? trimmed
        : '';
  }
  try {
    await updateDoc(doc(getActiveDb(), 'doctors', doctorId), {
      ...cleanUpdates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateDoctorLoginLink(
  doctorId: string,
  linkedUid: string,
  loginEmail: string,
): Promise<void> {
  const cleanId = sanitizeString(doctorId, 128);
  const path = `doctors/${cleanId}`;
  try {
    await updateDoc(doc(getActiveDb(), 'doctors', cleanId), {
      linkedUid: sanitizeString(linkedUid, 128),
      loginEmail: sanitizeString(loginEmail, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDoctor(doctorId: string): Promise<void> {
  const path = `doctors/${doctorId}`;
  try {
    await deleteDoc(doc(getActiveDb(), 'doctors', doctorId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Doctor Slots CRUD (Non-PII Occupancy) ----------
export async function listDoctorSlots(): Promise<DoctorSlotRecord[]> {
  const path = 'doctorSlots';
  try {
    const q = query(collection(getActiveDb(), path), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DoctorSlotRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listDoctorSlotsByDoctor(doctorId: string): Promise<DoctorSlotRecord[]> {
  const cleanDoctorId = sanitizeString(doctorId, 128);
  if (!cleanDoctorId) return [];
  const path = 'doctorSlots';
  try {
    const q = query(collection(getActiveDb(), path), where('doctorId', '==', cleanDoctorId), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DoctorSlotRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listPublicDoctorSlots(
  doctorId?: string,
  date?: string,
): Promise<DoctorSlotRecord[]> {
  try {
    const q = query(
      collection(getActiveDb(), 'doctorSlots'),
      where('status', 'in', ['booked', 'requested', 'blocked']),
      limit(200),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as DoctorSlotRecord)
      .filter((s) => {
        if (doctorId && s.doctorId !== doctorId) return false;
        if (date && s.date !== date) return false;
        return true;
      });
  } catch (error) {
    console.warn('Unable to load public doctor slots:', error);
    return [];
  }
}

export async function createDoctorSlot(input: {
  slotId: string;
  doctorId: string;
  date: string;
  startAt: string;
  endAt: string;
  status: DoctorSlotStatus;
}): Promise<void> {
  const cleanSlotId = sanitizeString(input.slotId, 128);
  const path = `doctorSlots/${cleanSlotId}`;
  const ref = doc(getActiveDb(), 'doctorSlots', cleanSlotId);
  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
    if (exists) {
      await updateDoc(ref, {
        date: sanitizeString(input.date, 20),
        startAt: sanitizeString(input.startAt, 50),
        endAt: sanitizeString(input.endAt, 50),
        status: input.status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        slotId: cleanSlotId,
        doctorId: sanitizeString(input.doctorId, 128),
        date: sanitizeString(input.date, 20),
        startAt: sanitizeString(input.startAt, 50),
        endAt: sanitizeString(input.endAt, 50),
        status: input.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteDoctorSlot(slotId: string): Promise<void> {
  const path = `doctorSlots/${slotId}`;
  try {
    await deleteDoc(doc(getActiveDb(), 'doctorSlots', slotId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Doctor Messages CRUD (Two-Way Staff <-> Doctor Exchange) ----------
export async function listDoctorMessages(): Promise<DoctorMessageRecord[]> {
  const path = 'doctorMessages';
  try {
    const q = query(collection(getActiveDb(), path), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as DoctorMessageRecord)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listDoctorMessagesForDoctor(
  doctorId: string,
): Promise<DoctorMessageRecord[]> {
  const cleanDoctorId = sanitizeString(doctorId, 128);
  if (!cleanDoctorId) return [];
  const path = 'doctorMessages';
  try {
    const q = query(collection(getActiveDb(), path), where('doctorId', '==', cleanDoctorId), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as DoctorMessageRecord)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeDoctorMessages(
  onUpdate: (messages: DoctorMessageRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const path = 'doctorMessages';
  const q = query(collection(db, path), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as DoctorMessageRecord)
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onUpdate(rows);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        console.warn('Unable to subscribe to doctor messages:', error);
      }
    },
  );
}

export function subscribeDoctorMessagesForDoctor(
  doctorId: string,
  onUpdate: (messages: DoctorMessageRecord[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const cleanDoctorId = sanitizeString(doctorId, 128);
  if (!cleanDoctorId) return () => {};
  const path = 'doctorMessages';
  const q = query(collection(doctorDb, path), where('doctorId', '==', cleanDoctorId), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as DoctorMessageRecord)
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onUpdate(rows);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        console.warn('Unable to subscribe to assigned doctor messages:', error);
      }
    },
  );
}

export async function createDoctorMessage(input: {
  messageId?: string;
  doctorId: string;
  doctorName: string;
  senderRole: 'staff' | 'doctor';
  senderUid: string;
  senderName: string;
  category: DoctorMessageCategory;
  subject: string;
  body: string;
  patientName?: string;
  appointmentId?: string;
  leadId?: string;
}): Promise<DoctorMessageRecord> {
  const messageId = sanitizeString(input.messageId || generateId('dmsg'), 128);
  const path = `doctorMessages/${messageId}`;
  const payload = {
    messageId,
    doctorId: sanitizeString(input.doctorId, 128),
    doctorName: sanitizeString(input.doctorName, 120),
    senderRole: input.senderRole,
    senderUid: sanitizeString(input.senderUid, 128),
    senderName: sanitizeString(input.senderName, 120) || (input.senderRole === 'doctor' ? 'Doctor' : 'Staff'),
    category: input.category,
    subject: sanitizeString(input.subject, 160),
    body: sanitizeString(input.body, 2500),
    patientName: sanitizeString(input.patientName || '', 120),
    appointmentId: sanitizeString(input.appointmentId || '', 128),
    leadId: sanitizeString(input.leadId || '', 128),
    status: 'Sent' as DoctorMessageStatus,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(getActiveDb(), 'doctorMessages', messageId), payload);
    return {
      ...payload,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDoctorMessageStatus(
  messageId: string,
  status: DoctorMessageStatus,
): Promise<void> {
  const cleanId = sanitizeString(messageId, 128);
  const path = `doctorMessages/${cleanId}`;
  try {
    await updateDoc(doc(getActiveDb(), 'doctorMessages', cleanId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

