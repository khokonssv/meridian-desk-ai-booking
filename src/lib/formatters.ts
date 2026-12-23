export function generateId(prefix: string): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function sanitizeString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function isValidEmail(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
}

export function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value === 'number') return value;
  if (typeof value === 'object' && value !== null) {
    const maybeTs = value as { toMillis?: () => number; seconds?: number };
    if (typeof maybeTs.toMillis === 'function') return maybeTs.toMillis();
    if (typeof maybeTs.seconds === 'number') return maybeTs.seconds * 1000;
  }
  return 0;
}

export function formatDateTime(value: unknown): string {
  const ms = toMillis(value);
  if (!ms) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function formatShortDate(value: unknown): string {
  const ms = toMillis(value);
  if (!ms) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(ms));
}

export function formatIsoDateDisplay(isoDate: string): string {
  if (!isoDate) return 'Not specified';
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isSameLocalDay(value: unknown): boolean {
  const ms = toMillis(value);
  if (!ms) return false;
  const dt = new Date(ms);
  const now = new Date();
  return (
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate()
  );
}

export function parseDurationMinutes(durationLabel: string): number {
  const match = durationLabel.match(/(\d+)/);
  const mins = match ? Number(match[1]) : 60;
  return mins >= 15 && mins <= 240 ? mins : 60;
}

/**
 * Converts a local date ("YYYY-MM-DD"), 12-hour time ("10:00 AM"), and IANA timezone
 * into accurate UTC ISO startAt/endAt timestamps for Google Calendar checks and booking.
 */
export function buildSlotIsoRange(
  dateIso: string,
  timeLabel: string,
  timezone: string,
  durationMinutes = 60,
): { startAt: string; endAt: string } | null {
  const dateMatch = dateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = timeLabel.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  let hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const meridiem = timeMatch[3].toUpperCase();
  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;

  try {
    // Guess UTC time, measure offset in target timezone, adjust accurately
    const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(fmt.formatToParts(utcGuess).map((p) => [p.type, p.value]));
    const tzHour = Number(parts.hour === '24' ? '00' : parts.hour);
    const asUtcInTz = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      tzHour,
      Number(parts.minute),
      Number(parts.second),
    );
    const offsetMs = asUtcInTz - utcGuess.getTime();
    const startMs = utcGuess.getTime() - offsetMs;
    const endMs = startMs + durationMinutes * 60_000;
    return {
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
    };
  } catch {
    const startMs = Date.UTC(year, month - 1, day, hour, minute, 0);
    return {
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(startMs + durationMinutes * 60_000).toISOString(),
    };
  }
}

