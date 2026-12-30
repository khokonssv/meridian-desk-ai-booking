import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { postJsonWebhook } from './webhookClient.ts';

export const DEFAULT_N8N_ESCALATION_EMAIL_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook/human-escalation-email';

export const ESCALATION_EMAIL_SUBJECT = 'Human Support Request — Meridian Desk';

export const HANDOFF_CONNECTED_MESSAGE =
  "I've connected your conversation with our support team. A team member will assist you here shortly.";

export const HANDOFF_EMAIL_FAILED_MESSAGE =
  "I've connected your conversation to our support team queue and paused the AI assistant. I could not confirm email delivery to our team right now, so if this is urgent please contact the clinic directly.";

export const HANDOFF_NO_RECIPIENTS_MESSAGE =
  "I've connected your conversation to our support team queue and paused the AI assistant. No support notification email recipients are currently configured, so if this is urgent please contact the clinic directly.";

export const OWNERSHIP_MODES = ['AI', 'HUMAN'] as const;
export type OwnershipMode = (typeof OWNERSHIP_MODES)[number];

export type EscalationEmailStatus =
  | 'none'
  | 'pending'
  | 'sent'
  | 'failed'
  | 'unconfigured'
  | 'no_recipients';

export type SenderType = 'CUSTOMER' | 'AI' | 'HUMAN';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function getEscalationEmailWebhookUrl(): string {
  return (
    process.env.N8N_ESCALATION_EMAIL_WEBHOOK_URL?.trim() ||
    DEFAULT_N8N_ESCALATION_EMAIL_URL
  );
}

/**
 * Normalizes, validates, and deduplicates escalation email recipients (case-insensitive)
 * while preserving backward compatibility with a legacy single `escalationEmail` field.
 */
export function normalizeEscalationRecipients(input: {
  escalationEmail?: string | null;
  escalationEmails?: readonly string[] | null;
}): { emails: string[]; invalid: string[] } {
  const raw: string[] = [];
  if (typeof input.escalationEmail === 'string' && input.escalationEmail.trim()) {
    raw.push(input.escalationEmail.trim());
  }
  if (Array.isArray(input.escalationEmails)) {
    for (const item of input.escalationEmails) {
      if (typeof item === 'string' && item.trim()) {
        raw.push(item.trim());
      }
    }
  }

  const seen = new Set<string>();
  const emails: string[] = [];
  const invalid: string[] = [];

  for (const candidate of raw) {
    const clean = candidate.trim().toLowerCase();
    if (!clean) continue;
    if (!EMAIL_REGEX.test(clean) || clean.length > 200) {
      if (!invalid.includes(candidate.trim())) {
        invalid.push(candidate.trim());
      }
      continue;
    }
    if (seen.has(clean)) continue;
    seen.add(clean);
    emails.push(clean);
    if (emails.length >= 20) break;
  }

  return { emails, invalid };
}

/**
 * Detects explicit customer requests to speak with a human/support agent.
 */
export function detectHumanHandoffRequest(message: string): boolean {
  const normalized = message
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return false;

  const patterns: RegExp[] = [
    /\b(speak|talk|chat|connect|transfer|escalate)\b.{0,24}\b(human|person|someone|agent|support|staff|representative|rep|team|manager|receptionist|operator)\b/,
    /\b(can|could|may|would)\s+(a\s+)?(human|real person|person|someone|support|staff|agent|representative)\s+(help|assist|talk|speak|call)\b/,
    /\b(need|want|prefer|ask for|request)\s+(a\s+|an\s+|to\s+)?(human|real person|live agent|live support|live person|human support|human agent|customer support|support agent|staff member|representative)\b/,
    /\b(human|live agent|real person)\s+(please|help|support|now|agent)\b/,
    /\b(stop|no more)\s+(ai|bot|assistant)\b/,
    /\b(not|don't want)\s+(talking to\s+)?(a\s+)?(bot|ai|automated)\b/,
    /^(human|agent|representative|live support|support team|real person)$/i,
  ];

  return patterns.some((re) => re.test(normalized));
}

export function generateHandoffCycleId(): string {
  return `hc_${crypto.randomBytes(6).toString('hex')}`;
}

export function generateEscalationEventId(): string {
  return `esc_${crypto.randomBytes(6).toString('hex')}`;
}

interface CachedHandoffState {
  sessionId: string;
  conversationId: string;
  replyChannelId: string;
  ownershipMode: OwnershipMode;
  handoffCycleId: string;
  escalationCount: number;
  lastEscalationAt: string;
  lastEscalationEventId: string;
  escalationEmailStatus: EscalationEmailStatus;
  escalationEmailError: string;
  assignedSupportUserId: string;
  updatedAtMs: number;
}

// Fast process-local state guard for session/conversation ownership across requests.
// On serverless runtimes, Firestore `liveReplies/{replyChannelId}` is also queried via REST
// as the authoritative cross-instance source of truth for staff-controlled ownership changes.
const sessionHandoffCache = new Map<string, CachedHandoffState>();
const channelHandoffCache = new Map<string, CachedHandoffState>();

// Runtime cache of admin-configured recipients (seeded via verified admin endpoint or env vars).
let configuredRecipientsCache: string[] | null = null;

export function setConfiguredEscalationRecipients(emails: string[]): string[] {
  const { emails: normalized } = normalizeEscalationRecipients({ escalationEmails: emails });
  configuredRecipientsCache = normalized;
  return normalized;
}

export function getEnvEscalationRecipients(): string[] {
  const combined: string[] = [];
  const listEnv = process.env.ESCALATION_RECIPIENT_EMAILS?.trim();
  if (listEnv) {
    combined.push(...listEnv.split(/[,;\n]+/));
  }
  const singleEnv = process.env.ESCALATION_EMAIL?.trim();
  if (singleEnv) {
    combined.push(singleEnv);
  }
  return normalizeEscalationRecipients({ escalationEmails: combined }).emails;
}

/**
 * Resolves escalation recipients strictly from server-trusted sources:
 * 1. Verified admin-synced runtime store
 * 2. Optional Firestore REST lookup when an authenticated staff/admin ID token is provided
 * 3. Server environment variables (ESCALATION_RECIPIENT_EMAILS / ESCALATION_EMAIL)
 * Never trusts recipient arrays sent by unauthenticated public clients.
 */
export async function resolveServerEscalationRecipients(
  staffIdToken?: string,
): Promise<{ emails: string[]; source: 'admin_sync' | 'firestore' | 'env' | 'none' }> {
  if (staffIdToken) {
    const fromFirestore = await fetchBusinessSettingsRecipientsFromFirestore(staffIdToken);
    if (fromFirestore && fromFirestore.length > 0) {
      configuredRecipientsCache = fromFirestore;
      return { emails: fromFirestore, source: 'firestore' };
    }
  }

  if (configuredRecipientsCache && configuredRecipientsCache.length > 0) {
    return { emails: [...configuredRecipientsCache], source: 'admin_sync' };
  }

  const fromEnv = getEnvEscalationRecipients();
  if (fromEnv.length > 0) {
    return { emails: fromEnv, source: 'env' };
  }

  return { emails: [], source: 'none' };
}

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

let cachedFbConfig: FirebaseAppletConfig | null | undefined;

function getFirebaseAppletConfig(): FirebaseAppletConfig | null {
  if (cachedFbConfig !== undefined) return cachedFbConfig;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf-8');
    cachedFbConfig = JSON.parse(raw) as FirebaseAppletConfig;
    return cachedFbConfig;
  } catch {
    cachedFbConfig = null;
    return null;
  }
}

function firestoreDocBaseUrl(): string | null {
  const cfg = getFirebaseAppletConfig();
  const projectId = cfg?.projectId?.trim();
  const databaseId = cfg?.firestoreDatabaseId?.trim() || '(default)';
  if (!projectId) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
}

interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string;
  booleanValue?: boolean;
  arrayValue?: { values?: FirestoreRestValue[] };
}

async function fetchBusinessSettingsRecipientsFromFirestore(
  idToken: string,
): Promise<string[] | null> {
  const base = firestoreDocBaseUrl();
  if (!base || !idToken) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const resp = await fetch(`${base}/settings/business`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      fields?: {
        escalationEmail?: FirestoreRestValue;
        escalationEmails?: FirestoreRestValue;
      };
    };
    const legacy = data.fields?.escalationEmail?.stringValue || '';
    const arr =
      data.fields?.escalationEmails?.arrayValue?.values
        ?.map((v) => v.stringValue || '')
        .filter(Boolean) || [];
    const { emails } = normalizeEscalationRecipients({
      escalationEmail: legacy,
      escalationEmails: arr,
    });
    return emails;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface LiveReplyOwnershipSnapshot {
  exists: boolean;
  ownershipMode?: OwnershipMode;
  handoffCycleId?: string;
  conversationId?: string;
  escalationCount?: number;
  handoffStatus?: string;
  escalationEmailStatus?: EscalationEmailStatus;
}

/**
 * Reads the capability-keyed `liveReplies/{channelId}` document via Firestore REST.
 * Requires zero elevated IAM credentials because `firestore.rules` permits `get`
 * for unguessable channel IDs (>= 32 chars).
 */
export async function fetchLiveReplyOwnership(
  replyChannelId: string,
): Promise<LiveReplyOwnershipSnapshot> {
  const cleanChannel = replyChannelId.trim();
  if (!cleanChannel || cleanChannel.length < 32 || !/^[a-zA-Z0-9_-]+$/.test(cleanChannel)) {
    return { exists: false };
  }
  const base = firestoreDocBaseUrl();
  if (!base) return { exists: false };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    const resp = await fetch(`${base}/liveReplies/${encodeURIComponent(cleanChannel)}`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!resp.ok) return { exists: false };
    const data = (await resp.json()) as {
      fields?: {
        ownershipMode?: FirestoreRestValue;
        handoffCycleId?: FirestoreRestValue;
        conversationId?: FirestoreRestValue;
        escalationCount?: FirestoreRestValue;
        handoffStatus?: FirestoreRestValue;
        escalationEmailStatus?: FirestoreRestValue;
      };
    };
    const rawMode = data.fields?.ownershipMode?.stringValue;
    const ownershipMode: OwnershipMode | undefined =
      rawMode === 'HUMAN' || rawMode === 'AI' ? rawMode : undefined;
    const rawCount = data.fields?.escalationCount?.integerValue;
    const rawEmailStatus = data.fields?.escalationEmailStatus?.stringValue;
    const allowedEmailStatuses: EscalationEmailStatus[] = [
      'none',
      'pending',
      'sent',
      'failed',
      'unconfigured',
      'no_recipients',
    ];
    return {
      exists: true,
      ownershipMode,
      handoffCycleId: data.fields?.handoffCycleId?.stringValue || undefined,
      conversationId: data.fields?.conversationId?.stringValue || undefined,
      escalationCount: rawCount !== undefined ? Number(rawCount) : undefined,
      handoffStatus: data.fields?.handoffStatus?.stringValue || undefined,
      escalationEmailStatus: allowedEmailStatuses.includes(rawEmailStatus as EscalationEmailStatus)
        ? (rawEmailStatus as EscalationEmailStatus)
        : undefined,
    };
  } catch {
    return { exists: false };
  } finally {
    clearTimeout(timer);
  }
}

export function getCachedHandoffState(params: {
  sessionId?: string;
  replyChannelId?: string;
}): CachedHandoffState | null {
  if (params.replyChannelId && channelHandoffCache.has(params.replyChannelId)) {
    return channelHandoffCache.get(params.replyChannelId) || null;
  }
  if (params.sessionId && sessionHandoffCache.has(params.sessionId)) {
    return sessionHandoffCache.get(params.sessionId) || null;
  }
  return null;
}

export function setCachedHandoffState(state: CachedHandoffState): void {
  if (state.sessionId) {
    sessionHandoffCache.set(state.sessionId, state);
  }
  if (state.replyChannelId && state.replyChannelId.length >= 32) {
    channelHandoffCache.set(state.replyChannelId, state);
  }
}

export function clearCachedHandoffForTest(): void {
  sessionHandoffCache.clear();
  channelHandoffCache.clear();
  configuredRecipientsCache = null;
}

/**
 * Checks authoritative ownership mode before calling the AI agent.
 * Evaluates Firestore `liveReplies/{replyChannelId}` first (survives cold starts and reflects
 * staff "Return to AI Assistant" actions immediately), then falls back to process-local cache.
 */
export async function checkAuthoritativeOwnership(params: {
  sessionId: string;
  replyChannelId?: string;
  clientReportedMode?: OwnershipMode;
}): Promise<{
  ownershipMode: OwnershipMode;
  handoffCycleId: string;
  escalationCount: number;
  source: 'firestore_live_reply' | 'server_cache' | 'default_ai';
  handoffStatus?: string;
}> {
  const cached = getCachedHandoffState({
    sessionId: params.sessionId,
    replyChannelId: params.replyChannelId,
  });

  if (params.replyChannelId && params.replyChannelId.length >= 32) {
    const remote = await fetchLiveReplyOwnership(params.replyChannelId);
    if (remote.exists && remote.ownershipMode) {
      // If remote doc explicitly returned to AI with a different cycle or cleared lock, respect it.
      if (remote.ownershipMode === 'AI') {
        // Respect newer server escalation in case staff doc is slightly stale from an older cycle
        if (
          cached &&
          cached.ownershipMode === 'HUMAN' &&
          cached.handoffCycleId &&
          cached.handoffCycleId !== remote.handoffCycleId &&
          Date.now() - cached.updatedAtMs < 15 * 60_000
        ) {
          return {
            ownershipMode: 'HUMAN',
            handoffCycleId: cached.handoffCycleId,
            escalationCount: cached.escalationCount,
            source: 'server_cache',
            handoffStatus: 'Waiting for human support',
          };
        }
        return {
          ownershipMode: 'AI',
          handoffCycleId: '',
          escalationCount: Math.max(remote.escalationCount || 0, cached?.escalationCount || 0),
          source: 'firestore_live_reply',
          handoffStatus: remote.handoffStatus || 'AI assistant active',
        };
      }

      if (remote.ownershipMode === 'HUMAN') {
        return {
          ownershipMode: 'HUMAN',
          handoffCycleId: remote.handoffCycleId || cached?.handoffCycleId || '',
          escalationCount: Math.max(remote.escalationCount || 0, cached?.escalationCount || 1),
          source: 'firestore_live_reply',
          handoffStatus: remote.handoffStatus || 'Waiting for human support',
        };
      }
    }
  }

  if (cached && cached.ownershipMode === 'HUMAN') {
    return {
      ownershipMode: 'HUMAN',
      handoffCycleId: cached.handoffCycleId,
      escalationCount: cached.escalationCount,
      source: 'server_cache',
      handoffStatus: cached.assignedSupportUserId ? 'Human assigned' : 'Waiting for human support',
    };
  }

  // Defense-in-depth: if the client explicitly knows it is already in HUMAN mode (e.g., after a
  // cold start before staff updated `liveReplies`), honor it strictly so AI never interrupts.
  if (params.clientReportedMode === 'HUMAN') {
    return {
      ownershipMode: 'HUMAN',
      handoffCycleId: cached?.handoffCycleId || '',
      escalationCount: cached?.escalationCount || 1,
      source: 'server_cache',
      handoffStatus: 'Waiting for human support',
    };
  }

  return {
    ownershipMode: 'AI',
    handoffCycleId: '',
    escalationCount: cached?.escalationCount || 0,
    source: 'default_ai',
  };
}

export interface EscalationEmailDispatchInput {
  conversationId: string;
  sessionId: string;
  handoffCycleId: string;
  escalationCount: number;
  clinicName: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  latestMessage: string;
  conversationHistory: Array<{ role: string; text: string; timestamp?: string }>;
  reason: string;
  staffIdToken?: string;
}

export interface EscalationEmailDispatchResult {
  eventId: string;
  conversationId: string;
  handoffCycleId: string;
  recipients: string[];
  recipientSource: 'admin_sync' | 'firestore' | 'env' | 'none';
  configured: boolean;
  emailSent: boolean;
  emailStatus: EscalationEmailStatus;
  httpStatus: number;
  executionId: string;
  createdAt: string;
  sentAt: string;
  error: string;
  duplicateSuppressed: boolean;
}

const inFlightEscalationCycles = new Set<string>();
const completedEscalationCycles = new Map<string, EscalationEmailDispatchResult>();

function formatConversationLink(conversationId: string): string {
  const appUrl = process.env.APP_URL?.trim();
  if (!appUrl) return '';
  try {
    const parsed = new URL(appUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    parsed.pathname = '/admin';
    parsed.search = '';
    parsed.searchParams.set('section', 'conversations');
    if (conversationId) {
      parsed.searchParams.set('conversationId', conversationId);
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function formatConversationHistoryText(
  history: Array<{ role: string; text: string; timestamp?: string }>,
): string {
  return history
    .slice(-20)
    .map((item) => {
      const label =
        item.role === 'staff' || item.role === 'HUMAN'
          ? 'Human Support'
          : item.role === 'customer' || item.role === 'CUSTOMER'
            ? 'Customer'
            : 'AI Assistant';
      return `${label}: ${item.text.trim()}`;
    })
    .join('\n');
}

function sanitizeLogError(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/gi, (match) => {
      try {
        const parsed = new URL(match);
        return `${parsed.origin}${parsed.pathname}`;
      } catch {
        return '[redacted-url]';
      }
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
}

/**
 * Dispatches one human escalation notification email via the existing n8n webhook pattern.
 * Guards against duplicate emails within the same handoffCycleId and NEVER fabricates delivery success.
 */
export async function sendHumanEscalationEmail(
  input: EscalationEmailDispatchInput,
): Promise<EscalationEmailDispatchResult> {
  const dedupeKey = `${input.sessionId}::${input.handoffCycleId}`;
  const existing = completedEscalationCycles.get(dedupeKey);
  if (existing) {
    return { ...existing, duplicateSuppressed: true };
  }

  const createdAt = new Date().toISOString();
  const eventId = generateEscalationEventId();

  if (inFlightEscalationCycles.has(dedupeKey)) {
    return {
      eventId,
      conversationId: input.conversationId,
      handoffCycleId: input.handoffCycleId,
      recipients: [],
      recipientSource: 'none',
      configured: true,
      emailSent: false,
      emailStatus: 'pending',
      httpStatus: 0,
      executionId: 'in_flight',
      createdAt,
      sentAt: '',
      error: 'Escalation email for this handoff cycle is already being sent.',
      duplicateSuppressed: true,
    };
  }

  inFlightEscalationCycles.add(dedupeKey);
  try {
    const resolved = await resolveServerEscalationRecipients(input.staffIdToken);
    if (resolved.emails.length === 0) {
      const noRecipientsResult: EscalationEmailDispatchResult = {
        eventId,
        conversationId: input.conversationId,
        handoffCycleId: input.handoffCycleId,
        recipients: [],
        recipientSource: 'none',
        configured: false,
        emailSent: false,
        emailStatus: 'no_recipients',
        httpStatus: 0,
        executionId: 'no_recipients',
        createdAt,
        sentAt: '',
        error:
          'No valid escalation email recipients are configured on the server. Add emails in Settings → AI Assistant (and optionally ESCALATION_RECIPIENT_EMAILS on Vercel).',
        duplicateSuppressed: false,
      };
      completedEscalationCycles.set(dedupeKey, noRecipientsResult);
      return noRecipientsResult;
    }

    const webhookUrl = getEscalationEmailWebhookUrl();
    if (!webhookUrl) {
      const unconfiguredResult: EscalationEmailDispatchResult = {
        eventId,
        conversationId: input.conversationId,
        handoffCycleId: input.handoffCycleId,
        recipients: resolved.emails,
        recipientSource: resolved.source,
        configured: false,
        emailSent: false,
        emailStatus: 'unconfigured',
        httpStatus: 0,
        executionId: 'unconfigured',
        createdAt,
        sentAt: '',
        error: 'N8N_ESCALATION_EMAIL_WEBHOOK_URL is not configured on the server.',
        duplicateSuppressed: false,
      };
      completedEscalationCycles.set(dedupeKey, unconfiguredResult);
      return unconfiguredResult;
    }

    const historyText = formatConversationHistoryText(input.conversationHistory);
    const conversationLink = formatConversationLink(input.conversationId);

    const payload = {
      event: 'human_support_escalation',
      eventId,
      subject: ESCALATION_EMAIL_SUBJECT,
      clinicName: input.clinicName.trim() || 'Meridian Desk',
      conversationId: input.conversationId,
      sessionId: input.sessionId,
      handoffCycleId: input.handoffCycleId,
      escalationCount: input.escalationCount,
      reason: input.reason.slice(0, 500),
      customerName: input.customerName.trim() || 'Website Visitor',
      customerEmail: input.customerEmail.trim(),
      customerPhone: (input.customerPhone || '').trim(),
      latestMessage: input.latestMessage.slice(0, 2000),
      conversationHistory: input.conversationHistory.slice(-20).map((m) => ({
        role: m.role,
        text: m.text.slice(0, 2000),
      })),
      conversationSummary: historyText.slice(0, 6000),
      conversationLink,
      escalatedAt: createdAt,
      priority: 'ASAP',
      recipients: resolved.emails,
      to: resolved.emails.join(', '),
      message: 'A customer has requested human support. Please review and respond as soon as possible.',
    };

    const result = await postJsonWebhook(webhookUrl, payload, {
      timeoutMs: 12_000,
      maxRetries: 0,
      executionPrefix: 'esc_email',
    });

    const bodySuccess = result.parsedBody?.success;
    const bodyOk = result.parsedBody?.ok;
    const bodyEmailSent = result.parsedBody?.emailSent;
    const emailSent =
      result.ok &&
      bodySuccess !== false &&
      bodyOk !== false &&
      bodyEmailSent !== false;

    const rawError =
      (typeof result.parsedBody?.error === 'string' && result.parsedBody.error.trim()) ||
      (typeof result.parsedBody?.message === 'string' && !emailSent && result.parsedBody.message.trim()) ||
      result.errorDetails ||
      (result.httpStatus
        ? `Escalation email webhook returned HTTP ${result.httpStatus}.`
        : 'Unable to reach escalation email webhook.');

    const cleanError = emailSent ? '' : sanitizeLogError(rawError);
    const sentAt = emailSent ? new Date().toISOString() : '';

    console.info(
      JSON.stringify({
        type: 'human_escalation_email',
        eventId,
        conversationId: input.conversationId,
        sessionId: input.sessionId,
        handoffCycleId: input.handoffCycleId,
        recipientCount: resolved.emails.length,
        recipientSource: resolved.source,
        httpStatus: result.httpStatus,
        emailSent,
        executionId: result.executionId,
      }),
    );

    const dispatchResult: EscalationEmailDispatchResult = {
      eventId,
      conversationId: input.conversationId,
      handoffCycleId: input.handoffCycleId,
      recipients: resolved.emails,
      recipientSource: resolved.source,
      configured: true,
      emailSent,
      emailStatus: emailSent ? 'sent' : 'failed',
      httpStatus: result.httpStatus,
      executionId: result.executionId,
      createdAt,
      sentAt,
      error: cleanError,
      duplicateSuppressed: false,
    };

    // Cache only successful or deterministic non-transient states so duplicate turns in the same
    // handoff cycle never send multiple escalation emails.
    completedEscalationCycles.set(dedupeKey, dispatchResult);
    return dispatchResult;
  } finally {
    inFlightEscalationCycles.delete(dedupeKey);
  }
}

export async function initiateHumanHandoff(params: {
  sessionId: string;
  conversationId?: string;
  replyChannelId?: string;
  clinicName: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  latestMessage: string;
  conversationHistory: Array<{ role: string; text: string; timestamp?: string }>;
  reason: string;
  staffIdToken?: string;
}): Promise<{
  ownershipMode: 'HUMAN';
  handoffCycleId: string;
  escalationCount: number;
  handoffTriggered: boolean;
  duplicateEscalationSuppressed: boolean;
  reply: string;
  emailDispatch: EscalationEmailDispatchResult | null;
}> {
  const existing = getCachedHandoffState({
    sessionId: params.sessionId,
    replyChannelId: params.replyChannelId,
  });

  // If already HUMAN-owned, do NOT start a new cycle or send a duplicate escalation email.
  if (existing && existing.ownershipMode === 'HUMAN' && existing.handoffCycleId) {
    return {
      ownershipMode: 'HUMAN',
      handoffCycleId: existing.handoffCycleId,
      escalationCount: existing.escalationCount,
      handoffTriggered: false,
      duplicateEscalationSuppressed: true,
      reply: '',
      emailDispatch: null,
    };
  }

  const nextCount = (existing?.escalationCount || 0) + 1;
  const handoffCycleId = generateHandoffCycleId();
  const convId = params.conversationId?.trim() || existing?.conversationId || params.sessionId;
  const emailDispatch = await sendHumanEscalationEmail({
    conversationId: convId,
    sessionId: params.sessionId,
    handoffCycleId,
    escalationCount: nextCount,
    clinicName: params.clinicName,
    customerName: params.customerName,
    customerEmail: params.customerEmail,
    customerPhone: params.customerPhone,
    latestMessage: params.latestMessage,
    conversationHistory: params.conversationHistory,
    reason: params.reason,
    staffIdToken: params.staffIdToken,
  });

  setCachedHandoffState({
    sessionId: params.sessionId,
    conversationId: convId,
    replyChannelId: params.replyChannelId || '',
    ownershipMode: 'HUMAN',
    handoffCycleId,
    escalationCount: nextCount,
    lastEscalationAt: emailDispatch.createdAt,
    lastEscalationEventId: emailDispatch.eventId,
    escalationEmailStatus: emailDispatch.emailStatus,
    escalationEmailError: emailDispatch.error,
    assignedSupportUserId: '',
    updatedAtMs: Date.now(),
  });

  let reply = HANDOFF_CONNECTED_MESSAGE;
  if (emailDispatch.emailStatus === 'no_recipients') {
    reply = HANDOFF_NO_RECIPIENTS_MESSAGE;
  } else if (!emailDispatch.emailSent) {
    reply = HANDOFF_EMAIL_FAILED_MESSAGE;
  }

  return {
    ownershipMode: 'HUMAN',
    handoffCycleId,
    escalationCount: nextCount,
    handoffTriggered: true,
    duplicateEscalationSuppressed: false,
    reply,
    emailDispatch,
  };
}

export function markConversationReturnedToAi(params: {
  sessionId: string;
  conversationId?: string;
  replyChannelId?: string;
}): CachedHandoffState {
  const existing = getCachedHandoffState({
    sessionId: params.sessionId,
    replyChannelId: params.replyChannelId,
  });
  const next: CachedHandoffState = {
    sessionId: params.sessionId,
    conversationId: params.conversationId || existing?.conversationId || '',
    replyChannelId: params.replyChannelId || existing?.replyChannelId || '',
    ownershipMode: 'AI',
    handoffCycleId: '',
    escalationCount: existing?.escalationCount || 0,
    lastEscalationAt: existing?.lastEscalationAt || '',
    lastEscalationEventId: existing?.lastEscalationEventId || '',
    escalationEmailStatus: 'none',
    escalationEmailError: '',
    assignedSupportUserId: '',
    updatedAtMs: Date.now(),
  };
  setCachedHandoffState(next);
  return next;
}

export function markStaffAssignedToConversation(params: {
  sessionId: string;
  conversationId?: string;
  replyChannelId?: string;
  staffUserId: string;
}): CachedHandoffState {
  const existing = getCachedHandoffState({
    sessionId: params.sessionId,
    replyChannelId: params.replyChannelId,
  });
  const next: CachedHandoffState = {
    sessionId: params.sessionId,
    conversationId: params.conversationId || existing?.conversationId || '',
    replyChannelId: params.replyChannelId || existing?.replyChannelId || '',
    ownershipMode: 'HUMAN',
    handoffCycleId: existing?.handoffCycleId || generateHandoffCycleId(),
    escalationCount: existing?.escalationCount || 1,
    lastEscalationAt: existing?.lastEscalationAt || new Date().toISOString(),
    lastEscalationEventId: existing?.lastEscalationEventId || '',
    escalationEmailStatus: existing?.escalationEmailStatus || 'none',
    escalationEmailError: existing?.escalationEmailError || '',
    assignedSupportUserId: params.staffUserId,
    updatedAtMs: Date.now(),
  };
  setCachedHandoffState(next);
  return next;
}

// ---------- Zod Schemas for Handoff API Routes ----------

export const handoffEscalateSchema = z.object({
  conversationId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  sessionId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  replyChannelId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).optional().default(''),
  clinicName: z.string().trim().max(160).optional().default('Meridian Desk'),
  customerName: z.string().trim().max(120).optional().default('Website Visitor'),
  customerEmail: z.string().trim().max(200).optional().default(''),
  customerPhone: z.string().trim().max(40).optional().default(''),
  latestMessage: z.string().trim().min(1).max(2000),
  reason: z.string().trim().max(500).optional().default('Customer requested human support.'),
  conversationHistory: z
    .array(
      z.object({
        role: z.enum(['customer', 'assistant', 'staff', 'CUSTOMER', 'AI', 'HUMAN']),
        text: z.string().trim().min(1).max(4000),
        timestamp: z.string().max(40).optional(),
      }),
    )
    .max(40)
    .default([]),
});

export const handoffReplySchema = z.object({
  conversationId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  sessionId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  replyChannelId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).optional().default(''),
  message: z.string().trim().min(1).max(4000),
});

export const handoffReturnToAiSchema = z.object({
  conversationId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  sessionId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  replyChannelId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).optional().default(''),
});

export const handoffRecipientsSchema = z.object({
  escalationEmail: z.string().trim().max(200).optional().default(''),
  escalationEmails: z.array(z.string().trim().max(200)).max(25).default([]),
});
