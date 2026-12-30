export interface DoctorCalendarMapping {
  key: string;
  defaultDoctorId: string;
  canonicalDoctorId: string;
  doctorName: string;
  calendarId: string;
  aliases: string[];
  colorKey?: string;
}

export interface ResolvedFrontendDoctorCalendar {
  key: string;
  canonicalDoctorId: string;
  doctorName: string;
  calendarId: string;
}

function normalizeDoctorLookup(raw: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .split(',')[0]
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isValidCalendarId(raw: string): boolean {
  const clean = (raw || '').trim();
  if (!clean) return false;
  if (clean.toLowerCase() === 'primary') return true;
  if (/\s/.test(clean)) return false;
  return /^[^@\s]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(clean);
}

/**
 * Resolves a doctor record against canonical mappings fetched from the backend API.
 * Mirrors server/config/doctorCalendars.ts without embedding calendar IDs in client code.
 */
export function resolveCalendarMappingForDoctor(
  mappings: readonly DoctorCalendarMapping[],
  doctor: { doctorId?: string; name?: string } | null | undefined,
): ResolvedFrontendDoctorCalendar | null {
  if (!doctor || !Array.isArray(mappings) || mappings.length === 0) return null;

  const rawIdLower = (doctor.doctorId || '').trim().toLowerCase();
  const normalizedName = normalizeDoctorLookup(doctor.name || '');

  if (rawIdLower) {
    const byId = mappings.find((m) => {
      return (
        rawIdLower === m.defaultDoctorId.toLowerCase() ||
        rawIdLower === m.canonicalDoctorId.toLowerCase() ||
        rawIdLower === m.key.toLowerCase() ||
        m.aliases.some((alias: string) => alias.toLowerCase() === rawIdLower)
      );
    });
    if (byId && isValidCalendarId(byId.calendarId)) {
      return {
        key: byId.key,
        canonicalDoctorId: byId.canonicalDoctorId,
        doctorName: byId.doctorName,
        calendarId: byId.calendarId.trim(),
      };
    }
  }

  if (normalizedName) {
    const byName = mappings.find((m) => {
      const cfgNorm = normalizeDoctorLookup(m.doctorName);
      const cfgNoTitle = cfgNorm.replace(/^dr\s+/, '');
      const inputNoTitle = normalizedName.replace(/^dr\s+/, '');
      return (
        normalizedName === cfgNorm ||
        inputNoTitle === cfgNoTitle ||
        m.aliases.some((alias: string) => alias.toLowerCase() === normalizedName)
      );
    });
    if (byName && isValidCalendarId(byName.calendarId)) {
      return {
        key: byName.key,
        canonicalDoctorId: byName.canonicalDoctorId,
        doctorName: byName.doctorName,
        calendarId: byName.calendarId.trim(),
      };
    }
  }

  return null;
}

/**
 * Returns true when an appointment's doctor assignment has changed relative to the saved record.
 * Used to ensure stale calendarId / calendarEventId / calendarEventUrl values are never transferred
 * across doctors.
 */
export function didDoctorAssignmentChange(
  original: { doctorId?: string; doctorName?: string },
  nextDoctorId: string,
  nextDoctorName: string,
  mappings: readonly DoctorCalendarMapping[],
): boolean {
  const prevId = (original.doctorId || '').trim();
  const nextId = (nextDoctorId || '').trim();

  if (!prevId && !nextId) {
    return (original.doctorName || '').trim() !== (nextDoctorName || '').trim();
  }
  if (prevId !== nextId) {
    const prevResolved = resolveCalendarMappingForDoctor(mappings, {
      doctorId: prevId,
      name: original.doctorName,
    });
    const nextResolved = resolveCalendarMappingForDoctor(mappings, {
      doctorId: nextId,
      name: nextDoctorName,
    });
    if (prevResolved && nextResolved) {
      return prevResolved.canonicalDoctorId !== nextResolved.canonicalDoctorId;
    }
    return true;
  }
  return false;
}
