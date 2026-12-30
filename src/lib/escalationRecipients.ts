const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_ESCALATION_RECIPIENTS = 20;

export function isValidEscalationEmail(raw: string): boolean {
  const clean = raw.trim();
  return clean.length >= 3 && clean.length <= 200 && EMAIL_REGEX.test(clean);
}

/**
 * Normalizes, validates, and deduplicates escalation recipients (case-insensitive)
 * while preserving backward compatibility with the legacy single `escalationEmail` field.
 */
export function normalizeEscalationEmails(input: {
  escalationEmail?: string | null;
  escalationEmails?: readonly string[] | null;
}): { emails: string[]; invalid: string[]; duplicatesRemoved: number } {
  const candidates: string[] = [];
  if (typeof input.escalationEmail === 'string' && input.escalationEmail.trim()) {
    candidates.push(input.escalationEmail.trim());
  }
  if (Array.isArray(input.escalationEmails)) {
    for (const item of input.escalationEmails) {
      if (typeof item === 'string' && item.trim()) {
        candidates.push(item.trim());
      }
    }
  }

  const seen = new Set<string>();
  const emails: string[] = [];
  const invalid: string[] = [];
  let duplicatesRemoved = 0;

  for (const raw of candidates) {
    const clean = raw.trim().toLowerCase();
    if (!clean) continue;
    if (!isValidEscalationEmail(clean)) {
      if (!invalid.includes(raw.trim())) {
        invalid.push(raw.trim());
      }
      continue;
    }
    if (seen.has(clean)) {
      duplicatesRemoved += 1;
      continue;
    }
    seen.add(clean);
    emails.push(clean);
    if (emails.length >= MAX_ESCALATION_RECIPIENTS) break;
  }

  return { emails, invalid, duplicatesRemoved };
}

/**
 * Safely returns the effective recipient list for any BusinessSettings record,
 * automatically migrating a legacy `escalationEmail` without overwriting or dropping it.
 */
export function getEffectiveEscalationEmails(settings: {
  escalationEmail?: string;
  escalationEmails?: string[];
}): string[] {
  return normalizeEscalationEmails({
    escalationEmail: settings.escalationEmail,
    escalationEmails: settings.escalationEmails,
  }).emails;
}
