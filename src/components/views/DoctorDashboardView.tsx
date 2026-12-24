import { useMemo, useRef, useState } from 'react';
import {
  Stethoscope,
  Plus,
  Search,
  Calendar,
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
} from 'lucide-react';
import { DENTAL_SERVICE_CATALOG } from '../../data/clinicContent';
import { PREFERRED_TIME_SLOTS } from '../../data/defaultConfig';
import { bookAppointmentViaN8n, checkAppointmentAvailability, stopFollowupViaN8n } from '../../lib/api';
import {
  createDoctorSlot,
  deleteDoctor,
  deleteDoctorSlot,
  recordAutomationLog,
  saveDoctor,
  updateAppointment,
  updateDoctorSchedule,
  updateLead,
} from '../../lib/dataService';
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
import type {
  AppointmentRecord,
  AppointmentStatus,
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
  leads: LeadRecord[];
  appointments: AppointmentRecord[];
  publicSettings: PublicSettings;
  teamMembers: UserProfile[];
  currentUserUid: string;
  userRole: UserRole;
  initialDoctorId?: string;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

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
];

export function DoctorDashboardView({
  doctors,
  doctorSlots,
  leads,
  appointments,
  publicSettings,
  teamMembers,
  currentUserUid,
  userRole,
  initialDoctorId,
  onRefresh,
  onToast,
}: Props) {
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>(initialDoctorId || 'all');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [activeTab, setActiveTab] = useState<'appointments' | 'leads' | 'schedules'>('appointments');
  const [search, setSearch] = useState('');
  const [scheduleDate, setScheduleDate] = useState(getTodayIso());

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
  const [apptEventId, setApptEventId] = useState('');
  const [apptEventUrl, setApptEventUrl] = useState('');
  const [apptNotes, setApptNotes] = useState('');
  const [savingAppt, setSavingAppt] = useState(false);
  const [bookingCalendar, setBookingCalendar] = useState(false);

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
  const [docPhotoUrl, setDocPhotoUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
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
        if (['Requested', 'Pending Confirmation', 'Rescheduled'].includes(appt.status)) {
          entry.pending += 1;
        }
        if (appt.status === 'Confirmed' && appt.bookingConfirmed) {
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

  const summaryKpis = useMemo(() => {
    const pending = scopedAppointments.filter((a) =>
      ['Requested', 'Pending Confirmation', 'Rescheduled'].includes(a.status),
    ).length;
    const confirmed = scopedAppointments.filter(
      (a) => a.status === 'Confirmed' && a.bookingConfirmed,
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
    const isNew = !editingDoctor;
    const slug = docName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 50);
    const doctorId = editingDoctor?.doctorId || `dr_${slug || generateId('doc')}`;

    setSavingDoctor(true);
    try {
      if (canFullEdit) {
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
            linkedUid: docLinkedUid,
          },
          isNew,
        );
      } else if (editingDoctor) {
        await updateDoctorSchedule(editingDoctor.doctorId, {
          workingHours: docHours,
          slotDurationMinutes: docDuration,
          active: docActive,
          services: docServices,
          bio: docBio.trim(),
          photoUrl: docPhotoUrl,
        });
      }
      setDoctorModalOpen(false);
      onToast('success', isNew ? 'Doctor added' : 'Doctor profile updated');
      await onRefresh();
      if (isNew) setSelectedDoctorId(doctorId);
    } catch (err) {
      onToast('error', 'Could not save doctor', err instanceof Error ? err.message : undefined);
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
    setApptEventId(appt.calendarEventId || '');
    setApptEventUrl(appt.calendarEventUrl || '');
    setApptNotes(appt.notes || '');
  }

  async function handleSaveAppt() {
    if (!selectedAppt) return;
    if (apptStatus === 'Confirmed' && !apptEventId.trim()) {
      onToast(
        'error',
        'Calendar Event ID required',
        'Provide a Google Calendar event ID before marking this visit Confirmed.',
      );
      return;
    }

    setSavingAppt(true);
    try {
      const assignedDoc = doctors.find((d) => d.doctorId === apptDoctorId);
      const confirmed = apptStatus === 'Confirmed' && apptEventId.trim().length > 0;

      await updateAppointment(selectedAppt.appointmentId, {
        status: apptStatus,
        calendarEventId: apptEventId.trim(),
        calendarEventUrl: apptEventUrl.trim(),
        bookingConfirmed: confirmed,
        notes: apptNotes.trim(),
        doctorId: assignedDoc?.doctorId || '',
        doctorName: assignedDoc?.name || '',
      });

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
    const assignedDoc = doctors.find((d) => d.doctorId === (apptDoctorId || selectedAppt.doctorId));
    const range =
      selectedAppt.startAt && selectedAppt.endAt
        ? { startAt: selectedAppt.startAt, endAt: selectedAppt.endAt }
        : buildSlotIsoRange(
            selectedAppt.preferredDate,
            selectedAppt.preferredTime,
            selectedAppt.timezone || 'America/New_York',
            assignedDoc?.slotDurationMinutes || 60,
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
        doctorId: assignedDoc?.doctorId || '',
        doctorName: assignedDoc?.name || '',
      });

      await recordAutomationLog({
        executionId: res.executionId || generateId('exec'),
        workflowName: 'Appointment Book (Doctor Dashboard)',
        leadId: selectedAppt.leadId,
        status: res.bookingConfirmed ? 'Success' : 'Failed',
        responseMessage: res.message,
        errorDetails: res.errorDetails || '',
        payloadSummary: `${selectedAppt.fullName} · ${assignedDoc?.name || 'Unassigned'} · ${selectedAppt.service}`,
        httpStatus: res.httpStatus,
        endpointType: 'production',
      });

      if (res.bookingConfirmed && res.calendarEventId) {
        await updateAppointment(selectedAppt.appointmentId, {
          status: 'Confirmed',
          bookingConfirmed: true,
          calendarEventId: res.calendarEventId,
          calendarEventUrl: res.calendarEventUrl || '',
          startAt: range.startAt,
          endAt: range.endAt,
          notes: apptNotes.trim(),
          doctorId: assignedDoc?.doctorId || '',
          doctorName: assignedDoc?.name || '',
        });
        await updateLead(selectedAppt.leadId, {
          status: 'Booked',
          followUpOptOut: true,
          followupQueueStatus: 'stopped',
          doctorId: assignedDoc?.doctorId || '',
          doctorName: assignedDoc?.name || '',
        }).catch(() => null);
        if (assignedDoc) {
          const slotId = buildDeterministicSlotId(
            assignedDoc.doctorId,
            selectedAppt.preferredDate,
            selectedAppt.preferredTime,
          );
          await createDoctorSlot({
            slotId,
            doctorId: assignedDoc.doctorId,
            date: selectedAppt.preferredDate,
            startAt: range.startAt,
            endAt: range.endAt,
            status: 'booked',
          }).catch(() => null);
        }
        await stopFollowupViaN8n({ leadId: selectedAppt.leadId, optedOut: true }).catch(() => null);
        onToast('success', 'Appointment confirmed', res.message);
        setSelectedAppt(null);
        await onRefresh();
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
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-blue-50 text-blue-600 rounded-lg shrink-0">
            <Stethoscope className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Doctor Schedules &amp; Transferred Patients
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed max-w-2xl">
              Manage doctor working hours, check slot availability, and view patient inquiries
              transferred directly from the public booking page.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {myDoctor ? (
            <button
              type="button"
              onClick={() => setSelectedDoctorId(myDoctor.doctorId)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-blue-200 bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100 cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              My Schedule
            </button>
          ) : null}
          {userRole === 'admin' ? (
            <button
              type="button"
              onClick={openAddDoctorModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Doctor
            </button>
          ) : null}
        </div>
      </div>

      {/* Empty State — No Doctors Configured Yet */}
      {doctors.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
            <Stethoscope className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-lg mx-auto">
            <h3 className="text-base font-semibold text-slate-900">
              No doctors added yet
            </h3>
            <p className="text-sm text-slate-600">
              Add your clinic&apos;s doctors and working hours so patients can choose a doctor during
              booking and have their availability checked automatically.
            </p>
          </div>
          {userRole === 'admin' ? (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={openAddDoctorModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add First Doctor
              </button>
              <button
                type="button"
                disabled={seedingDoctors}
                onClick={() => void handleAddSampleDoctors()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                {seedingDoctors ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Add 3 Sample Doctors
              </button>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Ask an administrator to configure doctor profiles.
            </p>
          )}
        </div>
      ) : (
        <>
          {/* Category Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="doc-cat-filter"
                className="text-xs font-medium text-slate-600 whitespace-nowrap"
              >
                Filter by category:
              </label>
              <select
                id="doc-cat-filter"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                <option value="All">All Categories ({doctors.length})</option>
                {DOCTOR_CATEGORIES.map((cat) => {
                  const count = doctors.filter((d) => getDoctorCategories(d).includes(cat)).length;
                  return (
                    <option key={cat} value={cat}>
                      {cat} ({count})
                    </option>
                  );
                })}
                {doctors.some((d) => getDoctorCategories(d).length === 0) ? (
                  <option value="Uncategorized">
                    Uncategorized ({doctors.filter((d) => getDoctorCategories(d).length === 0).length})
                  </option>
                ) : null}
              </select>
            </div>
            {categoryFilter !== 'All' ? (
              <button
                type="button"
                onClick={() => setCategoryFilter('All')}
                className="text-xs font-medium text-blue-700 hover:underline self-start sm:self-auto cursor-pointer"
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
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                selectedDoctorId === 'all'
                  ? 'border-blue-600 bg-blue-50/40'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <p className="text-xs text-slate-500 font-medium">Overview</p>
              <p className="text-sm font-semibold text-slate-900 mt-1">All Doctors</p>
              <p className="text-xs text-slate-500 mt-2 tabular-nums">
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
                  className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/40'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {doctor.photoUrl ? (
                        <img
                          src={doctor.photoUrl}
                          alt={doctor.name}
                          className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-xs font-semibold flex items-center justify-center shrink-0">
                          {getDoctorInitials(doctor.name)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {doctor.name}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {doctor.specialty}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={`text-[11px] font-medium ${
                          doctor.active ? 'text-emerald-700' : 'text-slate-400'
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
                          className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                          aria-label={`Edit ${doctor.name}`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-1.5 text-[11px] text-blue-700/90 truncate">
                    {docCats.length > 0 ? docCats.join(' · ') : 'Uncategorized'}
                  </p>
                  <div className="mt-2 flex items-center gap-3 text-[11px] text-slate-600 tabular-nums">
                    <span>{stats.today} today</span>
                    <span>·</span>
                    <span>{stats.pending} pending</span>
                    <span>·</span>
                    <span>{stats.leads} leads</span>
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => setSelectedDoctorId('unassigned')}
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                selectedDoctorId === 'unassigned'
                  ? 'border-amber-500 bg-amber-50/40'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <p className="text-xs text-amber-700 font-medium">Needs Assignment</p>
              <p className="text-sm font-semibold text-slate-900 mt-1">Unassigned Queue</p>
              <p className="text-xs text-slate-500 mt-2 tabular-nums">
                {appointments.filter((a) => !a.doctorId).length} appts ·{' '}
                {leads.filter((l) => !l.doctorId).length} leads
              </p>
            </button>
          </div>
        </>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          { label: 'Transferred Leads', value: summaryKpis.assignedLeads },
          { label: 'Total Visits', value: summaryKpis.totalAppts },
          { label: "Today's Visits", value: summaryKpis.todayCount },
          { label: 'Pending Requests', value: summaryKpis.pending },
          { label: 'Confirmed', value: summaryKpis.confirmed },
          { label: 'Reserved / Blocked Slots', value: summaryKpis.busySlots },
        ].map((item) => (
          <div key={item.label} className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">{item.label}</p>
            <p className="text-2xl font-semibold text-slate-900 tabular-nums mt-2">{item.value}</p>
          </div>
        ))}
      </div>

      {/* Automatic Availability Snapshot when a specific doctor is selected */}
      {activeDoctor ? (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="flex items-start gap-3">
              {activeDoctor.photoUrl ? (
                <img
                  src={activeDoctor.photoUrl}
                  alt={activeDoctor.name}
                  className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-slate-100 border border-slate-200 text-slate-600 text-sm font-semibold flex items-center justify-center shrink-0">
                  {getDoctorInitials(activeDoctor.name)}
                </div>
              )}
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-slate-900">
                    {activeDoctor.name}
                    {activeDoctor.title ? `, ${activeDoctor.title}` : ''}
                  </h3>
                  <span className="text-xs text-slate-500">· {activeDoctor.specialty}</span>
                </div>
                {getDoctorCategories(activeDoctor).length > 0 ? (
                  <p className="text-xs text-blue-700 mt-0.5">
                    Categories: {getDoctorCategories(activeDoctor).join(' · ')}
                  </p>
                ) : null}
                <p className="text-xs text-slate-500 mt-0.5">
                  {activeDoctor.qualification || activeDoctor.bio || 'Manage daily slot availability and blocks.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="date"
                  value={scheduleDate}
                  onChange={(e) => {
                    setScheduleDate(e.target.value);
                    setLiveCheckResult(null);
                  }}
                  className="pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                />
              </div>
              <select
                value={checkTime}
                onChange={(e) => {
                  setCheckTime(e.target.value);
                  setLiveCheckResult(null);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {PREFERRED_TIME_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={checkingLive || !localQuickCheck?.available}
                onClick={() => void handleQuickLiveCheck()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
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
                  className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                    liveCheckResult.available
                      ? 'bg-blue-50 border-blue-200 text-blue-900'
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
                <p className="text-xs font-semibold text-slate-700">
                  Day Slots ({activeDoctor.slotDurationMinutes} min) — click to block or release
                </p>
                <span className="text-[11px] text-slate-500">
                  {computedSlots.filter((s) => s.available).length} open / {computedSlots.length} total
                </span>
              </div>
              {computedSlots.length === 0 ? (
                <p className="text-xs text-slate-500 bg-slate-50 p-3 rounded-lg">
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
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                          slot.status === 'booked'
                            ? 'bg-blue-50 border-blue-200 text-blue-800'
                            : slot.status === 'requested'
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : slot.status === 'blocked'
                                ? 'bg-slate-200 border-slate-300 text-slate-700'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-400 hover:bg-emerald-50/40'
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
                          <Unlock className="w-3 h-3 text-emerald-600" />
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
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-lg w-fit">
            {(
              [
                { id: 'appointments', label: `Appointments (${scopedAppointments.length})` },
                { id: 'leads', label: `Transferred Leads (${scopedLeads.length})` },
                { id: 'schedules', label: `Weekly Schedules (${doctors.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  activeTab === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab !== 'schedules' ? (
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search patient, service, doctor…"
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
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
                            <p className="text-[11px] text-blue-700 mt-0.5 truncate">
                              {docCats.join(' · ')}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={() => openEditDoctorModal(doctor)}
                          className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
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

            {selectedAppt.calendarEventUrl ? (
              <a
                href={selectedAppt.calendarEventUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline"
              >
                Open Google Calendar Event <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : null}

            {selectedAppt.status !== 'Confirmed' && selectedAppt.status !== 'Cancelled' ? (
              <button
                type="button"
                disabled={bookingCalendar}
                onClick={() => void handleBookApptCalendar()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {bookingCalendar ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CalendarCheck className="w-4 h-4" />
                )}
                Book &amp; Confirm in Google Calendar (n8n)
              </button>
            ) : null}

            <div className="space-y-4 border-t border-slate-200 pt-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Assigned Doctor (Transfer Patient)
                </label>
                <select
                  value={apptDoctorId}
                  onChange={(e) => setApptDoctorId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Unassigned</option>
                  {doctors.map((d) => {
                    const cats = getDoctorCategories(d);
                    return (
                      <option key={d.doctorId} value={d.doctorId}>
                        {d.name} — {cats.length > 0 ? cats.join(', ') : d.specialty}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Appointment Status
                </label>
                <select
                  value={apptStatus}
                  onChange={(e) => setApptStatus(e.target.value as AppointmentStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {APPT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Google Calendar Event ID
                </label>
                <input
                  value={apptEventId}
                  onChange={(e) => setApptEventId(e.target.value)}
                  placeholder="Required before marking Confirmed"
                  className="w-full px-3 py-2 text-sm font-mono-data border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Google Calendar Event URL
                </label>
                <input
                  value={apptEventUrl}
                  onChange={(e) => setApptEventUrl(e.target.value)}
                  placeholder="https://calendar.google.com/..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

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
                <select
                  value={leadDoctorId}
                  onChange={(e) => setLeadDoctorId(e.target.value)}
                  className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Unassigned</option>
                  {doctors.map((d) => {
                    const cats = getDoctorCategories(d);
                    return (
                      <option key={d.doctorId} value={d.doctorId}>
                        {d.name} — {cats.length > 0 ? cats.join(', ') : d.specialty}
                      </option>
                    );
                  })}
                </select>
                <button
                  type="button"
                  disabled={savingLead}
                  onClick={() => void handleAssignLeadDoctor()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                >
                  {savingLead ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Transfer
                </button>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-2">
              <label className="block text-xs font-medium text-slate-700">Lead Status</label>
              <select
                value={selectedLead.status}
                onChange={(e) => {
                  const next = e.target.value as LeadStatus;
                  void updateLead(selectedLead.leadId, { status: next }).then(() => {
                    setSelectedLead({ ...selectedLead, status: next });
                    onToast('success', `Status updated to ${next}`);
                    void onRefresh();
                  });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {LEAD_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      ) : null}

      {/* Add / Edit Doctor Modal */}
      {doctorModalOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-semibold text-slate-900">
                {editingDoctor ? `Edit ${editingDoctor.name}` : 'Add Doctor Profile'}
              </h2>
              <button
                type="button"
                onClick={() => setDoctorModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveDoctor(e)} className="space-y-4">
              {/* Profile Picture Uploader */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
                <div className="relative shrink-0">
                  {docPhotoUrl ? (
                    <img
                      src={docPhotoUrl}
                      alt={docName || 'Doctor profile preview'}
                      className="w-16 h-16 rounded-full object-cover border border-slate-200 bg-white"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-full bg-white border border-slate-200 text-slate-500 text-sm font-semibold flex items-center justify-center">
                      {getDoctorInitials(docName)}
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <p className="text-xs font-medium text-slate-800">Doctor Profile Picture</p>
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
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                    >
                      {uploadingPhoto ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Camera className="w-3.5 h-3.5" />
                      )}
                      {docPhotoUrl ? 'Change Photo' : 'Upload Photo'}
                    </button>
                    {docPhotoUrl ? (
                      <button
                        type="button"
                        onClick={() => setDocPhotoUrl('')}
                        className="px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    JPG, PNG, or WebP · automatically cropped &amp; resized for fast display on the booking page.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Doctor Name *
                  </label>
                  <input
                    required
                    disabled={userRole !== 'admin'}
                    value={docName}
                    onChange={(e) => setDocName(e.target.value)}
                    placeholder="Dr. Sarah Ahmed"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Credentials / Title
                  </label>
                  <input
                    disabled={userRole !== 'admin'}
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="DDS, MS"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Specialty *
                  </label>
                  <input
                    required
                    disabled={userRole !== 'admin'}
                    value={docSpecialty}
                    onChange={(e) => setDocSpecialty(e.target.value)}
                    placeholder="Cosmetic & Restorative Dentistry"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Slot Duration (minutes)
                  </label>
                  <select
                    value={docDuration}
                    onChange={(e) => setDocDuration(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {[30, 45, 60, 90].map((m) => (
                      <option key={m} value={m}>
                        {m} minutes
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Qualification
                  </label>
                  <input
                    disabled={userRole !== 'admin'}
                    value={docQualification}
                    onChange={(e) => setDocQualification(e.target.value)}
                    placeholder="University / Degree"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Consultation Fee Note
                  </label>
                  <input
                    disabled={userRole !== 'admin'}
                    value={docFeeNote}
                    onChange={(e) => setDocFeeNote(e.target.value)}
                    placeholder="Standard consultation"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50"
                  />
                </div>
              </div>

              {userRole === 'admin' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Link to Staff Account (optional — enables &quot;My Schedule&quot;)
                  </label>
                  <select
                    value={docLinkedUid}
                    onChange={(e) => setDocLinkedUid(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">Not linked</option>
                    {teamMembers.map((m) => (
                      <option key={m.uid} value={m.uid}>
                        {m.name} ({m.role})
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Short Bio</label>
                <textarea
                  rows={2}
                  value={docBio}
                  onChange={(e) => setDocBio(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={docActive}
                  onChange={(e) => setDocActive(e.target.checked)}
                />
                Available for online patient booking
              </label>

              {/* Doctor Categories */}
              <div className="space-y-2 border-t border-slate-200 pt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs font-medium text-slate-700">
                    Doctor Categories *
                  </p>
                  <span className="text-[11px] text-slate-500">
                    {docCategories.length} selected
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {DOCTOR_CATEGORIES.map((cat) => {
                    const checked = docCategories.includes(cat);
                    const disabled = userRole !== 'admin';
                    return (
                      <label
                        key={cat}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                          disabled ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
                        } ${
                          checked
                            ? 'bg-blue-50 border-blue-400 text-blue-900'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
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
                          className="accent-blue-600"
                        />
                        {cat}
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Services offered grouped by category */}
              <div className="space-y-3 border-t border-slate-200 pt-3">
                <p className="text-xs font-medium text-slate-700">
                  Services Offered (grouped by category)
                </p>
                <div className="space-y-3">
                  {groupedServiceOptions.map(({ category, items }) => {
                    const allSelected =
                      items.length > 0 && items.every((name) => docServices.includes(name));
                    return (
                      <div key={category} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-600">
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
                            className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                          >
                            {allSelected ? 'Clear' : 'Select all'}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {items.map((serviceName) => {
                            const checked = docServices.includes(serviceName);
                            return (
                              <label
                                key={serviceName}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                                  checked
                                    ? 'bg-blue-50 border-blue-300 text-blue-800'
                                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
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
              <div className="space-y-2 border-t border-slate-200 pt-3">
                <p className="text-xs font-medium text-slate-700">Weekly Working Hours</p>
                <div className="space-y-2">
                  {docHours.map((h, idx) => (
                    <div
                      key={h.day}
                      className="grid grid-cols-12 items-center gap-2 text-xs"
                    >
                      <span className="col-span-3 font-medium text-slate-700">{h.day}</span>
                      <label className="col-span-3 inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!h.closed}
                          onChange={(e) =>
                            setDocHours((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, closed: !e.target.checked } : row,
                              ),
                            )
                          }
                        />
                        {h.closed ? 'Off' : 'Open'}
                      </label>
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
                        className="col-span-3 px-2 py-1 border border-slate-200 rounded disabled:bg-slate-50"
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
                        className="col-span-3 px-2 py-1 border border-slate-200 rounded disabled:bg-slate-50"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-200">
                {editingDoctor && userRole === 'admin' ? (
                  <button
                    type="button"
                    onClick={() => void handleDeleteDoctor(editingDoctor)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Doctor
                  </button>
                ) : (
                  <div />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDoctorModalOpen(false)}
                    className="px-4 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingDoctor}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    {savingDoctor ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    Save Doctor
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
