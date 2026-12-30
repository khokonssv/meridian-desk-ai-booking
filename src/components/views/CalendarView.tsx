import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Mail,
  Phone,
  Stethoscope,
  X,
} from 'lucide-react';
import { parseTimeToMinutes } from '../../lib/doctorAvailability';
import { formatDateTime, formatIsoDateDisplay, getTodayIso } from '../../lib/formatters';
import { AppointmentStatusSlot, StatusLabel } from '../StatusLabel';
import type {
  AppointmentRecord,
  AppointmentStatus,
  DoctorRecord,
  IntegrationStatus,
} from '../../types';

interface Props {
  appointments: AppointmentRecord[];
  doctors: DoctorRecord[];
  integrationStatus: IntegrationStatus | null;
}

type CalendarFilter = 'All' | AppointmentStatus;

const DOCTOR_PALETTE = [
  { dot: 'bg-emerald-600', text: 'text-emerald-800', soft: 'bg-emerald-50 border-emerald-200/80' },
  { dot: 'bg-blue-600', text: 'text-blue-800', soft: 'bg-blue-50 border-blue-200/80' },
  { dot: 'bg-amber-600', text: 'text-amber-800', soft: 'bg-amber-50 border-amber-200/80' },
  { dot: 'bg-violet-600', text: 'text-violet-800', soft: 'bg-violet-50 border-violet-200/80' },
  { dot: 'bg-rose-600', text: 'text-rose-800', soft: 'bg-rose-50 border-rose-200/80' },
  { dot: 'bg-cyan-600', text: 'text-cyan-800', soft: 'bg-cyan-50 border-cyan-200/80' },
] as const;

const UNMAPPED_COLOR = {
  dot: 'bg-orange-500',
  text: 'text-orange-800',
  soft: 'bg-orange-50 border-orange-200',
};

function getDoctorColorKey(doctorId?: string, doctorName?: string): string {
  const raw = (doctorId || doctorName || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.includes('aarav')) return 'doc_0';
  if (raw.includes('sarah')) return 'doc_1';
  if (raw.includes('mateo')) return 'doc_2';
  if (raw.includes('nadia')) return 'doc_3';
  if (raw.includes('ethan')) return 'doc_4';
  return raw;
}

function getDoctorColor(
  doctorId?: string,
  doctorName?: string,
  orderedKeys?: string[],
): { dot: string; text: string; soft: string } {
  if (!doctorId && !doctorName) return UNMAPPED_COLOR;
  const key = getDoctorColorKey(doctorId, doctorName);
  const presetMatch = /^doc_(\d)$/.exec(key);
  if (presetMatch) return DOCTOR_PALETTE[Number(presetMatch[1]) % DOCTOR_PALETTE.length];
  if (orderedKeys) {
    const idx = orderedKeys.indexOf(key);
    if (idx >= 0) return DOCTOR_PALETTE[idx % DOCTOR_PALETTE.length];
  }
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return DOCTOR_PALETTE[hash % DOCTOR_PALETTE.length];
}

function needsManualReview(appt: AppointmentRecord): boolean {
  return Boolean(appt.needsCalendarReview || (!appt.doctorId && !appt.doctorName));
}

const STATUS_DOT: Record<AppointmentStatus, string> = {
  Confirmed: 'bg-emerald-500',
  Completed: 'bg-teal-600',
  'No-show': 'bg-slate-500',
  Rescheduled: 'bg-amber-500',
  'Pending Confirmation': 'bg-amber-400',
  Requested: 'bg-blue-500',
  Cancelled: 'bg-red-500',
};

const SLOT_SURFACE: Record<AppointmentStatus, string> = {
  Confirmed: 'bg-emerald-50/75 hover:bg-emerald-100/80 border-emerald-200/70 text-emerald-950',
  Completed: 'bg-teal-50/85 hover:bg-teal-100/85 border-teal-200/80 text-teal-950',
  'No-show': 'bg-slate-100 hover:bg-slate-200/80 border-slate-300/80 text-slate-800',
  Rescheduled: 'bg-amber-50/85 hover:bg-amber-100/85 border-amber-200/80 text-amber-950',
  'Pending Confirmation': 'bg-amber-50/70 hover:bg-amber-100/70 border-amber-200/60 text-amber-950',
  Requested: 'bg-blue-50/75 hover:bg-blue-100/75 border-blue-200/70 text-blue-950',
  Cancelled: 'bg-red-50/60 hover:bg-red-100/60 border-red-200/60 text-red-900 line-through',
};

function isSafeHttpUrl(raw: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatLongDayHeading(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function sortBySlotTime(a: AppointmentRecord, b: AppointmentRecord): number {
  const minA = parseTimeToMinutes(a.preferredTime || '') ?? Number.MAX_SAFE_INTEGER;
  const minB = parseTimeToMinutes(b.preferredTime || '') ?? Number.MAX_SAFE_INTEGER;
  if (minA !== minB) return minA - minB;
  return a.fullName.localeCompare(b.fullName);
}

function toIsoDate(year: number, monthZeroIdx: number, day: number): string {
  const d = new Date(year, monthZeroIdx, day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function CalendarView({ appointments, doctors, integrationStatus }: Props) {
  const todayIso = getTodayIso();
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState(todayIso);
  const [statusFilter, setStatusFilter] = useState<CalendarFilter>('All');
  const [doctorFilter, setDoctorFilter] = useState<string>('ALL');

  // Popup state: either showing full patient details for a clicked slot, or day schedule list.
  const [activeAppointment, setActiveAppointment] = useState<AppointmentRecord | null>(null);
  const [dayModalIso, setDayModalIso] = useState<string | null>(null);
  const [openedFromDayModal, setOpenedFromDayModal] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  useEffect(() => {
    if (!activeAppointment && !dayModalIso) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeAppointment && openedFromDayModal) {
          setActiveAppointment(null);
          setDayModalIso(openedFromDayModal);
          setOpenedFromDayModal(null);
        } else {
          setActiveAppointment(null);
          setDayModalIso(null);
          setOpenedFromDayModal(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeAppointment, dayModalIso, openedFromDayModal]);

  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(
    monthCursor,
  );

  const doctorOptions = useMemo(() => {
    const byKey = new Map<string, { value: string; label: string; colorKey: string }>();
    for (const d of doctors) {
      const value = d.doctorId || d.name;
      if (!value) continue;
      byKey.set(value, {
        value,
        label: d.name,
        colorKey: getDoctorColorKey(d.doctorId, d.name),
      });
    }
    for (const appt of appointments) {
      if (!appt.doctorId && !appt.doctorName) continue;
      const value = appt.doctorId || appt.doctorName || '';
      if (!value || byKey.has(value)) continue;
      byKey.set(value, {
        value,
        label: appt.doctorName || appt.doctorId || 'Doctor',
        colorKey: getDoctorColorKey(appt.doctorId, appt.doctorName),
      });
    }
    return Array.from(byKey.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [doctors, appointments]);

  const orderedDoctorColorKeys = useMemo(
    () => doctorOptions.map((o) => o.colorKey),
    [doctorOptions],
  );

  const unmappedCount = useMemo(
    () => appointments.filter((a) => needsManualReview(a)).length,
    [appointments],
  );

  const doctorFilteredAppointments = useMemo(() => {
    if (doctorFilter === 'ALL') return appointments;
    if (doctorFilter === 'UNMAPPED') {
      return appointments.filter((a) => needsManualReview(a));
    }
    return appointments.filter(
      (a) => a.doctorId === doctorFilter || (!a.doctorId && a.doctorName === doctorFilter),
    );
  }, [appointments, doctorFilter]);

  const filteredAppointments = useMemo(() => {
    const list =
      statusFilter === 'All'
        ? doctorFilteredAppointments
        : doctorFilteredAppointments.filter((a) => a.status === statusFilter);
    return [...list].sort((a, b) => {
      const dateCmp = (a.preferredDate || '').localeCompare(b.preferredDate || '');
      if (dateCmp !== 0) return dateCmp;
      return sortBySlotTime(a, b);
    });
  }, [doctorFilteredAppointments, statusFilter]);

  const appointmentsByDate = useMemo(() => {
    const map = new Map<string, AppointmentRecord[]>();
    for (const appt of filteredAppointments) {
      const key = appt.preferredDate || '';
      if (!key) continue;
      const bucket = map.get(key) || [];
      bucket.push(appt);
      map.set(key, bucket);
    }
    for (const [, list] of map) {
      list.sort(sortBySlotTime);
    }
    return map;
  }, [filteredAppointments]);

  const monthStats = useMemo(() => {
    let total = 0;
    let confirmed = 0;
    let rescheduled = 0;
    let pending = 0;
    let completed = 0;
    let noShow = 0;
    for (const appt of doctorFilteredAppointments) {
      if (!appt.preferredDate?.startsWith(monthPrefix)) continue;
      total += 1;
      if (appt.status === 'Confirmed') confirmed += 1;
      else if (appt.status === 'Rescheduled') rescheduled += 1;
      else if (appt.status === 'Completed') completed += 1;
      else if (appt.status === 'No-show') noShow += 1;
      else if (appt.status === 'Requested' || appt.status === 'Pending Confirmation') pending += 1;
    }
    return { total, confirmed, rescheduled, pending, completed, noShow };
  }, [doctorFilteredAppointments, monthPrefix]);

  const selectedDayItems = useMemo(
    () => appointmentsByDate.get(selectedDay) || [],
    [appointmentsByDate, selectedDay],
  );

  const dayModalItems = useMemo(
    () => (dayModalIso ? appointmentsByDate.get(dayModalIso) || [] : []),
    [appointmentsByDate, dayModalIso],
  );

  const calendarCells = useMemo(() => {
    const cells: Array<{ iso: string; dayNum: number; inCurrentMonth: boolean }> = [];
    for (let i = 0; i < totalCells; i++) {
      const dayOffset = i - firstDay + 1;
      const d = new Date(year, month, dayOffset);
      cells.push({
        iso: toIsoDate(year, month, dayOffset),
        dayNum: d.getDate(),
        inCurrentMonth: d.getMonth() === month && d.getFullYear() === year,
      });
    }
    return cells;
  }, [year, month, firstDay, totalCells]);

  function openPatientPopup(appt: AppointmentRecord, fromDay?: string) {
    setSelectedDay(appt.preferredDate || selectedDay);
    setOpenedFromDayModal(fromDay || null);
    setDayModalIso(null);
    setActiveAppointment(appt);
    setCopiedField(null);
  }

  function openDaySchedule(iso: string) {
    setSelectedDay(iso);
    const items = appointmentsByDate.get(iso) || [];
    if (items.length === 1) {
      openPatientPopup(items[0]);
    } else if (items.length > 1) {
      setActiveAppointment(null);
      setOpenedFromDayModal(null);
      setDayModalIso(iso);
    }
  }

  function closeAllModals() {
    setActiveAppointment(null);
    setDayModalIso(null);
    setOpenedFromDayModal(null);
    setCopiedField(null);
  }

  function handleCopy(label: string, value: string) {
    if (!value) return;
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedField(label);
      window.setTimeout(() => {
        setCopiedField((curr) => (curr === label ? null : curr));
      }, 1500);
    });
  }

  const calendarRoutes = [
    {
      method: 'GET',
      path: '/api/calendar/availability',
      configured: Boolean(integrationStatus?.calendarAvailabilityConfigured),
    },
    {
      method: 'POST',
      path: '/api/appointments/book',
      configured: Boolean(integrationStatus?.calendarBookConfigured),
    },
    {
      method: 'PATCH',
      path: '/api/appointments/reschedule',
      configured: Boolean(integrationStatus?.calendarRescheduleConfigured),
    },
    {
      method: 'DELETE',
      path: '/api/appointments/cancel',
      configured: Boolean(integrationStatus?.calendarCancelConfigured),
    },
  ];

  const filterOptions: Array<{ id: CalendarFilter; label: string }> = [
    { id: 'All', label: 'All' },
    { id: 'Confirmed', label: 'Confirmed' },
    { id: 'Rescheduled', label: 'Rescheduled' },
    { id: 'Requested', label: 'Requested' },
    { id: 'Completed', label: 'Completed' },
    { id: 'No-show', label: 'No-show' },
    { id: 'Cancelled', label: 'Cancelled' },
  ];

  return (
    <div className="space-y-6">
      {/* Main Full-Width Calendar Surface */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Header Toolbar */}
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">{monthLabel}</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {monthStats.total} {monthStats.total === 1 ? 'appointment' : 'appointments'}
              <span aria-hidden="true"> · </span>
              <span className="text-emerald-700 font-medium">{monthStats.confirmed} confirmed</span>
              <span aria-hidden="true"> · </span>
              <span className="text-amber-700 font-medium">
                {monthStats.rescheduled} rescheduled
              </span>
              {monthStats.pending > 0 ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-blue-700 font-medium">{monthStats.pending} pending</span>
                </>
              ) : null}
              {monthStats.completed > 0 ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-teal-700 font-medium">{monthStats.completed} completed</span>
                </>
              ) : null}
              {monthStats.noShow > 0 ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-slate-700 font-medium">{monthStats.noShow} no-show</span>
                </>
              ) : null}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Doctor Calendar Filter */}
            <label className="sr-only" htmlFor="calendar-doctor-filter">
              Filter by doctor
            </label>
            <select
              id="calendar-doctor-filter"
              value={doctorFilter}
              onChange={(e) => setDoctorFilter(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 cursor-pointer"
            >
              <option value="ALL">All Doctors ({appointments.length})</option>
              {doctorOptions.map((doc) => (
                <option key={doc.value} value={doc.value}>
                  {doc.label}
                </option>
              ))}
              {unmappedCount > 0 ? (
                <option value="UNMAPPED">Needs Manual Review ({unmappedCount})</option>
              ) : null}
            </select>

            {/* Interactive Status Filter */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {filterOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                    statusFilter === opt.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Month Controls */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => setMonthCursor(new Date(year, month - 1, 1))}
                className="px-2.5 py-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer border-r border-slate-200"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setMonthCursor(new Date(now.getFullYear(), now.getMonth(), 1));
                  setSelectedDay(todayIso);
                }}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setMonthCursor(new Date(year, month + 1, 1))}
                className="px-2.5 py-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer border-l border-slate-200"
                aria-label="Next month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Weekday Header */}
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/70">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
            <div
              key={day}
              className="py-2.5 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500"
            >
              {day}
            </div>
          ))}
        </div>

        {/* Calendar Grid */}
        <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 border-b border-slate-100">
          {calendarCells.map((cell) => {
            const dayAppts = appointmentsByDate.get(cell.iso) || [];
            const isToday = cell.iso === todayIso;
            const isSelected = cell.iso === selectedDay;
            const visibleSlots = dayAppts.slice(0, 3);
            const hiddenCount = dayAppts.length - visibleSlots.length;

            return (
              <div
                key={cell.iso}
                onClick={() => {
                  setSelectedDay(cell.iso);
                  if (!cell.inCurrentMonth) {
                    const [y, m] = cell.iso.split('-').map(Number);
                    setMonthCursor(new Date(y, m - 1, 1));
                  }
                  if (dayAppts.length > 0) {
                    openDaySchedule(cell.iso);
                  }
                }}
                className={`min-h-[116px] sm:min-h-[132px] p-2 flex flex-col transition-colors cursor-pointer ${
                  !cell.inCurrentMonth
                    ? 'bg-slate-50/60'
                    : isSelected
                      ? 'bg-blue-50/45 ring-1 ring-inset ring-blue-200'
                      : 'bg-white hover:bg-slate-50/70'
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <span
                    className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs tabular-nums ${
                      isToday
                        ? 'bg-blue-600 text-white font-semibold'
                        : isSelected && cell.inCurrentMonth
                          ? 'text-blue-700 font-semibold'
                          : cell.inCurrentMonth
                            ? 'text-slate-700 font-medium'
                            : 'text-slate-300'
                    }`}
                  >
                    {cell.dayNum}
                  </span>
                  {dayAppts.length > 0 ? (
                    <span className="text-[10px] font-medium text-slate-400 tabular-nums hidden sm:inline">
                      {dayAppts.length}
                    </span>
                  ) : null}
                </div>

                {/* Slot Previews */}
                <div className="space-y-1 flex-1 min-w-0">
                  {visibleSlots.map((appt) => {
                    const docColor = getDoctorColor(
                      appt.doctorId,
                      appt.doctorName,
                      orderedDoctorColorKeys,
                    );
                    const unmapped = needsManualReview(appt);
                    return (
                      <button
                        key={appt.appointmentId}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openPatientPopup(appt);
                        }}
                        title={`${appt.preferredTime} · ${appt.fullName} · ${appt.doctorName || 'Unassigned (manual review)'} · ${appt.service} (${appt.status}${appt.status === 'Rescheduled' && appt.bookingConfirmed ? ', Patient Confirmed' : ''})`}
                        className={`w-full flex items-center gap-1.5 px-1.5 py-1 rounded-md border text-left text-[11px] leading-tight transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${SLOT_SURFACE[appt.status] || 'bg-slate-100 border-slate-200 text-slate-800'}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${unmapped ? 'bg-orange-500' : docColor.dot}`}
                          aria-hidden="true"
                        />
                        <span className="truncate min-w-0 flex-1">
                          <span className="font-semibold tabular-nums hidden md:inline">
                            {appt.preferredTime.replace(':00 ', '')}{' '}
                          </span>
                          <span>{appt.fullName}</span>
                          {appt.doctorName ? (
                            <span className="hidden xl:inline text-[10px] opacity-75">
                              {' '}
                              · {appt.doctorName.replace(/^Dr\.?\s+/i, '').split(' ')[0]}
                            </span>
                          ) : (
                            <span className="text-[10px] text-orange-700 font-medium"> · Review</span>
                          )}
                        </span>
                      </button>
                    );
                  })}

                  {hiddenCount > 0 ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedDay(cell.iso);
                        setActiveAppointment(null);
                        setOpenedFromDayModal(null);
                        setDayModalIso(cell.iso);
                      }}
                      className="w-full text-left px-1.5 py-0.5 text-[11px] font-medium text-blue-700 hover:text-blue-900 hover:underline cursor-pointer tabular-nums"
                    >
                      +{hiddenCount} more
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        {/* Doctor & Status Legend */}
        <div className="px-5 py-2.5 bg-slate-50/60 border-b border-slate-100 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-slate-600">
          <span className="font-semibold text-slate-500 uppercase tracking-wide text-[10px]">
            Doctors
          </span>
          {doctorOptions.map((doc) => {
            const c = getDoctorColor(doc.value, doc.label, orderedDoctorColorKeys);
            const active = doctorFilter === doc.value;
            return (
              <button
                key={doc.value}
                type="button"
                onClick={() => setDoctorFilter(active ? 'ALL' : doc.value)}
                className={`inline-flex items-center gap-1.5 cursor-pointer hover:text-slate-900 ${
                  active ? 'font-semibold text-slate-900 underline underline-offset-2' : ''
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${c.dot}`} aria-hidden="true" />
                {doc.label}
              </button>
            );
          })}
          {unmappedCount > 0 ? (
            <button
              type="button"
              onClick={() => setDoctorFilter(doctorFilter === 'UNMAPPED' ? 'ALL' : 'UNMAPPED')}
              className="inline-flex items-center gap-1 text-orange-700 font-medium hover:underline cursor-pointer"
            >
              <AlertTriangle className="w-3 h-3" />
              Needs review ({unmappedCount})
            </button>
          ) : null}
        </div>
        <div className="px-5 py-2.5 bg-slate-50/60 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-slate-500">
          {(
            [
              { label: 'Confirmed', dot: 'bg-emerald-500' },
              { label: 'Rescheduled', dot: 'bg-amber-500' },
              { label: 'Requested', dot: 'bg-blue-500' },
              { label: 'Completed', dot: 'bg-teal-600' },
              { label: 'No-show', dot: 'bg-slate-500' },
              { label: 'Cancelled', dot: 'bg-red-500' },
            ] as const
          ).map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${item.dot}`} aria-hidden="true" />
              {item.label}
            </span>
          ))}
          <span className="sm:ml-auto text-slate-400">
            Combined view of all doctor calendars · Click any slot for details
          </span>
        </div>
      </div>

      {/* Selected Day Agenda Strip */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900">
              {formatIsoDateDisplay(selectedDay)}
            </h3>
            <span className="text-xs text-slate-400 tabular-nums">
              {selectedDayItems.length}{' '}
              {selectedDayItems.length === 1 ? 'appointment' : 'appointments'}
            </span>
          </div>
          {selectedDayItems.length > 1 ? (
            <button
              type="button"
              onClick={() => {
                setActiveAppointment(null);
                setOpenedFromDayModal(null);
                setDayModalIso(selectedDay);
              }}
              className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              Open full day view
            </button>
          ) : null}
        </div>

        {selectedDayItems.length === 0 ? (
          <p className="px-5 py-8 text-xs text-slate-500 text-center">
            No appointments scheduled on {formatIsoDateDisplay(selectedDay)}
            {statusFilter !== 'All' ? ` matching "${statusFilter}"` : ''}.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {selectedDayItems.map((appt) => {
              const docColor = getDoctorColor(
                appt.doctorId,
                appt.doctorName,
                orderedDoctorColorKeys,
              );
              const unmapped = needsManualReview(appt);
              return (
                <button
                  key={appt.appointmentId}
                  type="button"
                  onClick={() => openPatientPopup(appt)}
                  className="w-full px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-start sm:items-center gap-4 min-w-0">
                    <span className="text-xs font-semibold text-slate-900 tabular-nums w-20 shrink-0">
                      {appt.preferredTime}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate flex items-center gap-2">
                        <span>{appt.fullName}</span>
                        {unmapped ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-700">
                            <AlertTriangle className="w-3 h-3" />
                            Manual review
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-slate-500 truncate mt-0.5 flex flex-wrap items-center gap-x-1.5">
                        <span>{appt.service}</span>
                        {appt.doctorName ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={`inline-flex items-center gap-1 font-medium ${docColor.text}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${docColor.dot}`} />
                              {appt.doctorName}
                            </span>
                          </>
                        ) : null}
                        {appt.email ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{appt.email}</span>
                          </>
                        ) : null}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 pl-24 sm:pl-0">
                    <AppointmentStatusSlot
                      status={appt.status}
                      bookingConfirmed={Boolean(appt.bookingConfirmed)}
                      align="right"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Quiet Google Calendar Route Status Strip */}
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Google Calendar API Layer
          </h3>
          <span className="text-xs text-slate-400">
            Server-side routes wired to n8n workflows
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {calendarRoutes.map((r) => (
            <div
              key={r.path}
              className="flex items-center justify-between gap-2 py-2 border-t border-slate-100"
            >
              <div className="min-w-0 truncate">
                <span className="font-mono-data text-slate-900 font-medium">{r.method}</span>{' '}
                <span className="font-mono-data text-slate-500">{r.path}</span>
              </div>
              <StatusLabel status={r.configured ? 'Connected' : 'Pending'} />
            </div>
          ))}
        </div>
      </div>

      {/* Day Schedule Popup (multiple appointments on a clicked date) */}
      {dayModalIso ? (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={closeAllModals}
          role="dialog"
          aria-modal="true"
          aria-label={`Appointments for ${formatIsoDateDisplay(dayModalIso)}`}
        >
          <div
            className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {formatLongDayHeading(dayModalIso)}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {dayModalItems.length}{' '}
                  {dayModalItems.length === 1 ? 'appointment' : 'appointments'} · Select a patient
                  for full details
                </p>
              </div>
              <button
                type="button"
                onClick={closeAllModals}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                aria-label="Close day schedule"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 overflow-y-auto flex-1">
              {dayModalItems.map((appt) => (
                <button
                  key={appt.appointmentId}
                  type="button"
                  onClick={() => openPatientPopup(appt, dayModalIso)}
                  className="w-full px-6 py-4 flex items-start justify-between gap-4 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${STATUS_DOT[appt.status] || 'bg-slate-400'}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {appt.fullName}
                      </p>
                      <p className="text-xs text-slate-600">
                        <span className="font-medium tabular-nums">{appt.preferredTime}</span>
                        <span aria-hidden="true"> · </span>
                        {appt.service}
                        {appt.doctorName ? ` · ${appt.doctorName}` : ''}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {appt.email}
                        {appt.phone ? ` · ${appt.phone}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0">
                    <AppointmentStatusSlot
                      status={appt.status}
                      bookingConfirmed={Boolean(appt.bookingConfirmed)}
                      align="right"
                    />
                  </div>
                </button>
              ))}
            </div>

            <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={closeAllModals}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Full Patient Details Popup */}
      {activeAppointment ? (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={closeAllModals}
          role="dialog"
          aria-modal="true"
          aria-label={`Patient details for ${activeAppointment.fullName}`}
        >
          <div
            className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-5 border-b border-slate-200 flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-1.5">
                {openedFromDayModal ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveAppointment(null);
                      setDayModalIso(openedFromDayModal);
                      setOpenedFromDayModal(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline mb-0.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to {formatIsoDateDisplay(openedFromDayModal)}
                  </button>
                ) : null}
                <h3 className="text-lg font-semibold text-slate-900 truncate">
                  {activeAppointment.fullName}
                </h3>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  <span className="text-slate-500">
                    Appointment: <StatusLabel status={activeAppointment.status} />
                  </span>
                  <span className="text-slate-500">
                    Patient Confirmation:{' '}
                    <span
                      className={
                        activeAppointment.bookingConfirmed
                          ? 'text-emerald-700 font-medium'
                          : 'text-amber-700 font-medium'
                      }
                    >
                      {activeAppointment.bookingConfirmed ? 'Confirmed' : 'Pending'}
                    </span>
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={closeAllModals}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                aria-label="Close patient details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="px-6 py-5 overflow-y-auto flex-1 space-y-5">
              {/* Schedule Summary */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-5 border-b border-slate-100">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <Clock className="w-4 h-4 text-[#164E52] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                      Date &amp; Time
                    </p>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {formatLongDayHeading(activeAppointment.preferredDate)}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                      {activeAppointment.preferredTime} · {activeAppointment.timezone || '—'}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <Stethoscope className="w-4 h-4 text-[#164E52] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                      Treatment &amp; Dentist
                    </p>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5">
                      {activeAppointment.service || '—'}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {activeAppointment.doctorName || 'Unassigned'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Contact Info */}
              <div className="space-y-2.5 pb-5 border-b border-slate-100">
                <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Patient Contact
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="flex items-center justify-between gap-2 py-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {activeAppointment.email ? (
                        <a
                          href={`mailto:${activeAppointment.email}`}
                          className="text-slate-900 font-medium hover:text-blue-700 hover:underline truncate"
                        >
                          {activeAppointment.email}
                        </a>
                      ) : (
                        <span className="text-slate-400">Not provided</span>
                      )}
                    </div>
                    {activeAppointment.email ? (
                      <button
                        type="button"
                        onClick={() => handleCopy('email', activeAppointment.email)}
                        className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                        aria-label="Copy email"
                      >
                        {copiedField === 'email' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between gap-2 py-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {activeAppointment.phone ? (
                        <a
                          href={`tel:${activeAppointment.phone}`}
                          className="text-slate-900 font-medium hover:text-blue-700 hover:underline truncate tabular-nums"
                        >
                          {activeAppointment.phone}
                        </a>
                      ) : (
                        <span className="text-slate-400">Not provided</span>
                      )}
                    </div>
                    {activeAppointment.phone ? (
                      <button
                        type="button"
                        onClick={() => handleCopy('phone', activeAppointment.phone)}
                        className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                        aria-label="Copy phone number"
                      >
                        {copiedField === 'phone' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Notes */}
              <div className="space-y-1.5 pb-5 border-b border-slate-100">
                <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Notes
                </h4>
                <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                  {activeAppointment.notes || 'No notes recorded for this appointment.'}
                </p>
              </div>

              {/* References */}
              <div className="space-y-2 text-xs">
                <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  References
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Appointment ID</span>
                    <span className="font-mono-data text-slate-900 truncate">
                      {activeAppointment.appointmentId}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Lead ID</span>
                    <span className="font-mono-data text-slate-900 truncate">
                      {activeAppointment.leadId || '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 sm:col-span-2">
                    <span className="text-slate-500 shrink-0">Doctor Calendar ID</span>
                    <span className="font-mono-data text-slate-900 truncate">
                      {activeAppointment.calendarId || 'Unmapped (legacy or pending)'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 sm:col-span-2">
                    <span className="text-slate-500 shrink-0">Google Calendar Event</span>
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <span className="font-mono-data text-slate-900 truncate">
                        {activeAppointment.calendarEventId || 'Not booked'}
                      </span>
                      {activeAppointment.calendarEventId ? (
                        <button
                          type="button"
                          onClick={() => handleCopy('eventId', activeAppointment.calendarEventId)}
                          className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                          aria-label="Copy Google Calendar Event ID"
                        >
                          {copiedField === 'eventId' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      ) : null}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 sm:col-span-2">
                    <span className="text-slate-500">Booked On</span>
                    <span className="text-slate-700 tabular-nums">
                      {formatDateTime(activeAppointment.createdAt)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              {isSafeHttpUrl(activeAppointment.calendarEventUrl) ? (
                <a
                  href={activeAppointment.calendarEventUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#164E52] hover:underline"
                >
                  Open in Google Calendar
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : (
                <span className="text-xs text-slate-400">No Google Calendar link attached</span>
              )}
              <button
                type="button"
                onClick={closeAllModals}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
