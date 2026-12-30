import { useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { computeDoctorTimeSlots, parseTimeToMinutes } from '../../lib/doctorAvailability';
import { formatIsoDateDisplay, getTodayIso } from '../../lib/formatters';
import { StatusLabel } from '../StatusLabel';
import { ClinicSelect } from '../ui/ClinicSelect';
import type {
  AppointmentRecord,
  AppointmentStatus,
  DoctorRecord,
  DoctorSlotRecord,
} from '../../types';

interface Props {
  doctor: DoctorRecord;
  appointments: AppointmentRecord[];
  doctorSlots: DoctorSlotRecord[];
  timezone: string;
  onSelectAppointment: (appt: AppointmentRecord) => void;
  onOpenSchedule?: () => void;
}

type ViewMode = 'month' | 'week' | 'day';
type StatusFilter = 'All' | AppointmentStatus;

const STATUS_ORDER: AppointmentStatus[] = [
  'Confirmed',
  'Rescheduled',
  'Pending Confirmation',
  'Requested',
  'Completed',
  'No-show',
  'Cancelled',
];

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
  Confirmed: 'bg-emerald-50/80 hover:bg-emerald-100/80 border-emerald-200/80 text-emerald-950',
  Completed: 'bg-teal-50/85 hover:bg-teal-100/85 border-teal-200/80 text-teal-950',
  'No-show': 'bg-slate-100 hover:bg-slate-200/80 border-slate-300/80 text-slate-800',
  Rescheduled: 'bg-amber-50/85 hover:bg-amber-100/85 border-amber-200/80 text-amber-950',
  'Pending Confirmation': 'bg-amber-50/70 hover:bg-amber-100/70 border-amber-200/60 text-amber-950',
  Requested: 'bg-blue-50/75 hover:bg-blue-100/75 border-blue-200/70 text-blue-950',
  Cancelled: 'bg-red-50/60 hover:bg-red-100/60 border-red-200/60 text-red-900 line-through',
};

function toIsoDate(year: number, monthZeroIdx: number, day: number): string {
  const d = new Date(year, monthZeroIdx, day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseIsoToLocalDate(iso: string): Date {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return new Date();
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function addDaysIso(iso: string, deltaDays: number): string {
  const d = parseIsoToLocalDate(iso);
  d.setDate(d.getDate() + deltaDays);
  return toIsoDate(d.getFullYear(), d.getMonth(), d.getDate());
}

function getWeekStartIso(iso: string): string {
  const d = parseIsoToLocalDate(iso);
  d.setDate(d.getDate() - d.getDay());
  return toIsoDate(d.getFullYear(), d.getMonth(), d.getDate());
}

function formatLongHeading(iso: string): string {
  const d = parseIsoToLocalDate(iso);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(d);
}

function formatShortDay(iso: string): { weekday: string; dayNum: number; monthShort: string } {
  const d = parseIsoToLocalDate(iso);
  return {
    weekday: new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(d),
    dayNum: d.getDate(),
    monthShort: new Intl.DateTimeFormat('en-US', { month: 'short' }).format(d),
  };
}

function sortByTime(a: AppointmentRecord, b: AppointmentRecord): number {
  const minA = parseTimeToMinutes(a.preferredTime || '') ?? Number.MAX_SAFE_INTEGER;
  const minB = parseTimeToMinutes(b.preferredTime || '') ?? Number.MAX_SAFE_INTEGER;
  if (minA !== minB) return minA - minB;
  return a.fullName.localeCompare(b.fullName);
}

function formatSlotStartLabel(iso: string, timezone: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone,
    }).format(new Date(ms));
  } catch {
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ms));
  }
}

export function DoctorCalendarPanel({
  doctor,
  appointments,
  doctorSlots,
  timezone,
  onSelectAppointment,
  onOpenSchedule,
}: Props) {
  const todayIso = getTodayIso();
  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState(todayIso);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');

  // Defense-in-depth isolation: strictly scope every displayed record to this doctor only.
  const ownAppointments = useMemo(
    () => appointments.filter((a) => a.doctorId === doctor.doctorId),
    [appointments, doctor.doctorId],
  );
  const ownSlots = useMemo(
    () => doctorSlots.filter((s) => s.doctorId === doctor.doctorId),
    [doctorSlots, doctor.doctorId],
  );

  const filteredAppointments = useMemo(() => {
    const base =
      statusFilter === 'All'
        ? ownAppointments
        : ownAppointments.filter((a) => a.status === statusFilter);
    return [...base].sort((a, b) => {
      const cmp = (a.preferredDate || '').localeCompare(b.preferredDate || '');
      return cmp !== 0 ? cmp : sortByTime(a, b);
    });
  }, [ownAppointments, statusFilter]);

  const appointmentsByDate = useMemo(() => {
    const map = new Map<string, AppointmentRecord[]>();
    for (const appt of filteredAppointments) {
      const key = appt.preferredDate || '';
      if (!key) continue;
      const bucket = map.get(key) || [];
      bucket.push(appt);
      map.set(key, bucket);
    }
    for (const list of map.values()) list.sort(sortByTime);
    return map;
  }, [filteredAppointments]);

  const blockedByDate = useMemo(() => {
    const map = new Map<string, DoctorSlotRecord[]>();
    for (const slot of ownSlots) {
      if (slot.status !== 'blocked' || !slot.date) continue;
      const bucket = map.get(slot.date) || [];
      bucket.push(slot);
      map.set(slot.date, bucket);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startAt.localeCompare(b.startAt));
    }
    return map;
  }, [ownSlots]);

  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7;

  const monthStats = useMemo(() => {
    const inMonth = ownAppointments.filter((a) => (a.preferredDate || '').startsWith(monthPrefix));
    const confirmed = inMonth.filter(
      (a) =>
        a.status === 'Confirmed' ||
        (a.status === 'Rescheduled' && Boolean(a.bookingConfirmed)),
    ).length;
    const pending = inMonth.filter(
      (a) =>
        a.status === 'Requested' ||
        a.status === 'Pending Confirmation' ||
        (a.status === 'Rescheduled' && !a.bookingConfirmed),
    ).length;
    const blockedCount = ownSlots.filter(
      (s) => s.status === 'blocked' && (s.date || '').startsWith(monthPrefix),
    ).length;
    return { total: inMonth.length, confirmed, pending, blockedCount };
  }, [ownAppointments, ownSlots, monthPrefix]);

  const weekDates = useMemo(() => {
    const start = getWeekStartIso(selectedDay);
    return Array.from({ length: 7 }, (_, i) => addDaysIso(start, i));
  }, [selectedDay]);

  const selectedDayAppointments = useMemo(
    () => appointmentsByDate.get(selectedDay) || [],
    [appointmentsByDate, selectedDay],
  );
  const selectedDayBlocked = useMemo(
    () => blockedByDate.get(selectedDay) || [],
    [blockedByDate, selectedDay],
  );

  const dayTimelineSlots = useMemo(
    () => computeDoctorTimeSlots(doctor, selectedDay, timezone, ownSlots),
    [doctor, selectedDay, timezone, ownSlots],
  );

  const headingLabel = useMemo(() => {
    if (viewMode === 'month') {
      return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(
        monthCursor,
      );
    }
    if (viewMode === 'week') {
      const start = formatShortDay(weekDates[0]);
      const end = formatShortDay(weekDates[6]);
      return `${start.monthShort} ${start.dayNum} – ${end.monthShort} ${end.dayNum}`;
    }
    return formatLongHeading(selectedDay);
  }, [viewMode, monthCursor, weekDates, selectedDay]);

  function handlePrev() {
    if (viewMode === 'month') {
      setMonthCursor(new Date(year, month - 1, 1));
    } else if (viewMode === 'week') {
      const next = addDaysIso(selectedDay, -7);
      setSelectedDay(next);
      const d = parseIsoToLocalDate(next);
      setMonthCursor(new Date(d.getFullYear(), d.getMonth(), 1));
    } else {
      const next = addDaysIso(selectedDay, -1);
      setSelectedDay(next);
      const d = parseIsoToLocalDate(next);
      setMonthCursor(new Date(d.getFullYear(), d.getMonth(), 1));
    }
  }

  function handleNext() {
    if (viewMode === 'month') {
      setMonthCursor(new Date(year, month + 1, 1));
    } else if (viewMode === 'week') {
      const next = addDaysIso(selectedDay, 7);
      setSelectedDay(next);
      const d = parseIsoToLocalDate(next);
      setMonthCursor(new Date(d.getFullYear(), d.getMonth(), 1));
    } else {
      const next = addDaysIso(selectedDay, 1);
      setSelectedDay(next);
      const d = parseIsoToLocalDate(next);
      setMonthCursor(new Date(d.getFullYear(), d.getMonth(), 1));
    }
  }

  function handleToday() {
    const now = new Date();
    setMonthCursor(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDay(todayIso);
  }

  function jumpToDayView(iso: string) {
    setSelectedDay(iso);
    const d = parseIsoToLocalDate(iso);
    setMonthCursor(new Date(d.getFullYear(), d.getMonth(), 1));
    setViewMode('day');
  }

  return (
    <div className="space-y-5">
      {/* Top summary metrics */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          { label: 'Visits This Month', value: monthStats.total, hint: 'Only your assigned patients' },
          { label: 'Confirmed Visits', value: monthStats.confirmed, hint: 'Booked on your calendar' },
          { label: 'Pending Review', value: monthStats.pending, hint: 'Requests awaiting confirmation' },
          { label: 'Blocked Slots', value: monthStats.blockedCount, hint: 'Personal time off this month' },
        ].map((card) => (
          <div
            key={card.label}
            className="bg-white border border-[#E4E9E5] rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-1.5"
          >
            <p className="text-xs font-medium text-[#596B70]">{card.label}</p>
            <p className="text-2xl sm:text-3xl font-semibold text-[#103B3E] tabular-nums">
              {card.value}
            </p>
            <p className="text-[11px] text-[#596B70]">{card.hint}</p>
          </div>
        ))}
      </div>

      {/* Main calendar card */}
      <div className="bg-white border border-[#E4E9E5] rounded-2xl overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 sm:p-5 border-b border-[#E4E9E5] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Previous period"
                className="p-2 rounded-xl border border-[#DDE4DF] text-[#103B3E] hover:bg-[#FAF9F5] transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleToday}
                className="px-3 py-1.5 rounded-xl border border-[#DDE4DF] text-xs font-medium text-[#103B3E] hover:bg-[#FAF9F5] transition-colors cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Next period"
                className="p-2 rounded-xl border border-[#DDE4DF] text-[#103B3E] hover:bg-[#FAF9F5] transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="min-w-0">
              <h2 className="font-editorial text-xl sm:text-2xl text-[#103B3E] leading-tight truncate">
                {headingLabel}
              </h2>
              <p className="text-[11px] text-[#596B70] flex items-center gap-1.5 mt-0.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#164E52] shrink-0" />
                Private Calendar · {doctor.name} ({timezone})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="inline-flex rounded-xl border border-[#DDE4DF] bg-[#FAF9F5] p-1">
              {(['month', 'week', 'day'] as ViewMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewMode(mode)}
                  className={`px-3 py-1 text-xs font-medium rounded-lg capitalize transition-colors cursor-pointer ${
                    viewMode === mode
                      ? 'bg-[#164E52] text-white'
                      : 'text-[#596B70] hover:text-[#103B3E]'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            <div className="w-44">
              <ClinicSelect
                value={statusFilter}
                onChange={(val) => setStatusFilter(val as StatusFilter)}
                size="sm"
                align="right"
                options={[
                  { value: 'All', label: 'All statuses' },
                  ...STATUS_ORDER.map((s) => ({ value: s, label: s })),
                ]}
              />
            </div>

            {onOpenSchedule ? (
              <button
                type="button"
                onClick={onOpenSchedule}
                className="px-3 py-1.5 text-xs font-medium border border-[#DDE4DF] text-[#103B3E] bg-white rounded-xl hover:bg-[#FAF9F5] transition-colors cursor-pointer"
              >
                Block / Edit Hours
              </button>
            ) : null}
          </div>
        </div>

        {/* Status Legend */}
        <div className="px-4 sm:px-5 py-2.5 bg-[#FAF9F5] border-b border-[#E4E9E5] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[#596B70]">
          {STATUS_ORDER.map((status) => (
            <span key={status} className="inline-flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${STATUS_DOT[status]}`} />
              {status}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <Lock className="w-3 h-3 text-red-600" />
            Blocked slot
          </span>
        </div>

        {/* MONTH VIEW */}
        {viewMode === 'month' ? (
          <div>
            <div className="grid grid-cols-7 border-b border-[#E4E9E5] bg-white text-[11px] font-semibold uppercase tracking-wider text-[#596B70]">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((dayName) => (
                <div key={dayName} className="py-2.5 px-2 text-center border-r last:border-r-0 border-[#E4E9E5]">
                  {dayName}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7">
              {Array.from({ length: totalCells }, (_, idx) => {
                const dayNum = idx - firstDayOfWeek + 1;
                const inMonth = dayNum >= 1 && dayNum <= daysInMonth;
                const cellIso = inMonth ? toIsoDate(year, month, dayNum) : '';
                const dayAppts = cellIso ? appointmentsByDate.get(cellIso) || [] : [];
                const dayBlocked = cellIso ? blockedByDate.get(cellIso) || [] : [];
                const isToday = cellIso === todayIso;
                const isSelected = cellIso === selectedDay;
                const maxVisible = 3;
                const overflow = dayAppts.length - maxVisible;

                return (
                  <div
                    key={idx}
                    onClick={() => {
                      if (inMonth) setSelectedDay(cellIso);
                    }}
                    className={`min-h-[112px] p-1.5 sm:p-2 border-b border-r border-[#E4E9E5] transition-colors flex flex-col gap-1 ${
                      !inMonth
                        ? 'bg-[#FAF9F5]/60'
                        : isSelected
                          ? 'bg-[#DCEAE3]/30 cursor-pointer'
                          : 'bg-white hover:bg-[#FAF9F5] cursor-pointer'
                    }`}
                  >
                    {inMonth ? (
                      <>
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`text-xs font-medium w-6 h-6 rounded-full flex items-center justify-center tabular-nums ${
                              isToday
                                ? 'bg-[#164E52] text-white font-semibold'
                                : isSelected
                                  ? 'text-[#103B3E] font-semibold'
                                  : 'text-[#3D4F54]'
                            }`}
                          >
                            {dayNum}
                          </span>
                          {dayBlocked.length > 0 ? (
                            <span
                              title={`${dayBlocked.length} blocked slot${dayBlocked.length === 1 ? '' : 's'}`}
                              className="inline-flex items-center gap-0.5 text-[10px] font-medium text-red-700"
                            >
                              <Lock className="w-2.5 h-2.5" />
                              {dayBlocked.length}
                            </span>
                          ) : null}
                        </div>

                        <div className="space-y-1 flex-1 min-w-0">
                          {dayAppts.slice(0, maxVisible).map((appt) => (
                            <button
                              key={appt.appointmentId}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedDay(cellIso);
                                onSelectAppointment(appt);
                              }}
                              className={`w-full text-left px-1.5 py-1 rounded-md border text-[10px] leading-tight transition-colors cursor-pointer truncate flex items-center gap-1 ${SLOT_SURFACE[appt.status]}`}
                              title={`${appt.preferredTime} · ${appt.fullName} (${appt.service})`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[appt.status]}`} />
                              <span className="font-semibold tabular-nums shrink-0 hidden sm:inline">
                                {appt.preferredTime.replace(':00 ', '')}
                              </span>
                              <span className="truncate">{appt.fullName}</span>
                            </button>
                          ))}
                          {overflow > 0 ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                jumpToDayView(cellIso);
                              }}
                              className="w-full text-left px-1.5 py-0.5 text-[10px] font-semibold text-[#164E52] hover:underline cursor-pointer"
                            >
                              +{overflow} more
                            </button>
                          ) : null}
                        </div>
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* WEEK VIEW */}
        {viewMode === 'week' ? (
          <div className="divide-y divide-[#E4E9E5] lg:divide-y-0 lg:grid lg:grid-cols-7 lg:divide-x">
            {weekDates.map((iso) => {
              const info = formatShortDay(iso);
              const dayAppts = appointmentsByDate.get(iso) || [];
              const dayBlocked = blockedByDate.get(iso) || [];
              const isToday = iso === todayIso;
              return (
                <div key={iso} className="min-h-[260px] flex flex-col bg-white">
                  <button
                    type="button"
                    onClick={() => jumpToDayView(iso)}
                    className={`p-3 border-b border-[#E4E9E5] text-left flex items-center justify-between lg:flex-col lg:items-center lg:gap-1 transition-colors cursor-pointer ${
                      isToday ? 'bg-[#DCEAE3]/45' : 'bg-[#FAF9F5]/60 hover:bg-[#FAF9F5]'
                    }`}
                  >
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#596B70]">
                      {info.weekday}
                    </span>
                    <span
                      className={`text-sm font-semibold tabular-nums w-7 h-7 rounded-full flex items-center justify-center ${
                        isToday ? 'bg-[#164E52] text-white' : 'text-[#103B3E]'
                      }`}
                    >
                      {info.dayNum}
                    </span>
                    {dayBlocked.length > 0 ? (
                      <span className="text-[10px] font-medium text-red-700 inline-flex items-center gap-0.5">
                        <Lock className="w-2.5 h-2.5" />
                        {dayBlocked.length} blocked
                      </span>
                    ) : null}
                  </button>
                  <div className="p-2 space-y-1.5 flex-1">
                    {dayAppts.length === 0 ? (
                      <p className="text-[11px] text-[#596B70]/70 text-center py-6">No visits</p>
                    ) : (
                      dayAppts.map((appt) => (
                        <button
                          key={appt.appointmentId}
                          type="button"
                          onClick={() => onSelectAppointment(appt)}
                          className={`w-full text-left p-2 rounded-xl border text-[11px] space-y-0.5 transition-colors cursor-pointer ${SLOT_SURFACE[appt.status]}`}
                        >
                          <p className="font-semibold tabular-nums flex items-center gap-1.5">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[appt.status]}`} />
                            {appt.preferredTime}
                          </p>
                          <p className="font-medium truncate">{appt.fullName}</p>
                          <p className="text-[10px] opacity-80 truncate">{appt.service}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {/* DAY VIEW */}
        {viewMode === 'day' ? (
          <div className="p-4 sm:p-5 space-y-5">
            {selectedDayAppointments.length === 0 && dayTimelineSlots.length === 0 ? (
              <div className="p-10 rounded-2xl bg-[#FAF9F5] border border-[#E4E9E5] text-center space-y-2">
                <CalendarDays className="w-8 h-8 text-[#164E52]/45 mx-auto" />
                <p className="text-sm font-medium text-[#103B3E]">No visits scheduled</p>
                <p className="text-xs text-[#596B70]">
                  Your assigned appointments for {formatIsoDateDisplay(selectedDay)} will appear here live.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Assigned patient visits */}
                <div className="lg:col-span-7 space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#596B70]">
                    Patient Appointments ({selectedDayAppointments.length})
                  </h3>
                  {selectedDayAppointments.length === 0 ? (
                    <div className="p-6 rounded-xl bg-[#FAF9F5] border border-[#E4E9E5] text-xs text-[#596B70]">
                      No patient visits matching the selected status on this date.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {selectedDayAppointments.map((appt) => (
                        <button
                          key={appt.appointmentId}
                          type="button"
                          onClick={() => onSelectAppointment(appt)}
                          className="w-full text-left p-4 rounded-2xl border border-[#E4E9E5] bg-white hover:border-[#164E52]/45 hover:bg-[#FAF9F5]/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
                        >
                          <div className="flex items-start gap-3.5 min-w-0">
                            <span className="text-xs font-semibold text-[#164E52] bg-[#DCEAE3]/65 px-2.5 py-1.5 rounded-lg tabular-nums shrink-0 w-[88px] text-center">
                              {appt.preferredTime}
                            </span>
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-sm font-semibold text-[#103B3E] truncate">
                                {appt.fullName}
                              </p>
                              <p className="text-xs text-[#596B70] truncate">{appt.service}</p>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#596B70] pt-0.5">
                                <span className="inline-flex items-center gap-1 truncate">
                                  <Mail className="w-3 h-3 shrink-0" />
                                  {appt.email}
                                </span>
                                {appt.phone ? (
                                  <span className="inline-flex items-center gap-1 tabular-nums">
                                    <Phone className="w-3 h-3 shrink-0" />
                                    {appt.phone}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </div>
                          <div className="shrink-0">
                            <StatusLabel status={appt.status} />
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Slot status overview */}
                <div className="lg:col-span-5 space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#596B70]">
                    Your Time Slots ({formatIsoDateDisplay(selectedDay)})
                  </h3>
                  {dayTimelineSlots.length === 0 ? (
                    <div className="p-5 rounded-xl bg-[#FAF9F5] border border-[#E4E9E5] text-xs text-[#596B70]">
                      Outside your configured working hours (or online booking is paused).
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {dayTimelineSlots.map((slot) => (
                        <div
                          key={slot.label}
                          className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                            slot.status === 'blocked'
                              ? 'bg-red-50 border-red-200 text-red-800'
                              : slot.status === 'booked' || slot.status === 'requested'
                                ? 'bg-[#DCEAE3]/50 border-[#164E52]/25 text-[#103B3E]'
                                : 'bg-[#FAF9F5] border-[#E4E9E5] text-[#596B70]'
                          }`}
                        >
                          <span className="tabular-nums font-medium">{slot.label}</span>
                          <span className="text-[10px] font-semibold capitalize">
                            {slot.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Selected Day Agenda (shown beneath Month view) */}
      {viewMode === 'month' ? (
        <div className="bg-white border border-[#E4E9E5] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E4E9E5] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#103B3E]">
                {formatLongHeading(selectedDay)}
              </h3>
              <p className="text-xs text-[#596B70]">
                {selectedDayAppointments.length} appointment{selectedDayAppointments.length === 1 ? '' : 's'}
                {selectedDayBlocked.length > 0
                  ? ` · ${selectedDayBlocked.length} blocked slot${selectedDayBlocked.length === 1 ? '' : 's'}`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setViewMode('day')}
              className="text-xs font-medium text-[#164E52] hover:underline cursor-pointer"
            >
              Open full day view
            </button>
          </div>

          {selectedDayAppointments.length === 0 && selectedDayBlocked.length === 0 ? (
            <div className="p-8 text-center space-y-1.5">
              <Clock className="w-6 h-6 text-[#164E52]/45 mx-auto" />
              <p className="text-sm font-medium text-[#103B3E]">No appointments on this date</p>
              <p className="text-xs text-[#596B70]">
                New visits assigned to {doctor.name} appear here live without refreshing.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E4E9E5]">
              {selectedDayAppointments.map((appt) => (
                <button
                  key={appt.appointmentId}
                  type="button"
                  onClick={() => onSelectAppointment(appt)}
                  className="w-full text-left px-5 py-3.5 hover:bg-[#FAF9F5] transition-colors flex items-center justify-between gap-4 cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="text-xs font-semibold text-[#164E52] bg-[#DCEAE3]/65 px-2.5 py-1.5 rounded-lg tabular-nums shrink-0 w-[86px] text-center">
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
              {selectedDayBlocked.map((slot) => (
                <div
                  key={slot.slotId}
                  className="px-5 py-3 bg-red-50/40 flex items-center justify-between gap-3 text-xs text-red-800"
                >
                  <span className="inline-flex items-center gap-2 font-medium">
                    <Lock className="w-3.5 h-3.5" />
                    Blocked time · {formatSlotStartLabel(slot.startAt, timezone)}
                  </span>
                  <span className="text-[11px] text-red-700/80">Unavailable for booking</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
