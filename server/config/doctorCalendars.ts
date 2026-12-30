/**
 * Backend-only mapping of Meridian Desk doctors to their individual Google Calendar IDs.
 * Never import this file from frontend code under src/.
 *
 * Optional environment variable overrides allow rotating calendar IDs or binding
 * production Firestore doctor document IDs without modifying code:
 *   DOCTOR_CALENDAR_ID_<KEY>   e.g. DOCTOR_CALENDAR_ID_AARAV_RAHMAN
 *   DOCTOR_ID_<KEY>            e.g. DOCTOR_ID_AARAV_RAHMAN
 *   LEGACY_SHARED_CALENDAR_ID  historical shared calendar (read/migration guard only)
 */

export interface DoctorCalendarConfig {
  key: 'aarav_rahman' | 'sarah_jenkins' | 'mateo_silva' | 'nadia_chowdhury' | 'ethan_brooks';
  defaultDoctorId: string;
  canonicalDoctorId: string;
  doctorName: string;
  defaultCalendarId: string;
  colorKey: 'emerald' | 'blue' | 'amber' | 'violet' | 'rose';
  aliases: string[];
  envCalendarKey: string;
  envDoctorIdKey: string;
}

export const DOCTOR_CALENDAR_CONFIGS: readonly DoctorCalendarConfig[] = [
  {
    key: 'aarav_rahman',
    defaultDoctorId: 'doc_aarav_rahman',
    canonicalDoctorId: 'dr-aarav-rahman',
    doctorName: 'Dr. Aarav Rahman',
    defaultCalendarId:
      'afe62055c9ca1ead178fddf2c816d392097dfeb416734d96a9b0516e820bdc5d@group.calendar.google.com',
    colorKey: 'emerald',
    aliases: [
      'dr aarav rahman',
      'aarav rahman',
      'doc_aarav_rahman',
      'doc-aarav-rahman',
      'dr_aarav_rahman',
      'dr-aarav-rahman',
      'dr_dr_aarav_rahman',
      'dr-dr-aarav-rahman',
      'aarav_rahman',
      'aarav-rahman',
    ],
    envCalendarKey: 'DOCTOR_CALENDAR_ID_AARAV_RAHMAN',
    envDoctorIdKey: 'DOCTOR_ID_AARAV_RAHMAN',
  },
  {
    key: 'sarah_jenkins',
    defaultDoctorId: 'doc_sarah_jenkins',
    canonicalDoctorId: 'dr-sarah-jenkins',
    doctorName: 'Dr. Sarah Jenkins',
    defaultCalendarId:
      '404d404553db4f6b0f10bda7e959648b1c507dfa235462447fe98fe49385812d@group.calendar.google.com',
    colorKey: 'blue',
    aliases: [
      'dr sarah jenkins',
      'sarah jenkins',
      'doc_sarah_jenkins',
      'doc-sarah-jenkins',
      'dr_sarah_jenkins',
      'dr-sarah-jenkins',
      'dr_dr_sarah_jenkins',
      'dr-dr-sarah-jenkins',
      'sarah_jenkins',
      'sarah-jenkins',
    ],
    envCalendarKey: 'DOCTOR_CALENDAR_ID_SARAH_JENKINS',
    envDoctorIdKey: 'DOCTOR_ID_SARAH_JENKINS',
  },
  {
    key: 'mateo_silva',
    defaultDoctorId: 'doc_mateo_silva',
    canonicalDoctorId: 'dr-mateo-silva',
    doctorName: 'Dr. Mateo Silva',
    defaultCalendarId:
      'cd7ba24f9f22353674c7b575a37be68d31873252f99ba9ff1976ce0915ff4129@group.calendar.google.com',
    colorKey: 'amber',
    aliases: [
      'dr mateo silva',
      'mateo silva',
      'doc_mateo_silva',
      'doc-mateo-silva',
      'dr_mateo_silva',
      'dr-mateo-silva',
      'dr_dr_mateo_silva',
      'dr-dr-mateo-silva',
      'mateo_silva',
      'mateo-silva',
    ],
    envCalendarKey: 'DOCTOR_CALENDAR_ID_MATEO_SILVA',
    envDoctorIdKey: 'DOCTOR_ID_MATEO_SILVA',
  },
  {
    key: 'nadia_chowdhury',
    defaultDoctorId: 'doc_nadia_chowdhury',
    canonicalDoctorId: 'dr-nadia-chowdhury',
    doctorName: 'Dr. Nadia Chowdhury',
    defaultCalendarId:
      'bfeb523160f193eda0e96711bad5d980e1f8fc27307ebea795a8ba53120653f0@group.calendar.google.com',
    colorKey: 'violet',
    aliases: [
      'dr nadia chowdhury',
      'nadia chowdhury',
      'doc_nadia_chowdhury',
      'doc-nadia-chowdhury',
      'dr_nadia_chowdhury',
      'dr-nadia-chowdhury',
      'dr_dr_nadia_chowdhury',
      'dr-dr-nadia-chowdhury',
      'nadia_chowdhury',
      'nadia-chowdhury',
    ],
    envCalendarKey: 'DOCTOR_CALENDAR_ID_NADIA_CHOWDHURY',
    envDoctorIdKey: 'DOCTOR_ID_NADIA_CHOWDHURY',
  },
  {
    key: 'ethan_brooks',
    defaultDoctorId: 'doc_ethan_brooks',
    canonicalDoctorId: 'dr-ethan-brooks',
    doctorName: 'Dr. Ethan Brooks',
    defaultCalendarId:
      '132391f5a2d6ac477f803a461f07fb9b28fab1c8d1101b39e090f515a5689763@group.calendar.google.com',
    colorKey: 'rose',
    aliases: [
      'dr ethan brooks',
      'ethan brooks',
      'doc_ethan_brooks',
      'doc-ethan-brooks',
      'dr_ethan_brooks',
      'dr-ethan-brooks',
      'dr_dr_ethan_brooks',
      'dr-dr-ethan-brooks',
      'ethan_brooks',
      'ethan-brooks',
    ],
    envCalendarKey: 'DOCTOR_CALENDAR_ID_ETHAN_BROOKS',
    envDoctorIdKey: 'DOCTOR_ID_ETHAN_BROOKS',
  },
];

export interface ResolvedDoctorCalendar {
  key: DoctorCalendarConfig['key'];
  doctorId: string;
  canonicalDoctorId: string;
  doctorName: string;
  calendarId: string;
  colorKey: DoctorCalendarConfig['colorKey'];
}

function getEffectiveCalendarId(cfg: DoctorCalendarConfig): string {
  const fromEnv = process.env[cfg.envCalendarKey]?.trim();
  return fromEnv && isValidGoogleCalendarIdFormat(fromEnv) ? fromEnv : cfg.defaultCalendarId;
}

function getEffectiveDoctorId(cfg: DoctorCalendarConfig): string {
  const fromEnv = process.env[cfg.envDoctorIdKey]?.trim();
  return fromEnv || cfg.defaultDoctorId;
}

export function isValidGoogleCalendarIdFormat(raw: string): boolean {
  const clean = raw.trim();
  if (!clean) return false;
  if (clean.toLowerCase() === 'primary') return true;
  if (/\s/.test(clean)) return false;
  return /^[^@\s]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(clean);
}

export function normalizeDoctorLookup(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .split(',')[0] // Strip suffixes like ", DDS" or ", DMD"
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolveDoctorCalendar(input: {
  doctorId?: string;
  doctorName?: string;
}): ResolvedDoctorCalendar | null {
  const rawId = (input.doctorId || '').trim();
  const rawIdLower = rawId.toLowerCase();
  const normalizedName = normalizeDoctorLookup(input.doctorName || '');

  // 1. Exact ID match (env override or canonical default ID or alias slug)
  if (rawId) {
    const byId = DOCTOR_CALENDAR_CONFIGS.find((cfg) => {
      const effectiveId = getEffectiveDoctorId(cfg).toLowerCase();
      return (
        rawIdLower === effectiveId ||
        rawIdLower === cfg.defaultDoctorId.toLowerCase() ||
        rawIdLower === cfg.key.toLowerCase() ||
        cfg.aliases.includes(rawIdLower)
      );
    });
    if (byId) {
      return {
        key: byId.key,
        doctorId: rawId,
        canonicalDoctorId: byId.canonicalDoctorId,
        doctorName: byId.doctorName,
        calendarId: getEffectiveCalendarId(byId),
        colorKey: byId.colorKey,
      };
    }
  }

  // 2. Match by normalized doctor name (supports Firestore auto-generated doctor IDs)
  if (normalizedName) {
    const byName = DOCTOR_CALENDAR_CONFIGS.find((cfg) => {
      const cfgNorm = normalizeDoctorLookup(cfg.doctorName);
      const cfgNoTitle = cfgNorm.replace(/^dr\s+/, '');
      const inputNoTitle = normalizedName.replace(/^dr\s+/, '');
      return (
        normalizedName === cfgNorm ||
        inputNoTitle === cfgNoTitle ||
        cfg.aliases.includes(normalizedName)
      );
    });
    if (byName) {
      return {
        key: byName.key,
        doctorId: rawId || getEffectiveDoctorId(byName),
        canonicalDoctorId: byName.canonicalDoctorId,
        doctorName: byName.doctorName,
        calendarId: getEffectiveCalendarId(byName),
        colorKey: byName.colorKey,
      };
    }
  }

  return null;
}

export function resolveDoctorCalendarByCalendarId(calendarId: string): ResolvedDoctorCalendar | null {
  const clean = (calendarId || '').trim().toLowerCase();
  if (!clean) return null;
  const match = DOCTOR_CALENDAR_CONFIGS.find(
    (cfg) =>
      getEffectiveCalendarId(cfg).toLowerCase() === clean ||
      cfg.defaultCalendarId.toLowerCase() === clean,
  );
  if (!match) return null;
  return {
    key: match.key,
    doctorId: getEffectiveDoctorId(match),
    canonicalDoctorId: match.canonicalDoctorId,
    doctorName: match.doctorName,
    calendarId: getEffectiveCalendarId(match),
    colorKey: match.colorKey,
  };
}

export function isHistoricalSharedCalendar(calendarId: string): boolean {
  const legacyId = process.env.LEGACY_SHARED_CALENDAR_ID?.trim().toLowerCase();
  if (!legacyId) return false;
  return (calendarId || '').trim().toLowerCase() === legacyId;
}

export function listConfiguredDoctorCalendars(): Array<{
  key: DoctorCalendarConfig['key'];
  doctorId: string;
  doctorName: string;
  colorKey: DoctorCalendarConfig['colorKey'];
  configured: boolean;
}> {
  return DOCTOR_CALENDAR_CONFIGS.map((cfg) => ({
    key: cfg.key,
    doctorId: getEffectiveDoctorId(cfg),
    doctorName: cfg.doctorName,
    colorKey: cfg.colorKey,
    configured: isValidGoogleCalendarIdFormat(getEffectiveCalendarId(cfg)),
  }));
}

export function listDoctorCalendarMappings(): Array<{
  key: DoctorCalendarConfig['key'];
  defaultDoctorId: string;
  canonicalDoctorId: string;
  doctorName: string;
  calendarId: string;
  aliases: string[];
  colorKey: DoctorCalendarConfig['colorKey'];
}> {
  return DOCTOR_CALENDAR_CONFIGS.map((cfg) => {
    const effectiveCalendarId = getEffectiveCalendarId(cfg);
    return {
      key: cfg.key,
      defaultDoctorId: getEffectiveDoctorId(cfg),
      canonicalDoctorId: cfg.canonicalDoctorId,
      doctorName: cfg.doctorName,
      calendarId: isValidGoogleCalendarIdFormat(effectiveCalendarId) ? effectiveCalendarId : '',
      aliases: [...cfg.aliases],
      colorKey: cfg.colorKey,
    };
  });
}
