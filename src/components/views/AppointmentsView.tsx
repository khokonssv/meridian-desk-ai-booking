import { useMemo, useState } from 'react';
import {
  Search,
  List,
  CalendarDays,
  X,
  Loader2,
  Trash2,
  ExternalLink,
  CalendarCheck,
  CalendarClock,
  Ban,
  AlertTriangle,
} from 'lucide-react';
import {
  bookAppointmentViaN8n,
  cancelAppointmentViaN8n,
  rescheduleAppointmentViaN8n,
  stopFollowupViaN8n,
} from '../../lib/api';
import { auth } from '../../lib/firebase';
import {
  createDoctorSlot,
  deleteAppointment,
  deleteDoctorSlot,
  recordAutomationLog,
  updateAppointment,
  updateLead,
} from '../../lib/dataService';
import { buildDeterministicSlotId } from '../../lib/doctorAvailability';
import {
  buildSlotIsoRange,
  formatDateTime,
  formatIsoDateDisplay,
  generateId,
} from '../../lib/formatters';
import { PREFERRED_TIME_SLOTS } from '../../data/defaultConfig';
import { AppointmentStatusSlot, StatusLabel } from '../StatusLabel';
import {
  canTransitionAppointmentStatus,
  isAttendanceStatus,
} from '../../lib/appointmentStatus';
import type { AppointmentRecord, AppointmentStatus, DoctorRecord, UserRole } from '../../types';

const APPT_STATUSES: AppointmentStatus[] = [
  'Requested',
  'Pending Confirmation',
  'Confirmed',
  'Rescheduled',
  'Cancelled',
  'Completed',
  'No-show',
];

interface Props {
  appointments: AppointmentRecord[];
  doctors: DoctorRecord[];
  userRole: UserRole;
  calendarConnected: boolean;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export function AppointmentsView({
  appointments,
  doctors,
  userRole,
  calendarConnected,
  onRefresh,
  onToast,
}: Props) {
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | AppointmentStatus>('All');
  const [selected, setSelected] = useState<AppointmentRecord | null>(null);
  const [editStatus, setEditStatus] = useState<AppointmentStatus>('Requested');
  const [editDoctorId, setEditDoctorId] = useState('');
  const [editEventId, setEditEventId] = useState('');
  const [editEventUrl, setEditEventUrl] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [booking, setBooking] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [showRescheduleBox, setShowRescheduleBox] = useState(false);
  const [showCancelBox, setShowCancelBox] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState(PREFERRED_TIME_SLOTS[0] || '10:00 AM');
  const [cancelReason, setCancelReason] = useState('');
  const [cancelReasonError, setCancelReasonError] = useState('');

  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return appointments.filter((a) => {
      if (statusFilter !== 'All' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.fullName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.service.toLowerCase().includes(q) ||
        a.appointmentId.toLowerCase().includes(q) ||
        (a.doctorName || '').toLowerCase().includes(q)
      );
    });
  }, [appointments, search, statusFilter]);

  function openDetail(appt: AppointmentRecord) {
    setSelected(appt);
    setEditStatus(appt.status);
    setEditDoctorId(appt.doctorId || '');
    setEditEventId(appt.calendarEventId || '');
    setEditEventUrl(appt.calendarEventUrl || '');
    setEditNotes(appt.notes || '');
    setShowRescheduleBox(false);
    setShowCancelBox(false);
    setRescheduleDate(appt.preferredDate || '');
    setRescheduleTime(appt.preferredTime || PREFERRED_TIME_SLOTS[0] || '10:00 AM');
    setCancelReason('');
    setCancelReasonError('');
  }

  async function handleBookCalendar() {
    if (!selected || booking) return;
    const range =
      selected.startAt && selected.endAt
        ? { startAt: selected.startAt, endAt: selected.endAt }
        : buildSlotIsoRange(selected.preferredDate, selected.preferredTime, selected.timezone || 'America/New_York', 60);

    if (!range) {
      onToast('error', 'Missing slot time', 'Set a valid date and time before booking.');
      return;
    }

    setBooking(true);
    const assignedDoc = doctors.find((d) => d.doctorId === (editDoctorId || selected.doctorId));
    try {
      const res = await bookAppointmentViaN8n({
        leadId: selected.leadId,
        fullName: selected.fullName,
        email: selected.email,
        phone: selected.phone,
        service: selected.service,
        notes: editNotes.trim() || selected.notes || '',
        startAt: range.startAt,
        endAt: range.endAt,
        timezone: selected.timezone || 'America/New_York',
        source: 'dashboard',
        doctorId: assignedDoc?.doctorId || '',
        doctorName: assignedDoc?.name || '',
      });

      await recordAutomationLog({
        executionId: res.executionId || generateId('exec'),
        workflowName: 'Appointment Book (Google Calendar)',
        leadId: selected.leadId,
        status: res.bookingConfirmed ? 'Success' : 'Failed',
        responseMessage: res.message,
        errorDetails: res.errorDetails || '',
        payloadSummary: `${selected.fullName} · ${selected.service} · ${range.startAt}`,
        httpStatus: res.httpStatus,
        endpointType: 'production',
      });

      if (res.unavailable || res.httpStatus === 409) {
        onToast('error', 'Time slot unavailable', res.message);
        return;
      }

      if (res.bookingConfirmed && res.calendarEventId) {
        const savedDoctorId = res.doctorId || assignedDoc?.doctorId || '';
        const savedDoctorName = res.doctorName || assignedDoc?.name || '';
        await updateAppointment(selected.appointmentId, {
          status: 'Confirmed',
          bookingConfirmed: true,
          ...(res.calendarId ? { calendarId: res.calendarId } : {}),
          calendarEventId: res.calendarEventId,
          calendarEventUrl: res.calendarEventUrl || '',
          needsCalendarReview: !savedDoctorId,
          startAt: range.startAt,
          endAt: range.endAt,
          notes: editNotes.trim(),
          doctorId: savedDoctorId,
          doctorName: savedDoctorName,
        });
        await updateLead(selected.leadId, {
          status: 'Booked',
          followUpOptOut: true,
          followupQueueStatus: 'stopped',
          doctorId: savedDoctorId,
          doctorName: savedDoctorName,
        });
        if (assignedDoc && selected.preferredDate && selected.preferredTime) {
          const slotId = buildDeterministicSlotId(
            assignedDoc.doctorId,
            selected.preferredDate,
            selected.preferredTime,
          );
          await createDoctorSlot({
            slotId,
            doctorId: assignedDoc.doctorId,
            date: selected.preferredDate,
            startAt: range.startAt,
            endAt: range.endAt,
            status: 'booked',
          }).catch(() => null);
        }
        await stopFollowupViaN8n({ leadId: selected.leadId, optedOut: true }).catch(() => null);
        onToast(
          res.emailSent === false ? 'info' : 'success',
          res.emailSent === false ? 'Booked (email failed)' : 'Appointment confirmed',
          res.message,
        );
        setSelected(null);
        await onRefresh();
      } else {
        onToast('error', 'Booking not confirmed', res.message);
      }
    } catch (err) {
      onToast('error', 'Booking failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBooking(false);
    }
  }

  async function handleCalendarReschedule() {
    if (!selected || rescheduling) return;
    if (!selected.calendarEventId) {
      onToast('error', 'Missing Event ID', 'This appointment does not have a Google Calendar Event ID yet.');
      return;
    }
    const tz = selected.timezone || 'America/New_York';
    const assignedDoc = doctors.find((d) => d.doctorId === (editDoctorId || selected.doctorId));
    const range = buildSlotIsoRange(
      rescheduleDate,
      rescheduleTime,
      tz,
      assignedDoc?.slotDurationMinutes || 60,
    );
    if (!range) {
      onToast('error', 'Invalid time', 'Choose a valid date and time before rescheduling.');
      return;
    }

    const user = auth.currentUser;
    if (!user) {
      onToast('error', 'Sign-in required', 'Please sign in again to reschedule appointments.');
      return;
    }

    setRescheduling(true);
    try {
      const idToken = await user.getIdToken();
      const res = await rescheduleAppointmentViaN8n(idToken, {
        appointmentId: selected.appointmentId,
        leadId: selected.leadId,
        doctorId: assignedDoc?.doctorId || selected.doctorId || '',
        doctorName: assignedDoc?.name || selected.doctorName || '',
        calendarId: selected.calendarId || '',
        calendarEventId: selected.calendarEventId,
        requestId: generateId('resch'),
        startAt: range.startAt,
        endAt: range.endAt,
        timezone: tz,
        fullName: selected.fullName,
        email: selected.email,
        phone: selected.phone,
        service: selected.service,
        notes: editNotes.trim() || selected.notes || '',
      });

      await recordAutomationLog({
        executionId: res.executionId || generateId('exec'),
        workflowName: 'Appointment Reschedule (Google Calendar)',
        leadId: selected.leadId,
        status: res.calendarUpdated ? 'Success' : 'Failed',
        responseMessage: res.message,
        errorDetails: res.errorDetails || res.emailError || '',
        payloadSummary: `${selected.fullName} · ${assignedDoc?.name || selected.doctorName || 'Unmapped'} · ${range.startAt}`,
        httpStatus: res.httpStatus || 0,
        endpointType: 'production',
      }).catch(() => null);

      if (!res.ok || !res.calendarUpdated) {
        onToast('error', 'Reschedule failed', res.message);
        return;
      }

      // Only update Firestore after Google Calendar confirms success
      await updateAppointment(selected.appointmentId, {
        preferredDate: rescheduleDate,
        preferredTime: rescheduleTime,
        timezone: tz,
        startAt: res.startAt || range.startAt,
        endAt: res.endAt || range.endAt,
        ...(res.calendarId ? { calendarId: res.calendarId } : {}),
        calendarEventId: res.calendarEventId || selected.calendarEventId,
        ...(res.calendarEventUrl ? { calendarEventUrl: res.calendarEventUrl } : {}),
        status: 'Rescheduled',
        bookingConfirmed: Boolean(selected.bookingConfirmed || res.calendarEventId),
        notes: editNotes.trim(),
      });

      if (selected.doctorId && selected.preferredDate && selected.preferredTime) {
        const oldSlotId = buildDeterministicSlotId(
          selected.doctorId,
          selected.preferredDate,
          selected.preferredTime,
        );
        await deleteDoctorSlot(oldSlotId).catch(() => null);
      }
      const nextDocId = res.doctorId || assignedDoc?.doctorId || selected.doctorId || '';
      if (nextDocId && rescheduleDate && rescheduleTime) {
        const newSlotId = buildDeterministicSlotId(nextDocId, rescheduleDate, rescheduleTime);
        await createDoctorSlot({
          slotId: newSlotId,
          doctorId: nextDocId,
          date: rescheduleDate,
          startAt: res.startAt || range.startAt,
          endAt: res.endAt || range.endAt,
          status: 'booked',
        }).catch(() => null);
      }

      onToast(
        res.emailSent ? 'success' : 'info',
        res.emailSent ? 'Appointment rescheduled' : 'Rescheduled (email failed)',
        res.message,
      );
      setSelected(null);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Reschedule failed', err instanceof Error ? err.message : undefined);
    } finally {
      setRescheduling(false);
    }
  }

  async function handleCalendarCancel() {
    if (!selected || cancelling) return;
    if (!selected.calendarEventId) {
      onToast('error', 'Missing Event ID', 'No Google Calendar event ID is linked; use Status -> Cancelled instead.');
      return;
    }

    const trimmedReason = cancelReason.trim();
    if (!trimmedReason) {
      setShowCancelBox(true);
      setCancelReasonError('Please enter a cancellation reason before confirming.');
      return;
    }
    setCancelReasonError('');

    const user = auth.currentUser;
    if (!user) {
      onToast('error', 'Sign-in required', 'Please sign in again to cancel appointments.');
      return;
    }

    setCancelling(true);
    try {
      const idToken = await user.getIdToken();
      const res = await cancelAppointmentViaN8n(idToken, {
        appointmentId: selected.appointmentId,
        leadId: selected.leadId,
        doctorId: selected.doctorId || '',
        doctorName: selected.doctorName || '',
        calendarId: selected.calendarId || '',
        calendarEventId: selected.calendarEventId,
        requestId: generateId('cancel'),
        cancellationReason: trimmedReason,
        fullName: selected.fullName,
        email: selected.email,
        phone: selected.phone,
        service: selected.service,
        startAt: selected.startAt,
        endAt: selected.endAt,
        timezone: selected.timezone || 'America/New_York',
      });

      await recordAutomationLog({
        executionId: res.executionId || generateId('exec'),
        workflowName: 'Appointment Cancel (Google Calendar)',
        leadId: selected.leadId,
        status: res.cancelled ? 'Success' : 'Failed',
        responseMessage: res.message,
        errorDetails: res.errorDetails || res.emailError || '',
        payloadSummary: `${selected.fullName} · ${selected.doctorName || 'Unmapped'} · ${selected.calendarEventId}`,
        httpStatus: res.httpStatus || 0,
        endpointType: 'production',
      }).catch(() => null);

      if (!res.ok || !res.cancelled) {
        onToast('error', 'Cancellation failed', res.message);
        return;
      }

      // Only update Firestore after Google Calendar confirms cancellation
      await updateAppointment(selected.appointmentId, {
        status: 'Cancelled',
        bookingConfirmed: false,
        notes: `${editNotes.trim() ? `${editNotes.trim()}\n` : ''}Cancelled: ${trimmedReason}`,
      });

      if (selected.doctorId && selected.preferredDate && selected.preferredTime) {
        const slotId = buildDeterministicSlotId(
          selected.doctorId,
          selected.preferredDate,
          selected.preferredTime,
        );
        await deleteDoctorSlot(slotId).catch(() => null);
      }

      onToast(
        res.emailSent || res.alreadyCancelled ? 'success' : 'info',
        res.alreadyCancelled
          ? 'Already cancelled'
          : res.emailSent
            ? 'Appointment cancelled'
            : 'Appointment cancelled (email not sent)',
        res.emailSent || res.alreadyCancelled
          ? res.message
          : 'The appointment was cancelled, but the notification email could not be sent.',
      );
      setShowCancelBox(false);
      setCancelReason('');
      setSelected(null);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Cancellation failed', err instanceof Error ? err.message : undefined);
    } finally {
      setCancelling(false);
    }
  }

  async function handleSave() {
    if (!selected) return;

    const transition = canTransitionAppointmentStatus(selected, editStatus, userRole);
    if (!transition.allowed) {
      onToast('error', 'Status change not allowed', transition.reason);
      return;
    }

    if (editStatus === 'Confirmed' && !editEventId.trim()) {
      onToast(
        'error',
        'Calendar Event ID required',
        'An appointment can only be marked Confirmed once a Google Calendar event ID is returned or recorded.',
      );
      return;
    }

    setSaving(true);
    try {
      const assignedDoc = doctors.find((d) => d.doctorId === editDoctorId);
      const attendanceUpdate = isAttendanceStatus(editStatus);
      const effectiveEventId = attendanceUpdate
        ? selected.calendarEventId || ''
        : editEventId.trim();
      const effectiveEventUrl = attendanceUpdate
        ? selected.calendarEventUrl || ''
        : editEventUrl.trim();
      const confirmed = attendanceUpdate
        ? Boolean(selected.bookingConfirmed)
        : Boolean(effectiveEventId) &&
          (editStatus === 'Confirmed' ||
            (editStatus === 'Rescheduled' && Boolean(selected.bookingConfirmed)));

      await updateAppointment(selected.appointmentId, {
        status: editStatus,
        calendarEventId: effectiveEventId,
        calendarEventUrl: effectiveEventUrl,
        bookingConfirmed: confirmed,
        needsCalendarReview: !assignedDoc?.doctorId,
        notes: editNotes.trim(),
        doctorId: assignedDoc?.doctorId || '',
        doctorName: assignedDoc?.name || '',
      });

      if (!attendanceUpdate) {
        if ((assignedDoc?.doctorId || '') !== (selected.doctorId || '')) {
          await updateLead(selected.leadId, {
            doctorId: assignedDoc?.doctorId || '',
            doctorName: assignedDoc?.name || '',
          }).catch(() => null);
        }

        if (confirmed) {
          await updateLead(selected.leadId, {
            status: 'Booked',
            followUpOptOut: true,
            followupQueueStatus: 'stopped',
          });
          await stopFollowupViaN8n({ leadId: selected.leadId, optedOut: true }).catch(() => null);
        }

        if (editStatus === 'Cancelled' && selected.doctorId && selected.preferredDate && selected.preferredTime) {
          const slotId = buildDeterministicSlotId(
            selected.doctorId,
            selected.preferredDate,
            selected.preferredTime,
          );
          await deleteDoctorSlot(slotId).catch(() => null);
        }
      }

      onToast('success', 'Appointment updated');
      setSelected(null);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Update failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!selected || userRole !== 'admin') return;
    try {
      await deleteAppointment(selected.appointmentId);
      setSelected(null);
      onToast('info', 'Appointment deleted');
      await onRefresh();
    } catch (err) {
      onToast('error', 'Delete failed', err instanceof Error ? err.message : undefined);
    }
  }

  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(
    monthCursor,
  );

  return (
    <div className="space-y-5">
      {!calendarConnected ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900">
          Google Calendar booking webhook is not yet connected.
        </div>
      ) : null}

      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer, service, or appointment ID…"
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                viewMode === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              List
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                viewMode === 'calendar' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              Calendar
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {(['All', ...APPT_STATUSES] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === status
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {viewMode === 'list' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-3 px-5 font-medium">Customer</th>
                  <th className="py-3 px-4 font-medium">Service</th>
                  <th className="py-3 px-4 font-medium">Doctor</th>
                  <th className="py-3 px-4 font-medium">Date / Time</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Calendar Event</th>
                  <th className="py-3 px-5 font-medium text-right">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-sm text-slate-500">
                      No matching appointments found.
                    </td>
                  </tr>
                ) : (
                  filtered.map((appt) => (
                    <tr
                      key={appt.appointmentId}
                      onClick={() => openDetail(appt)}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="py-3 px-5">
                        <p className="font-medium text-slate-900">{appt.fullName}</p>
                        <p className="text-xs text-slate-500">
                          {appt.email}
                          {appt.phone ? ` · ${appt.phone}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{appt.service}</td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {appt.doctorName || <span className="text-slate-400">Unassigned</span>}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatIsoDateDisplay(appt.preferredDate)} · {appt.preferredTime}
                      </td>
                      <td className="py-2.5 px-4">
                        <AppointmentStatusSlot
                          status={appt.status}
                          bookingConfirmed={Boolean(appt.bookingConfirmed)}
                        />
                      </td>
                      <td className="py-3 px-4 font-mono-data text-xs text-slate-500">
                        {appt.calendarEventId ? (
                          <span className="inline-flex items-center gap-1">
                            {appt.calendarEventId}
                            {appt.calendarEventUrl ? (
                              <a
                                href={appt.calendarEventUrl}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="text-blue-600 hover:text-blue-700"
                                aria-label="Open Google Calendar event"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : null}
                          </span>
                        ) : (
                          'Not booked'
                        )}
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
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">{monthLabel}</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMonthCursor(new Date(year, month - 1, 1))}
                className="px-2.5 py-1 text-xs border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={() => setMonthCursor(new Date(year, month + 1, 1))}
                className="px-2.5 py-1 text-xs border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
          <div className="grid grid-cols-7 border-b border-slate-200 text-xs text-slate-500">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="py-2 px-2 text-center font-medium">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: firstDay }).map((_, idx) => (
              <div key={`pad-${idx}`} className="min-h-24 border-b border-r border-slate-100 bg-slate-50/40" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const dayNum = idx + 1;
              const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
              const dayAppts = filtered.filter((a) => a.preferredDate === iso);
              return (
                <div key={iso} className="min-h-24 border-b border-r border-slate-100 p-1.5 space-y-1">
                  <p className="text-xs text-slate-500 tabular-nums">{dayNum}</p>
                  {dayAppts.map((a) => (
                    <button
                      key={a.appointmentId}
                      type="button"
                      onClick={() => openDetail(a)}
                      title={`${a.status}${a.status === 'Rescheduled' && a.bookingConfirmed ? ' · Confirmation: Confirmed' : ''}`}
                      className={`w-full text-left px-1.5 py-1 rounded text-[11px] truncate cursor-pointer ${
                        a.status === 'Rescheduled'
                          ? 'bg-amber-50 hover:bg-amber-100/80'
                          : a.status === 'Completed'
                            ? 'bg-teal-50 hover:bg-teal-100/80'
                            : a.status === 'No-show'
                              ? 'bg-slate-200/80 hover:bg-slate-200'
                              : 'bg-slate-100 hover:bg-blue-50'
                      }`}
                    >
                      <span className="font-medium text-slate-900">{a.preferredTime}</span>{' '}
                      <span className="text-slate-600">{a.fullName}</span>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {selected ? (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{selected.fullName}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selected.service} · {formatIsoDateDisplay(selected.preferredDate)} ·{' '}
                  {selected.preferredTime} ({selected.timezone})
                </p>
                <p className="text-[11px] font-mono-data text-slate-400 mt-0.5">
                  Lead ID: {selected.leadId}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] mt-1.5">
                  <span className="text-slate-500">
                    Appointment: <StatusLabel status={selected.status} />
                  </span>
                  <span className="text-slate-500">
                    Patient Confirmation:{' '}
                    <span
                      className={
                        selected.bookingConfirmed
                          ? 'text-emerald-700 font-medium'
                          : 'text-amber-700 font-medium'
                      }
                    >
                      {selected.bookingConfirmed ? 'Confirmed' : 'Pending'}
                    </span>
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selected.needsCalendarReview || (!selected.doctorId && !selected.doctorName) ? (
              <div className="p-3 rounded-lg bg-orange-50 border border-orange-200 text-xs text-orange-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                <span>
                  This appointment does not have a verified doctor calendar mapping. Assign an active
                  doctor before updating Google Calendar.
                </span>
              </div>
            ) : null}

            {selected.status !== 'Confirmed' &&
            selected.status !== 'Cancelled' &&
            !isAttendanceStatus(selected.status) &&
            !(selected.bookingConfirmed && selected.calendarEventId) ? (
              <button
                type="button"
                disabled={booking}
                onClick={() => void handleBookCalendar()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {booking ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CalendarCheck className="w-4 h-4" />
                )}
                Book &amp; Confirm in Google Calendar (n8n)
              </button>
            ) : null}

            {selected.calendarEventId &&
            selected.status !== 'Cancelled' &&
            !isAttendanceStatus(selected.status) ? (
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Google Calendar Actions
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={cancelling}
                      onClick={() => {
                        setShowCancelBox(false);
                        setCancelReasonError('');
                        setShowRescheduleBox((prev) => !prev);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-md hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                    >
                      <CalendarClock className="w-3.5 h-3.5 text-amber-600" />
                      Reschedule
                    </button>
                    <button
                      type="button"
                      disabled={cancelling}
                      onClick={() => {
                        setShowRescheduleBox(false);
                        setShowCancelBox((prev) => !prev);
                        setCancelReasonError('');
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white border border-red-200 text-red-700 rounded-md hover:bg-red-50 disabled:opacity-60 cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      Cancel Event
                    </button>
                  </div>
                </div>

                {showRescheduleBox ? (
                  <div className="pt-2 border-t border-slate-200 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="date"
                        value={rescheduleDate}
                        onChange={(e) => setRescheduleDate(e.target.value)}
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                      />
                      <select
                        value={rescheduleTime}
                        onChange={(e) => setRescheduleTime(e.target.value)}
                        className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                      >
                        {PREFERRED_TIME_SLOTS.map((slot) => (
                          <option key={slot} value={slot}>
                            {slot}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={rescheduling || !rescheduleDate}
                      onClick={() => void handleCalendarReschedule()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-600 text-white rounded-md hover:bg-amber-700 disabled:opacity-60 cursor-pointer"
                    >
                      {rescheduling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                      Confirm Reschedule on Google Calendar
                    </button>
                  </div>
                ) : null}

                {showCancelBox ? (
                  <div className="pt-2 border-t border-red-200 space-y-2.5">
                    <div>
                      <label
                        htmlFor="appointment-cancel-reason"
                        className="block text-xs font-medium text-slate-800 mb-1"
                      >
                        Cancellation reason <span className="text-red-600">*</span>
                      </label>
                      <textarea
                        id="appointment-cancel-reason"
                        rows={3}
                        required
                        maxLength={1000}
                        disabled={cancelling}
                        value={cancelReason}
                        onChange={(e) => {
                          setCancelReason(e.target.value);
                          if (cancelReasonError && e.target.value.trim()) {
                            setCancelReasonError('');
                          }
                        }}
                        placeholder="Enter the reason for cancelling this appointment..."
                        className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-400 disabled:bg-slate-50 disabled:text-slate-500 resize-y"
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        This reason will be included in the cancellation email sent to the patient.
                      </p>
                      {cancelReasonError ? (
                        <p className="text-[11px] text-red-600 mt-1">{cancelReasonError}</p>
                      ) : null}
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={cancelling}
                        onClick={() => {
                          setShowCancelBox(false);
                          setCancelReasonError('');
                        }}
                        className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
                      >
                        Keep Appointment
                      </button>
                      <button
                        type="button"
                        disabled={cancelling || !cancelReason.trim()}
                        onClick={() => void handleCalendarCancel()}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-red-600 text-white rounded-md hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                      >
                        {cancelling ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Cancelling…
                          </>
                        ) : (
                          'Confirm Cancellation'
                        )}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Assigned Doctor
                </label>
                <select
                  value={editDoctorId}
                  onChange={(e) => setEditDoctorId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Unassigned</option>
                  {doctors.map((d) => (
                    <option key={d.doctorId} value={d.doctorId}>
                      {d.name} ({d.specialty})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Appointment Status
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as AppointmentStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {APPT_STATUSES.map((st) => {
                    const check = canTransitionAppointmentStatus(selected, st, userRole);
                    return (
                      <option key={st} value={st} disabled={!check.allowed} title={check.reason}>
                        {st}
                      </option>
                    );
                  })}
                </select>
                {(() => {
                  const completedCheck = canTransitionAppointmentStatus(selected, 'Completed', userRole);
                  if (!isAttendanceStatus(selected.status) && !completedCheck.allowed && completedCheck.reason) {
                    return <p className="text-[11px] text-slate-500 mt-1">{completedCheck.reason}</p>;
                  }
                  if (isAttendanceStatus(selected.status) && userRole !== 'admin') {
                    return (
                      <p className="text-[11px] text-slate-500 mt-1">
                        You can switch between Completed and No-show. Only an admin can revert to another status.
                      </p>
                    );
                  }
                  return null;
                })()}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Doctor Google Calendar ID
                </label>
                <p className="w-full px-3 py-2 text-xs font-mono-data border border-slate-200 rounded-lg bg-slate-50 text-slate-600 break-all">
                  {selected.calendarId || 'Unmapped (legacy record or not yet booked)'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Google Calendar Event ID
                </label>
                <input
                  value={editEventId}
                  disabled={isAttendanceStatus(editStatus)}
                  onChange={(e) => setEditEventId(e.target.value)}
                  placeholder="Required before marking Confirmed"
                  className="w-full px-3 py-2 text-sm font-mono-data border border-slate-200 rounded-lg disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Google Calendar Event URL
                </label>
                <input
                  value={editEventUrl}
                  disabled={isAttendanceStatus(editStatus)}
                  onChange={(e) => setEditEventUrl(e.target.value)}
                  placeholder="https://calendar.google.com/..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Appointment Notes
                </label>
                <textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              {userRole === 'admin' ? (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="px-4 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
