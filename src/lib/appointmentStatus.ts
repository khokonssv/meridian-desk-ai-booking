import { buildSlotIsoRange } from './formatters';
import type { AppointmentRecord, AppointmentStatus, UserRole } from '../types';

export const ATTENDANCE_STATUSES: readonly AppointmentStatus[] = ['Completed', 'No-show'];

export function isAttendanceStatus(status: AppointmentStatus): status is 'Completed' | 'No-show' {
  return status === 'Completed' || status === 'No-show';
}

export function isConfirmedBooking(
  appt: Pick<AppointmentRecord, 'status' | 'bookingConfirmed'>,
): boolean {
  return (
    Boolean(appt.bookingConfirmed) &&
    (appt.status === 'Confirmed' || appt.status === 'Rescheduled')
  );
}

/**
 * Resolves the appointment start timestamp in epoch milliseconds.
 * Prefers startAt; falls back to deriving from preferredDate + preferredTime + timezone.
 */
export function getAppointmentStartMs(
  appt: Pick<AppointmentRecord, 'startAt' | 'preferredDate' | 'preferredTime' | 'timezone'>,
): number | null {
  const rawStart = (appt.startAt || '').trim();
  if (rawStart) {
    const parsed = Date.parse(rawStart);
    if (Number.isFinite(parsed)) return parsed;
  }

  const dateIso = (appt.preferredDate || '').trim();
  const timeLabel = (appt.preferredTime || '').trim();
  if (!dateIso || !timeLabel) return null;

  const derived = buildSlotIsoRange(
    dateIso,
    timeLabel,
    (appt.timezone || '').trim() || 'America/New_York',
    60,
  );
  if (!derived) return null;
  const parsed = Date.parse(derived.startAt);
  return Number.isFinite(parsed) ? parsed : null;
}

export function hasAppointmentStarted(
  appt: Pick<AppointmentRecord, 'startAt' | 'preferredDate' | 'preferredTime' | 'timezone'>,
  nowMs = Date.now(),
): boolean {
  const startMs = getAppointmentStartMs(appt);
  return startMs !== null && startMs <= nowMs;
}

export interface TransitionCheckResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Enforces Completed / No-show business rules:
 * 1. Completed / No-show require a confirmed booking (Confirmed/Rescheduled + bookingConfirmed=true)
 *    whose start time has passed.
 * 2. Staff and doctors may switch between Completed and No-show to correct mistakes.
 * 3. Only an admin may revert a Completed or No-show appointment back to any other status.
 */
export function canTransitionAppointmentStatus(
  appt: Pick<
    AppointmentRecord,
    'status' | 'bookingConfirmed' | 'startAt' | 'preferredDate' | 'preferredTime' | 'timezone'
  >,
  targetStatus: AppointmentStatus,
  userRole: UserRole,
  nowMs = Date.now(),
): TransitionCheckResult {
  if (targetStatus === appt.status) {
    return { allowed: true };
  }

  if (isAttendanceStatus(appt.status)) {
    if (isAttendanceStatus(targetStatus)) {
      return { allowed: true };
    }
    if (userRole === 'admin') {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: 'Only an admin can move a Completed or No-show appointment to another status.',
    };
  }

  if (isAttendanceStatus(targetStatus)) {
    if (!isConfirmedBooking(appt)) {
      return {
        allowed: false,
        reason: 'Only confirmed appointments can be marked Completed or No-show.',
      };
    }
    const startMs = getAppointmentStartMs(appt);
    if (startMs === null) {
      return {
        allowed: false,
        reason: 'Appointment start time is missing or invalid.',
      };
    }
    if (startMs > nowMs) {
      return {
        allowed: false,
        reason: 'Available once the appointment start time has passed.',
      };
    }
    return { allowed: true };
  }

  return { allowed: true };
}

export function getNoShowRate(appointments: Pick<AppointmentRecord, 'status'>[]): {
  completed: number;
  noShow: number;
  total: number;
  rate: number | null;
} {
  let completed = 0;
  let noShow = 0;
  for (const appt of appointments) {
    if (appt.status === 'Completed') completed += 1;
    else if (appt.status === 'No-show') noShow += 1;
  }
  const total = completed + noShow;
  return {
    completed,
    noShow,
    total,
    rate: total === 0 ? null : Math.round((noShow / total) * 1000) / 10,
  };
}
