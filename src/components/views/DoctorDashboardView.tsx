import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Stethoscope,
  Plus,
  Search,
  Clock,
  CheckCircle2,
  AlertCircle,
  X,
  Loader2,
  Trash2,
  Edit3,
  Lock,
  Unlock,
  ExternalLink,
  CalendarCheck,
  Camera,
  UserCheck,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { DENTAL_SERVICE_CATALOG, getClinicDisplayName } from '../../data/clinicContent';
import { PREFERRED_TIME_SLOTS } from '../../data/defaultConfig';
import {
  bookAppointmentViaN8n,
  checkAppointmentAvailability,
  fetchDoctorCalendarMappings,
  sendDoctorOnboardingToN8n,
  stopFollowupViaN8n,
} from '../../lib/api';
import {
  type DoctorCalendarMapping,
  didDoctorAssignmentChange,
  resolveCalendarMappingForDoctor,
} from '../../lib/doctorCalendarResolver';
import {
  createDoctorMessage,
  createDoctorSlot,
  createDoctorUserProfile,
  deleteDoctor,
  deleteDoctorSlot,
  recordAutomationLog,
  saveDoctor,
  updateAppointment,
  updateDoctorLoginLink,
  updateDoctorMessageStatus,
  updateDoctorSchedule,
  updateLead,
  updateTeamMemberRole,
} from '../../lib/dataService';
import {
  FIREBASE_AUTH_DOMAIN,
  auth,
  mapAuthError,
  provisionDoctorAuthAccount,
  sendPasswordReset,
} from '../../lib/firebase';
import {
  DEFAULT_DOCTOR_WORKING_HOURS,
  DOCTOR_CATEGORIES,
  buildDeterministicSlotId,
  buildSampleDoctors,
  checkDoctorLocalAvailability,
  computeDoctorTimeSlots,
  getDoctorCategories,
  getServiceCategory,
} from '../../lib/doctorAvailability';
import {
  buildSlotIsoRange,
  formatDateTime,
  formatIsoDateDisplay,
  generateId,
  getTodayIso,
} from '../../lib/formatters';
import { compressDoctorAvatar, getDoctorInitials } from '../../lib/imageUtils';
import { StatusLabel } from '../StatusLabel';
import {
  canTransitionAppointmentStatus,
  isAttendanceStatus,
} from '../../lib/appointmentStatus';
import { ClinicDatePicker } from '../ui/ClinicDatePicker';
import { ClinicSelect } from '../ui/ClinicSelect';
import type {
  AppointmentRecord,
  AppointmentStatus,
  DoctorMessageCategory,
  DoctorMessageRecord,
  DoctorMessageStatus,
  DoctorRecord,
  DoctorSlotRecord,
  DoctorWorkingHour,
  LeadRecord,
  LeadStatus,
  PublicSettings,
  UserProfile,
  UserRole,
} from '../../types';

interface Props {
  doctors: DoctorRecord[];
  doctorSlots: DoctorSlotRecord[];
  doctorMessages: DoctorMessageRecord[];
  leads: LeadRecord[];
  appointments: AppointmentRecord[];
  publicSettings: PublicSettings;
  teamMembers: UserProfile[];
  currentUserUid: string;
  currentUserName: string;
  userRole: UserRole;
  initialDoctorId?: string;
  initialTab?: 'appointments' | 'leads' | 'messages' | 'schedules';
  openMessagesSignal?: number;
  onOpenDoctorPortal?: () => void;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const MESSAGE_CATEGORIES: DoctorMessageCategory[] = [
  'Patient Update',
  'Follow-up Request',
  'Reschedule Request',
  'Lab / Referral',
  'General Note',
];

const LEAD_STATUSES: LeadStatus[] = [
  'New',
  'Contacted',
  'Qualified',
  'Appointment Requested',
  'Booked',
  'Lost',
];

const APPT_STATUSES: AppointmentStatus[] = [
  'Requested',
  'Pending Confirmation',
  'Confirmed',
  'Rescheduled',
  'Cancelled',
  'Completed',
  'No-show',
];

export function DoctorDashboardView({
  doctors,
  doctorSlots,
  doctorMessages,
  leads,
  appointments,
  publicSettings,
  teamMembers,
  currentUserUid,
  currentUserName,
  userRole,
  initialDoctorId,
  initialTab,
  openMessagesSignal,
  onOpenDoctorPortal,
  onRefresh,
  onToast,
}: Props) {
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>(initialDoctorId || 'all');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [activeTab, setActiveTab] = useState<'appointments' | 'leads' | 'messages' | 'schedules'>(
    initialTab || 'appointments',
  );
  const [search, setSearch] = useState('');
  const [scheduleDate, setScheduleDate] = useState(getTodayIso());

  useEffect(() => {
    if (openMessagesSignal && openMessagesSignal > 0) {
      setActiveTab('messages');
      setSelectedDoctorId('all');
      setMsgFilter('from-doctor');
    }
  }, [openMessagesSignal]);

  // Staff <-> Doctor exchange state
  const [msgFilter, setMsgFilter] = useState<'all' | 'from-doctor' | 'sent'>('all');
  const [staffMsgDoctorId, setStaffMsgDoctorId] = useState('');
  const [staffMsgCategory, setStaffMsgCategory] = useState<DoctorMessageCategory>('Patient Update');
  const [staffMsgPatientKey, setStaffMsgPatientKey] = useState('');
  const [staffMsgSubject, setStaffMsgSubject] = useState('');
  const [staffMsgBody, setStaffMsgBody] = useState('');
  const [sendingStaffMsg, setSendingStaffMsg] = useState(false);
  const [updatingMsgId, setUpdatingMsgId] = useState('');

  // Availability quick-checker inside Doctor Dashboard
  const [checkTime, setCheckTime] = useState('10:00 AM');
  const [checkingLive, setCheckingLive] = useState(false);
  const [liveCheckResult, setLiveCheckResult] = useState<{
    available: boolean;
    message: string;
  } | null>(null);

  // Patient detail drawer (appointment or lead)
  const [selectedAppt, setSelectedAppt] = useState<AppointmentRecord | null>(null);
  const [apptStatus, setApptStatus] = useState<AppointmentStatus>('Requested');
  const [apptDoctorId, setApptDoctorId] = useState('');
  const [apptNotes, setApptNotes] = useState('');
  const [savingAppt, setSavingAppt] = useState(false);
  const [bookingCalendar, setBookingCalendar] = useState(false);
  const [retryingCalendarSync, setRetryingCalendarSync] = useState(false);
  const [copiedCalendarField, setCopiedCalendarField] = useState<string>('');
  const [pendingCalendarSyncByAppt, setPendingCalendarSyncByAppt] = useState<
    Record<
      string,
      {
        appointmentId: string;
        leadId: string;
        calendarId: string;
        calendarEventId: string;
        calendarEventUrl: string;
        doctorId: string;
        doctorName: string;
        startAt: string;
        endAt: string;
        notes: string;
        preferredDate: string;
        preferredTime: string;
        errorMessage: string;
        bookingMessage: string;
      }
    >
  >({});

  const [selectedLead, setSelectedLead] = useState<LeadRecord | null>(null);
  const [leadDoctorId, setLeadDoctorId] = useState('');
  const [savingLead, setSavingLead] = useState(false);

  // Doctor add/edit modal
  const [doctorModalOpen, setDoctorModalOpen] = useState(false);
  const [editingDoctor, setEditingDoctor] = useState<DoctorRecord | null>(null);
  const [docName, setDocName] = useState('');
  const [docTitle, setDocTitle] = useState('DDS');
  const [docSpecialty, setDocSpecialty] = useState('');
  const [docQualification, setDocQualification] = useState('');
  const [docBio, setDocBio] = useState('');
  const [docFeeNote, setDocFeeNote] = useState('Standard consultation');
  const [docDuration, setDocDuration] = useState(60);
  const [docActive, setDocActive] = useState(true);
  const [docLinkedUid, setDocLinkedUid] = useState('');
  const [docCreateLogin, setDocCreateLogin] = useState(false);
  const [docLoginEmail, setDocLoginEmail] = useState('');
  const [doctorCalendarMappings, setDoctorCalendarMappings] = useState<DoctorCalendarMapping[]>([]);
  const [loadingCalendarMappings, setLoadingCalendarMappings] = useState(false);
  const [docLoginPassword, setDocLoginPassword] = useState('');
  const [showDocPassword, setShowDocPassword] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [editingLoginEmail, setEditingLoginEmail] = useState(false);
  const [newDoctorEmail, setNewDoctorEmail] = useState('');
  const [newDoctorPassword, setNewDoctorPassword] = useState('');
  const [showNewDocPassword, setShowNewDocPassword] = useState(false);
  const [sendResetOnEmailUpdate, setSendResetOnEmailUpdate] = useState(false);
  const [updatingDoctorEmail, setUpdatingDoctorEmail] = useState(false);
  const [docPhotoUrl, setDocPhotoUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    async function loadCanonicalMappings() {
      if (userRole !== 'admin' && userRole !== 'staff') return;
      const user = auth.currentUser;
      if (!user) return;
      setLoadingCalendarMappings(true);
      try {
        const idToken = await user.getIdToken();
        const mappings = await fetchDoctorCalendarMappings(idToken);
        if (active) setDoctorCalendarMappings(mappings);
      } catch {
        if (active) setDoctorCalendarMappings([]);
      } finally {
        if (active) setLoadingCalendarMappings(false);
      }
    }
    void loadCanonicalMappings();
    return () => {
      active = false;
    };
  }, [currentUserUid, userRole]);

  const selectedApptDoc = useMemo(
    () => doctors.find((d) => d.doctorId === apptDoctorId) || null,
    [doctors, apptDoctorId],
  );

  const resolvedApptCalendar = useMemo(
    () =>
      selectedApptDoc
        ? resolveCalendarMappingForDoctor(doctorCalendarMappings, selectedApptDoc)
        : null,
    [doctorCalendarMappings, selectedApptDoc],
  );

  const hasApptDoctorChanged = useMemo(() => {
    if (!selectedAppt) return false;
    return didDoctorAssignmentChange(
      { doctorId: selectedAppt.doctorId, doctorName: selectedAppt.doctorName },
      apptDoctorId,
      selectedApptDoc?.name || '',
      doctorCalendarMappings,
    );
  }, [selectedAppt, apptDoctorId, selectedApptDoc, doctorCalendarMappings]);

  const resolvedDocModalCalendar = useMemo(
    () =>
      resolveCalendarMappingForDoctor(doctorCalendarMappings, {
        doctorId: editingDoctor?.doctorId || '',
        name: docName,
      }),
    [doctorCalendarMappings, editingDoctor, docName],
  );
  const [docCategories, setDocCategories] = useState<string[]>([]);
  const [docServices, setDocServices] = useState<string[]>([]);
  const [docHours, setDocHours] = useState<DoctorWorkingHour[]>(
    DEFAULT_DOCTOR_WORKING_HOURS.map((h) => ({ ...h })),
  );
  const [savingDoctor, setSavingDoctor] = useState(false);
  const [seedingDoctors, setSeedingDoctors] = useState(false);
  const [slotActionLoading, setSlotActionLoading] = useState('');

  const groupedServiceOptions = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const cat of DOCTOR_CATEGORIES) {
      groups.set(cat, []);
    }
    const seen = new Set<string>();
    for (const item of DENTAL_SERVICE_CATALOG) {
      groups.get(item.category)?.push(item.title);
      seen.add(item.title.toLowerCase());
    }
    const custom: string[] = [];
    for (const srv of publicSettings.services) {
      if (!seen.has(srv.name.toLowerCase())) {
        custom.push(srv.name);
        seen.add(srv.name.toLowerCase());
      }
    }
    if (custom.length > 0) {
      groups.set('Other Services', custom);
    }
    return Array.from(groups.entries()).map(([category, items]) => ({ category, items }));
  }, [publicSettings.services]);

  const filteredDoctors = useMemo(() => {
    if (categoryFilter === 'All') return doctors;
    if (categoryFilter === 'Uncategorized') {
      return doctors.filter((d) => getDoctorCategories(d).length === 0);
    }
    return doctors.filter((d) => getDoctorCategories(d).includes(categoryFilter as (typeof DOCTOR_CATEGORIES)[number]));
  }, [doctors, categoryFilter]);

  const myDoctor = useMemo(
    () => doctors.find((d) => d.linkedUid && d.linkedUid === currentUserUid) || null,
    [doctors, currentUserUid],
  );

  const activeDoctor = useMemo(
    () => (selectedDoctorId === 'all' ? null : doctors.find((d) => d.doctorId === selectedDoctorId) || null),
    [doctors, selectedDoctorId],
  );

  const todayIso = getTodayIso();

  const doctorStats = useMemo(() => {
    const map = new Map<
      string,
      { leads: number; appointments: number; pending: number; confirmed: number; today: number }
    >();
    for (const d of doctors) {
      map.set(d.doctorId, { leads: 0, appointments: 0, pending: 0, confirmed: 0, today: 0 });
    }
    for (const lead of leads) {
      if (lead.doctorId && map.has(lead.doctorId)) {
        map.get(lead.doctorId)!.leads += 1;
      }
    }
    for (const appt of appointments) {
      if (appt.doctorId && map.has(appt.doctorId)) {
        const entry = map.get(appt.doctorId)!;
        entry.appointments += 1;
        if (
          ['Requested', 'Pending Confirmation'].includes(appt.status) ||
          (appt.status === 'Rescheduled' && !appt.bookingConfirmed)
        ) {
          entry.pending += 1;
        }
        if ((appt.status === 'Confirmed' || appt.status === 'Rescheduled') && appt.bookingConfirmed) {
          entry.confirmed += 1;
        }
        if (appt.preferredDate === todayIso && appt.status !== 'Cancelled') {
          entry.today += 1;
        }
      }
    }
    return map;
  }, [doctors, leads, appointments, todayIso]);

  const scopedAppointments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return appointments.filter((a) => {
      if (selectedDoctorId === 'unassigned') {
        if (a.doctorId) return false;
      } else if (selectedDoctorId !== 'all' && a.doctorId !== selectedDoctorId) {
        return false;
      }
      if (!q) return true;
      return (
        a.fullName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.phone.toLowerCase().includes(q) ||
        a.service.toLowerCase().includes(q) ||
        (a.doctorName || '').toLowerCase().includes(q)
      );
    });
  }, [appointments, selectedDoctorId, search]);

  const scopedLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (selectedDoctorId === 'unassigned') {
        if (l.doctorId) return false;
      } else if (selectedDoctorId !== 'all' && l.doctorId !== selectedDoctorId) {
        return false;
      }
      if (!q) return true;
      return (
        l.fullName.toLowerCase().includes(q) ||
        l.email.toLowerCase().includes(q) ||
        l.phone.toLowerCase().includes(q) ||
        l.service.toLowerCase().includes(q) ||
        (l.doctorName || '').toLowerCase().includes(q)
      );
    });
  }, [leads, selectedDoctorId, search]);

  const unreadDoctorMessages = useMemo(
    () => doctorMessages.filter((m) => m.senderRole === 'doctor' && m.status === 'Sent').length,
    [doctorMessages],
  );

  const scopedMessages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return doctorMessages.filter((m) => {
      if (selectedDoctorId !== 'all' && selectedDoctorId !== 'unassigned' && m.doctorId !== selectedDoctorId) {
        return false;
      }
      if (msgFilter === 'from-doctor' && m.senderRole !== 'doctor') return false;
      if (msgFilter === 'sent' && m.senderRole !== 'staff') return false;
      if (!q) return true;
      return (
        m.subject.toLowerCase().includes(q) ||
        m.body.toLowerCase().includes(q) ||
        m.doctorName.toLowerCase().includes(q) ||
        m.patientName.toLowerCase().includes(q)
      );
    });
  }, [doctorMessages, selectedDoctorId, msgFilter, search]);

  const targetMsgDoctorId =
    staffMsgDoctorId ||
    (selectedDoctorId !== 'all' && selectedDoctorId !== 'unassigned'
      ? selectedDoctorId
      : doctors[0]?.doctorId || '');

  const staffMsgPatientOptions = useMemo(() => {
    const targetDoc = doctors.find((d) => d.doctorId === targetMsgDoctorId);
    if (!targetDoc) return [];
    const items: Array<{ value: string; label: string; description: string; patientName: string; appointmentId: string; leadId: string }> = [];
    for (const a of appointments) {
      if (a.doctorId === targetDoc.doctorId) {
        items.push({
          value: `appt:${a.appointmentId}`,
          label: `${a.fullName} — ${a.service}`,
          description: `${formatIsoDateDisplay(a.preferredDate)} · ${a.preferredTime}`,
          patientName: a.fullName,
          appointmentId: a.appointmentId,
          leadId: a.leadId,
        });
      }
    }
    for (const l of leads) {
      if (l.doctorId === targetDoc.doctorId && !appointments.some((a) => a.leadId === l.leadId)) {
        items.push({
          value: `lead:${l.leadId}`,
          label: `${l.fullName} — ${l.service}`,
          description: 'Assigned lead inquiry',
          patientName: l.fullName,
          appointmentId: '',
          leadId: l.leadId,
        });
      }
    }
    return items;
  }, [doctors, appointments, leads, targetMsgDoctorId]);

  async function handleSendStaffMessage(e: React.FormEvent) {
    e.preventDefault();
    const targetDoc = doctors.find((d) => d.doctorId === targetMsgDoctorId);
    if (!targetDoc) {
      onToast('error', 'Select a doctor', 'Choose which doctor should receive this update.');
      return;
    }
    if (!staffMsgSubject.trim() || !staffMsgBody.trim()) {
      onToast('error', 'Missing details', 'Enter both a subject and message.');
      return;
    }
    const matchedPatient = staffMsgPatientOptions.find((p) => p.value === staffMsgPatientKey);
    setSendingStaffMsg(true);
    try {
      await createDoctorMessage({
        doctorId: targetDoc.doctorId,
        doctorName: targetDoc.name,
        senderRole: 'staff',
        senderUid: currentUserUid,
        senderName: currentUserName || 'Clinic Staff',
        category: staffMsgCategory,
        subject: staffMsgSubject.trim(),
        body: staffMsgBody.trim(),
        patientName: matchedPatient?.patientName || '',
        appointmentId: matchedPatient?.appointmentId || '',
        leadId: matchedPatient?.leadId || '',
      });
      setStaffMsgSubject('');
      setStaffMsgBody('');
      setStaffMsgPatientKey('');
      onToast('success', `Sent to ${targetDoc.name}`, 'The doctor can now view this inside their Doctor Portal.');
      await onRefresh();
    } catch (err) {
      onToast(
        'error',
        'Could not send update',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSendingStaffMsg(false);
    }
  }

  async function handleStaffMsgStatus(messageId: string, status: DoctorMessageStatus) {
    setUpdatingMsgId(messageId);
    try {
      await updateDoctorMessageStatus(messageId, status);
      await onRefresh();
    } catch (err) {
      onToast(
        'error',
        'Could not update message status',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setUpdatingMsgId('');
    }
  }

  const summaryKpis = useMemo(() => {
    const pending = scopedAppointments.filter(
      (a) =>
        ['Requested', 'Pending Confirmation'].includes(a.status) ||
        (a.status === 'Rescheduled' && !a.bookingConfirmed),
    ).length;
    const confirmed = scopedAppointments.filter(
      (a) => (a.status === 'Confirmed' || a.status === 'Rescheduled') && a.bookingConfirmed,
    ).length;
    const todayCount = scopedAppointments.filter(
      (a) => a.preferredDate === todayIso && a.status !== 'Cancelled',
    ).length;
    const busySlots = doctorSlots.filter((s) =>
      selectedDoctorId === 'all' || selectedDoctorId === 'unassigned'
        ? true
        : s.doctorId === selectedDoctorId,
    ).length;

    return {
      assignedLeads: scopedLeads.length,
      totalAppts: scopedAppointments.length,
      pending,
      confirmed,
      todayCount,
      busySlots,
    };
  }, [scopedAppointments, scopedLeads, doctorSlots, selectedDoctorId, todayIso]);

  const computedSlots = useMemo(() => {
    if (!activeDoctor) return [];
    return computeDoctorTimeSlots(
      activeDoctor,
      scheduleDate,
      publicSettings.defaultTimezone || 'America/New_York',
      doctorSlots,
    );
  }, [activeDoctor, scheduleDate, publicSettings.defaultTimezone, doctorSlots]);

  const localQuickCheck = useMemo(() => {
    if (!activeDoctor || !scheduleDate || !checkTime) return null;
    return checkDoctorLocalAvailability({
      doctor: activeDoctor,
      date: scheduleDate,
      time: checkTime,
      timezone: publicSettings.defaultTimezone || 'America/New_York',
      slots: doctorSlots,
    });
  }, [activeDoctor, scheduleDate, checkTime, publicSettings.defaultTimezone, doctorSlots]);

  function openAddDoctorModal() {
    setEditingDoctor(null);
    setDocName('');
    setDocTitle('DDS');
    setDocSpecialty('General Dentistry');
    setDocQualification('');
    setDocBio('');
    setDocFeeNote('Standard consultation');
    setDocDuration(60);
    setDocActive(true);
    setDocLinkedUid('');
    setDocCreateLogin(true);
    setDocLoginEmail('');
    setDocLoginPassword('');
    setShowDocPassword(false);
    setEditingLoginEmail(false);
    setNewDoctorEmail('');
    setNewDoctorPassword('');
    setShowNewDocPassword(false);
    setSendResetOnEmailUpdate(false);
    setDocPhotoUrl('');
    setDocCategories(['Preventive & General']);
    setDocServices([]);
    setDocHours(DEFAULT_DOCTOR_WORKING_HOURS.map((h) => ({ ...h })));
    setDoctorModalOpen(true);
  }

  function openEditDoctorModal(doctor: DoctorRecord) {
    setEditingDoctor(doctor);
    setDocName(doctor.name);
    setDocTitle(doctor.title || '');
    setDocSpecialty(doctor.specialty);
    setDocQualification(doctor.qualification || '');
    setDocBio(doctor.bio || '');
    setDocFeeNote(doctor.consultationFeeNote || '');
    setDocDuration(doctor.slotDurationMinutes || 60);
    setDocActive(doctor.active);
    setDocLinkedUid(doctor.linkedUid || '');
    setDocCreateLogin(false);
    setDocLoginEmail(doctor.loginEmail || '');
    setDocLoginPassword('');
    setShowDocPassword(false);
    setEditingLoginEmail(false);
    setNewDoctorEmail('');
    setNewDoctorPassword('');
    setShowNewDocPassword(false);
    setSendResetOnEmailUpdate(false);
    setDocPhotoUrl(doctor.photoUrl || '');
    setDocCategories(getDoctorCategories(doctor));
    setDocServices(doctor.services || []);
    setDocHours(
      doctor.workingHours?.length === 7
        ? doctor.workingHours.map((h) => ({ ...h }))
        : DEFAULT_DOCTOR_WORKING_HOURS.map((h) => ({ ...h })),
    );
    setDoctorModalOpen(true);
  }

  function generateTempPassword(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
    const bytes = new Uint8Array(14);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  }

  async function handleSendDoctorResetEmail(email: string) {
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      onToast('error', 'No valid login email', 'Enter or link a valid email address for this doctor account.');
      return;
    }
    setSendingReset(true);
    try {
      await sendPasswordReset(cleanEmail);
      onToast('success', 'Password reset link sent', `Sent a reset link to ${cleanEmail}.`);
    } catch (err) {
      onToast('error', 'Could not send reset link', mapAuthError(err));
    } finally {
      setSendingReset(false);
    }
  }

  async function handleCopyDoctorPortalLink() {
    const url = `${window.location.origin}/doctor`;
    try {
      await navigator.clipboard.writeText(url);
      onToast('success', 'Doctor Portal link copied', url);
    } catch {
      onToast('info', 'Doctor Portal URL', url);
    }
  }

  function buildDoctorPortalMailto(email: string, doctorName: string): string | null {
    const cleanEmail = email.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) return null;
    const portalUrl = `${window.location.origin}/doctor`;
    const subject = `Your ${publicSettings.businessName || 'Clinic'} Doctor Portal Access`;
    const body = [
      `Hello ${doctorName || 'Doctor'},`,
      '',
      `You can access your private Doctor Portal here:`,
      portalUrl,
      '',
      `Sign in with this email address: ${cleanEmail}`,
      `If you need to set or reset your password, use the "Forgot password?" link on the sign-in screen.`,
    ].join('\n');
    return `mailto:${encodeURIComponent(cleanEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  async function handleUpdateDoctorLoginEmail() {
    if (userRole !== 'admin' || !editingDoctor) return;
    const cleanNewEmail = newDoctorEmail.trim();
    const currentEmail = (
      teamMembers.find((m) => m.uid === docLinkedUid)?.email ||
      docLoginEmail ||
      editingDoctor.loginEmail ||
      ''
    ).trim();

    if (!cleanNewEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanNewEmail)) {
      onToast('error', 'Valid email required', 'Enter a valid new email address for this doctor.');
      return;
    }
    if (cleanNewEmail.toLowerCase() === currentEmail.toLowerCase()) {
      onToast('info', 'Same email address', 'Enter a different email address to switch login accounts, or use Send Reset Link.');
      return;
    }
    if (newDoctorPassword.length < 6) {
      onToast('error', 'Password too short', 'Set a temporary password of at least 6 characters (or click Generate).');
      return;
    }

    const prevUid = docLinkedUid;
    setUpdatingDoctorEmail(true);
    try {
      const provisioned = await provisionDoctorAuthAccount(
        docName.trim() || editingDoctor.name,
        cleanNewEmail,
        newDoctorPassword,
      );
      await createDoctorUserProfile({
        uid: provisioned.uid,
        name: docName.trim() || editingDoctor.name,
        email: provisioned.email,
        doctorId: editingDoctor.doctorId,
      });
      await updateDoctorLoginLink(editingDoctor.doctorId, provisioned.uid, provisioned.email);

      // Immediately revoke the previous non-admin account's link to this doctor's patient records
      if (prevUid && prevUid !== provisioned.uid) {
        const prevMember = teamMembers.find((m) => m.uid === prevUid);
        if (prevMember && prevMember.role !== 'admin') {
          await updateTeamMemberRole(prevUid, prevMember.name, prevMember.role, '').catch(() => null);
        }
      }

      let resetSent = false;
      let resetError = '';
      if (sendResetOnEmailUpdate) {
        try {
          await sendPasswordReset(provisioned.email);
          resetSent = true;
        } catch (resetErr) {
          resetSent = false;
          resetError = mapAuthError(resetErr);
        }
      }

      setDocLinkedUid(provisioned.uid);
      setDocLoginEmail(provisioned.email);
      setEditingDoctor((prev) =>
        prev ? { ...prev, linkedUid: provisioned.uid, loginEmail: provisioned.email } : prev,
      );
      setNewDoctorPassword('');
      setNewDoctorEmail('');
      setEditingLoginEmail(false);
      const onboarding = await triggerDoctorOnboarding({
        event: 'doctor_credentials_updated',
        doctorId: editingDoctor.doctorId,
        doctorName: docName.trim() || editingDoctor.name,
        title: docTitle.trim() || editingDoctor.title,
        specialty: docSpecialty.trim() || editingDoctor.specialty,
        bio: docBio.trim() || editingDoctor.bio,
        email: provisioned.email,
      });
      if (onboarding.ok) {
        onToast(
          'success',
          'Doctor saved and onboarding email sent',
          sendResetOnEmailUpdate && !resetSent
            ? `Onboarding email sent to ${provisioned.email} via n8n. Optional Firebase reset email failed: ${resetError}`
            : `Login switched to ${provisioned.email} and the onboarding email was sent via n8n.`,
        );
      } else {
        onToast(
          'error',
          'Doctor saved, but onboarding email could not be sent',
          onboarding.error || 'Please check your n8n webhook configuration and try again.',
        );
      }
      await onRefresh();
    } catch (err) {
      onToast('error', 'Could not update doctor email', mapAuthError(err));
    } finally {
      setUpdatingDoctorEmail(false);
    }
  }

  async function triggerDoctorOnboarding(input: {
    event: 'doctor_created' | 'doctor_credentials_updated';
    doctorId: string;
    doctorName: string;
    title: string;
    specialty: string;
    bio: string;
    email: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const cleanEmail = input.email.trim();
    const portalUrl = `${window.location.origin}/doctor`;
    const clinicName = getClinicDisplayName(publicSettings.businessName);
    const sentAt = new Date().toISOString();
    const safeSummary = JSON.stringify({
      event: input.event,
      clinicName,
      doctorId: input.doctorId,
      doctorName: input.doctorName,
      title: input.title ?? '',
      specialty: input.specialty ?? '',
      email: cleanEmail,
      username: cleanEmail,
      portalUrl,
      sentAt,
    });
    const fallbackExecId = generateId('doc_onboard');
    try {
      const currentAdmin = auth.currentUser;
      if (!currentAdmin) {
        return { ok: false, error: 'You must be signed in as a verified admin.' };
      }
      const idToken = await currentAdmin.getIdToken();
      const result = await sendDoctorOnboardingToN8n(
        {
          event: input.event,
          clinicName,
          doctorId: input.doctorId,
          doctorName: input.doctorName,
          title: input.title ?? '',
          specialty: input.specialty ?? '',
          bio: input.bio ?? '',
          email: cleanEmail,
          username: cleanEmail,
          portalUrl,
          sentAt,
          mode: 'production',
        },
        idToken,
      );

      const errorText = result.error || result.message || 'n8n webhook did not confirm email delivery.';

      // Log strictly safe metadata (never passwords, tokens, or setup URLs).
      await recordAutomationLog({
        executionId: result.executionId || fallbackExecId,
        workflowName: 'Doctor Portal Onboarding',
        leadId: input.doctorId,
        status: result.success && result.emailSent ? 'Success' : 'Failed',
        responseMessage: result.success && result.emailSent
          ? result.message || 'Doctor onboarding email sent'
          : errorText,
        errorDetails: result.success && result.emailSent ? '' : errorText,
        payloadSummary: safeSummary,
        httpStatus: result.httpStatus || 0,
        endpointType: result.endpointType || 'production',
      }).catch(() => {});

      if (result.success && result.emailSent) {
        return { ok: true };
      }
      return {
        ok: false,
        error: result.httpStatus ? `HTTP ${result.httpStatus}: ${errorText}` : errorText,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach onboarding webhook.';
      await recordAutomationLog({
        executionId: fallbackExecId,
        workflowName: 'Doctor Portal Onboarding',
        leadId: input.doctorId,
        status: 'Failed',
        responseMessage: message.slice(0, 600),
        errorDetails: message.slice(0, 600),
        payloadSummary: safeSummary,
        httpStatus: 0,
        endpointType: 'production',
      }).catch(() => {});
      return { ok: false, error: message };
    }
  }

  async function handleSaveDoctor(e: React.FormEvent) {
    e.preventDefault();
    if (docName.trim().length < 2 || !docSpecialty.trim()) {
      onToast('error', 'Validation error', 'Doctor name and specialty are required.');
      return;
    }

    const canFullEdit = userRole === 'admin';
    if (canFullEdit && docCategories.length === 0) {
      onToast(
        'error',
        'Category required',
        'Select at least one category for this doctor.',
      );
      return;
    }

    const shouldProvisionLogin = canFullEdit && docCreateLogin && !docLinkedUid;
    if (shouldProvisionLogin) {
      const cleanEmail = docLoginEmail.trim();
      if (!cleanEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
        onToast('error', 'Valid email required', 'Enter a valid email address for the doctor login account.');
        return;
      }
      if (docLoginPassword.length < 6) {
        onToast('error', 'Password too short', 'Doctor password must be at least 6 characters.');
        return;
      }
    }

    const isNew = !editingDoctor;
    const slug = docName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/^dr_+/, '')
      .slice(0, 50);
    const doctorId = editingDoctor?.doctorId || `dr_${slug || generateId('doc')}`;

    setSavingDoctor(true);
    try {
      if (canFullEdit) {
        let finalLinkedUid = docLinkedUid;
        let finalLoginEmail =
          teamMembers.find((m) => m.uid === docLinkedUid)?.email ||
          docLoginEmail ||
          editingDoctor?.loginEmail ||
          '';

        if (shouldProvisionLogin) {
          const provisioned = await provisionDoctorAuthAccount(
            docName.trim(),
            docLoginEmail.trim(),
            docLoginPassword,
          );
          finalLinkedUid = provisioned.uid;
          finalLoginEmail = provisioned.email;
          await createDoctorUserProfile({
            uid: provisioned.uid,
            name: docName.trim(),
            email: provisioned.email,
            doctorId,
          });
        }

        await saveDoctor(
          {
            doctorId,
            name: docName.trim(),
            title: docTitle.trim(),
            specialty: docSpecialty.trim(),
            qualification: docQualification.trim(),
            bio: docBio.trim(),
            active: docActive,
            slotDurationMinutes: docDuration,
            consultationFeeNote: docFeeNote.trim(),
            categories: docCategories,
            services: docServices,
            photoUrl: docPhotoUrl,
            workingHours: docHours,
            linkedUid: finalLinkedUid,
            loginEmail: finalLinkedUid ? finalLoginEmail : '',
            googleCalendarId: resolvedDocModalCalendar?.calendarId || '',
          },
          isNew,
        );

        setDocLoginPassword('');
        setDoctorModalOpen(false);
        if (shouldProvisionLogin) {
          const onboarding = await triggerDoctorOnboarding({
            event: 'doctor_created',
            doctorId,
            doctorName: docName.trim(),
            title: docTitle.trim(),
            specialty: docSpecialty.trim(),
            bio: docBio.trim(),
            email: finalLoginEmail,
          });
          if (onboarding.ok) {
            onToast(
              'success',
              'Doctor saved and onboarding email sent',
              `Account ${finalLoginEmail} was saved and the onboarding email was sent via n8n.`,
            );
          } else {
            onToast(
              'error',
              'Doctor saved, but onboarding email could not be sent',
              onboarding.error || 'Please check your n8n webhook configuration and try again.',
            );
          }
        } else {
          onToast('success', isNew ? 'Doctor added' : 'Doctor profile updated');
        }
      } else if (editingDoctor) {
        await updateDoctorSchedule(editingDoctor.doctorId, {
          workingHours: docHours,
          slotDurationMinutes: docDuration,
          active: docActive,
          services: docServices,
          bio: docBio.trim(),
          photoUrl: docPhotoUrl,
        });
        setDoctorModalOpen(false);
        onToast('success', 'Doctor profile updated');
      }
      await onRefresh();
      if (isNew) setSelectedDoctorId(doctorId);
    } catch (err) {
      onToast('error', 'Could not save doctor', mapAuthError(err));
    } finally {
      setSavingDoctor(false);
    }
  }

  async function handleDoctorPhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressDoctorAvatar(file);
      setDocPhotoUrl(dataUrl);
      onToast('success', 'Photo ready', 'Click Save Doctor to apply the new profile picture.');
    } catch (err) {
      onToast(
        'error',
        'Could not process photo',
        err instanceof Error ? err.message : 'Please try a different image.',
      );
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleDeleteDoctor(doctor: DoctorRecord) {
    if (userRole !== 'admin') return;
    try {
      await deleteDoctor(doctor.doctorId);
      if (selectedDoctorId === doctor.doctorId) setSelectedDoctorId('all');
      setDoctorModalOpen(false);
      onToast('info', `${doctor.name} removed`);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Could not delete doctor', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleAddSampleDoctors() {
    if (userRole !== 'admin' || seedingDoctors) return;
    setSeedingDoctors(true);
    try {
      const samples = buildSampleDoctors(publicSettings.services.map((s) => s.name));
      for (const docItem of samples) {
        await saveDoctor(docItem, true);
      }
      onToast('success', 'Sample doctors added', 'You can edit their profiles and schedules anytime.');
      await onRefresh();
    } catch (err) {
      onToast('error', 'Failed to add sample doctors', err instanceof Error ? err.message : undefined);
    } finally {
      setSeedingDoctors(false);
    }
  }

  async function handleQuickLiveCheck() {
    if (!activeDoctor) return;
    const range = buildSlotIsoRange(
      scheduleDate,
      checkTime,
      publicSettings.defaultTimezone || 'America/New_York',
      activeDoctor.slotDurationMinutes || 60,
    );
    if (!range) {
      setLiveCheckResult({ available: false, message: 'Invalid date or time.' });
      return;
    }

    setCheckingLive(true);
    setLiveCheckResult(null);
    try {
      const res = await checkAppointmentAvailability({
        startAt: range.startAt,
        endAt: range.endAt,
        timezone: publicSettings.defaultTimezone || 'America/New_York',
        customerName: 'Schedule Check',
        service: activeDoctor.services[0] || 'Consultation',
        doctorId: activeDoctor.doctorId,
        doctorName: activeDoctor.name,
      });
      setLiveCheckResult({
        available: res.available,
        message: res.message,
      });
    } catch (err) {
      setLiveCheckResult({
        available: false,
        message: err instanceof Error ? err.message : 'Unable to reach calendar availability webhook.',
      });
    } finally {
      setCheckingLive(false);
    }
  }

  async function handleToggleSlotBlock(timeLabel: string, existingSlot?: DoctorSlotRecord) {
    if (!activeDoctor) return;
    setSlotActionLoading(timeLabel);
    try {
      if (existingSlot) {
        await deleteDoctorSlot(existingSlot.slotId);
        onToast('info', 'Slot released', `${timeLabel} is now open for ${activeDoctor.name}.`);
      } else {
        const range = buildSlotIsoRange(
          scheduleDate,
          timeLabel,
          publicSettings.defaultTimezone || 'America/New_York',
          activeDoctor.slotDurationMinutes || 60,
        );
        if (!range) return;
        const slotId = buildDeterministicSlotId(activeDoctor.doctorId, scheduleDate, timeLabel);
        await createDoctorSlot({
          slotId,
          doctorId: activeDoctor.doctorId,
          date: scheduleDate,
          startAt: range.startAt,
          endAt: range.endAt,
          status: 'blocked',
        });
        onToast('success', 'Slot blocked', `${timeLabel} blocked for ${activeDoctor.name}.`);
      }
      await onRefresh();
    } catch (err) {
      onToast('error', 'Slot update failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSlotActionLoading('');
    }
  }

  function openApptDrawer(appt: AppointmentRecord) {
    setSelectedAppt(appt);
    setApptStatus(appt.status);
    setApptDoctorId(appt.doctorId || '');
    setApptNotes(appt.notes || '');
    setCopiedCalendarField('');
  }

  async function handleCopyCalendarValue(value: string, fieldKey: string, label: string) {
    const clean = (value || '').trim();
    if (!clean) return;
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedCalendarField(fieldKey);
      window.setTimeout(() => {
        setCopiedCalendarField((prev) => (prev === fieldKey ? '' : prev));
      }, 2000);
      onToast('success', `${label} copied`);
    } catch {
      onToast('error', `Could not copy ${label}`, 'Please select and copy the value manually.');
    }
  }

  async function persistConfirmedBookingToFirebase(sync: {
    appointmentId: string;
    leadId: string;
    calendarId: string;
    calendarEventId: string;
    calendarEventUrl: string;
    doctorId: string;
    doctorName: string;
    startAt: string;
    endAt: string;
    notes: string;
    preferredDate: string;
    preferredTime: string;
    bookingMessage: string;
  }) {
    await updateAppointment(sync.appointmentId, {
      status: 'Confirmed',
      bookingConfirmed: true,
      ...(sync.calendarId ? { calendarId: sync.calendarId } : {}),
      calendarEventId: sync.calendarEventId,
      calendarEventUrl: sync.calendarEventUrl,
      needsCalendarReview: !sync.doctorId,
      startAt: sync.startAt,
      endAt: sync.endAt,
      notes: sync.notes,
      doctorId: sync.doctorId,
      doctorName: sync.doctorName,
    });

    await updateLead(sync.leadId, {
      status: 'Booked',
      followUpOptOut: true,
      followupQueueStatus: 'stopped',
      doctorId: sync.doctorId,
      doctorName: sync.doctorName,
    }).catch(() => null);

    if (sync.doctorId && sync.preferredDate && sync.preferredTime) {
      const slotId = buildDeterministicSlotId(
        sync.doctorId,
        sync.preferredDate,
        sync.preferredTime,
      );
      await createDoctorSlot({
        slotId,
        doctorId: sync.doctorId,
        date: sync.preferredDate,
        startAt: sync.startAt,
        endAt: sync.endAt,
        status: 'booked',
      }).catch(() => null);
    }

    await stopFollowupViaN8n({ leadId: sync.leadId, optedOut: true }).catch(() => null);

    setPendingCalendarSyncByAppt((prev) => {
      if (!(sync.appointmentId in prev)) return prev;
      const next = { ...prev };
      delete next[sync.appointmentId];
      return next;
    });

    setSelectedAppt((prev) =>
      prev && prev.appointmentId === sync.appointmentId
        ? {
            ...prev,
            status: 'Confirmed',
            bookingConfirmed: true,
            ...(sync.calendarId ? { calendarId: sync.calendarId } : {}),
            calendarEventId: sync.calendarEventId,
            calendarEventUrl: sync.calendarEventUrl,
            needsCalendarReview: !sync.doctorId,
            startAt: sync.startAt,
            endAt: sync.endAt,
            notes: sync.notes,
            doctorId: sync.doctorId,
            doctorName: sync.doctorName,
          }
        : prev,
    );
    setApptStatus('Confirmed');
    setApptDoctorId(sync.doctorId);
    setApptNotes(sync.notes);

    onToast('success', 'Appointment confirmed', sync.bookingMessage);
    await onRefresh();
  }

  async function handleRetryPendingCalendarSync(appointmentId: string) {
    const pending = pendingCalendarSyncByAppt[appointmentId];
    if (!pending || retryingCalendarSync) return;
    setRetryingCalendarSync(true);
    try {
      await persistConfirmedBookingToFirebase(pending);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unable to save confirmation to Firebase.';
      setPendingCalendarSyncByAppt((prev) => ({
        ...prev,
        [appointmentId]: { ...pending, errorMessage: errMsg },
      }));
      onToast(
        'error',
        'Firebase save still failed',
        'Do NOT rebook this slot. The Google Calendar event already exists.',
      );
    } finally {
      setRetryingCalendarSync(false);
    }
  }

  async function handleSaveAppt() {
    if (!selectedAppt) return;

    const transition = canTransitionAppointmentStatus(selectedAppt, apptStatus, userRole);
    if (!transition.allowed) {
      onToast('error', 'Status change not allowed', transition.reason);
      return;
    }

    const existingEventId = (selectedAppt.calendarEventId || '').trim();
    const existingEventUrl = (selectedAppt.calendarEventUrl || '').trim();
    const assignedDoc = doctors.find((d) => d.doctorId === apptDoctorId) || null;
    const resolvedCalendar = assignedDoc
      ? resolveCalendarMappingForDoctor(doctorCalendarMappings, assignedDoc)
      : null;
    const doctorChanged = didDoctorAssignmentChange(
      { doctorId: selectedAppt.doctorId, doctorName: selectedAppt.doctorName },
      apptDoctorId,
      assignedDoc?.name || '',
      doctorCalendarMappings,
    );

    if (apptStatus === 'Confirmed' && (doctorChanged || !existingEventId)) {
      onToast(
        'error',
        doctorChanged ? 'Rebook for the new doctor first' : 'Book in Google Calendar first',
        doctorChanged
          ? 'The assigned doctor changed. Save the reassignment and click "Book & Confirm in Google Calendar (n8n)" to create an event on the new doctor\'s calendar.'
          : 'Use "Book & Confirm in Google Calendar (n8n)" to automatically generate a Calendar Event ID before confirming.',
      );
      return;
    }

    setSavingAppt(true);
    try {
      const attendanceUpdate = isAttendanceStatus(apptStatus);
      // Always persist the Calendar ID belonging to the currently selected doctor (never a stale ID)
      const nextCalendarId = resolvedCalendar?.calendarId || '';
      const shouldPreserveEvent = !doctorChanged;
      const effectiveEventId = shouldPreserveEvent ? existingEventId : '';
      const effectiveEventUrl = shouldPreserveEvent ? existingEventUrl : '';
      const confirmed = doctorChanged
        ? false
        : attendanceUpdate
          ? Boolean(selectedAppt.bookingConfirmed && effectiveEventId)
          : Boolean(effectiveEventId) &&
            (apptStatus === 'Confirmed' ||
              (apptStatus === 'Rescheduled' && Boolean(selectedAppt.bookingConfirmed)));

      await updateAppointment(selectedAppt.appointmentId, {
        status: apptStatus,
        calendarId: nextCalendarId,
        ...(doctorChanged
          ? { calendarEventId: '', calendarEventUrl: '' }
          : {
              ...(effectiveEventId ? { calendarEventId: effectiveEventId } : {}),
              ...(effectiveEventUrl ? { calendarEventUrl: effectiveEventUrl } : {}),
            }),
        bookingConfirmed: confirmed,
        notes: apptNotes.trim(),
        doctorId: assignedDoc?.doctorId || '',
        doctorName: assignedDoc?.name || '',
      });

      if (!attendanceUpdate) {
        // Keep linked lead's doctor assignment in sync
        if ((assignedDoc?.doctorId || '') !== (selectedAppt.doctorId || '')) {
          await updateLead(selectedAppt.leadId, {
            doctorId: assignedDoc?.doctorId || '',
            doctorName: assignedDoc?.name || '',
          }).catch(() => null);
        }

        if (confirmed) {
          await updateLead(selectedAppt.leadId, {
            status: 'Booked',
            followUpOptOut: true,
            followupQueueStatus: 'stopped',
          }).catch(() => null);
          await stopFollowupViaN8n({ leadId: selectedAppt.leadId, optedOut: true }).catch(() => null);
        }

        // Release doctor slot if cancelled
        if (apptStatus === 'Cancelled' && selectedAppt.doctorId && selectedAppt.preferredDate && selectedAppt.preferredTime) {
          const slotId = buildDeterministicSlotId(
            selectedAppt.doctorId,
            selectedAppt.preferredDate,
            selectedAppt.preferredTime,
          );
          await deleteDoctorSlot(slotId).catch(() => null);
        }
      }

      onToast('success', 'Patient appointment updated');
      setSelectedAppt(null);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Update failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingAppt(false);
    }
  }

  async function handleBookApptCalendar() {
    if (!selectedAppt || bookingCalendar) return;

    if (pendingCalendarSyncByAppt[selectedAppt.appointmentId]) {
      onToast(
        'error',
        'Calendar event already created',
        'Use "Retry Saving to Firebase" above instead of creating a duplicate event.',
      );
      return;
    }

    const assignedDoc = doctors.find((d) => d.doctorId === apptDoctorId);
    if (!assignedDoc) {
      onToast(
        'error',
        'Doctor required',
        'Select an assigned doctor before booking and confirming in Google Calendar.',
      );
      return;
    }

    const resolvedCalendar = resolveCalendarMappingForDoctor(
      doctorCalendarMappings,
      assignedDoc,
    );
    if (!resolvedCalendar) {
      onToast(
        'error',
        'Doctor calendar not mapped',
        `${assignedDoc.name} is not linked to a valid canonical Google Calendar mapping and cannot be booked.`,
      );
      return;
    }

    const range =
      selectedAppt.startAt && selectedAppt.endAt
        ? { startAt: selectedAppt.startAt, endAt: selectedAppt.endAt }
        : buildSlotIsoRange(
            selectedAppt.preferredDate,
            selectedAppt.preferredTime,
            selectedAppt.timezone || 'America/New_York',
            assignedDoc.slotDurationMinutes || 60,
          );
    if (!range) {
      onToast('error', 'Missing slot time', 'Set a valid date and time first.');
      return;
    }

    setBookingCalendar(true);
    try {
      const res = await bookAppointmentViaN8n({
        leadId: selectedAppt.leadId,
        fullName: selectedAppt.fullName,
        email: selectedAppt.email,
        phone: selectedAppt.phone,
        service: selectedAppt.service,
        notes: apptNotes.trim() || selectedAppt.notes || '',
        startAt: range.startAt,
        endAt: range.endAt,
        timezone: selectedAppt.timezone || 'America/New_York',
        source: 'doctor-dashboard',
        doctorId: resolvedCalendar.canonicalDoctorId,
        doctorName: resolvedCalendar.doctorName,
      });

      await recordAutomationLog({
        executionId: res.executionId || generateId('exec'),
        workflowName: 'Appointment Book (Doctor Dashboard)',
        leadId: selectedAppt.leadId,
        status: res.bookingConfirmed && res.calendarEventId ? 'Success' : 'Failed',
        responseMessage: res.message,
        errorDetails: res.errorDetails || '',
        payloadSummary: `${selectedAppt.fullName} · ${assignedDoc.name} · ${selectedAppt.service}`,
        httpStatus: res.httpStatus,
        endpointType: 'production',
      }).catch(() => null);

      const createdEventId = (res.calendarEventId || '').trim();
      if (res.bookingConfirmed && createdEventId) {
        const syncPayload = {
          appointmentId: selectedAppt.appointmentId,
          leadId: selectedAppt.leadId,
          calendarId: (res.calendarId || resolvedCalendar.calendarId).trim(),
          calendarEventId: createdEventId,
          calendarEventUrl: (res.calendarEventUrl || '').trim(),
          doctorId: assignedDoc.doctorId,
          doctorName: assignedDoc.name,
          startAt: range.startAt,
          endAt: range.endAt,
          notes: apptNotes.trim(),
          preferredDate: selectedAppt.preferredDate,
          preferredTime: selectedAppt.preferredTime,
          bookingMessage: res.message,
        };
        try {
          await persistConfirmedBookingToFirebase(syncPayload);
        } catch (dbErr) {
          const errorMessage =
            dbErr instanceof Error
              ? dbErr.message
              : 'Failed to save booking confirmation to Firebase.';
          setPendingCalendarSyncByAppt((prev) => ({
            ...prev,
            [selectedAppt.appointmentId]: {
              ...syncPayload,
              errorMessage,
            },
          }));
          onToast(
            'error',
            'Calendar created — Firebase save failed',
            'Do NOT rebook this slot. Use "Retry Saving to Firebase" to save the Event ID and URL.',
          );
        }
      } else {
        onToast('error', 'Booking not confirmed', res.message);
      }
    } catch (err) {
      onToast('error', 'Booking failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBookingCalendar(false);
    }
  }

  async function handleAssignLeadDoctor() {
    if (!selectedLead) return;
    setSavingLead(true);
    try {
      const assignedDoc = doctors.find((d) => d.doctorId === leadDoctorId);
      await updateLead(selectedLead.leadId, {
        doctorId: assignedDoc?.doctorId || '',
        doctorName: assignedDoc?.name || '',
      });
      onToast(
        'success',
        assignedDoc ? `Transferred to ${assignedDoc.name}` : 'Doctor unassigned',
      );
      setSelectedLead({
        ...selectedLead,
        doctorId: assignedDoc?.doctorId || '',
        doctorName: assignedDoc?.name || '',
      });
      await onRefresh();
    } catch (err) {
      onToast('error', 'Transfer failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingLead(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header / Doctor Actions */}
      <div className="bg-white border border-[#E4E9E5] rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-start gap-3.5">
          <div className="p-2.5 bg-[#DCEAE3]/60 text-[#164E52] border border-[#DDE4DF] rounded-xl shrink-0">
            <Stethoscope className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#103B3E]">
              Doctor Schedules &amp; Transferred Patients
            </h2>
            <p className="text-xs text-[#596B70] mt-0.5 leading-relaxed max-w-2xl">
              Manage doctor working hours, check slot availability, and view patient inquiries
              transferred directly from the public booking page.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {userRole === 'admin' ? (
            <>
              <button
                type="button"
                onClick={() => void handleCopyDoctorPortalLink()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#DDE4DF] bg-white text-[#103B3E] rounded-xl hover:bg-[#FAF9F5] transition-colors cursor-pointer"
                title="Copy Doctor Portal login URL"
              >
                <Copy className="w-3.5 h-3.5 text-[#164E52]" />
                Copy /doctor Link
              </button>
              {onOpenDoctorPortal ? (
                <button
                  type="button"
                  onClick={onOpenDoctorPortal}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#DDE4DF] bg-[#DCEAE3]/45 text-[#164E52] rounded-xl hover:bg-[#DCEAE3]/80 transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Doctor Portal
                </button>
              ) : null}
            </>
          ) : null}
          {myDoctor ? (
            <button
              type="button"
              onClick={() => setSelectedDoctorId(myDoctor.doctorId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#DDE4DF] bg-[#DCEAE3]/45 text-[#164E52] rounded-xl hover:bg-[#DCEAE3]/80 transition-colors cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              My Schedule
            </button>
          ) : null}
          {userRole === 'admin' ? (
            <button
              type="button"
              onClick={openAddDoctorModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Doctor
            </button>
          ) : null}
        </div>
      </div>

      {/* Empty State — No Doctors Configured Yet */}
      {doctors.length === 0 ? (
        <div className="bg-white border border-[#E4E9E5] rounded-2xl p-10 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-[#DCEAE3]/60 border border-[#DDE4DF] flex items-center justify-center text-[#164E52]">
            <Stethoscope className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-lg mx-auto">
            <h3 className="text-base font-semibold text-[#103B3E]">
              No doctors added yet
            </h3>
            <p className="text-sm text-[#596B70]">
              Add your clinic&apos;s doctors and working hours so patients can choose a doctor during
              booking and have their availability checked automatically.
            </p>
          </div>
          {userRole === 'admin' ? (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={openAddDoctorModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add First Doctor
              </button>
              <button
                type="button"
                disabled={seedingDoctors}
                onClick={() => void handleAddSampleDoctors()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium border border-[#DDE4DF] text-[#103B3E] rounded-xl hover:bg-[#FAF9F5] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {seedingDoctors ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Add 3 Sample Doctors
              </button>
            </div>
          ) : (
            <p className="text-xs text-[#596B70]">
              Ask an administrator to configure doctor profiles.
            </p>
          )}
        </div>
      ) : (
        <>
          {/* Category Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <label
                htmlFor="doc-cat-filter"
                className="text-xs font-medium text-[#596B70] whitespace-nowrap"
              >
                Filter by category
              </label>
              <ClinicSelect
                id="doc-cat-filter"
                size="sm"
                value={categoryFilter}
                onChange={setCategoryFilter}
                className="min-w-[190px]"
                options={[
                  { value: 'All', label: 'All Categories', badge: `${doctors.length}` },
                  ...DOCTOR_CATEGORIES.map((cat) => ({
                    value: cat,
                    label: cat,
                    badge: `${doctors.filter((d) => getDoctorCategories(d).includes(cat)).length}`,
                  })),
                  ...(doctors.some((d) => getDoctorCategories(d).length === 0)
                    ? [
                        {
                          value: 'Uncategorized',
                          label: 'Uncategorized',
                          badge: `${doctors.filter((d) => getDoctorCategories(d).length === 0).length}`,
                        },
                      ]
                    : []),
                ]}
              />
            </div>
            {categoryFilter !== 'All' ? (
              <button
                type="button"
                onClick={() => setCategoryFilter('All')}
                className="text-xs font-medium text-[#164E52] hover:text-[#103B3E] hover:underline self-start sm:self-auto cursor-pointer"
              >
                Clear filter
              </button>
            ) : null}
          </div>

          {/* Doctor Selector Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => setSelectedDoctorId('all')}
              className={`text-left p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                selectedDoctorId === 'all'
                  ? 'border-[#164E52] bg-[#DCEAE3]/35 ring-1 ring-[#164E52]/20'
                  : 'border-[#E4E9E5] bg-white hover:border-[#C7D3CC]'
              }`}
            >
              <div>
                <p className="text-[11px] text-[#596B70] font-medium uppercase tracking-wider">Overview</p>
                <p className="text-sm font-semibold text-[#103B3E] mt-1">All Doctors</p>
              </div>
              <p className="text-xs text-[#596B70] mt-3 pt-2.5 border-t border-[#E4E9E5]/80 tabular-nums">
                {doctors.filter((d) => d.active).length} active · {appointments.length} total visits
              </p>
            </button>

            {filteredDoctors.map((doctor) => {
              const stats = doctorStats.get(doctor.doctorId) || {
                leads: 0,
                appointments: 0,
                pending: 0,
                confirmed: 0,
                today: 0,
              };
              const docCats = getDoctorCategories(doctor);
              const isSelected = selectedDoctorId === doctor.doctorId;
              const canEdit =
                userRole === 'admin' || (doctor.linkedUid && doctor.linkedUid === currentUserUid);
              return (
                <div
                  key={doctor.doctorId}
                  onClick={() => setSelectedDoctorId(doctor.doctorId)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedDoctorId(doctor.doctorId);
                    }
                  }}
                  className={`text-left p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                    isSelected
                      ? 'border-[#164E52] bg-[#DCEAE3]/35 ring-1 ring-[#164E52]/20'
                      : 'border-[#E4E9E5] bg-white hover:border-[#C7D3CC]'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {doctor.photoUrl ? (
                          <img
                            src={doctor.photoUrl}
                            alt={doctor.name}
                            className="w-10 h-10 rounded-full object-cover border border-[#DDE4DF] ring-2 ring-[#FAF9F5] shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[#DCEAE3]/70 border border-[#DDE4DF] text-[#164E52] text-xs font-semibold flex items-center justify-center shrink-0">
                            {getDoctorInitials(doctor.name)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#103B3E] truncate">
                            {doctor.name}
                          </p>
                          <p className="text-xs text-[#596B70] truncate">
                            {doctor.specialty}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`text-[11px] font-medium ${
                            doctor.active ? 'text-[#164E52]' : 'text-slate-400'
                          }`}
                        >
                          {doctor.active ? 'Active' : 'Paused'}
                        </span>
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditDoctorModal(doctor);
                            }}
                            className="p-1 text-[#596B70] hover:text-[#164E52] hover:bg-[#FAF9F5] rounded-lg transition-colors cursor-pointer"
                            aria-label={`Edit ${doctor.name}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                    <p className="mt-2 text-[11px] font-medium text-[#164E52]/85 truncate">
                      {docCats.length > 0 ? docCats.join(' · ') : 'Uncategorized'}
                    </p>
                  </div>
                  <div className="mt-2.5 pt-2.5 border-t border-[#E4E9E5]/80 flex items-center justify-between gap-2 text-[11px] text-[#596B70] tabular-nums">
                    <div className="flex items-center gap-2">
                      <span>{stats.today} today</span>
                      <span>·</span>
                      <span>{stats.pending} pending</span>
                      <span>·</span>
                      <span>{stats.leads} leads</span>
                    </div>
                    {doctor.linkedUid ? (
                      <span
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-[#164E52]"
                        title={doctor.loginEmail || 'Doctor portal account linked'}
                      >
                        <ShieldCheck className="w-3 h-3" />
                        Login
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => setSelectedDoctorId('unassigned')}
              className={`text-left p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                selectedDoctorId === 'unassigned'
                  ? 'border-[#C4A46B] bg-[#FAF4E8] ring-1 ring-[#C4A46B]/30'
                  : 'border-[#E4E9E5] bg-white hover:border-[#C7D3CC]'
              }`}
            >
              <div>
                <p className="text-[11px] text-[#9A7A40] font-medium uppercase tracking-wider">Needs Assignment</p>
                <p className="text-sm font-semibold text-[#103B3E] mt-1">Unassigned Queue</p>
              </div>
              <p className="text-xs text-[#596B70] mt-3 pt-2.5 border-t border-[#E4E9E5]/80 tabular-nums">
                {appointments.filter((a) => !a.doctorId).length} appts ·{' '}
                {leads.filter((l) => !l.doctorId).length} leads
              </p>
            </button>
          </div>
        </>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        {[
          { label: 'Transferred Leads', value: summaryKpis.assignedLeads },
          { label: 'Total Visits', value: summaryKpis.totalAppts },
          { label: "Today's Visits", value: summaryKpis.todayCount },
          { label: 'Pending Requests', value: summaryKpis.pending },
          { label: 'Confirmed', value: summaryKpis.confirmed },
          { label: 'Reserved / Blocked', value: summaryKpis.busySlots },
        ].map((item) => (
          <div key={item.label} className="bg-white border border-[#E4E9E5] rounded-2xl p-4">
            <p className="text-[11px] font-medium text-[#596B70]">{item.label}</p>
            <p className="text-2xl font-semibold text-[#103B3E] tabular-nums mt-1.5">{item.value}</p>
          </div>
        ))}
      </div>

      {/* Automatic Availability Snapshot when a specific doctor is selected */}
      {activeDoctor ? (
        <div className="bg-white border border-[#E4E9E5] rounded-2xl p-5 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#E4E9E5] pb-4">
            <div className="flex items-start gap-3">
              {activeDoctor.photoUrl ? (
                <img
                  src={activeDoctor.photoUrl}
                  alt={activeDoctor.name}
                  className="w-12 h-12 rounded-full object-cover border border-[#DDE4DF] ring-2 ring-[#FAF9F5] shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-[#DCEAE3]/70 border border-[#DDE4DF] text-[#164E52] text-sm font-semibold flex items-center justify-center shrink-0">
                  {getDoctorInitials(activeDoctor.name)}
                </div>
              )}
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-[#103B3E]">
                    {activeDoctor.name}
                    {activeDoctor.title ? `, ${activeDoctor.title}` : ''}
                  </h3>
                  <span className="text-xs text-[#596B70]">· {activeDoctor.specialty}</span>
                </div>
                {getDoctorCategories(activeDoctor).length > 0 ? (
                  <p className="text-xs font-medium text-[#164E52] mt-0.5">
                    {getDoctorCategories(activeDoctor).join(' · ')}
                  </p>
                ) : null}
                <p className="text-xs text-[#596B70] mt-0.5">
                  {activeDoctor.qualification || activeDoctor.bio || 'Manage daily slot availability and blocks.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <ClinicDatePicker
                size="sm"
                align="right"
                showClear={false}
                value={scheduleDate}
                closedDays={activeDoctor.workingHours.filter((h) => h.closed).map((h) => h.day)}
                onChange={(nextIso) => {
                  setScheduleDate(nextIso);
                  setLiveCheckResult(null);
                }}
                className="w-[148px]"
              />
              <ClinicSelect
                size="sm"
                align="right"
                tabular
                value={checkTime}
                options={PREFERRED_TIME_SLOTS.map((slot) => ({ value: slot, label: slot }))}
                onChange={(nextTime) => {
                  setCheckTime(nextTime);
                  setLiveCheckResult(null);
                }}
                className="w-[116px]"
              />
              <button
                type="button"
                disabled={checkingLive || !localQuickCheck?.available}
                onClick={() => void handleQuickLiveCheck()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {checkingLive ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                Verify Google Calendar
              </button>
            </div>
          </div>

          {/* Instant Local Status */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 space-y-3">
              <p className="text-xs font-semibold text-slate-700">
                Automatic Check ({formatIsoDateDisplay(scheduleDate)} · {checkTime})
              </p>
              {localQuickCheck ? (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                    localQuickCheck.available
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  {localQuickCheck.available ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <span>{localQuickCheck.message}</span>
                </div>
              ) : null}
              {liveCheckResult ? (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                    liveCheckResult.available
                      ? 'bg-[#DCEAE3]/50 border-[#164E52]/25 text-[#103B3E]'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Calendar check: {liveCheckResult.message}</span>
                </div>
              ) : null}
            </div>

            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#103B3E]">
                  Day Slots ({activeDoctor.slotDurationMinutes} min) — click to block or release
                </p>
                <span className="text-[11px] text-[#596B70] tabular-nums">
                  {computedSlots.filter((s) => s.available).length} open / {computedSlots.length} total
                </span>
              </div>
              {computedSlots.length === 0 ? (
                <p className="text-xs text-[#596B70] bg-[#FAF9F5] border border-[#E4E9E5] p-3 rounded-xl">
                  {activeDoctor.name} has no scheduled hours on this day.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {computedSlots.map((slot) => {
                    const busy = !slot.available;
                    const loadingThis = slotActionLoading === slot.label;
                    return (
                      <button
                        key={slot.label}
                        type="button"
                        disabled={loadingThis}
                        onClick={() => void handleToggleSlotBlock(slot.label, slot.slot)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                          slot.status === 'booked'
                            ? 'bg-[#DCEAE3]/65 border-[#164E52]/30 text-[#103B3E]'
                            : slot.status === 'requested'
                              ? 'bg-[#FAF4E8] border-[#C4A46B]/50 text-[#7A5E29]'
                              : slot.status === 'blocked'
                                ? 'bg-slate-100 border-slate-300 text-slate-600'
                                : 'bg-white border-[#DDE4DF] text-[#103B3E] hover:border-[#164E52] hover:bg-[#DCEAE3]/30'
                        }`}
                        title={
                          busy
                            ? `${slot.status} — click to release slot`
                            : 'Open — click to block slot'
                        }
                      >
                        {busy ? (
                          <Lock className="w-3 h-3" />
                        ) : (
                          <Unlock className="w-3 h-3 text-[#164E52]" />
                        )}
                        <span className="tabular-nums">{slot.label}</span>
                        <span className="text-[10px] capitalize opacity-80">
                          {slot.status === 'open' ? '' : `(${slot.status})`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Tabs + Search */}
      {unreadDoctorMessages > 0 && activeTab !== 'messages' ? (
        <div className="bg-[#DCEAE3]/55 border border-[#164E52]/25 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <MessageSquare className="w-4 h-4 text-[#164E52] shrink-0" />
            <p className="text-xs font-medium text-[#103B3E]">
              {unreadDoctorMessages === 1
                ? '1 new message sent from Doctor Portal is waiting for review.'
                : `${unreadDoctorMessages} new messages sent from Doctor Portal are waiting for review.`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedDoctorId('all');
              setMsgFilter('from-doctor');
              setActiveTab('messages');
            }}
            className="px-3 py-1.5 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] whitespace-nowrap cursor-pointer"
          >
            View Doctor Updates
          </button>
        </div>
      ) : null}

      <div className="bg-white border border-[#E4E9E5] rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-[#E4E9E5] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 bg-[#FAF9F5] border border-[#E4E9E5] p-1 rounded-xl w-fit">
            {(
              [
                { id: 'appointments', label: `Appointments (${scopedAppointments.length})` },
                { id: 'leads', label: `Transferred Leads (${scopedLeads.length})` },
                {
                  id: 'messages',
                  label:
                    unreadDoctorMessages > 0
                      ? `Doctor Updates (${unreadDoctorMessages} new)`
                      : `Doctor Updates (${scopedMessages.length})`,
                },
                { id: 'schedules', label: `Weekly Schedules (${doctors.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-white text-[#103B3E] shadow-xs border border-[#E4E9E5]'
                    : 'text-[#596B70] hover:text-[#103B3E]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab !== 'schedules' ? (
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-[#596B70] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search patient, service, doctor…"
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-[#DDE4DF] rounded-xl text-[#103B3E] placeholder:text-[#596B70]/60 focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
              />
            </div>
          ) : null}
        </div>

        {/* Tab: Appointments */}
        {activeTab === 'appointments' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-3 px-5 font-medium">Patient Details</th>
                  <th className="py-3 px-4 font-medium">Doctor</th>
                  <th className="py-3 px-4 font-medium">Service</th>
                  <th className="py-3 px-4 font-medium">Date / Time</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-5 font-medium text-right">Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {scopedAppointments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-xs text-slate-500">
                      No patient appointments found for this view.
                    </td>
                  </tr>
                ) : (
                  scopedAppointments.map((appt) => (
                    <tr
                      key={appt.appointmentId}
                      onClick={() => openApptDrawer(appt)}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="py-3 px-5">
                        <p className="font-medium text-slate-900">{appt.fullName}</p>
                        <p className="text-xs text-slate-500">
                          {appt.email}
                          {appt.phone ? ` · ${appt.phone}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {appt.doctorName || (
                          <span className="text-amber-700 font-medium">Unassigned</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{appt.service}</td>
                      <td className="py-3 px-4 text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatIsoDateDisplay(appt.preferredDate)} · {appt.preferredTime}
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={appt.status} />
                      </td>
                      <td className="py-3 px-5 text-right text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateTime(appt.createdAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : null}

        {/* Tab: Transferred Leads */}
        {activeTab === 'leads' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-3 px-5 font-medium">Patient</th>
                  <th className="py-3 px-4 font-medium">Assigned Doctor</th>
                  <th className="py-3 px-4 font-medium">Service</th>
                  <th className="py-3 px-4 font-medium">Preferred Slot</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-5 font-medium text-right">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {scopedLeads.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-xs text-slate-500">
                      No patient leads found for this view.
                    </td>
                  </tr>
                ) : (
                  scopedLeads.map((lead) => (
                    <tr
                      key={lead.leadId}
                      onClick={() => {
                        setSelectedLead(lead);
                        setLeadDoctorId(lead.doctorId || '');
                      }}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="py-3 px-5">
                        <p className="font-medium text-slate-900">{lead.fullName}</p>
                        <p className="text-xs text-slate-500">
                          {lead.email}
                          {lead.phone ? ` · ${lead.phone}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {lead.doctorName || (
                          <span className="text-amber-700 font-medium">Unassigned</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{lead.service}</td>
                      <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {lead.preferredDate ? formatIsoDateDisplay(lead.preferredDate) : '—'}
                        {lead.preferredTime ? ` · ${lead.preferredTime}` : ''}
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={lead.status} />
                      </td>
                      <td className="py-3 px-5 text-right text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateTime(lead.createdAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : null}

        {/* Tab: Weekly Schedules */}
        {activeTab === 'schedules' ? (
          <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredDoctors.length === 0 ? (
              <p className="text-xs text-slate-500">
                {doctors.length === 0
                  ? 'No doctors configured yet.'
                  : 'No doctors match the selected category filter.'}
              </p>
            ) : (
              filteredDoctors.map((doctor) => {
                const canEdit =
                  userRole === 'admin' || (doctor.linkedUid && doctor.linkedUid === currentUserUid);
                const docCats = getDoctorCategories(doctor);
                return (
                  <div
                    key={doctor.doctorId}
                    className="border border-slate-200 rounded-xl p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        {doctor.photoUrl ? (
                          <img
                            src={doctor.photoUrl}
                            alt={doctor.name}
                            className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-xs font-semibold flex items-center justify-center shrink-0">
                            {getDoctorInitials(doctor.name)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <h4 className="text-sm font-semibold text-slate-900 truncate">
                            {doctor.name}
                            {doctor.title ? `, ${doctor.title}` : ''}
                          </h4>
                          <p className="text-xs text-slate-500 truncate">
                            {doctor.specialty} · {doctor.slotDurationMinutes} min slots
                          </p>
                          {docCats.length > 0 ? (
                            <p className="text-[11px] font-medium text-[#164E52] mt-0.5 truncate">
                              {docCats.join(' · ')}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={() => openEditDoctorModal(doctor)}
                          className="text-xs font-medium text-[#164E52] hover:text-[#103B3E] hover:underline shrink-0 cursor-pointer"
                        >
                          Edit Hours
                        </button>
                      ) : null}
                    </div>
                    <dl className="divide-y divide-slate-100 text-xs">
                      {doctor.workingHours.map((h) => (
                        <div key={h.day} className="flex items-center justify-between py-1.5">
                          <dt className="text-slate-600">{h.day}</dt>
                          <dd className="font-mono-data text-slate-900">
                            {h.closed ? 'Off' : `${h.open} – ${h.close}`}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                );
              })
            )}
          </div>
        ) : null}

        {/* Tab: Doctor Updates (Two-Way Staff <-> Doctor Exchange) */}
        {activeTab === 'messages' ? (
          <div className="p-5 grid grid-cols-1 xl:grid-cols-12 gap-5">
            <form
              onSubmit={(e) => void handleSendStaffMessage(e)}
              className="xl:col-span-5 bg-[#FAF9F5] border border-[#E4E9E5] rounded-2xl p-4 space-y-3.5 h-fit"
            >
              <div>
                <h4 className="text-sm font-semibold text-[#103B3E]">
                  Send Info to Doctor Portal
                </h4>
                <p className="text-xs text-[#596B70] mt-0.5">
                  Send handoff instructions, patient updates, or lab notes directly to a doctor.
                </p>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#103B3E]">Recipient Doctor *</label>
                <ClinicSelect
                  value={targetMsgDoctorId}
                  onChange={(val) => {
                    setStaffMsgDoctorId(val);
                    setStaffMsgPatientKey('');
                  }}
                  placeholder="Select doctor…"
                  options={doctors.map((d) => ({
                    value: d.doctorId,
                    label: d.name,
                    description: d.specialty,
                  }))}
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#103B3E]">Category</label>
                <ClinicSelect
                  value={staffMsgCategory}
                  onChange={(val) => setStaffMsgCategory(val as DoctorMessageCategory)}
                  options={MESSAGE_CATEGORIES.map((c) => ({ value: c, label: c }))}
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#103B3E]">
                  Linked Patient (optional)
                </label>
                <ClinicSelect
                  value={staffMsgPatientKey}
                  onChange={setStaffMsgPatientKey}
                  searchable={staffMsgPatientOptions.length > 5}
                  placeholder="No specific patient"
                  options={[
                    { value: '', label: 'No specific patient' },
                    ...staffMsgPatientOptions.map((p) => ({
                      value: p.value,
                      label: p.label,
                      description: p.description,
                    })),
                  ]}
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#103B3E]">Subject *</label>
                <input
                  required
                  maxLength={160}
                  value={staffMsgSubject}
                  onChange={(e) => setStaffMsgSubject(e.target.value)}
                  placeholder="e.g., Patient confirmed for 2:00 PM"
                  className="w-full px-3 py-2 text-xs text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#103B3E]">Message *</label>
                <textarea
                  required
                  rows={4}
                  maxLength={2500}
                  value={staffMsgBody}
                  onChange={(e) => setStaffMsgBody(e.target.value)}
                  placeholder="Share details the doctor needs before or after the appointment…"
                  className="w-full px-3 py-2 text-xs text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                />
              </div>
              <button
                type="submit"
                disabled={sendingStaffMsg || doctors.length === 0}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] disabled:opacity-60 cursor-pointer"
              >
                {sendingStaffMsg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Send to Doctor
              </button>
            </form>

            <div className="xl:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[#103B3E]">
                  Incoming &amp; Sent Doctor Updates
                </h4>
                <div className="flex items-center gap-1 p-1 bg-[#FAF9F5] border border-[#E4E9E5] rounded-xl">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'from-doctor', label: 'From Doctors' },
                      { id: 'sent', label: 'Sent by Staff' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setMsgFilter(f.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-lg cursor-pointer ${
                        msgFilter === f.id
                          ? 'bg-white text-[#103B3E] shadow-xs border border-[#E4E9E5]'
                          : 'text-[#596B70] hover:text-[#103B3E]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {scopedMessages.length === 0 ? (
                <div className="border border-[#E4E9E5] rounded-2xl p-10 text-center space-y-2">
                  <MessageSquare className="w-7 h-7 text-[#164E52]/40 mx-auto" />
                  <p className="text-sm font-medium text-[#103B3E]">
                    {doctorMessages.length > 0
                      ? 'No messages match the current doctor filter'
                      : 'No doctor updates yet'}
                  </p>
                  <p className="text-xs text-[#596B70]">
                    {doctorMessages.length > 0
                      ? `There are ${doctorMessages.length} message(s) across all doctors.`
                      : 'Data sent by doctors from their Doctor Portal and notes you send to them will show here.'}
                  </p>
                  {doctorMessages.length > 0 && selectedDoctorId !== 'all' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDoctorId('all');
                        setMsgFilter('all');
                        setSearch('');
                      }}
                      className="mt-1 px-3 py-1.5 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] cursor-pointer"
                    >
                      Show all doctors
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="divide-y divide-[#E4E9E5] border border-[#E4E9E5] rounded-2xl overflow-hidden bg-white">
                  {scopedMessages.map((msg) => {
                    const fromDoctor = msg.senderRole === 'doctor';
                    const busy = updatingMsgId === msg.messageId;
                    return (
                      <div
                        key={msg.messageId}
                        className={`p-4 space-y-2 ${
                          fromDoctor && msg.status === 'Sent' ? 'bg-[#DCEAE3]/20' : 'bg-white'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md ${
                                  fromDoctor
                                    ? 'bg-[#164E52] text-white'
                                    : 'bg-[#DCEAE3] text-[#103B3E]'
                                }`}
                              >
                                {fromDoctor
                                  ? `From Doctor · ${msg.doctorName}`
                                  : `To ${msg.doctorName} · by ${msg.senderName}`}
                              </span>
                              <span className="text-[11px] text-[#596B70]">{msg.category}</span>
                            </div>
                            <p className="text-sm font-semibold text-[#103B3E]">{msg.subject}</p>
                          </div>
                          <div className="text-right shrink-0 space-y-0.5">
                            <StatusLabel status={msg.status} />
                            <p className="text-[11px] text-[#596B70]">
                              {formatDateTime(msg.createdAt)}
                            </p>
                          </div>
                        </div>
                        {msg.patientName ? (
                          <p className="text-xs font-medium text-[#164E52]">
                            Patient: {msg.patientName}
                          </p>
                        ) : null}
                        <p className="text-xs text-[#3D4F54] leading-relaxed whitespace-pre-wrap">
                          {msg.body}
                        </p>
                        {fromDoctor ? (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {msg.status === 'Sent' ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleStaffMsgStatus(msg.messageId, 'Read')}
                                className="px-2.5 py-1 text-[11px] font-medium border border-[#DDE4DF] text-[#103B3E] bg-white rounded-lg hover:bg-[#FAF9F5] disabled:opacity-60 cursor-pointer"
                              >
                                Mark Read
                              </button>
                            ) : null}
                            {msg.status !== 'Completed' ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleStaffMsgStatus(msg.messageId, 'Completed')}
                                className="px-2.5 py-1 text-[11px] font-medium bg-[#DCEAE3]/70 text-[#103B3E] rounded-lg hover:bg-[#DCEAE3] disabled:opacity-60 cursor-pointer"
                              >
                                Mark Completed
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => {
                                setStaffMsgDoctorId(msg.doctorId);
                                setStaffMsgCategory(msg.category);
                                setStaffMsgSubject(
                                  msg.subject.startsWith('Re: ') ? msg.subject : `Re: ${msg.subject}`,
                                );
                                setStaffMsgPatientKey(
                                  msg.appointmentId
                                    ? `appt:${msg.appointmentId}`
                                    : msg.leadId
                                      ? `lead:${msg.leadId}`
                                      : '',
                                );
                                setStaffMsgBody('');
                              }}
                              className="px-2.5 py-1 text-[11px] font-medium text-[#164E52] hover:underline cursor-pointer"
                            >
                              Reply to Doctor
                            </button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Patient Appointment Details Drawer */}
      {selectedAppt ? (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end">
          <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">{selectedAppt.fullName}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedAppt.service} · {formatIsoDateDisplay(selectedAppt.preferredDate)} ·{' '}
                  {selectedAppt.preferredTime}
                </p>
                <p className="text-[11px] font-mono-data text-slate-400 mt-0.5">
                  Lead ID: {selectedAppt.leadId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAppt(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Email</p>
                <p className="text-slate-900 break-all">{selectedAppt.email}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Phone</p>
                <p className="font-mono-data text-slate-900">{selectedAppt.phone || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Timezone</p>
                <p className="text-slate-900">{selectedAppt.timezone || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Booking Status</p>
                <p className="mt-0.5">
                  <StatusLabel status={selectedAppt.status} />
                </p>
              </div>
            </div>

            {(() => {
              const pendingSync = pendingCalendarSyncByAppt[selectedAppt.appointmentId];
              if (pendingSync) {
                return (
                  <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/90 text-amber-950 text-xs space-y-2.5">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <p className="font-semibold">
                          Google Calendar Event Created — Firebase Save Failed
                        </p>
                        <p className="text-amber-900">
                          Do not rebook this slot. The calendar event already exists, but saving it
                          to the appointment record failed.
                        </p>
                        <p className="font-mono-data text-[11px] break-all text-amber-900">
                          Event ID: {pendingSync.calendarEventId}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={retryingCalendarSync}
                        onClick={() => void handleRetryPendingCalendarSync(selectedAppt.appointmentId)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 text-white font-medium hover:bg-amber-800 disabled:opacity-60 cursor-pointer"
                      >
                        {retryingCalendarSync ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        Retry Saving to Firebase
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyCalendarValue(
                            pendingSync.calendarEventId,
                            'pendingEventId',
                            'Event ID',
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white text-amber-900 hover:bg-amber-100/70 cursor-pointer"
                      >
                        {copiedCalendarField === 'pendingEventId' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        Copy ID
                      </button>
                      {pendingSync.calendarEventUrl ? (
                        <a
                          href={pendingSync.calendarEventUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-amber-900 font-medium hover:underline"
                        >
                          Open Event <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : null}
                    </div>
                  </div>
                );
              }

              if (
                selectedAppt.status !== 'Confirmed' &&
                selectedAppt.status !== 'Cancelled' &&
                !isAttendanceStatus(selectedAppt.status) &&
                !(selectedAppt.bookingConfirmed && selectedAppt.calendarEventId)
              ) {
                const canBook = Boolean(apptDoctorId && resolvedApptCalendar && !bookingCalendar);
                return (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      disabled={!canBook}
                      onClick={() => void handleBookApptCalendar()}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#164E52] text-white text-sm font-medium rounded-xl hover:bg-[#103B3E] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {bookingCalendar ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CalendarCheck className="w-4 h-4" />
                      )}
                      Book &amp; Confirm in Google Calendar (n8n)
                    </button>
                    {!apptDoctorId ? (
                      <p className="text-[11px] text-amber-700">
                        Select an assigned doctor below before booking in Google Calendar.
                      </p>
                    ) : !loadingCalendarMappings && !resolvedApptCalendar ? (
                      <p className="text-[11px] text-red-700">
                        Selected doctor is not linked to a valid Google Calendar mapping and cannot
                        be booked.
                      </p>
                    ) : null}
                  </div>
                );
              }

              return null;
            })()}

            <div className="space-y-4 border-t border-slate-200 pt-4">
              <div>
                <label className="block text-xs font-medium text-[#103B3E] mb-1.5">
                  Assigned Doctor (Transfer Patient)
                </label>
                <ClinicSelect
                  value={apptDoctorId}
                  onChange={setApptDoctorId}
                  searchable={doctors.length > 5}
                  placeholder="Unassigned"
                  options={[
                    { value: '', label: 'Unassigned', description: 'Return patient to unassigned queue' },
                    ...doctors.map((d) => {
                      const cats = getDoctorCategories(d);
                      return {
                        value: d.doctorId,
                        label: d.name,
                        description: cats.length > 0 ? cats.join(' · ') : d.specialty,
                      };
                    }),
                  ]}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Doctor Google Calendar ID
                </label>
                <div className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50">
                  {resolvedApptCalendar ? (
                    <span className="text-xs font-mono-data text-slate-800 break-all select-all">
                      {resolvedApptCalendar.calendarId}
                    </span>
                  ) : !apptDoctorId ? (
                    <span className="text-xs text-slate-400">Select an assigned doctor</span>
                  ) : loadingCalendarMappings ? (
                    <span className="text-xs text-slate-400">Resolving calendar mapping…</span>
                  ) : (
                    <span className="text-xs text-red-700">
                      No canonical Google Calendar mapping found for this doctor
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#103B3E] mb-1.5">
                  Appointment Status
                </label>
                <ClinicSelect
                  value={apptStatus}
                  onChange={(next) => setApptStatus(next as AppointmentStatus)}
                  options={APPT_STATUSES.map((st) => {
                    const check = canTransitionAppointmentStatus(selectedAppt, st, userRole);
                    const needsBookingEvent =
                      st === 'Confirmed' &&
                      (hasApptDoctorChanged || !(selectedAppt.calendarEventId || '').trim());
                    return {
                      value: st,
                      label: st,
                      disabled: !check.allowed || needsBookingEvent,
                      description: !check.allowed
                        ? check.reason
                        : needsBookingEvent
                          ? hasApptDoctorChanged
                            ? 'Save and rebook for the newly assigned doctor'
                            : 'Book via Google Calendar (n8n) to confirm'
                          : undefined,
                    };
                  })}
                />
                {(() => {
                  const completedCheck = canTransitionAppointmentStatus(selectedAppt, 'Completed', userRole);
                  if (!isAttendanceStatus(selectedAppt.status) && !completedCheck.allowed && completedCheck.reason) {
                    return <p className="text-[11px] text-slate-500 mt-1">{completedCheck.reason}</p>;
                  }
                  if (isAttendanceStatus(selectedAppt.status) && userRole !== 'admin') {
                    return (
                      <p className="text-[11px] text-slate-500 mt-1">
                        You can switch between Completed and No-show. Only an admin can revert to another status.
                      </p>
                    );
                  }
                  return null;
                })()}
              </div>

              {hasApptDoctorChanged &&
              ((selectedAppt.calendarEventId || '').trim() ||
                (selectedAppt.calendarEventUrl || '').trim()) ? (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Assigned doctor changed. Saving will clear the previous doctor&apos;s Google
                  Calendar event details so they are not transferred to a different doctor.
                </p>
              ) : null}

              {(() => {
                if (hasApptDoctorChanged) return null;
                const eventId =
                  typeof selectedAppt.calendarEventId === 'string'
                    ? selectedAppt.calendarEventId.trim()
                    : '';
                const rawEventUrl =
                  typeof selectedAppt.calendarEventUrl === 'string'
                    ? selectedAppt.calendarEventUrl.trim()
                    : '';
                const eventUrl = (() => {
                  if (!rawEventUrl) return '';
                  try {
                    const parsed = new URL(rawEventUrl);
                    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
                      ? rawEventUrl
                      : '';
                  } catch {
                    return '';
                  }
                })();

                return (
                  <>
                    {eventId ? (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Google Calendar Event ID
                        </label>
                        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50">
                          <span className="text-xs font-mono-data text-slate-900 break-all select-all">
                            {eventId}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyCalendarValue(eventId, 'eventId', 'Event ID')
                            }
                            aria-label="Copy Google Calendar Event ID"
                            className="shrink-0 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
                          >
                            {copiedCalendarField === 'eventId' ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" /> Copy
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {eventUrl ? (
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Google Calendar Event URL
                        </label>
                        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50">
                          <a
                            href={eventUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#164E52] hover:text-[#103B3E] hover:underline truncate"
                          >
                            Open Google Calendar Event <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyCalendarValue(eventUrl, 'eventUrl', 'Event URL')
                            }
                            aria-label="Copy Google Calendar Event URL"
                            className="shrink-0 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
                          >
                            {copiedCalendarField === 'eventUrl' ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" /> Copy
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </>
                );
              })()}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Patient &amp; Doctor Notes
                </label>
                <textarea
                  rows={3}
                  value={apptNotes}
                  onChange={(e) => setApptNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelectedAppt(null)}
                className="px-4 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={savingAppt}
                onClick={() => void handleSaveAppt()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {savingAppt ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Save Changes
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Transferred Lead Drawer */}
      {selectedLead ? (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end">
          <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">{selectedLead.fullName}</h2>
                <p className="text-xs font-mono-data text-slate-500 mt-0.5">{selectedLead.leadId}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLead(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Email</p>
                <p className="text-slate-900 break-all">{selectedLead.email}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Phone</p>
                <p className="font-mono-data text-slate-900">{selectedLead.phone || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Service</p>
                <p className="text-slate-900">{selectedLead.service}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Preferred Slot</p>
                <p className="text-slate-900">
                  {selectedLead.preferredDate ? formatIsoDateDisplay(selectedLead.preferredDate) : '—'}{' '}
                  {selectedLead.preferredTime ? `· ${selectedLead.preferredTime}` : ''}
                </p>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-2">
              <p className="text-xs font-medium text-slate-700">Patient Message</p>
              <p className="text-sm text-slate-700 whitespace-pre-wrap bg-slate-50 p-3.5 rounded-lg">
                {selectedLead.message || 'No message provided.'}
              </p>
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-3">
              <label className="block text-xs font-medium text-slate-700">
                Assign / Transfer to Doctor
              </label>
              <div className="flex gap-2">
                <ClinicSelect
                  value={leadDoctorId}
                  onChange={setLeadDoctorId}
                  searchable={doctors.length > 5}
                  placeholder="Unassigned"
                  className="flex-1 min-w-0"
                  options={[
                    { value: '', label: 'Unassigned' },
                    ...doctors.map((d) => {
                      const cats = getDoctorCategories(d);
                      return {
                        value: d.doctorId,
                        label: d.name,
                        description: cats.length > 0 ? cats.join(' · ') : d.specialty,
                      };
                    }),
                  ]}
                />
                <button
                  type="button"
                  disabled={savingLead}
                  onClick={() => void handleAssignLeadDoctor()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] disabled:opacity-60 transition-colors cursor-pointer shrink-0"
                >
                  {savingLead ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Transfer
                </button>
              </div>
            </div>

            <div className="border-t border-[#E4E9E5] pt-4 space-y-2">
              <label className="block text-xs font-medium text-[#103B3E]">Lead Status</label>
              <ClinicSelect
                value={selectedLead.status}
                options={LEAD_STATUSES.map((st) => ({ value: st, label: st }))}
                onChange={(val) => {
                  const next = val as LeadStatus;
                  void updateLead(selectedLead.leadId, { status: next }).then(() => {
                    setSelectedLead({ ...selectedLead, status: next });
                    onToast('success', `Status updated to ${next}`);
                    void onRefresh();
                  });
                }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* Add / Edit Doctor Modal */}
      {doctorModalOpen ? (
        <div
          className="fixed inset-0 z-50 bg-[#103B3E]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="doctor-modal-title"
        >
          <form
            onSubmit={(e) => void handleSaveDoctor(e)}
            className="bg-white border border-[#E4E9E5] rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
          >
            {/* Sticky Modal Header */}
            <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#E4E9E5] bg-white shrink-0">
              <div>
                <h2
                  id="doctor-modal-title"
                  className="text-lg font-semibold text-[#103B3E] tracking-tight"
                >
                  {editingDoctor ? `Edit ${editingDoctor.name}` : 'Add Doctor Profile'}
                </h2>
                <p className="text-xs text-[#596B70] mt-0.5">
                  Manage profile details, dental categories, treatments, and weekly schedule.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDoctorModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-xl text-[#596B70] hover:text-[#103B3E] hover:bg-[#FAF9F5] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="overflow-y-auto px-6 py-5 space-y-6 flex-1">
              {/* Profile Picture Uploader */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-2xl border border-[#E4E9E5] bg-[#FAF9F5]">
                <div className="relative shrink-0">
                  {docPhotoUrl ? (
                    <img
                      src={docPhotoUrl}
                      alt={docName || 'Doctor profile preview'}
                      className="w-18 h-18 rounded-full object-cover border border-[#DDE4DF] ring-4 ring-white bg-white"
                    />
                  ) : (
                    <div className="w-18 h-18 rounded-full bg-[#DCEAE3]/70 border border-[#DDE4DF] ring-4 ring-white text-[#164E52] text-base font-semibold flex items-center justify-center">
                      {getDoctorInitials(docName)}
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <div>
                    <p className="text-xs font-semibold text-[#103B3E]">Doctor Profile Picture</p>
                    <p className="text-[11px] text-[#596B70] mt-0.5">
                      JPG, PNG, or WebP · automatically cropped &amp; resized for the booking page.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleDoctorPhotoChange(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-white border border-[#DDE4DF] text-[#103B3E] rounded-xl hover:border-[#164E52] hover:bg-[#DCEAE3]/25 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {uploadingPhoto ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Camera className="w-3.5 h-3.5 text-[#164E52]" />
                      )}
                      {docPhotoUrl ? 'Change Photo' : 'Upload Photo'}
                    </button>
                    {docPhotoUrl ? (
                      <button
                        type="button"
                        onClick={() => setDocPhotoUrl('')}
                        className="px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-xl transition-colors cursor-pointer"
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Core Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#103B3E] mb-1.5">
                    Doctor Name *
                  </label>
                  <input
                    required
                    disabled={userRole !== 'admin'}
                    value={docName}
                    onChange={(e) => setDocName(e.target.value)}
                    placeholder="Dr. Sarah Ahmed"
                    className="w-full px-3.5 py-2.5 text-sm text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52] disabled:bg-[#FAF9F5] disabled:text-[#596B70]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#103B3E] mb-1.5">
                    Credentials / Title
                  </label>
                  <input
                    disabled={userRole !== 'admin'}
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="DDS, MS"
                    className="w-full px-3.5 py-2.5 text-sm text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52] disabled:bg-[#FAF9F5] disabled:text-[#596B70]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#103B3E] mb-1.5">
                    Specialty *
                  </label>
                  <input
                    required
                    disabled={userRole !== 'admin'}
                    value={docSpecialty}
                    onChange={(e) => setDocSpecialty(e.target.value)}
                    placeholder="Cosmetic & Restorative Dentistry"
                    className="w-full px-3.5 py-2.5 text-sm text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52] disabled:bg-[#FAF9F5] disabled:text-[#596B70]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#103B3E] mb-1.5">
                    Slot Duration (minutes)
                  </label>
                  <ClinicSelect
                    value={String(docDuration)}
                    tabular
                    onChange={(val) => setDocDuration(Number(val))}
                    options={[30, 45, 60, 90].map((m) => ({
                      value: String(m),
                      label: `${m} minutes`,
                    }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#103B3E] mb-1.5">
                    Qualification
                  </label>
                  <input
                    disabled={userRole !== 'admin'}
                    value={docQualification}
                    onChange={(e) => setDocQualification(e.target.value)}
                    placeholder="University / Degree"
                    className="w-full px-3.5 py-2.5 text-sm text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52] disabled:bg-[#FAF9F5] disabled:text-[#596B70]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#103B3E] mb-1.5">
                    Consultation Fee Note
                  </label>
                  <input
                    disabled={userRole !== 'admin'}
                    value={docFeeNote}
                    onChange={(e) => setDocFeeNote(e.target.value)}
                    placeholder="Standard consultation"
                    className="w-full px-3.5 py-2.5 text-sm text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52] disabled:bg-[#FAF9F5] disabled:text-[#596B70]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#103B3E] mb-1.5">
                    Google Calendar ID{' '}
                    <span className="font-normal text-[#596B70]">(Read-only · Auto-resolved)</span>
                  </label>
                  <input
                    readOnly
                    value={resolvedDocModalCalendar?.calendarId || ''}
                    placeholder={
                      loadingCalendarMappings
                        ? 'Resolving calendar mapping…'
                        : 'No canonical Google Calendar mapping found'
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono-data text-[#596B70] bg-[#FAF9F5] border border-[#DDE4DF] rounded-xl focus:outline-none cursor-default"
                  />
                  <p className="text-[11px] text-[#596B70] mt-1">
                    Automatically controlled by the canonical doctor-to-calendar mapping and cannot
                    be edited manually.
                  </p>
                </div>
              </div>

              {userRole === 'admin' ? (
                <div className="rounded-2xl border border-[#DDE4DF] bg-[#FAF9F5] p-4 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="p-2 rounded-xl bg-[#DCEAE3]/70 text-[#164E52] shrink-0">
                        <KeyRound className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-xs font-semibold text-[#103B3E]">
                            Doctor Portal Login &amp; Access
                          </p>
                          <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#DCEAE3] text-[#103B3E]">
                            Role: Doctor
                          </span>
                        </div>
                        <p className="text-[11px] text-[#596B70] mt-0.5 leading-relaxed">
                          Set login credentials so this doctor can access their private{' '}
                          <span className="font-medium text-[#103B3E]">/doctor</span> dashboard.
                          They can only view patients assigned to them.
                        </p>
                      </div>
                    </div>
                  </div>

                  {docLinkedUid ? (
                    (() => {
                      const activeEmail =
                        teamMembers.find((m) => m.uid === docLinkedUid)?.email ||
                        docLoginEmail ||
                        editingDoctor?.loginEmail ||
                        '';
                      const mailtoHref = buildDoctorPortalMailto(
                        activeEmail,
                        docName || editingDoctor?.name || 'Doctor',
                      );
                      return (
                        <div className="bg-white border border-[#E4E9E5] rounded-xl p-3.5 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#103B3E] flex items-center gap-1.5">
                                <ShieldCheck className="w-3.5 h-3.5 text-[#164E52]" />
                                Login account linked
                              </p>
                              <p className="text-[11px] text-[#596B70] truncate mt-0.5">
                                {activeEmail || 'Email account linked'}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              {editingDoctor ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingLoginEmail((prev) => {
                                      const next = !prev;
                                      if (next) {
                                        setNewDoctorEmail(activeEmail);
                                        setNewDoctorPassword('');
                                      }
                                      return next;
                                    });
                                  }}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-[#DDE4DF] text-[#103B3E] bg-white rounded-lg hover:bg-[#FAF9F5] transition-colors cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5 text-[#164E52]" />
                                  {editingLoginEmail ? 'Cancel' : 'Update Email'}
                                </button>
                              ) : null}
                              <button
                                type="button"
                                disabled={sendingReset || !activeEmail}
                                onClick={() => void handleSendDoctorResetEmail(activeEmail)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-[#DDE4DF] text-[#164E52] bg-[#FAF9F5] rounded-lg hover:bg-[#DCEAE3]/50 disabled:opacity-60 transition-colors cursor-pointer"
                              >
                                {sendingReset ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <KeyRound className="w-3.5 h-3.5" />
                                )}
                                Send Reset Link
                              </button>
                            </div>
                          </div>

                          {/* Portal Link Sharing Row */}
                          <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-[#E4E9E5]/80">
                            <button
                              type="button"
                              onClick={() => void handleCopyDoctorPortalLink()}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#164E52] bg-[#DCEAE3]/45 border border-[#DDE4DF] rounded-lg hover:bg-[#DCEAE3]/80 transition-colors cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              Copy /doctor Link
                            </button>
                            {mailtoHref ? (
                              <a
                                href={mailtoHref}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#103B3E] bg-white border border-[#DDE4DF] rounded-lg hover:bg-[#FAF9F5] transition-colors"
                              >
                                <Mail className="w-3 h-3 text-[#164E52]" />
                                Email Portal Link
                              </a>
                            ) : null}
                          </div>
                          {FIREBASE_AUTH_DOMAIN ? (
                            <p className="text-[11px] text-[#596B70] leading-relaxed">
                              Onboarding emails are sent through your Meridian Desk n8n workflow.
                              Password reset emails sent on request arrive from{' '}
                              <span className="font-mono-data text-[#103B3E]">
                                noreply@{FIREBASE_AUTH_DOMAIN}
                              </span>
                              .
                            </p>
                          ) : null}

                          {/* Inline Update Email & Send Link Panel */}
                          {editingLoginEmail && editingDoctor ? (
                            <div className="pt-3 border-t border-[#E4E9E5] space-y-3">
                              <div>
                                <p className="text-xs font-semibold text-[#103B3E]">
                                  Switch Login Email &amp; Send Onboarding Email
                                </p>
                                <p className="text-[11px] text-[#596B70] mt-0.5 leading-relaxed">
                                  Creates a new Doctor Portal login for the updated email, revokes
                                  the previous account&apos;s access to this doctor&apos;s patients,
                                  and sends the Meridian Desk onboarding email via n8n.
                                </p>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[11px] font-medium text-[#103B3E] mb-1">
                                    New Login Email *
                                  </label>
                                  <input
                                    type="email"
                                    autoComplete="off"
                                    value={newDoctorEmail}
                                    onChange={(e) => setNewDoctorEmail(e.target.value)}
                                    placeholder="new.doctor@clinic.com"
                                    className="w-full px-3 py-2 text-xs text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                                  />
                                </div>
                                <div>
                                  <div className="flex items-center justify-between mb-1">
                                    <label className="text-[11px] font-medium text-[#103B3E]">
                                      Temporary Password *
                                    </label>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setNewDoctorPassword(generateTempPassword());
                                        setShowNewDocPassword(true);
                                      }}
                                      className="inline-flex items-center gap-1 text-[10px] font-medium text-[#164E52] hover:underline cursor-pointer"
                                    >
                                      <RefreshCw className="w-2.5 h-2.5" />
                                      Generate
                                    </button>
                                  </div>
                                  <div className="relative">
                                    <input
                                      type={showNewDocPassword ? 'text' : 'password'}
                                      autoComplete="new-password"
                                      value={newDoctorPassword}
                                      onChange={(e) => setNewDoctorPassword(e.target.value)}
                                      placeholder="Minimum 6 characters"
                                      className="w-full pl-3 pr-9 py-2 text-xs text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setShowNewDocPassword((v) => !v)}
                                      aria-label={showNewDocPassword ? 'Hide password' : 'Show password'}
                                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#596B70] hover:text-[#103B3E] cursor-pointer"
                                    >
                                      {showNewDocPassword ? (
                                        <EyeOff className="w-3.5 h-3.5" />
                                      ) : (
                                        <Eye className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </div>
                                </div>
                              </div>
                              <label className="inline-flex items-center gap-2 text-[11px] text-[#596B70] cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={sendResetOnEmailUpdate}
                                  onChange={(e) => setSendResetOnEmailUpdate(e.target.checked)}
                                  className="accent-[#164E52]"
                                />
                                Also send a password setup / reset link to the new email
                              </label>
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={updatingDoctorEmail}
                                  onClick={() => {
                                    setEditingLoginEmail(false);
                                    setNewDoctorPassword('');
                                  }}
                                  className="px-3 py-1.5 text-xs font-medium border border-[#DDE4DF] bg-white text-[#596B70] rounded-lg hover:bg-[#FAF9F5] cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={updatingDoctorEmail}
                                  onClick={() => void handleUpdateDoctorLoginEmail()}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-[#164E52] text-white rounded-lg hover:bg-[#103B3E] disabled:opacity-60 transition-colors cursor-pointer"
                                >
                                  {updatingDoctorEmail ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Send className="w-3.5 h-3.5" />
                                  )}
                                  Update Email &amp; Send Link
                                </button>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      );
                    })()
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3 bg-white border border-[#E4E9E5] rounded-xl px-3.5 py-2.5">
                        <div>
                          <p className="text-xs font-medium text-[#103B3E]">
                            Create Doctor Login Account (Email &amp; Password)
                          </p>
                          <p className="text-[11px] text-[#596B70]">
                            Creates an isolated account without signing you out.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={docCreateLogin}
                          onClick={() => setDocCreateLogin((prev) => !prev)}
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                            docCreateLogin ? 'bg-[#164E52]' : 'bg-[#CBD5D0]'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                              docCreateLogin ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>

                      {docCreateLogin ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white border border-[#E4E9E5] rounded-xl p-3.5">
                          <div>
                            <label className="block text-xs font-medium text-[#103B3E] mb-1">
                              Doctor Login Email *
                            </label>
                            <input
                              type="email"
                              autoComplete="off"
                              value={docLoginEmail}
                              onChange={(e) => setDocLoginEmail(e.target.value)}
                              placeholder="doctor@clinic.com"
                              className="w-full px-3 py-2 text-xs text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-[#103B3E] mb-1">
                              Initial Password *
                            </label>
                            <div className="relative">
                              <input
                                type={showDocPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                value={docLoginPassword}
                                onChange={(e) => setDocLoginPassword(e.target.value)}
                                placeholder="Minimum 6 characters"
                                className="w-full pl-3 pr-9 py-2 text-xs text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                              />
                              <button
                                type="button"
                                onClick={() => setShowDocPassword((v) => !v)}
                                aria-label={showDocPassword ? 'Hide password' : 'Show password'}
                                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#596B70] hover:text-[#103B3E] cursor-pointer"
                              >
                                {showDocPassword ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                          <p className="sm:col-span-2 text-[11px] text-[#596B70] leading-relaxed">
                            The password is sent straight to Authentication and never stored in the
                            database. Saving sends the Meridian Desk onboarding email via n8n with
                            the doctor profile and portal link.
                          </p>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {!docCreateLogin ? (
                    <div>
                      <label className="block text-[11px] font-medium text-[#596B70] mb-1">
                        Or link an existing account
                      </label>
                      <ClinicSelect
                        value={docLinkedUid}
                        onChange={(val) => {
                          setDocLinkedUid(val);
                          const matched = teamMembers.find((m) => m.uid === val);
                          setDocLoginEmail(matched?.email || '');
                        }}
                        searchable={teamMembers.length > 5}
                        placeholder="Not linked"
                        options={[
                          { value: '', label: 'Not linked', description: 'Admin-managed schedule only' },
                          ...teamMembers.map((m) => ({
                            value: m.uid,
                            label: m.name,
                            description: m.email,
                            badge: m.role,
                          })),
                        ]}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-medium text-[#103B3E] mb-1.5">
                  Short Bio
                </label>
                <textarea
                  rows={3}
                  value={docBio}
                  onChange={(e) => setDocBio(e.target.value)}
                  placeholder="Share experience, patient-care approach, and clinical focus…"
                  className="w-full px-3.5 py-2.5 text-sm text-[#103B3E] leading-relaxed bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52] resize-y"
                />
              </div>

              {/* Online Booking Toggle Switch */}
              <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-xl border border-[#E4E9E5] bg-[#FAF9F5]">
                <div>
                  <p className="text-xs font-semibold text-[#103B3E]">
                    Available for online patient booking
                  </p>
                  <p className="text-[11px] text-[#596B70] mt-0.5">
                    When enabled, patients can select this doctor on the public booking page.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={docActive}
                  onClick={() => setDocActive((prev) => !prev)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    docActive ? 'bg-[#164E52]' : 'bg-[#CBD5D0]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                      docActive ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Doctor Categories */}
              <div className="space-y-3 border-t border-[#E4E9E5] pt-5">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#103B3E]">
                      Doctor Categories *
                    </p>
                    <p className="text-[11px] text-[#596B70] mt-0.5">
                      Controls which booking categories display this dentist.
                    </p>
                  </div>
                  <span className="text-[11px] font-medium text-[#164E52] tabular-nums shrink-0">
                    {docCategories.length} selected
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {DOCTOR_CATEGORIES.map((cat) => {
                    const checked = docCategories.includes(cat);
                    const disabled = userRole !== 'admin';
                    return (
                      <label
                        key={cat}
                        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-medium transition-all ${
                          disabled ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
                        } ${
                          checked
                            ? 'bg-[#DCEAE3]/45 border-[#164E52] text-[#103B3E]'
                            : 'bg-white border-[#DDE4DF] text-[#596B70] hover:border-[#B6C7C0] hover:text-[#103B3E]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={disabled}
                          checked={checked}
                          onChange={() => {
                            if (checked) {
                              setDocCategories((prev) => prev.filter((c) => c !== cat));
                              setDocServices((prev) =>
                                prev.filter((srv) => getServiceCategory(srv) !== cat),
                              );
                            } else {
                              setDocCategories((prev) => [...prev, cat]);
                            }
                          }}
                          className="sr-only"
                        />
                        <span>{cat}</span>
                        <span
                          className={`w-4.5 h-4.5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                            checked
                              ? 'bg-[#164E52] text-white'
                              : 'border border-[#CBD5D0] bg-white'
                          }`}
                        >
                          {checked ? <Check className="w-3 h-3" strokeWidth={2.5} /> : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Services offered grouped by category */}
              <div className="space-y-3 border-t border-[#E4E9E5] pt-5">
                <div>
                  <p className="text-xs font-semibold text-[#103B3E]">
                    Services Offered
                  </p>
                  <p className="text-[11px] text-[#596B70] mt-0.5">
                    Select specific treatments this dentist performs under each category.
                  </p>
                </div>
                <div className="divide-y divide-[#E4E9E5]">
                  {groupedServiceOptions.map(({ category, items }) => {
                    const allSelected =
                      items.length > 0 && items.every((name) => docServices.includes(name));
                    return (
                      <div key={category} className="py-3 first:pt-1 last:pb-0 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#596B70] uppercase tracking-wider">
                            {category}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setDocServices((prev) => {
                                if (allSelected) {
                                  return prev.filter((s) => !items.includes(s));
                                }
                                return Array.from(new Set([...prev, ...items]));
                              });
                              if (
                                !allSelected &&
                                userRole === 'admin' &&
                                DOCTOR_CATEGORIES.includes(
                                  category as (typeof DOCTOR_CATEGORIES)[number],
                                )
                              ) {
                                setDocCategories((prev) =>
                                  prev.includes(category) ? prev : [...prev, category],
                                );
                              }
                            }}
                            className="text-[11px] font-medium text-[#164E52] hover:text-[#103B3E] hover:underline cursor-pointer"
                          >
                            {allSelected ? 'Clear' : 'Select all'}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {items.map((serviceName) => {
                            const checked = docServices.includes(serviceName);
                            return (
                              <label
                                key={serviceName}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                                  checked
                                    ? 'bg-[#164E52] border-[#164E52] text-white'
                                    : 'bg-white border-[#DDE4DF] text-[#596B70] hover:border-[#164E52]/50 hover:text-[#103B3E]'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    setDocServices((prev) =>
                                      checked
                                        ? prev.filter((s) => s !== serviceName)
                                        : [...prev, serviceName],
                                    );
                                    if (!checked && userRole === 'admin') {
                                      const parentCat = getServiceCategory(serviceName);
                                      if (parentCat) {
                                        setDocCategories((prev) =>
                                          prev.includes(parentCat) ? prev : [...prev, parentCat],
                                        );
                                      }
                                    }
                                  }}
                                  className="sr-only"
                                />
                                {checked ? <Check className="w-3 h-3" strokeWidth={2.5} /> : null}
                                {serviceName}
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Weekly working hours */}
              <div className="space-y-3 border-t border-[#E4E9E5] pt-5">
                <p className="text-xs font-semibold text-[#103B3E]">Weekly Working Hours</p>
                <div className="divide-y divide-[#E4E9E5] rounded-2xl border border-[#E4E9E5] overflow-hidden bg-white">
                  {docHours.map((h, idx) => (
                    <div
                      key={h.day}
                      className={`grid grid-cols-12 items-center gap-2.5 px-3.5 py-2.5 text-xs ${
                        h.closed ? 'bg-[#FAF9F5]/70' : 'bg-white'
                      }`}
                    >
                      <span className="col-span-3 font-medium text-[#103B3E]">{h.day}</span>
                      <div className="col-span-3">
                        <button
                          type="button"
                          onClick={() =>
                            setDocHours((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, closed: !row.closed } : row,
                              ),
                            )
                          }
                          className={`inline-flex items-center justify-center px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                            h.closed
                              ? 'bg-white border-[#DDE4DF] text-[#596B70]'
                              : 'bg-[#DCEAE3]/60 border-[#164E52]/30 text-[#164E52]'
                          }`}
                        >
                          {h.closed ? 'Off' : 'Open'}
                        </button>
                      </div>
                      <input
                        type="time"
                        disabled={h.closed}
                        value={h.open}
                        onChange={(e) =>
                          setDocHours((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, open: e.target.value } : row,
                            ),
                          )
                        }
                        className="col-span-3 px-2.5 py-1.5 border border-[#DDE4DF] rounded-lg text-[#103B3E] tabular-nums bg-white focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52] disabled:bg-[#FAF9F5] disabled:text-slate-400"
                      />
                      <input
                        type="time"
                        disabled={h.closed}
                        value={h.close}
                        onChange={(e) =>
                          setDocHours((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, close: e.target.value } : row,
                            ),
                          )
                        }
                        className="col-span-3 px-2.5 py-1.5 border border-[#DDE4DF] rounded-lg text-[#103B3E] tabular-nums bg-white focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52] disabled:bg-[#FAF9F5] disabled:text-slate-400"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Sticky Modal Footer */}
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-[#E4E9E5] bg-[#FAF9F5] shrink-0">
              {editingDoctor && userRole === 'admin' ? (
                <button
                  type="button"
                  onClick={() => void handleDeleteDoctor(editingDoctor)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-xl hover:bg-red-50 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Doctor
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setDocLoginPassword('');
                    setDoctorModalOpen(false);
                  }}
                  className="px-4 py-2 text-sm font-medium bg-white border border-[#DDE4DF] rounded-xl text-[#103B3E] hover:bg-white/70 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingDoctor || updatingDoctorEmail}
                  className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {savingDoctor ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  Save Doctor
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
