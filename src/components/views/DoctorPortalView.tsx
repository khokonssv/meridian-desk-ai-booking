import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CalendarCheck,
  CalendarDays,
  Camera,
  CheckCircle2,
  Clock,
  ExternalLink,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Phone,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Unlock,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { PREFERRED_TIME_SLOTS } from '../../data/defaultConfig';
import {
  createDoctorMessage,
  createDoctorSlot,
  deleteDoctorSlot,
  updateAppointment,
  updateDoctorMessageStatus,
  updateDoctorSchedule,
  updateLead,
} from '../../lib/dataService';
import {
  DEFAULT_DOCTOR_WORKING_HOURS,
  buildDeterministicSlotId,
  checkDoctorLocalAvailability,
  computeDoctorTimeSlots,
  getDoctorCategories,
  parseTimeToMinutes,
} from '../../lib/doctorAvailability';
import {
  buildSlotIsoRange,
  formatDateTime,
  formatIsoDateDisplay,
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
import { DoctorCalendarPanel } from './DoctorCalendarPanel';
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
} from '../../types';

type DoctorSection = 'overview' | 'appointments' | 'calendar' | 'leads' | 'messages' | 'schedule' | 'profile';

interface Props {
  doctor: DoctorRecord;
  userProfile: UserProfile;
  leads: LeadRecord[];
  appointments: AppointmentRecord[];
  doctorSlots: DoctorSlotRecord[];
  messages: DoctorMessageRecord[];
  publicSettings: PublicSettings;
  loading: boolean;
  canReturnToAdmin?: boolean;
  onReturnToAdmin?: () => void;
  onOpenBookingPage: () => void;
  onRefresh: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const PORTAL_NAV: Array<{ id: DoctorSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'appointments', label: 'My Appointments', icon: CalendarCheck },
  { id: 'calendar', label: 'My Calendar', icon: CalendarDays },
  { id: 'leads', label: 'My Leads', icon: Users },
  { id: 'schedule', label: 'My Schedule', icon: Calendar },
  { id: 'profile', label: 'My Profile', icon: UserCircle2 },
];

const MESSAGE_CATEGORIES: DoctorMessageCategory[] = [
  'Patient Update',
  'Follow-up Request',
  'Reschedule Request',
  'Lab / Referral',
  'General Note',
];

const DOCTOR_LEAD_STATUSES: LeadStatus[] = [
  'New',
  'Contacted',
  'Qualified',
  'Appointment Requested',
  'Booked',
  'Lost',
];

const DOCTOR_APPT_STATUSES: AppointmentStatus[] = [
  'Requested',
  'Pending Confirmation',
  'Confirmed',
  'Rescheduled',
  'Cancelled',
  'Completed',
  'No-show',
];

function isSafeExternalUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function DoctorPortalView({
  doctor,
  userProfile,
  leads,
  appointments,
  doctorSlots,
  messages,
  publicSettings,
  loading,
  canReturnToAdmin = false,
  onReturnToAdmin,
  onOpenBookingPage,
  onRefresh,
  onSignOut,
  onToast,
}: Props) {
  const [section, setSection] = useState<DoctorSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Two-way Staff <-> Doctor messages
  const [msgFilter, setMsgFilter] = useState<'all' | 'from-staff' | 'sent'>('all');
  const [msgCategory, setMsgCategory] = useState<DoctorMessageCategory>('Patient Update');
  const [msgPatientKey, setMsgPatientKey] = useState('');
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [updatingMsgId, setUpdatingMsgId] = useState('');

  const todayIso = getTodayIso();
  const timezone = publicSettings.defaultTimezone || 'America/New_York';

  // Appointments filters & drawer
  const [apptSearch, setApptSearch] = useState('');
  const [apptStatusFilter, setApptStatusFilter] = useState<string>('ALL');
  const [apptDateFilter, setApptDateFilter] = useState<string>('');
  const [selectedAppt, setSelectedAppt] = useState<AppointmentRecord | null>(null);
  const [drawerApptStatus, setDrawerApptStatus] = useState<AppointmentStatus>('Requested');
  const [drawerApptNotes, setDrawerApptNotes] = useState('');
  const [savingAppt, setSavingAppt] = useState(false);

  // Leads filters & drawer
  const [leadSearch, setLeadSearch] = useState('');
  const [leadStatusFilter, setLeadStatusFilter] = useState<string>('ALL');
  const [selectedLead, setSelectedLead] = useState<LeadRecord | null>(null);
  const [drawerLeadStatus, setDrawerLeadStatus] = useState<LeadStatus>('New');
  const [drawerLeadNotes, setDrawerLeadNotes] = useState('');
  const [savingLead, setSavingLead] = useState(false);

  // Schedule state
  const [scheduleDate, setScheduleDate] = useState(todayIso);
  const [checkTime, setCheckTime] = useState('10:00 AM');
  const [slotBusyKey, setSlotBusyKey] = useState('');
  const [draftHours, setDraftHours] = useState<DoctorWorkingHour[]>(() =>
    doctor.workingHours?.length === 7
      ? doctor.workingHours.map((h) => ({ ...h }))
      : DEFAULT_DOCTOR_WORKING_HOURS.map((h) => ({ ...h })),
  );
  const [savingHours, setSavingHours] = useState(false);

  // Profile state
  const [draftBio, setDraftBio] = useState(doctor.bio || '');
  const [draftDuration, setDraftDuration] = useState(doctor.slotDurationMinutes || 60);
  const [draftActive, setDraftActive] = useState(Boolean(doctor.active));
  const [draftPhotoUrl, setDraftPhotoUrl] = useState(doctor.photoUrl || '');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraftHours(
      doctor.workingHours?.length === 7
        ? doctor.workingHours.map((h) => ({ ...h }))
        : DEFAULT_DOCTOR_WORKING_HOURS.map((h) => ({ ...h })),
    );
    setDraftBio(doctor.bio || '');
    setDraftDuration(doctor.slotDurationMinutes || 60);
    setDraftActive(Boolean(doctor.active));
    setDraftPhotoUrl(doctor.photoUrl || '');
  }, [doctor]);

  const doctorCategories = useMemo(() => getDoctorCategories(doctor), [doctor]);

  const closedDays = useMemo(
    () => (doctor.workingHours || []).filter((h) => h.closed).map((h) => h.day),
    [doctor.workingHours],
  );

  const leadById = useMemo(() => {
    const map = new Map<string, LeadRecord>();
    for (const l of leads) map.set(l.leadId, l);
    return map;
  }, [leads]);

  const todayAppointments = useMemo(() => {
    return appointments
      .filter((a) => a.preferredDate === todayIso && a.status !== 'Cancelled')
      .sort((a, b) => (parseTimeToMinutes(a.preferredTime) ?? 0) - (parseTimeToMinutes(b.preferredTime) ?? 0));
  }, [appointments, todayIso]);

  const upcomingAppointments = useMemo(() => {
    return appointments
      .filter(
        (a) =>
          a.preferredDate >= todayIso &&
          a.status !== 'Cancelled' &&
          a.status !== 'Completed' &&
          a.status !== 'No-show',
      )
      .sort((a, b) => {
        if (a.preferredDate !== b.preferredDate) return a.preferredDate.localeCompare(b.preferredDate);
        return (parseTimeToMinutes(a.preferredTime) ?? 0) - (parseTimeToMinutes(b.preferredTime) ?? 0);
      });
  }, [appointments, todayIso]);

  const nextPatient = upcomingAppointments[0] || null;

  const kpis = useMemo(() => {
    const pending = appointments.filter(
      (a) =>
        ['Requested', 'Pending Confirmation'].includes(a.status) ||
        (a.status === 'Rescheduled' && !a.bookingConfirmed),
    ).length;
    const confirmed = appointments.filter(
      (a) =>
        a.status === 'Confirmed' ||
        (a.status === 'Rescheduled' && Boolean(a.bookingConfirmed)),
    ).length;
    return {
      todayCount: todayAppointments.length,
      upcomingCount: upcomingAppointments.length,
      pendingCount: pending,
      confirmedCount: confirmed,
      leadsCount: leads.length,
    };
  }, [appointments, todayAppointments, upcomingAppointments, leads]);

  const filteredAppointments = useMemo(() => {
    const q = apptSearch.trim().toLowerCase();
    return appointments.filter((a) => {
      if (apptStatusFilter !== 'ALL' && a.status !== apptStatusFilter) return false;
      if (apptDateFilter && a.preferredDate !== apptDateFilter) return false;
      if (!q) return true;
      return (
        a.fullName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.phone.toLowerCase().includes(q) ||
        a.service.toLowerCase().includes(q)
      );
    });
  }, [appointments, apptSearch, apptStatusFilter, apptDateFilter]);

  const filteredLeads = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    return leads.filter((l) => {
      if (leadStatusFilter !== 'ALL' && l.status !== leadStatusFilter) return false;
      if (!q) return true;
      return (
        l.fullName.toLowerCase().includes(q) ||
        l.email.toLowerCase().includes(q) ||
        l.phone.toLowerCase().includes(q) ||
        l.service.toLowerCase().includes(q) ||
        l.message.toLowerCase().includes(q)
      );
    });
  }, [leads, leadSearch, leadStatusFilter]);

  const computedSlots = useMemo(
    () => computeDoctorTimeSlots(doctor, scheduleDate, timezone, doctorSlots),
    [doctor, scheduleDate, timezone, doctorSlots],
  );

  const quickCheck = useMemo(
    () =>
      checkDoctorLocalAvailability({
        doctor,
        date: scheduleDate,
        time: checkTime,
        timezone,
        slots: doctorSlots,
      }),
    [doctor, scheduleDate, checkTime, timezone, doctorSlots],
  );

  const dayBookedAppointments = useMemo(
    () =>
      appointments
        .filter((a) => a.preferredDate === scheduleDate && a.status !== 'Cancelled')
        .sort((a, b) => (parseTimeToMinutes(a.preferredTime) ?? 0) - (parseTimeToMinutes(b.preferredTime) ?? 0)),
    [appointments, scheduleDate],
  );

  function openApptDrawer(appt: AppointmentRecord) {
    setSelectedAppt(appt);
    setDrawerApptStatus(appt.status);
    setDrawerApptNotes(appt.notes || '');
  }

  function openLeadDrawer(lead: LeadRecord) {
    setSelectedLead(lead);
    setDrawerLeadStatus(lead.status);
    setDrawerLeadNotes(lead.notes || '');
  }

  async function handleSaveAppointmentUpdate() {
    if (!selectedAppt) return;
    if (selectedAppt.status === 'Cancelled') {
      onToast('info', 'Cancelled visit', 'Cancelled appointments are read-only for doctors.');
      return;
    }
    const transition = canTransitionAppointmentStatus(selectedAppt, drawerApptStatus, 'doctor');
    if (!transition.allowed) {
      onToast('error', 'Status change not allowed', transition.reason);
      return;
    }
    setSavingAppt(true);
    try {
      await updateAppointment(selectedAppt.appointmentId, {
        status: drawerApptStatus,
        notes: drawerApptNotes.trim(),
      });
      setSelectedAppt({
        ...selectedAppt,
        status: drawerApptStatus,
        notes: drawerApptNotes.trim(),
      });
      onToast('success', 'Appointment updated', `${selectedAppt.fullName}'s visit notes and status saved.`);
      await onRefresh();
    } catch (err) {
      onToast(
        'error',
        'Could not update appointment',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSavingAppt(false);
    }
  }

  async function handleSaveLeadUpdate() {
    if (!selectedLead) return;
    setSavingLead(true);
    try {
      const updates: {
        status: LeadStatus;
        notes: string;
        lastContactedAt?: string;
      } = {
        status: drawerLeadStatus,
        notes: drawerLeadNotes.trim(),
      };
      if (drawerLeadStatus === 'Contacted' && selectedLead.status !== 'Contacted') {
        updates.lastContactedAt = new Date().toISOString();
      }
      await updateLead(selectedLead.leadId, updates);
      setSelectedLead({ ...selectedLead, ...updates });
      onToast('success', 'Patient inquiry updated', `Saved changes for ${selectedLead.fullName}.`);
      await onRefresh();
    } catch (err) {
      onToast(
        'error',
        'Could not update lead',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSavingLead(false);
    }
  }

  async function handleToggleSlotBlock(timeLabel: string, existingSlot?: DoctorSlotRecord) {
    setSlotBusyKey(timeLabel);
    try {
      if (existingSlot && existingSlot.status === 'blocked') {
        await deleteDoctorSlot(existingSlot.slotId);
        onToast('success', 'Slot released', `${timeLabel} on ${scheduleDate} is now open for booking.`);
      } else if (!existingSlot) {
        const range = buildSlotIsoRange(
          scheduleDate,
          timeLabel,
          timezone,
          doctor.slotDurationMinutes || 60,
        );
        if (!range) {
          onToast('error', 'Invalid time slot', 'Could not build slot window.');
          return;
        }
        const slotId = buildDeterministicSlotId(doctor.doctorId, scheduleDate, timeLabel);
        await createDoctorSlot({
          slotId,
          doctorId: doctor.doctorId,
          date: scheduleDate,
          startAt: range.startAt,
          endAt: range.endAt,
          status: 'blocked',
        });
        onToast('success', 'Slot blocked', `${timeLabel} on ${scheduleDate} is now blocked.`);
      }
      await onRefresh();
    } catch (err) {
      onToast(
        'error',
        'Could not update slot',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSlotBusyKey('');
    }
  }

  async function handleSaveWorkingHours() {
    setSavingHours(true);
    try {
      await updateDoctorSchedule(doctor.doctorId, {
        workingHours: draftHours,
      });
      onToast('success', 'Working hours saved', 'Your weekly availability is now updated.');
      await onRefresh();
    } catch (err) {
      onToast(
        'error',
        'Could not save working hours',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSavingHours(false);
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressDoctorAvatar(file);
      setDraftPhotoUrl(dataUrl);
      onToast('success', 'Photo ready', 'Click Save Profile to publish your new picture.');
    } catch (err) {
      onToast(
        'error',
        'Could not process photo',
        err instanceof Error ? err.message : 'Please try a JPG, PNG, or WebP image.',
      );
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleSaveProfile() {
    setSavingProfile(true);
    try {
      await updateDoctorSchedule(doctor.doctorId, {
        bio: draftBio.trim(),
        slotDurationMinutes: draftDuration,
        active: draftActive,
        photoUrl: draftPhotoUrl,
      });
      onToast('success', 'Profile updated', 'Your doctor profile changes are live.');
      await onRefresh();
    } catch (err) {
      onToast(
        'error',
        'Could not save profile',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSavingProfile(false);
    }
  }

  const unreadStaffMessages = useMemo(
    () => messages.filter((m) => m.senderRole === 'staff' && m.status === 'Sent').length,
    [messages],
  );

  const filteredMessages = useMemo(() => {
    if (msgFilter === 'from-staff') return messages.filter((m) => m.senderRole === 'staff');
    if (msgFilter === 'sent') return messages.filter((m) => m.senderRole === 'doctor');
    return messages;
  }, [messages, msgFilter]);

  const patientOptions = useMemo(() => {
    const items: Array<{ value: string; label: string; description: string; patientName: string; appointmentId: string; leadId: string }> = [];
    for (const a of appointments) {
      items.push({
        value: `appt:${a.appointmentId}`,
        label: `${a.fullName} — ${a.service}`,
        description: `${formatIsoDateDisplay(a.preferredDate)} · ${a.preferredTime}`,
        patientName: a.fullName,
        appointmentId: a.appointmentId,
        leadId: a.leadId,
      });
    }
    for (const l of leads) {
      if (!appointments.some((a) => a.leadId === l.leadId)) {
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
  }, [appointments, leads]);

  async function handleSendMessageToStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!msgSubject.trim() || !msgBody.trim()) {
      onToast('error', 'Missing details', 'Enter both a subject and message for the staff team.');
      return;
    }
    const matchedPatient = patientOptions.find((p) => p.value === msgPatientKey);
    setSendingMsg(true);
    try {
      await createDoctorMessage({
        doctorId: doctor.doctorId,
        doctorName: doctor.name,
        senderRole: 'doctor',
        senderUid: userProfile.uid,
        senderName: doctor.name,
        category: msgCategory,
        subject: msgSubject.trim(),
        body: msgBody.trim(),
        patientName: matchedPatient?.patientName || '',
        appointmentId: matchedPatient?.appointmentId || '',
        leadId: matchedPatient?.leadId || '',
      });
      setMsgSubject('');
      setMsgBody('');
      setMsgPatientKey('');
      onToast('success', 'Sent to Staff Portal', 'Clinic staff can now review your update.');
      await onRefresh();
    } catch (err) {
      onToast(
        'error',
        'Could not send message',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSendingMsg(false);
    }
  }

  async function handleUpdateMessageStatus(messageId: string, status: DoctorMessageStatus) {
    setUpdatingMsgId(messageId);
    try {
      await updateDoctorMessageStatus(messageId, status);
      await onRefresh();
    } catch (err) {
      onToast(
        'error',
        'Could not update status',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setUpdatingMsgId('');
    }
  }

  function prefillReplyToStaff(msg: DoctorMessageRecord) {
    setMsgCategory(msg.category);
    setMsgSubject(msg.subject.startsWith('Re: ') ? msg.subject : `Re: ${msg.subject}`);
    if (msg.appointmentId) {
      setMsgPatientKey(`appt:${msg.appointmentId}`);
    } else if (msg.leadId) {
      setMsgPatientKey(`lead:${msg.leadId}`);
    }
    setMsgBody('');
  }

  const greetingHour = new Date().getHours();
  const greetingPrefix =
    greetingHour < 12 ? 'Good morning' : greetingHour < 18 ? 'Good afternoon' : 'Good evening';
  const currentNav = PORTAL_NAV.find((n) => n.id === section) || PORTAL_NAV[0];
  const headerTitle = section === 'messages' ? 'Staff Updates' : currentNav.label;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#103B3E] text-white/90">
      <div className="px-5 pt-5 pb-4 border-b border-white/10">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-editorial text-xl tracking-tight text-white">Meridian Desk</p>
            <p className="text-[11px] font-medium tracking-[0.06em] uppercase text-[#C4A46B] mt-0.5">
              Doctor Portal
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-white/70 hover:text-white cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Doctor identity card */}
        <div className="mt-4 p-3 rounded-xl bg-white/8 border border-white/10 flex items-center gap-3">
          {doctor.photoUrl ? (
            <img
              src={doctor.photoUrl}
              alt={doctor.name}
              className="w-10 h-10 rounded-full object-cover border border-white/25 shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-[#DCEAE3] text-[#103B3E] text-xs font-semibold flex items-center justify-center shrink-0">
              {getDoctorInitials(doctor.name)}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">{doctor.name}</p>
            <p className="text-[11px] text-white/70 truncate">
              {doctor.title ? `${doctor.title} · ` : ''}
              {doctor.specialty}
            </p>
          </div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
        {PORTAL_NAV.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#DCEAE3] text-[#103B3E]'
                  : 'text-white/80 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'appointments' && kpis.pendingCount > 0 ? (
                <span
                  className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-md tabular-nums ${
                    active ? 'bg-[#103B3E] text-white' : 'bg-[#C4A46B]/25 text-[#F3E4C6]'
                  }`}
                >
                  {kpis.pendingCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="p-3.5 border-t border-white/10 space-y-2">
        <div className="px-2.5 py-2 rounded-xl bg-white/6 border border-white/10 flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-[#C4A46B] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-white">Private Workspace</p>
            <p className="text-[10px] text-white/65 leading-snug">
              Showing only patients assigned to {doctor.name}.
            </p>
          </div>
        </div>

        {canReturnToAdmin && onReturnToAdmin ? (
          <button
            type="button"
            onClick={onReturnToAdmin}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#DCEAE3] hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Back to Admin Dashboard</span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => void onSignOut()}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-white/75 hover:bg-white/10 hover:text-white rounded-xl transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF9F5] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-[#103B3E]/45"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      ) : null}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-[#E4E9E5] px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-[#103B3E] hover:bg-[#FAF9F5] rounded-lg cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-[#103B3E] truncate">
                {headerTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium text-[#164E52] bg-[#DCEAE3]/55 border border-[#DDE4DF] px-2.5 py-1 rounded-lg">
              <ShieldCheck className="w-3.5 h-3.5" />
              Assigned patients only
            </span>
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl hover:bg-[#FAF9F5] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={onOpenBookingPage}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] whitespace-nowrap cursor-pointer"
            >
              Booking Page
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSection('messages');
                setMobileMenuOpen(false);
              }}
              aria-label={
                unreadStaffMessages > 0
                  ? `Staff Updates (${unreadStaffMessages} unread)`
                  : 'Staff Updates'
              }
              title={
                unreadStaffMessages > 0
                  ? `Staff Updates (${unreadStaffMessages} unread)`
                  : 'Staff Updates'
              }
              className={`relative inline-flex items-center justify-center w-9 h-9 rounded-xl border transition-colors cursor-pointer shrink-0 ${
                section === 'messages'
                  ? 'bg-[#164E52] border-[#164E52] text-white'
                  : 'bg-white border-[#DDE4DF] text-[#103B3E] hover:bg-[#FAF9F5]'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              {unreadStaffMessages > 0 ? (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C4A46B] text-[#103B3E] text-[10px] font-bold flex items-center justify-center tabular-nums border-2 border-white">
                  {unreadStaffMessages > 99 ? '99+' : unreadStaffMessages}
                </span>
              ) : null}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1360px] w-full mx-auto space-y-6">
          {/* ---------------- OVERVIEW ---------------- */}
          {section === 'overview' ? (
            <div className="space-y-6">
              {/* Hero Welcome Banner */}
              <div className="bg-white border border-[#E4E9E5] rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
                <div className="flex items-center gap-4 min-w-0">
                  {doctor.photoUrl ? (
                    <img
                      src={doctor.photoUrl}
                      alt={doctor.name}
                      className="w-16 h-16 rounded-full object-cover border border-[#DDE4DF] ring-4 ring-[#DCEAE3]/50 shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-full bg-[#DCEAE3] text-[#103B3E] text-lg font-semibold flex items-center justify-center ring-4 ring-[#FAF9F5] shrink-0">
                      {getDoctorInitials(doctor.name)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#164E52]">
                      {greetingPrefix} · {formatIsoDateDisplay(todayIso)}
                    </p>
                    <h2 className="font-editorial text-2xl sm:text-3xl text-[#103B3E] leading-tight truncate">
                      {doctor.name}
                      {doctor.title ? (
                        <span className="text-lg font-sans font-normal text-[#596B70]">
                          , {doctor.title}
                        </span>
                      ) : null}
                    </h2>
                    <p className="text-xs text-[#596B70] mt-1">
                      {doctor.specialty} · {doctor.slotDurationMinutes || 60} min visits ·{' '}
                      <span className={doctor.active ? 'text-[#164E52] font-medium' : 'text-amber-700 font-medium'}>
                        {doctor.active ? 'Accepting online bookings' : 'Online bookings paused'}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSection('calendar')}
                    className="px-3.5 py-2 text-xs font-medium border border-[#DDE4DF] text-[#103B3E] bg-white rounded-xl hover:bg-[#FAF9F5] transition-colors cursor-pointer"
                  >
                    My Calendar
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('schedule')}
                    className="px-3.5 py-2 text-xs font-medium border border-[#DDE4DF] text-[#103B3E] bg-white rounded-xl hover:bg-[#FAF9F5] transition-colors cursor-pointer"
                  >
                    Manage Hours
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('appointments')}
                    className="px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] transition-colors cursor-pointer"
                  >
                    View My Patients
                  </button>
                </div>
              </div>

              {/* 4 KPI Cards */}
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                {[
                  {
                    label: "Today's Patients",
                    value: kpis.todayCount,
                    hint: todayAppointments.length > 0 ? 'Active schedule today' : 'No visits booked today',
                    accent: 'bg-[#DCEAE3]/55 text-[#164E52]',
                  },
                  {
                    label: 'Upcoming Visits',
                    value: kpis.upcomingCount,
                    hint: `${kpis.confirmedCount} confirmed total`,
                    accent: 'bg-[#FAF9F5] text-[#103B3E]',
                  },
                  {
                    label: 'Pending Requests',
                    value: kpis.pendingCount,
                    hint: 'Awaiting confirmation',
                    accent: 'bg-amber-50 text-amber-800',
                  },
                  {
                    label: 'Assigned Leads',
                    value: kpis.leadsCount,
                    hint: 'Inquiries under your care',
                    accent: 'bg-[#FAF9F5] text-[#103B3E]',
                  },
                ].map((card) => (
                  <div
                    key={card.label}
                    className="bg-white border border-[#E4E9E5] rounded-2xl p-5 flex flex-col justify-between gap-2"
                  >
                    <p className="text-xs font-medium text-[#596B70]">{card.label}</p>
                    <p className="text-3xl font-semibold text-[#103B3E] tabular-nums">
                      {card.value}
                    </p>
                    <p className={`text-[11px] font-medium px-2 py-0.5 rounded-md w-fit ${card.accent}`}>
                      {card.hint}
                    </p>
                  </div>
                ))}
              </div>

              {/* Main 2-column grid */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                {/* Today's Timeline */}
                <div className="xl:col-span-7 bg-white border border-[#E4E9E5] rounded-2xl overflow-hidden flex flex-col">
                  <div className="px-5 py-4 border-b border-[#E4E9E5] flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[#103B3E]">
                        Today&apos;s Appointment Timeline
                      </h3>
                      <p className="text-xs text-[#596B70]">{formatIsoDateDisplay(todayIso)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSection('appointments')}
                      className="text-xs font-medium text-[#164E52] hover:underline cursor-pointer"
                    >
                      View all
                    </button>
                  </div>
                  {todayAppointments.length === 0 ? (
                    <div className="p-8 text-center space-y-2">
                      <Calendar className="w-7 h-7 text-[#164E52]/50 mx-auto" />
                      <p className="text-sm font-medium text-[#103B3E]">
                        Your schedule is clear today
                      </p>
                      <p className="text-xs text-[#596B70]">
                        New patient visits assigned to you will appear here automatically.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E4E9E5]">
                      {todayAppointments.map((appt) => (
                        <button
                          key={appt.appointmentId}
                          type="button"
                          onClick={() => openApptDrawer(appt)}
                          className="w-full text-left px-5 py-3.5 hover:bg-[#FAF9F5] transition-colors flex items-center justify-between gap-4 cursor-pointer"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <span className="text-xs font-semibold text-[#164E52] bg-[#DCEAE3]/60 px-2.5 py-1.5 rounded-lg tabular-nums shrink-0 w-[86px] text-center">
                              {appt.preferredTime}
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[#103B3E] truncate">
                                {appt.fullName}
                              </p>
                              <p className="text-xs text-[#596B70] truncate">{appt.service}</p>
                            </div>
                          </div>
                          <StatusLabel status={appt.status} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Right Column: Next Up Patient + Quick Slot Check */}
                <div className="xl:col-span-5 space-y-5">
                  <div className="bg-[#103B3E] text-white rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#C4A46B]">
                        Next Up Patient
                      </p>
                      {nextPatient ? (
                        <span className="text-[11px] bg-white/12 px-2 py-0.5 rounded-md tabular-nums">
                          {formatIsoDateDisplay(nextPatient.preferredDate)}
                        </span>
                      ) : null}
                    </div>
                    {nextPatient ? (
                      <>
                        <div>
                          <p className="font-editorial text-2xl text-white">
                            {nextPatient.fullName}
                          </p>
                          <p className="text-xs text-white/75 mt-0.5">
                            {nextPatient.service} · {nextPatient.preferredTime}
                          </p>
                        </div>
                        <div className="space-y-1.5 text-xs text-white/80">
                          <p className="flex items-center gap-2 truncate">
                            <Mail className="w-3.5 h-3.5 text-[#C4A46B] shrink-0" />
                            {nextPatient.email}
                          </p>
                          <p className="flex items-center gap-2">
                            <Phone className="w-3.5 h-3.5 text-[#C4A46B] shrink-0" />
                            {nextPatient.phone || 'No phone provided'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openApptDrawer(nextPatient)}
                          className="w-full py-2 text-xs font-medium bg-[#DCEAE3] text-[#103B3E] rounded-xl hover:bg-white transition-colors cursor-pointer"
                        >
                          Open Patient Details &amp; Notes
                        </button>
                      </>
                    ) : (
                      <p className="text-sm text-white/75">
                        No upcoming appointments scheduled yet.
                      </p>
                    )}
                  </div>

                  {/* Quick Slot Check */}
                  <div className="bg-white border border-[#E4E9E5] rounded-2xl p-5 space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#103B3E]">
                        Quick Slot Check
                      </h3>
                      <span className="text-[11px] text-[#596B70]">{timezone}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <ClinicDatePicker
                        value={scheduleDate}
                        onChange={setScheduleDate}
                        min={todayIso}
                        closedDays={closedDays}
                        size="sm"
                      />
                      <ClinicSelect
                        value={checkTime}
                        onChange={setCheckTime}
                        size="sm"
                        tabular
                        options={PREFERRED_TIME_SLOTS.map((t) => ({ value: t, label: t }))}
                      />
                    </div>
                    <div
                      className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                        quickCheck.available
                          ? 'bg-[#DCEAE3]/40 border-[#164E52]/25 text-[#103B3E]'
                          : 'bg-amber-50/70 border-amber-200 text-amber-900'
                      }`}
                    >
                      {quickCheck.available ? (
                        <CheckCircle2 className="w-4 h-4 text-[#164E52] shrink-0 mt-0.5" />
                      ) : (
                        <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      )}
                      <span>{quickCheck.message}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* ---------------- MY APPOINTMENTS ---------------- */}
          {section === 'appointments' ? (
            <div className="space-y-4">
              <div className="bg-white border border-[#E4E9E5] rounded-2xl p-4 flex flex-col md:flex-row gap-3">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-[#596B70] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={apptSearch}
                    onChange={(e) => setApptSearch(e.target.value)}
                    placeholder="Search your patients by name, email, phone, or treatment…"
                    className="w-full pl-9 pr-3 py-2 text-sm text-[#103B3E] bg-[#FAF9F5] border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                  />
                </div>
                <div className="w-full md:w-48">
                  <ClinicSelect
                    value={apptStatusFilter}
                    onChange={setApptStatusFilter}
                    size="sm"
                    options={[
                      { value: 'ALL', label: 'All statuses' },
                      ...DOCTOR_APPT_STATUSES.map((s) => ({ value: s, label: s })),
                    ]}
                  />
                </div>
                <div className="w-full md:w-48">
                  <ClinicDatePicker
                    value={apptDateFilter}
                    onChange={setApptDateFilter}
                    placeholder="Filter by date"
                    size="sm"
                    align="right"
                  />
                </div>
              </div>

              <div className="bg-white border border-[#E4E9E5] rounded-2xl overflow-hidden">
                {filteredAppointments.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <CalendarCheck className="w-8 h-8 text-[#164E52]/40 mx-auto" />
                    <p className="text-sm font-medium text-[#103B3E]">No matching appointments</p>
                    <p className="text-xs text-[#596B70]">
                      Only appointments assigned to your profile appear here.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="bg-[#FAF9F5] border-b border-[#E4E9E5] text-[11px] font-semibold uppercase tracking-wider text-[#596B70]">
                          <th className="py-3 px-4">Patient</th>
                          <th className="py-3 px-4">Treatment</th>
                          <th className="py-3 px-4">Date &amp; Time</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E9E5]">
                        {filteredAppointments.map((appt) => (
                          <tr key={appt.appointmentId} className="hover:bg-[#FAF9F5]/70 transition-colors">
                            <td className="py-3.5 px-4">
                              <p className="font-medium text-[#103B3E]">{appt.fullName}</p>
                              <p className="text-xs text-[#596B70]">{appt.email}</p>
                            </td>
                            <td className="py-3.5 px-4 text-[#103B3E]">{appt.service}</td>
                            <td className="py-3.5 px-4 tabular-nums">
                              <p className="text-[#103B3E]">
                                {formatIsoDateDisplay(appt.preferredDate)}
                              </p>
                              <p className="text-xs text-[#596B70]">{appt.preferredTime}</p>
                            </td>
                            <td className="py-3.5 px-4">
                              <StatusLabel status={appt.status} />
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => openApptDrawer(appt)}
                                className="px-3 py-1.5 text-xs font-medium text-[#164E52] bg-[#DCEAE3]/50 border border-[#DDE4DF] rounded-lg hover:bg-[#DCEAE3] transition-colors cursor-pointer"
                              >
                                View / Notes
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* ---------------- MY CALENDAR (LIVE, PRIVATE) ---------------- */}
          {section === 'calendar' ? (
            <DoctorCalendarPanel
              doctor={doctor}
              appointments={appointments}
              doctorSlots={doctorSlots}
              timezone={timezone}
              onSelectAppointment={openApptDrawer}
              onOpenSchedule={() => setSection('schedule')}
            />
          ) : null}

          {/* ---------------- MY LEADS ---------------- */}
          {section === 'leads' ? (
            <div className="space-y-4">
              <div className="bg-white border border-[#E4E9E5] rounded-2xl p-4 flex flex-col md:flex-row gap-3">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-[#596B70] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={leadSearch}
                    onChange={(e) => setLeadSearch(e.target.value)}
                    placeholder="Search assigned inquiries by patient, treatment, or message…"
                    className="w-full pl-9 pr-3 py-2 text-sm text-[#103B3E] bg-[#FAF9F5] border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                  />
                </div>
                <div className="w-full md:w-52">
                  <ClinicSelect
                    value={leadStatusFilter}
                    onChange={setLeadStatusFilter}
                    size="sm"
                    options={[
                      { value: 'ALL', label: 'All statuses' },
                      ...DOCTOR_LEAD_STATUSES.map((s) => ({ value: s, label: s })),
                    ]}
                  />
                </div>
              </div>

              <div className="bg-white border border-[#E4E9E5] rounded-2xl overflow-hidden">
                {filteredLeads.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <Users className="w-8 h-8 text-[#164E52]/40 mx-auto" />
                    <p className="text-sm font-medium text-[#103B3E]">No assigned leads yet</p>
                    <p className="text-xs text-[#596B70]">
                      Inquiries assigned to {doctor.name} will show up privately here.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="bg-[#FAF9F5] border-b border-[#E4E9E5] text-[11px] font-semibold uppercase tracking-wider text-[#596B70]">
                          <th className="py-3 px-4">Patient</th>
                          <th className="py-3 px-4">Service</th>
                          <th className="py-3 px-4">Preferred Slot</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E9E5]">
                        {filteredLeads.map((lead) => (
                          <tr key={lead.leadId} className="hover:bg-[#FAF9F5]/70 transition-colors">
                            <td className="py-3.5 px-4">
                              <p className="font-medium text-[#103B3E]">{lead.fullName}</p>
                              <p className="text-xs text-[#596B70]">{lead.phone || lead.email}</p>
                            </td>
                            <td className="py-3.5 px-4 text-[#103B3E]">{lead.service}</td>
                            <td className="py-3.5 px-4 text-xs text-[#596B70] tabular-nums">
                              {lead.preferredDate ? formatIsoDateDisplay(lead.preferredDate) : 'Flexible'}
                              {lead.preferredTime ? ` · ${lead.preferredTime}` : ''}
                            </td>
                            <td className="py-3.5 px-4">
                              <StatusLabel status={lead.status} />
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => openLeadDrawer(lead)}
                                className="px-3 py-1.5 text-xs font-medium text-[#164E52] bg-[#DCEAE3]/50 border border-[#DDE4DF] rounded-lg hover:bg-[#DCEAE3] transition-colors cursor-pointer"
                              >
                                Details
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* ---------------- STAFF UPDATES & SEND TO STAFF ---------------- */}
          {section === 'messages' ? (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Composer: Send Data / Update to Staff Portal */}
              <form
                onSubmit={(e) => void handleSendMessageToStaff(e)}
                className="xl:col-span-5 bg-white border border-[#E4E9E5] rounded-2xl p-5 space-y-4 h-fit"
              >
                <div>
                  <h3 className="text-sm font-semibold text-[#103B3E]">
                    Send Update to Staff Portal
                  </h3>
                  <p className="text-xs text-[#596B70] mt-0.5">
                    Share patient updates, follow-up requests, reschedule needs, or lab notes directly with the clinic staff team.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#103B3E]">Category</label>
                  <ClinicSelect
                    value={msgCategory}
                    onChange={(val) => setMsgCategory(val as DoctorMessageCategory)}
                    options={MESSAGE_CATEGORIES.map((c) => ({ value: c, label: c }))}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#103B3E]">
                    Link to Patient (optional)
                  </label>
                  <ClinicSelect
                    value={msgPatientKey}
                    onChange={setMsgPatientKey}
                    searchable={patientOptions.length > 5}
                    placeholder="No specific patient"
                    options={[
                      { value: '', label: 'No specific patient', description: 'General update for staff' },
                      ...patientOptions.map((p) => ({
                        value: p.value,
                        label: p.label,
                        description: p.description,
                      })),
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#103B3E]">Subject *</label>
                  <input
                    required
                    maxLength={160}
                    value={msgSubject}
                    onChange={(e) => setMsgSubject(e.target.value)}
                    placeholder="e.g., Follow-up call needed next week"
                    className="w-full px-3.5 py-2 text-sm text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#103B3E]">Details *</label>
                  <textarea
                    required
                    rows={5}
                    maxLength={2500}
                    value={msgBody}
                    onChange={(e) => setMsgBody(e.target.value)}
                    placeholder="Write clear instructions or clinical handoff notes for staff…"
                    className="w-full px-3.5 py-2.5 text-sm text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={sendingMsg}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {sendingMsg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Send to Staff Portal
                </button>
              </form>

              {/* Feed: Messages received from Staff & Sent by Doctor */}
              <div className="xl:col-span-7 bg-white border border-[#E4E9E5] rounded-2xl overflow-hidden flex flex-col">
                <div className="px-5 py-4 border-b border-[#E4E9E5] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#103B3E]">
                      Staff ↔ Doctor Exchange
                    </h3>
                    <p className="text-xs text-[#596B70]">
                      Receive clinic handoffs and review updates you sent to staff.
                    </p>
                  </div>
                  <div className="flex items-center gap-1 p-1 bg-[#FAF9F5] border border-[#E4E9E5] rounded-xl">
                    {(
                      [
                        { id: 'all', label: `All (${messages.length})` },
                        {
                          id: 'from-staff',
                          label: `From Staff (${messages.filter((m) => m.senderRole === 'staff').length})`,
                        },
                        {
                          id: 'sent',
                          label: `Sent (${messages.filter((m) => m.senderRole === 'doctor').length})`,
                        },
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

                {filteredMessages.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <MessageSquare className="w-8 h-8 text-[#164E52]/40 mx-auto" />
                    <p className="text-sm font-medium text-[#103B3E]">No messages yet</p>
                    <p className="text-xs text-[#596B70]">
                      Updates from the Staff Portal and notes you send back will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#E4E9E5]">
                    {filteredMessages.map((msg) => {
                      const fromStaff = msg.senderRole === 'staff';
                      const busy = updatingMsgId === msg.messageId;
                      return (
                        <div
                          key={msg.messageId}
                          className={`p-5 space-y-2.5 ${
                            fromStaff && msg.status === 'Sent' ? 'bg-[#DCEAE3]/20' : 'bg-white'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md ${
                                    fromStaff
                                      ? 'bg-[#DCEAE3] text-[#103B3E]'
                                      : 'bg-[#103B3E] text-white'
                                  }`}
                                >
                                  {fromStaff ? `From Staff · ${msg.senderName}` : 'Sent to Staff'}
                                </span>
                                <span className="text-[11px] font-medium text-[#596B70]">
                                  {msg.category}
                                </span>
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

                          {fromStaff ? (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              {msg.status === 'Sent' ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleUpdateMessageStatus(msg.messageId, 'Read')}
                                  className="px-2.5 py-1 text-[11px] font-medium border border-[#DDE4DF] text-[#103B3E] bg-white rounded-lg hover:bg-[#FAF9F5] disabled:opacity-60 cursor-pointer"
                                >
                                  Mark Read
                                </button>
                              ) : null}
                              {msg.status !== 'Completed' ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleUpdateMessageStatus(msg.messageId, 'Completed')
                                  }
                                  className="px-2.5 py-1 text-[11px] font-medium bg-[#DCEAE3]/70 text-[#103B3E] rounded-lg hover:bg-[#DCEAE3] disabled:opacity-60 cursor-pointer"
                                >
                                  Mark Completed
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => prefillReplyToStaff(msg)}
                                className="px-2.5 py-1 text-[11px] font-medium text-[#164E52] hover:underline cursor-pointer"
                              >
                                Reply to Staff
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

          {/* ---------------- MY SCHEDULE ---------------- */}
          {section === 'schedule' ? (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Day Slot Manager */}
              <div className="xl:col-span-6 bg-white border border-[#E4E9E5] rounded-2xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#103B3E]">
                      Daily Slot Manager
                    </h3>
                    <p className="text-xs text-[#596B70]">
                      Block or release open times for a specific day.
                    </p>
                  </div>
                  <div className="w-full sm:w-48">
                    <ClinicDatePicker
                      value={scheduleDate}
                      onChange={setScheduleDate}
                      closedDays={closedDays}
                      size="sm"
                      align="right"
                    />
                  </div>
                </div>

                {computedSlots.length === 0 ? (
                  <div className="p-6 rounded-xl bg-[#FAF9F5] border border-[#E4E9E5] text-center text-xs text-[#596B70]">
                    No working hours scheduled on {formatIsoDateDisplay(scheduleDate)} (or online booking is paused).
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {computedSlots.map((slot) => {
                      const isBlocked = slot.status === 'blocked';
                      const isBooked = slot.status === 'booked' || slot.status === 'requested';
                      const busy = slotBusyKey === slot.label;
                      return (
                        <button
                          key={slot.label}
                          type="button"
                          disabled={isBooked || busy}
                          onClick={() => void handleToggleSlotBlock(slot.label, slot.slot)}
                          className={`px-3 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 transition-colors ${
                            isBooked
                              ? 'bg-[#DCEAE3]/50 border-[#164E52]/25 text-[#103B3E] cursor-not-allowed'
                              : isBlocked
                                ? 'bg-red-50 border-red-200 text-red-800 hover:bg-red-100 cursor-pointer'
                                : 'bg-white border-[#DDE4DF] text-[#103B3E] hover:border-[#164E52] hover:bg-[#FAF9F5] cursor-pointer'
                          }`}
                        >
                          <span className="tabular-nums">{slot.label}</span>
                          {busy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : isBlocked ? (
                            <Unlock className="w-3.5 h-3.5 text-red-700" />
                          ) : isBooked ? (
                            <span className="text-[10px] font-semibold capitalize">{slot.status}</span>
                          ) : (
                            <Lock className="w-3.5 h-3.5 text-[#596B70]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {dayBookedAppointments.length > 0 ? (
                  <div className="pt-3 border-t border-[#E4E9E5] space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#596B70]">
                      Booked Visits on {formatIsoDateDisplay(scheduleDate)}
                    </p>
                    <div className="space-y-1.5">
                      {dayBookedAppointments.map((a) => (
                        <button
                          key={a.appointmentId}
                          type="button"
                          onClick={() => openApptDrawer(a)}
                          className="w-full text-left px-3 py-2 rounded-xl bg-[#FAF9F5] border border-[#E4E9E5] hover:border-[#164E52]/40 flex items-center justify-between gap-3 text-xs cursor-pointer"
                        >
                          <span className="font-medium text-[#103B3E] truncate">
                            {a.preferredTime} · {a.fullName}
                          </span>
                          <StatusLabel status={a.status} />
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Weekly Working Hours */}
              <div className="xl:col-span-6 bg-white border border-[#E4E9E5] rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#103B3E]">
                      Weekly Working Hours
                    </h3>
                    <p className="text-xs text-[#596B70]">
                      Changes apply directly to your online booking slots.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingHours}
                    onClick={() => void handleSaveWorkingHours()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {savingHours ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    Save Hours
                  </button>
                </div>

                <div className="divide-y divide-[#E4E9E5] rounded-2xl border border-[#E4E9E5] overflow-hidden">
                  {draftHours.map((h, idx) => (
                    <div
                      key={h.day}
                      className={`grid grid-cols-12 items-center gap-2.5 px-3.5 py-2.5 text-xs ${
                        h.closed ? 'bg-[#FAF9F5]/80' : 'bg-white'
                      }`}
                    >
                      <span className="col-span-3 font-medium text-[#103B3E]">{h.day}</span>
                      <div className="col-span-3">
                        <button
                          type="button"
                          onClick={() =>
                            setDraftHours((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, closed: !row.closed } : row,
                              ),
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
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
                          setDraftHours((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, open: e.target.value } : row,
                            ),
                          )
                        }
                        className="col-span-3 px-2 py-1.5 border border-[#DDE4DF] rounded-lg text-[#103B3E] tabular-nums bg-white disabled:bg-[#FAF9F5] disabled:text-slate-400"
                      />
                      <input
                        type="time"
                        disabled={h.closed}
                        value={h.close}
                        onChange={(e) =>
                          setDraftHours((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, close: e.target.value } : row,
                            ),
                          )
                        }
                        className="col-span-3 px-2 py-1.5 border border-[#DDE4DF] rounded-lg text-[#103B3E] tabular-nums bg-white disabled:bg-[#FAF9F5] disabled:text-slate-400"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {/* ---------------- MY PROFILE ---------------- */}
          {section === 'profile' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 bg-white border border-[#E4E9E5] rounded-2xl p-6 space-y-5">
                <div>
                  <h3 className="text-sm font-semibold text-[#103B3E]">
                    Public Profile &amp; Booking Preferences
                  </h3>
                  <p className="text-xs text-[#596B70] mt-0.5">
                    Update your photo, bio, visit duration, and online booking availability.
                  </p>
                </div>

                {/* Photo upload */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-2xl border border-[#E4E9E5] bg-[#FAF9F5]">
                  <div className="w-20 h-20 rounded-full overflow-hidden border border-[#DDE4DF] ring-4 ring-white bg-[#DCEAE3]/60 flex items-center justify-center shrink-0">
                    {draftPhotoUrl ? (
                      <img src={draftPhotoUrl} alt={doctor.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-lg font-semibold text-[#164E52]">
                        {getDoctorInitials(doctor.name)}
                      </span>
                    )}
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#103B3E]">Profile Picture</p>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handlePhotoUpload(e)}
                      className="hidden"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={uploadingPhoto}
                        onClick={() => photoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#DDE4DF] text-[#103B3E] rounded-xl hover:border-[#164E52] cursor-pointer"
                      >
                        {uploadingPhoto ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Camera className="w-3.5 h-3.5 text-[#164E52]" />
                        )}
                        {draftPhotoUrl ? 'Change Photo' : 'Upload Photo'}
                      </button>
                      {draftPhotoUrl ? (
                        <button
                          type="button"
                          onClick={() => setDraftPhotoUrl('')}
                          className="text-xs font-medium text-red-700 hover:underline px-2 cursor-pointer"
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#103B3E]">
                    Default Slot Duration
                  </label>
                  <ClinicSelect
                    value={String(draftDuration)}
                    tabular
                    onChange={(val) => setDraftDuration(Number(val))}
                    options={[30, 45, 60, 90].map((m) => ({
                      value: String(m),
                      label: `${m} minutes`,
                    }))}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#103B3E]">
                    Short Bio
                  </label>
                  <textarea
                    rows={4}
                    value={draftBio}
                    onChange={(e) => setDraftBio(e.target.value)}
                    placeholder="Share your clinical focus and patient-care approach…"
                    className="w-full px-3.5 py-2.5 text-sm text-[#103B3E] bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                  />
                </div>

                <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-xl border border-[#E4E9E5] bg-[#FAF9F5]">
                  <div>
                    <p className="text-xs font-semibold text-[#103B3E]">
                      Available for online booking
                    </p>
                    <p className="text-[11px] text-[#596B70]">
                      Turn off when away on leave to pause new requests.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draftActive}
                    onClick={() => setDraftActive((v) => !v)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      draftActive ? 'bg-[#164E52]' : 'bg-[#CBD5D0]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                        draftActive ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    disabled={savingProfile}
                    onClick={() => void handleSaveProfile()}
                    className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {savingProfile ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    Save Profile
                  </button>
                </div>
              </div>

              {/* Read-only credentials & account info */}
              <div className="lg:col-span-5 bg-white border border-[#E4E9E5] rounded-2xl p-6 space-y-5 h-fit">
                <div>
                  <h3 className="text-sm font-semibold text-[#103B3E]">
                    Clinic Credentials &amp; Access
                  </h3>
                  <p className="text-xs text-[#596B70] mt-0.5">
                    Managed by your clinic administrator.
                  </p>
                </div>
                <dl className="divide-y divide-[#E4E9E5] text-xs">
                  <div className="py-3 flex justify-between gap-4">
                    <dt className="text-[#596B70]">Portal Role</dt>
                    <dd className="font-semibold text-[#164E52] capitalize">{userProfile.role}</dd>
                  </div>
                  <div className="py-3 flex justify-between gap-4">
                    <dt className="text-[#596B70]">Login Email</dt>
                    <dd className="font-medium text-[#103B3E] truncate">
                      {doctor.loginEmail || userProfile.email}
                    </dd>
                  </div>
                  <div className="py-3 flex justify-between gap-4">
                    <dt className="text-[#596B70]">Credentials</dt>
                    <dd className="font-medium text-[#103B3E]">{doctor.title || '—'}</dd>
                  </div>
                  <div className="py-3 flex justify-between gap-4">
                    <dt className="text-[#596B70]">Qualification</dt>
                    <dd className="font-medium text-[#103B3E] text-right">
                      {doctor.qualification || '—'}
                    </dd>
                  </div>
                  <div className="py-3 flex justify-between gap-4">
                    <dt className="text-[#596B70]">Fee Note</dt>
                    <dd className="font-medium text-[#103B3E]">
                      {doctor.consultationFeeNote || '—'}
                    </dd>
                  </div>
                </dl>

                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#596B70]">
                    Assigned Categories
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {doctorCategories.length > 0 ? (
                      doctorCategories.map((c) => (
                        <span
                          key={c}
                          className="text-[11px] font-medium px-2.5 py-1 rounded-lg bg-[#DCEAE3]/60 text-[#103B3E] border border-[#DDE4DF]"
                        >
                          {c}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-[#596B70]">None assigned yet</span>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#596B70]">
                    Assigned Treatments
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {doctor.services.length > 0 ? (
                      doctor.services.map((s) => (
                        <span
                          key={s}
                          className="text-[11px] text-[#596B70] px-2.5 py-1 rounded-lg bg-[#FAF9F5] border border-[#E4E9E5]"
                        >
                          {s}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-[#596B70]">None assigned yet</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </main>
      </div>

      {/* ---------------- APPOINTMENT DRAWER ---------------- */}
      {selectedAppt ? (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="flex-1 bg-[#103B3E]/35" onClick={() => setSelectedAppt(null)} />
          <div className="w-full max-w-md bg-white h-full border-l border-[#E4E9E5] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-[#E4E9E5] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#164E52]">
                  Patient Visit
                </p>
                <h3 className="text-base font-semibold text-[#103B3E] truncate">
                  {selectedAppt.fullName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAppt(null)}
                className="p-1.5 text-[#596B70] hover:text-[#103B3E] rounded-lg cursor-pointer"
                aria-label="Close drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
              <div className="p-4 rounded-2xl bg-[#FAF9F5] border border-[#E4E9E5] space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-[#596B70]">Treatment</span>
                  <span className="font-semibold text-[#103B3E]">{selectedAppt.service}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#596B70]">Scheduled</span>
                  <span className="font-medium text-[#103B3E] tabular-nums">
                    {formatIsoDateDisplay(selectedAppt.preferredDate)} · {selectedAppt.preferredTime}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#596B70]">Email</span>
                  <a
                    href={`mailto:${selectedAppt.email}`}
                    className="font-medium text-[#164E52] hover:underline truncate"
                  >
                    {selectedAppt.email}
                  </a>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#596B70]">Phone</span>
                  {selectedAppt.phone ? (
                    <a
                      href={`tel:${selectedAppt.phone}`}
                      className="font-medium text-[#164E52] hover:underline tabular-nums"
                    >
                      {selectedAppt.phone}
                    </a>
                  ) : (
                    <span className="text-[#596B70]">—</span>
                  )}
                </div>
              </div>

              {leadById.get(selectedAppt.leadId)?.message ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#103B3E]">Patient Inquiry Message</p>
                  <p className="text-xs text-[#596B70] leading-relaxed p-3.5 rounded-xl bg-[#FAF9F5] border border-[#E4E9E5]">
                    {leadById.get(selectedAppt.leadId)!.message}
                  </p>
                </div>
              ) : null}

              {selectedAppt.calendarEventUrl && isSafeExternalUrl(selectedAppt.calendarEventUrl) ? (
                <a
                  href={selectedAppt.calendarEventUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#164E52] hover:underline"
                >
                  Open Google Calendar Event
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : null}

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#103B3E]">Visit Status</label>
                <ClinicSelect
                  value={drawerApptStatus}
                  disabled={selectedAppt.status === 'Cancelled'}
                  onChange={(val) => setDrawerApptStatus(val as AppointmentStatus)}
                  options={DOCTOR_APPT_STATUSES.map((s) => {
                    const check = canTransitionAppointmentStatus(selectedAppt, s, 'doctor');
                    return {
                      value: s,
                      label: s,
                      disabled: !check.allowed,
                      description: !check.allowed ? check.reason : undefined,
                    };
                  })}
                />
                {(() => {
                  const completedCheck = canTransitionAppointmentStatus(selectedAppt, 'Completed', 'doctor');
                  if (
                    selectedAppt.status !== 'Cancelled' &&
                    !isAttendanceStatus(selectedAppt.status) &&
                    !completedCheck.allowed &&
                    completedCheck.reason
                  ) {
                    return <p className="text-[11px] text-[#596B70] mt-1">{completedCheck.reason}</p>;
                  }
                  if (isAttendanceStatus(selectedAppt.status)) {
                    return (
                      <p className="text-[11px] text-[#596B70] mt-1">
                        You can switch between Completed and No-show. Only an admin can revert to another status.
                      </p>
                    );
                  }
                  return null;
                })()}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#103B3E]">
                  Clinical / Visit Notes
                </label>
                <textarea
                  rows={5}
                  disabled={selectedAppt.status === 'Cancelled'}
                  value={drawerApptNotes}
                  onChange={(e) => setDrawerApptNotes(e.target.value)}
                  placeholder="Add consultation notes, follow-up instructions, or patient preferences…"
                  className="w-full px-3.5 py-2.5 text-xs text-[#103B3E] leading-relaxed bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52] disabled:bg-[#FAF9F5]"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#E4E9E5] bg-[#FAF9F5] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedAppt(null)}
                className="px-4 py-2 text-xs font-medium bg-white border border-[#DDE4DF] rounded-xl text-[#103B3E] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={savingAppt || selectedAppt.status === 'Cancelled'}
                onClick={() => void handleSaveAppointmentUpdate()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] disabled:opacity-60 cursor-pointer"
              >
                {savingAppt ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                Save Changes
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ---------------- LEAD DRAWER ---------------- */}
      {selectedLead ? (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="flex-1 bg-[#103B3E]/35" onClick={() => setSelectedLead(null)} />
          <div className="w-full max-w-md bg-white h-full border-l border-[#E4E9E5] flex flex-col shadow-xl">
            <div className="px-6 py-4 border-b border-[#E4E9E5] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#164E52]">
                  Assigned Inquiry
                </p>
                <h3 className="text-base font-semibold text-[#103B3E] truncate">
                  {selectedLead.fullName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLead(null)}
                className="p-1.5 text-[#596B70] hover:text-[#103B3E] rounded-lg cursor-pointer"
                aria-label="Close drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              <div className="p-4 rounded-2xl bg-[#FAF9F5] border border-[#E4E9E5] space-y-2">
                <div className="flex justify-between gap-2">
                  <span className="text-[#596B70]">Service</span>
                  <span className="font-semibold text-[#103B3E]">{selectedLead.service}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#596B70]">Email</span>
                  <a
                    href={`mailto:${selectedLead.email}`}
                    className="font-medium text-[#164E52] hover:underline truncate"
                  >
                    {selectedLead.email}
                  </a>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#596B70]">Phone</span>
                  {selectedLead.phone ? (
                    <a
                      href={`tel:${selectedLead.phone}`}
                      className="font-medium text-[#164E52] hover:underline tabular-nums"
                    >
                      {selectedLead.phone}
                    </a>
                  ) : (
                    <span className="text-[#596B70]">—</span>
                  )}
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#596B70]">Received</span>
                  <span className="text-[#103B3E]">{formatDateTime(selectedLead.createdAt)}</span>
                </div>
              </div>

              {selectedLead.message ? (
                <div className="space-y-1.5">
                  <p className="font-semibold text-[#103B3E]">Patient Message</p>
                  <p className="text-[#596B70] leading-relaxed p-3.5 rounded-xl bg-[#FAF9F5] border border-[#E4E9E5]">
                    {selectedLead.message}
                  </p>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <label className="block font-semibold text-[#103B3E]">Lead Status</label>
                <ClinicSelect
                  value={drawerLeadStatus}
                  onChange={(val) => setDrawerLeadStatus(val as LeadStatus)}
                  options={DOCTOR_LEAD_STATUSES.map((s) => ({ value: s, label: s }))}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-[#103B3E]">Doctor Notes</label>
                <textarea
                  rows={5}
                  value={drawerLeadNotes}
                  onChange={(e) => setDrawerLeadNotes(e.target.value)}
                  placeholder="Record notes from your review or outreach…"
                  className="w-full px-3.5 py-2.5 text-xs text-[#103B3E] leading-relaxed bg-white border border-[#DDE4DF] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#E4E9E5] bg-[#FAF9F5] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedLead(null)}
                className="px-4 py-2 text-xs font-medium bg-white border border-[#DDE4DF] rounded-xl text-[#103B3E] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={savingLead}
                onClick={() => void handleSaveLeadUpdate()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] disabled:opacity-60 cursor-pointer"
              >
                {savingLead ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                Save Changes
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
