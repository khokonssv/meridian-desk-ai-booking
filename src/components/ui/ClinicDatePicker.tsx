import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { getTodayIso } from '../../lib/formatters';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const WEEKDAY_HEADERS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const FULL_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function parseIsoParts(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function toIso(year: number, month: number, day: number): string {
  const mm = String(month + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

function formatReadableDate(iso: string): string {
  const parts = parseIsoParts(iso);
  if (!parts) return '';
  const dt = new Date(parts.year, parts.month, parts.day);
  const weekday = FULL_WEEKDAYS[dt.getDay()].slice(0, 3);
  return `${weekday}, ${SHORT_MONTH_NAMES[parts.month]} ${parts.day}, ${parts.year}`;
}

function formatCompactDate(iso: string): string {
  const parts = parseIsoParts(iso);
  if (!parts) return '';
  return `${SHORT_MONTH_NAMES[parts.month]} ${parts.day}, ${parts.year}`;
}

export interface ClinicDatePickerProps {
  id?: string;
  value: string;
  onChange: (nextIso: string) => void;
  min?: string;
  placeholder?: string;
  size?: 'sm' | 'md';
  align?: 'left' | 'right';
  disabled?: boolean;
  /** Weekday names like ['Saturday', 'Sunday'] when the selected doctor is off */
  closedDays?: string[];
  showClear?: boolean;
  hasError?: boolean;
  className?: string;
}

export function ClinicDatePicker({
  id,
  value,
  onChange,
  min,
  placeholder = 'Select a date',
  size = 'md',
  align = 'left',
  disabled = false,
  closedDays,
  showClear = true,
  hasError = false,
  className = '',
}: ClinicDatePickerProps) {
  const [open, setOpen] = useState(false);
  const [openAbove, setOpenAbove] = useState(false);
  const [alignRight, setAlignRight] = useState(align === 'right');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const todayIso = getTodayIso();
  const initialParts = parseIsoParts(value) || parseIsoParts(todayIso) || {
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
    day: new Date().getDate(),
  };
  const [viewYear, setViewYear] = useState(initialParts.year);
  const [viewMonth, setViewMonth] = useState(initialParts.month);

  const closedSet = useMemo(() => {
    const set = new Set<string>();
    (closedDays || []).forEach((d) => set.add(d.toLowerCase()));
    return set;
  }, [closedDays]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  function toggleOpen() {
    if (disabled) return;
    if (!open) {
      const target = parseIsoParts(value) || parseIsoParts(min || todayIso) || initialParts;
      setViewYear(target.year);
      setViewMonth(target.month);

      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const spaceAbove = rect.top;
        setOpenAbove(spaceBelow < 360 && spaceAbove > spaceBelow);

        const popoverWidth = 304;
        if (align === 'right') {
          setAlignRight(rect.right >= popoverWidth);
        } else {
          setAlignRight(rect.left + popoverWidth > window.innerWidth - 16 && rect.right >= popoverWidth);
        }
      }
    }
    setOpen((prev) => !prev);
  }

  function prevMonth() {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  const cells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrev = new Date(viewYear, viewMonth, 0).getDate();

    const list: Array<{
      iso: string;
      day: number;
      inMonth: boolean;
      isToday: boolean;
      isSelected: boolean;
      isDisabled: boolean;
      isDoctorOff: boolean;
      weekdayName: string;
    }> = [];

    for (let i = firstDay - 1; i >= 0; i -= 1) {
      const d = daysInPrev - i;
      const m = viewMonth === 0 ? 11 : viewMonth - 1;
      const y = viewMonth === 0 ? viewYear - 1 : viewYear;
      const iso = toIso(y, m, d);
      const wName = FULL_WEEKDAYS[new Date(y, m, d).getDay()];
      list.push({
        iso,
        day: d,
        inMonth: false,
        isToday: iso === todayIso,
        isSelected: iso === value,
        isDisabled: Boolean(min && iso < min),
        isDoctorOff: closedSet.has(wName.toLowerCase()),
        weekdayName: wName,
      });
    }

    for (let d = 1; d <= daysInMonth; d += 1) {
      const iso = toIso(viewYear, viewMonth, d);
      const wName = FULL_WEEKDAYS[new Date(viewYear, viewMonth, d).getDay()];
      list.push({
        iso,
        day: d,
        inMonth: true,
        isToday: iso === todayIso,
        isSelected: iso === value,
        isDisabled: Boolean(min && iso < min),
        isDoctorOff: closedSet.has(wName.toLowerCase()),
        weekdayName: wName,
      });
    }

    const trailing = list.length % 7 === 0 ? 0 : 7 - (list.length % 7);
    for (let d = 1; d <= trailing; d += 1) {
      const m = viewMonth === 11 ? 0 : viewMonth + 1;
      const y = viewMonth === 11 ? viewYear + 1 : viewYear;
      const iso = toIso(y, m, d);
      const wName = FULL_WEEKDAYS[new Date(y, m, d).getDay()];
      list.push({
        iso,
        day: d,
        inMonth: false,
        isToday: iso === todayIso,
        isSelected: iso === value,
        isDisabled: Boolean(min && iso < min),
        isDoctorOff: closedSet.has(wName.toLowerCase()),
        weekdayName: wName,
      });
    }

    return list;
  }, [viewYear, viewMonth, value, todayIso, min, closedSet]);

  const canGoPrevMonth = useMemo(() => {
    if (!min) return true;
    const minParts = parseIsoParts(min);
    if (!minParts) return true;
    return viewYear > minParts.year || (viewYear === minParts.year && viewMonth > minParts.month);
  }, [min, viewYear, viewMonth]);

  const nextOpenIso = useMemo(() => {
    if (closedSet.size === 0) return todayIso;
    const start = parseIsoParts(min && min > todayIso ? min : todayIso);
    if (!start) return todayIso;
    const cursor = new Date(start.year, start.month, start.day);
    for (let i = 0; i < 14; i += 1) {
      const wName = FULL_WEEKDAYS[cursor.getDay()].toLowerCase();
      if (!closedSet.has(wName)) {
        return toIso(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    return todayIso;
  }, [closedSet, min, todayIso]);

  const todayIsDisabled = Boolean(min && todayIso < min);
  const displayLabel = value
    ? size === 'sm'
      ? formatCompactDate(value)
      : formatReadableDate(value)
    : placeholder;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggleOpen}
        className={`w-full flex items-center justify-between gap-2 border rounded-xl bg-white transition-all cursor-pointer disabled:bg-[#FAF9F5] disabled:text-[#8A999D] disabled:border-[#E4E9E5] disabled:cursor-not-allowed ${
          size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2.5 text-sm'
        } ${
          open
            ? 'border-[#164E52] ring-2 ring-[#164E52]/15 text-[#103B3E]'
            : hasError
              ? 'border-red-400 text-[#103B3E] hover:border-red-500'
              : 'border-[#DDE4DF] text-[#103B3E] hover:border-[#B9C8C0]'
        }`}
      >
        <span
          className={`inline-flex items-center gap-2 min-w-0 truncate tabular-nums ${
            value ? 'text-[#103B3E] font-medium' : 'text-[#8A999D]'
          }`}
        >
          <Calendar
            className={`shrink-0 ${size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} ${
              open || value ? 'text-[#164E52]' : 'text-[#596B70]'
            }`}
          />
          <span className="truncate">{displayLabel}</span>
        </span>
        {showClear && value && !disabled ? (
          <span
            role="button"
            tabIndex={0}
            aria-label="Clear date"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                onChange('');
              }
            }}
            className="p-0.5 rounded-md text-[#8A999D] hover:text-[#103B3E] hover:bg-[#FAF9F5] shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Choose date"
          className={`absolute z-50 w-[300px] sm:w-[304px] rounded-2xl border border-[#E4E9E5] bg-white shadow-[0_18px_45px_-16px_rgba(16,59,62,0.24)] overflow-hidden ${
            openAbove ? 'bottom-full mb-2' : 'top-full mt-2'
          } ${alignRight ? 'right-0' : 'left-0'}`}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5">
            <div>
              <p className="text-sm font-semibold text-[#103B3E] tracking-tight tabular-nums">
                {MONTH_NAMES[viewMonth]} {viewYear}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!canGoPrevMonth}
                onClick={prevMonth}
                aria-label="Previous month"
                className="w-8 h-8 rounded-xl border border-[#E4E9E5] bg-white text-[#103B3E] flex items-center justify-center hover:border-[#164E52] hover:bg-[#DCEAE3]/35 disabled:opacity-35 disabled:hover:border-[#E4E9E5] disabled:hover:bg-white disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={nextMonth}
                aria-label="Next month"
                className="w-8 h-8 rounded-xl border border-[#E4E9E5] bg-white text-[#103B3E] flex items-center justify-center hover:border-[#164E52] hover:bg-[#DCEAE3]/35 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Weekday labels */}
          <div className="grid grid-cols-7 px-3 pb-1.5">
            {WEEKDAY_HEADERS.map((w) => (
              <span
                key={w}
                className="text-center text-[11px] font-semibold text-[#596B70] uppercase tracking-wider py-1"
              >
                {w}
              </span>
            ))}
          </div>

          {/* Day grid */}
          <div className="grid grid-cols-7 gap-y-1 px-3 pb-3">
            {cells.map((cell) => {
              const showOpenDot =
                closedSet.size > 0 &&
                cell.inMonth &&
                !cell.isDisabled &&
                !cell.isDoctorOff &&
                !cell.isSelected;

              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={cell.isDisabled}
                  title={
                    cell.isDisabled
                      ? 'Date unavailable'
                      : cell.isDoctorOff
                        ? `${cell.weekdayName} — doctor is off`
                        : formatReadableDate(cell.iso)
                  }
                  onClick={() => {
                    onChange(cell.iso);
                    setOpen(false);
                  }}
                  className={`relative mx-auto w-9 h-9 rounded-xl text-xs font-medium tabular-nums flex flex-col items-center justify-center transition-all ${
                    cell.isSelected
                      ? 'bg-[#164E52] text-white font-semibold shadow-xs cursor-pointer'
                      : cell.isDisabled
                        ? 'text-[#CBD5D0] cursor-not-allowed'
                        : !cell.inMonth
                          ? 'text-[#A6B2AE] hover:bg-[#FAF9F5] cursor-pointer'
                          : cell.isToday
                            ? 'bg-[#DCEAE3]/60 text-[#103B3E] ring-1 ring-[#164E52]/40 font-semibold hover:bg-[#DCEAE3] cursor-pointer'
                            : cell.isDoctorOff
                              ? 'text-[#8A999D] line-through decoration-[#CBD5D0] hover:bg-[#FAF9F5] cursor-pointer'
                              : 'text-[#103B3E] hover:bg-[#DCEAE3]/50 cursor-pointer'
                  }`}
                >
                  <span>{cell.day}</span>
                  {showOpenDot ? (
                    <span className="absolute bottom-1 w-1 h-1 rounded-full bg-[#164E52]/65" />
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Optional Doctor schedule legend */}
          {closedSet.size > 0 ? (
            <div className="px-4 pb-2.5 flex items-center gap-3 text-[10px] text-[#596B70]">
              <span className="inline-flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-[#164E52]/70" />
                Doctor available
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="line-through text-[#8A999D]">12</span>
                Off day
              </span>
            </div>
          ) : null}

          {/* Footer actions */}
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-[#FAF9F5] border-t border-[#E4E9E5]">
            <button
              type="button"
              disabled={!value}
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
              className="px-2.5 py-1 text-xs font-medium text-[#596B70] rounded-lg hover:bg-white hover:text-[#103B3E] disabled:opacity-40 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              Clear
            </button>
            <div className="flex items-center gap-1.5">
              {closedSet.size > 0 && nextOpenIso !== todayIso ? (
                <button
                  type="button"
                  onClick={() => {
                    onChange(nextOpenIso);
                    setOpen(false);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-[#164E52] rounded-lg hover:bg-[#DCEAE3]/55 transition-colors cursor-pointer"
                >
                  Next Open
                </button>
              ) : null}
              <button
                type="button"
                disabled={todayIsDisabled}
                onClick={() => {
                  const p = parseIsoParts(todayIso);
                  if (p) {
                    setViewYear(p.year);
                    setViewMonth(p.month);
                  }
                  onChange(todayIso);
                  setOpen(false);
                }}
                className="px-3 py-1 text-xs font-semibold text-[#164E52] bg-[#DCEAE3]/60 rounded-lg hover:bg-[#DCEAE3] disabled:opacity-40 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                Today
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
