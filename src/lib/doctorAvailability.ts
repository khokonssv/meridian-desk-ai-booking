import { DENTAL_SERVICE_CATALOG } from '../data/clinicContent';
import type { DoctorRecord, DoctorSlotRecord, DoctorWorkingHour } from '../types';
import { buildSlotIsoRange } from './formatters';

export const DOCTOR_CATEGORIES = [
  'Preventive & General',
  'Cosmetic',
  'Restorative',
  'Specialty & Urgent',
] as const;

export type DoctorCategory = (typeof DOCTOR_CATEGORIES)[number];

const SERVICE_TO_CATEGORY_MAP: Map<string, DoctorCategory> = new Map(
  DENTAL_SERVICE_CATALOG.map((item) => [item.title.toLowerCase(), item.category]),
);

const CATEGORY_KEYWORDS: Array<{ category: DoctorCategory; pattern: RegExp }> = [
  { category: 'Preventive & General', pattern: /prevent|general|clean|hygiene|pediatric|family|gum|periodont/i },
  { category: 'Cosmetic', pattern: /cosmetic|whiten|veneer|smile|aesthetic/i },
  { category: 'Restorative', pattern: /restorative|implant|crown|bridge|root\s*canal|endodont|denture|prosthodont/i },
  { category: 'Specialty & Urgent', pattern: /orthodont|aligner|brace|urgent|emergency|specialty|oral\s*surg/i },
];

/**
 * Returns a doctor's assigned clinic categories.
 * Uses persisted `doctor.categories` when present, otherwise infers them from
 * `doctor.services` and `doctor.specialty` so legacy doctor records remain categorized.
 */
export function getDoctorCategories(doctor: Pick<DoctorRecord, 'categories' | 'services' | 'specialty'>): DoctorCategory[] {
  const allowed = new Set<string>(DOCTOR_CATEGORIES);
  if (Array.isArray(doctor.categories) && doctor.categories.length > 0) {
    const valid = doctor.categories.filter((c): c is DoctorCategory => allowed.has(c));
    if (valid.length > 0) return Array.from(new Set(valid));
  }

  const inferred = new Set<DoctorCategory>();
  for (const srv of doctor.services || []) {
    const cat = SERVICE_TO_CATEGORY_MAP.get(srv.toLowerCase());
    if (cat) inferred.add(cat);
  }
  const specialty = doctor.specialty || '';
  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.pattern.test(specialty)) inferred.add(rule.category);
  }
  return Array.from(inferred);
}

export function getServiceCategory(serviceName: string): DoctorCategory | null {
  return SERVICE_TO_CATEGORY_MAP.get(serviceName.toLowerCase()) || null;
}

export const DAYS_OF_WEEK = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const DEFAULT_DOCTOR_WORKING_HOURS: DoctorWorkingHour[] = [
  { day: 'Sunday', open: '09:00', close: '17:00', closed: true },
  { day: 'Monday', open: '09:00', close: '17:00', closed: false },
  { day: 'Tuesday', open: '09:00', close: '17:00', closed: false },
  { day: 'Wednesday', open: '09:00', close: '17:00', closed: false },
  { day: 'Thursday', open: '09:00', close: '17:00', closed: false },
  { day: 'Friday', open: '09:00', close: '17:00', closed: false },
  { day: 'Saturday', open: '09:00', close: '13:00', closed: false },
];

export interface DoctorLocalAvailabilityResult {
  available: boolean;
  reason: 'ok' | 'inactive' | 'closed-day' | 'outside-hours' | 'slot-booked' | 'invalid';
  message: string;
  dayHours?: DoctorWorkingHour;
  conflictingSlot?: DoctorSlotRecord;
}

export function parseTimeToMinutes(raw: string): number | null {
  const trimmed = raw.trim();
  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    const h = Number(match24[1]);
    const m = Number(match24[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) return h * 60 + m;
    return null;
  }
  const match12 = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (match12) {
    let h = Number(match12[1]);
    const m = Number(match12[2]);
    const period = match12[3].toUpperCase();
    if (h < 1 || h > 12 || m < 0 || m > 59) return null;
    if (period === 'PM' && h !== 12) h += 12;
    if (period === 'AM' && h === 12) h = 0;
    return h * 60 + m;
  }
  return null;
}

export function formatMinutesTo12Hour(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function getDayNameFromIsoDate(isoDate: string): string | null {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month, day));
  if (Number.isNaN(dt.getTime())) return null;
  return DAYS_OF_WEEK[dt.getUTCDay()];
}

export function buildDeterministicSlotId(
  doctorId: string,
  isoDate: string,
  preferredTime: string,
): string {
  const mins = parseTimeToMinutes(preferredTime);
  const hhmm =
    mins !== null
      ? `${String(Math.floor(mins / 60)).padStart(2, '0')}${String(mins % 60).padStart(2, '0')}`
      : '0000';
  const safeDoctor = doctorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const safeDate = isoDate.replace(/[^0-9]/g, '').slice(0, 8);
  return `slot_${safeDoctor}_${safeDate}_${hhmm}`.slice(0, 128);
}

export function checkDoctorLocalAvailability(params: {
  doctor: DoctorRecord;
  date: string;
  time: string;
  timezone: string;
  durationMinutes?: number;
  slots: DoctorSlotRecord[];
}): DoctorLocalAvailabilityResult {
  const { doctor, date, time, timezone, slots } = params;
  const duration = Math.max(15, params.durationMinutes || doctor.slotDurationMinutes || 60);

  if (!doctor.active) {
    return {
      available: false,
      reason: 'inactive',
      message: `${doctor.name} is currently unavailable for new bookings.`,
    };
  }

  const dayName = getDayNameFromIsoDate(date);
  if (!dayName) {
    return {
      available: false,
      reason: 'invalid',
      message: 'Please select a valid appointment date.',
    };
  }

  const startMins = parseTimeToMinutes(time);
  if (startMins === null) {
    return {
      available: false,
      reason: 'invalid',
      message: 'Please select a valid appointment time.',
    };
  }
  const endMins = startMins + duration;

  const dayHours = doctor.workingHours.find(
    (h) => h.day.toLowerCase() === dayName.toLowerCase(),
  );

  if (!dayHours || dayHours.closed) {
    return {
      available: false,
      reason: 'closed-day',
      message: `${doctor.name} does not see patients on ${dayName}s. Please pick another day or doctor.`,
      dayHours,
    };
  }

  const openMins = parseTimeToMinutes(dayHours.open);
  const closeMins = parseTimeToMinutes(dayHours.close);
  if (openMins === null || closeMins === null || startMins < openMins || endMins > closeMins) {
    return {
      available: false,
      reason: 'outside-hours',
      message: `${doctor.name} is available ${dayName}s from ${formatMinutesTo12Hour(openMins ?? 540)} to ${formatMinutesTo12Hour(closeMins ?? 1020)}.`,
      dayHours,
    };
  }

  const range = buildSlotIsoRange(date, time, timezone || 'America/New_York', duration);
  if (!range) {
    return {
      available: false,
      reason: 'invalid',
      message: 'Unable to calculate appointment slot range.',
      dayHours,
    };
  }

  const reqStartMs = Date.parse(range.startAt);
  const reqEndMs = Date.parse(range.endAt);

  for (const slot of slots) {
    if (slot.doctorId !== doctor.doctorId || slot.date !== date) continue;
    const slotStartMs = Date.parse(slot.startAt);
    const slotEndMs = Date.parse(slot.endAt);
    if (Number.isNaN(slotStartMs) || Number.isNaN(slotEndMs)) continue;
    if (reqStartMs < slotEndMs && reqEndMs > slotStartMs) {
      const label =
        slot.status === 'blocked'
          ? 'blocked by the clinic'
          : slot.status === 'booked'
            ? 'already booked'
            : 'already requested';
      return {
        available: false,
        reason: 'slot-booked',
        message: `${doctor.name} is ${label} at ${time} on ${date}. Please choose another time.`,
        dayHours,
        conflictingSlot: slot,
      };
    }
  }

  return {
    available: true,
    reason: 'ok',
    message: `${doctor.name} is scheduled and open at ${time} on ${dayName}, ${date}.`,
    dayHours,
  };
}

export interface ComputedDoctorTimeSlot {
  label: string;
  available: boolean;
  status: 'open' | 'booked' | 'requested' | 'blocked';
  slot?: DoctorSlotRecord;
}

export function computeDoctorTimeSlots(
  doctor: DoctorRecord,
  date: string,
  timezone: string,
  slots: DoctorSlotRecord[],
  durationOverride?: number,
): ComputedDoctorTimeSlot[] {
  const dayName = getDayNameFromIsoDate(date);
  if (!dayName || !doctor.active) return [];
  const dayHours = doctor.workingHours.find(
    (h) => h.day.toLowerCase() === dayName.toLowerCase(),
  );
  if (!dayHours || dayHours.closed) return [];

  const openMins = parseTimeToMinutes(dayHours.open);
  const closeMins = parseTimeToMinutes(dayHours.close);
  if (openMins === null || closeMins === null || closeMins <= openMins) return [];

  const duration = Math.max(15, durationOverride || doctor.slotDurationMinutes || 60);
  const step = Math.min(duration, 60);
  const output: ComputedDoctorTimeSlot[] = [];

  for (let m = openMins; m + duration <= closeMins; m += step) {
    const label = formatMinutesTo12Hour(m);
    const check = checkDoctorLocalAvailability({
      doctor,
      date,
      time: label,
      timezone,
      durationMinutes: duration,
      slots,
    });
    output.push({
      label,
      available: check.available,
      status: check.available ? 'open' : check.conflictingSlot?.status || 'booked',
      slot: check.conflictingSlot,
    });
  }

  return output;
}

export function buildSampleDoctors(availableServices: string[]): Omit<DoctorRecord, 'createdAt' | 'updatedAt'>[] {
  const s = (match: string) =>
    availableServices.filter((name) => name.toLowerCase().includes(match.toLowerCase()));
  const all = availableServices.slice(0, 12);

  return [
    {
      doctorId: 'dr_elena_vance',
      name: 'Dr. Elena Vance',
      title: 'DDS, FAGD',
      specialty: 'General & Cosmetic Dentistry',
      qualification: 'Doctor of Dental Surgery, Columbia University',
      bio: 'Focuses on preventive care, porcelain veneers, teeth whitening, and comfortable comprehensive treatment plans.',
      active: true,
      slotDurationMinutes: 60,
      consultationFeeNote: 'Standard consultation',
      services: all.length > 0 ? all : ['Consultation'],
      categories: ['Preventive & General', 'Cosmetic'],
      workingHours: DEFAULT_DOCTOR_WORKING_HOURS.map((h) => ({ ...h })),
      linkedUid: '',
    },
    {
      doctorId: 'dr_marcus_chen',
      name: 'Dr. Marcus Chen',
      title: 'DMD, MS',
      specialty: 'Restorative & Implant Dentistry',
      qualification: 'Doctor of Dental Medicine, University of Pennsylvania',
      bio: 'Specializes in dental implants, ceramic crowns, full-mouth restoration, and gentle root canal therapy.',
      active: true,
      slotDurationMinutes: 60,
      consultationFeeNote: 'Specialist evaluation',
      services:
        s('implant').length + s('crown').length + s('root').length > 0
          ? [...new Set([...s('implant'), ...s('crown'), ...s('root'), ...all.slice(0, 2)])]
          : all,
      categories: ['Restorative'],
      workingHours: DEFAULT_DOCTOR_WORKING_HOURS.map((h) =>
        h.day === 'Saturday' ? { ...h, closed: true } : { ...h, open: '09:00', close: '17:00' },
      ),
      linkedUid: '',
    },
    {
      doctorId: 'dr_priya_nair',
      name: 'Dr. Priya Nair',
      title: 'BDS, MSD',
      specialty: 'Orthodontics & Family Care',
      qualification: 'Master of Science in Dentistry, Boston University',
      bio: 'Helps adults, teens, and families achieve balanced, healthy smiles with clear aligners and preventive care.',
      active: true,
      slotDurationMinutes: 45,
      consultationFeeNote: 'Orthodontic consultation',
      services:
        s('aligner').length + s('ortho').length + s('check').length > 0
          ? [...new Set([...s('aligner'), ...s('ortho'), ...s('check'), ...all.slice(0, 2)])]
          : all,
      categories: ['Specialty & Urgent', 'Preventive & General'],
      workingHours: DEFAULT_DOCTOR_WORKING_HOURS.map((h) =>
        h.day === 'Wednesday'
          ? { ...h, closed: true }
          : h.day === 'Saturday'
            ? { ...h, open: '09:00', close: '14:00', closed: false }
            : { ...h },
      ),
      linkedUid: '',
    },
  ];
}
