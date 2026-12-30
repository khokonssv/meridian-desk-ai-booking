import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { postJsonWebhook } from './webhookClient.ts';
import {
  checkAuthoritativeOwnership,
  detectHumanHandoffRequest,
  initiateHumanHandoff,
} from './handoffService.ts';

export const DEFAULT_AI_CHAT_WEBHOOK_URL =
  'https://parvj.sg-node8n.serverdoor.com/webhook/ai-appointment-assistant';

const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || '';
const ai = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

export function getAiChatWebhookUrl(): string {
  return process.env.N8N_AI_CHAT_WEBHOOK_URL?.trim() || DEFAULT_AI_CHAT_WEBHOOK_URL;
}

export function isGeminiConfigured(): boolean {
  return Boolean(ai);
}

const historyItemSchema = z.object({
  role: z.enum(['customer', 'assistant', 'staff', 'user']),
  text: z.string().trim().min(1).max(4000).optional(),
  content: z.string().trim().min(1).max(4000).optional(),
});

const customerSchema = z.object({
  fullName: z.string().max(120).default(''),
  email: z.string().max(200).default(''),
  phone: z.string().max(40).default(''),
  service: z.string().max(120).default(''),
  preferredDate: z.string().max(20).optional(),
  preferredTime: z.string().max(30).optional(),
  timezone: z.string().max(80).optional(),
});

const serviceSummarySchema = z.object({
  name: z.string().max(120),
  duration: z.string().max(60).default('60 min'),
  priceLabel: z.string().max(120).default(''),
  description: z.string().max(600).default(''),
});

export const aiChatSchema = z
  .object({
    // Preferred published n8n AI Agent payload
    sessionId: z.string().trim().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/).optional(),
    conversationId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).optional().default(''),
    replyChannelId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).optional().default(''),
    ownershipMode: z.enum(['AI', 'HUMAN']).optional(),
    leadId: z.string().trim().max(128).regex(/^[a-zA-Z0-9_-]*$/).default(''),
    message: z.string().trim().min(1).max(2000).optional(),
    customer: customerSchema.optional(),
    timezone: z.string().trim().max(80).default('America/New_York'),
    businessContext: z
      .object({
        businessName: z.string().max(120).default('Meridian Advisory Services'),
        services: z.array(serviceSummarySchema).max(30).default([]),
        appointmentDurationMinutes: z.number().int().min(10).max(480).default(60),
      })
      .optional(),
    conversationHistory: z.array(historyItemSchema).max(40).default([]),
    // Optional explicit provider switch (public assistant always uses n8n)
    provider: z.enum(['n8n', 'gemini-server']).default('n8n'),
    // Backwards-compatible fields for legacy callers
    messages: z
      .array(
        z.object({
          role: z.enum(['customer', 'assistant', 'staff']),
          text: z.string().trim().min(1).max(4000),
        }),
      )
      .max(40)
      .optional(),
    knowledgeBase: z
      .object({
        businessName: z.string().max(120).default('Meridian Advisory Services'),
        description: z.string().max(1500).default(''),
        locations: z.array(z.string().max(120)).max(10).default([]),
        defaultTimezone: z.string().max(80).default('America/New_York'),
        assistantName: z.string().max(80).default('Meridian Assistant'),
        assistantTone: z.string().max(80).default('Professional, concise, and helpful'),
        bookingPolicy: z.string().max(1500).default(''),
        cancellationPolicy: z.string().max(1500).default(''),
        services: z.array(serviceSummarySchema).max(30).default([]),
        businessHours: z
          .array(
            z.object({
              day: z.string().max(20),
              open: z.string().max(20),
              close: z.string().max(20),
              closed: z.boolean(),
            }),
          )
          .max(7)
          .default([]),
        faqs: z
          .array(
            z.object({
              question: z.string().max(300),
              answer: z.string().max(1000),
            }),
          )
          .max(30)
          .default([]),
      })
      .optional(),
  })
  .refine(
    (data) => Boolean(data.message?.trim() || (data.messages && data.messages.length > 0)),
    { message: 'Provide a non-empty message or messages array.' },
  );

function sanitizeHttpUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed.slice(0, 600);
    }
    return '';
  } catch {
    return '';
  }
}

function unwrapJsonRecord(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value) && value.length > 0) {
    return unwrapJsonRecord(value[0]);
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (obj.json && typeof obj.json === 'object') {
      return obj.json as Record<string, unknown>;
    }
    return obj;
  }
  return null;
}

function extractNaturalReply(raw: Record<string, unknown>): string {
  const candidate =
    typeof raw.reply === 'string'
      ? raw.reply
      : typeof raw.output === 'string'
        ? raw.output
        : typeof raw.message === 'string'
          ? raw.message
          : '';
  const trimmed = candidate.trim();
  if (!trimmed) return '';

  // Never leak raw JSON strings to customers
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const inner = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof inner.reply === 'string' && inner.reply.trim()) {
        return inner.reply.trim().slice(0, 4000);
      }
      if (typeof inner.message === 'string' && inner.message.trim()) {
        return inner.message.trim().slice(0, 4000);
      }
      if (typeof inner.output === 'string' && inner.output.trim()) {
        return inner.output.trim().slice(0, 4000);
      }
    } catch {
      return 'I received an unexpected response format from the booking assistant. Please try again.';
    }
  }
  return trimmed.slice(0, 4000);
}

// Prevent accidental double-click duplicate submissions to the AI Agent while in-flight
const inFlightRequests = new Set<string>();

export interface NormalizedAiChatResult {
  ok: boolean;
  success: boolean;
  provider: 'n8n' | 'gemini-server';
  executionId: string;
  httpStatus: number;
  endpointUrl?: string;
  sessionId: string;
  leadId: string;
  reply: string;
  intent: string;
  leadQualified: boolean;
  appointmentRequested: boolean;
  bookingConfirmed: boolean;
  appointmentStatus: string;
  calendarEventId: string;
  calendarEventUrl: string;
  customer: {
    fullName: string;
    email: string;
    phone: string;
    service: string;
    preferredDate: string;
    preferredTime: string;
    timezone: string;
  };
  nextAction: string;
  // Derived fields for existing UI compatibility
  readyToBook: boolean;
  shouldEscalate: boolean;
  escalatedReason: string;
  suggestedFollowUp: string;
  errorDetails?: string;
}

export function normalizeN8nAgentResponse(
  rawBody: unknown,
  fallbackSessionId: string,
  fallbackLeadId: string,
  fallbackTimezone: string,
  executionId: string,
  httpStatus: number,
  endpointUrl: string,
): NormalizedAiChatResult | null {
  const rec = unwrapJsonRecord(rawBody);
  if (!rec) return null;

  const reply = extractNaturalReply(rec);
  if (!reply) return null;

  const rawCustomer =
    rec.customer && typeof rec.customer === 'object'
      ? (rec.customer as Record<string, unknown>)
      : {};

  const calendarEventId = String(rec.calendarEventId || '').trim().slice(0, 200);
  const calendarEventUrl = sanitizeHttpUrl(rec.calendarEventUrl);

  // Strict confirmation gate: NEVER confirm booking without explicit true + calendarEventId
  const bookingConfirmed = rec.bookingConfirmed === true && calendarEventId.length > 0;

  let appointmentStatus = String(rec.appointmentStatus || 'none')
    .trim()
    .toLowerCase()
    .slice(0, 60);

  if (bookingConfirmed) {
    appointmentStatus = 'confirmed';
  } else if (appointmentStatus === 'confirmed') {
    // Guard against inconsistent payload claiming confirmed without calendar event ID
    appointmentStatus = 'pending_confirmation';
  }

  const intent = String(rec.intent || 'general_question').trim().slice(0, 120);
  const leadQualified = rec.leadQualified === true;
  const appointmentRequested = rec.appointmentRequested === true;
  const nextAction = String(rec.nextAction || 'none').trim().slice(0, 120);
  const sessionId = String(rec.sessionId || fallbackSessionId).trim().slice(0, 128);
  const leadId = String(rec.leadId || fallbackLeadId).trim().slice(0, 128);
  const lowerIntent = intent.toLowerCase();
  const lowerAction = nextAction.toLowerCase();

  const shouldEscalate =
    rec.shouldEscalate === true ||
    lowerIntent.includes('escalat') ||
    lowerIntent.includes('human') ||
    lowerAction.includes('escalat') ||
    lowerAction.includes('staff');

  const readyToBook =
    Boolean(rec.readyToBook) ||
    leadQualified ||
    appointmentRequested ||
    appointmentStatus === 'available' ||
    lowerAction.includes('book') ||
    lowerAction.includes('confirm');

  return {
    ok: rec.success !== false,
    success: rec.success !== false,
    provider: 'n8n',
    executionId,
    httpStatus,
    endpointUrl,
    sessionId,
    leadId,
    reply,
    intent,
    leadQualified,
    appointmentRequested,
    bookingConfirmed,
    appointmentStatus: appointmentStatus || 'none',
    calendarEventId,
    calendarEventUrl,
    customer: {
      fullName: String(rawCustomer.fullName || '').trim().slice(0, 120),
      email: String(rawCustomer.email || '').trim().slice(0, 200),
      phone: String(rawCustomer.phone || '').trim().slice(0, 40),
      service: String(rawCustomer.service || '').trim().slice(0, 120),
      preferredDate: String(rawCustomer.preferredDate || '').trim().slice(0, 20),
      preferredTime: String(rawCustomer.preferredTime || '').trim().slice(0, 30),
      timezone: String(rawCustomer.timezone || fallbackTimezone || 'America/New_York')
        .trim()
        .slice(0, 80),
    },
    nextAction: nextAction || 'none',
    readyToBook,
    shouldEscalate,
    escalatedReason: String(
      rec.escalatedReason || (shouldEscalate ? 'Flagged by n8n AI Agent for staff review.' : ''),
    )
      .trim()
      .slice(0, 500),
    suggestedFollowUp: String(rec.suggestedFollowUp || '').trim().slice(0, 400),
  };
}

function buildSystemInstruction(
  kb: NonNullable<z.infer<typeof aiChatSchema>['knowledgeBase']>,
): string {
  const servicesText =
    kb.services.length > 0
      ? kb.services
          .map((s) => `- ${s.name} (${s.duration}) — Price: ${s.priceLabel}. ${s.description}`)
          .join('\n')
      : '- No services configured yet. Escalate pricing and service questions to staff.';

  const hoursText =
    kb.businessHours.length > 0
      ? kb.businessHours
          .map((h) => `- ${h.day}: ${h.closed ? 'Closed' : `${h.open}–${h.close}`}`)
          .join('\n')
      : 'Business hours are not yet configured.';

  const faqsText =
    kb.faqs.length > 0
      ? kb.faqs.map((f) => `Q: ${f.question}\nA: ${f.answer}`).join('\n\n')
      : 'No FAQs configured.';

  return `You are ${kb.assistantName}, the AI customer support assistant for ${kb.businessName}.
Tone: ${kb.assistantTone}.

Business Description:
${kb.description || 'Service-based business.'}

Locations: ${kb.locations.join(', ') || 'Not specified'}
Default Timezone: ${kb.defaultTimezone}

Configured Services & Official Pricing:
${servicesText}

Business Hours:
${hoursText}

Booking Policy:
${kb.bookingPolicy || 'All submissions are appointment requests until confirmed by Google Calendar booking.'}

Cancellation Policy:
${kb.cancellationPolicy || 'Contact our team to reschedule or cancel.'}

Frequently Asked Questions:
${faqsText}

STRICT RULES (NEVER VIOLATE):
1. NEVER invent prices not listed above.
2. NEVER invent real-time calendar availability.
3. NEVER claim an appointment is confirmed without a calendar booking event.
4. Keep replies concise and helpful.`;
}

async function runBuiltinGeminiChat(
  parsed: z.infer<typeof aiChatSchema>,
  sessionId: string,
  latestMessage: string,
  history: Array<{ role: 'customer' | 'assistant' | 'staff'; text: string }>,
) {
  if (!ai) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        success: false,
        error: 'Built-in GEMINI_API_KEY is not configured on the server.',
      },
    };
  }

  const kb = parsed.knowledgeBase ?? {
    businessName: parsed.businessContext?.businessName || 'Meridian Advisory Services',
    description: '',
    locations: [],
    defaultTimezone: parsed.timezone || 'America/New_York',
    assistantName: 'Meridian Assistant',
    assistantTone: 'Professional, concise, and helpful',
    bookingPolicy: 'All submissions are appointment requests until confirmed.',
    cancellationPolicy: '',
    services: parsed.businessContext?.services || [],
    businessHours: [],
    faqs: [],
  };

  const transcript = [...history, { role: 'customer' as const, text: latestMessage }]
    .map(
      (m) =>
        `${m.role === 'customer' ? 'Customer' : m.role === 'staff' ? 'Staff' : 'Assistant'}: ${m.text}`,
    )
    .join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: buildSystemInstruction(kb),
      input: `Conversation so far:\n${transcript}\n\nRespond to the latest customer message following all business rules and return the required JSON object.`,
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: { type: 'string' },
            intent: { type: 'string' },
            readyToBook: { type: 'boolean' },
            shouldEscalate: { type: 'boolean' },
            escalatedReason: { type: 'string' },
            suggestedFollowUp: { type: 'string' },
          },
          required: [
            'reply',
            'intent',
            'readyToBook',
            'shouldEscalate',
            'escalatedReason',
            'suggestedFollowUp',
          ],
        },
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      return {
        statusCode: 502,
        body: { ok: false, success: false, error: 'Gemini returned an empty response.' },
      };
    }

    const result = JSON.parse(text) as {
      reply: string;
      intent: string;
      readyToBook: boolean;
      shouldEscalate: boolean;
      escalatedReason: string;
      suggestedFollowUp: string;
    };

    const body: NormalizedAiChatResult = {
      ok: true,
      success: true,
      provider: 'gemini-server',
      executionId: `gem_${Date.now()}`,
      httpStatus: 200,
      sessionId,
      leadId: parsed.leadId || '',
      reply: String(result.reply || '').slice(0, 4000),
      intent: String(result.intent || 'general_question').slice(0, 120),
      leadQualified: Boolean(result.readyToBook),
      appointmentRequested: false,
      bookingConfirmed: false,
      appointmentStatus: 'none',
      calendarEventId: '',
      calendarEventUrl: '',
      customer: {
        fullName: parsed.customer?.fullName || '',
        email: parsed.customer?.email || '',
        phone: parsed.customer?.phone || '',
        service: parsed.customer?.service || '',
        preferredDate: parsed.customer?.preferredDate || '',
        preferredTime: parsed.customer?.preferredTime || '',
        timezone: parsed.timezone || 'America/New_York',
      },
      nextAction: 'none',
      readyToBook: Boolean(result.readyToBook),
      shouldEscalate: Boolean(result.shouldEscalate),
      escalatedReason: String(result.escalatedReason || '').slice(0, 500),
      suggestedFollowUp: String(result.suggestedFollowUp || '').slice(0, 400),
    };

    return { statusCode: 200, body };
  } catch (err) {
    return {
      statusCode: 502,
      body: {
        ok: false,
        success: false,
        error: err instanceof Error ? err.message : 'Gemini request failed.',
      },
    };
  }
}

export async function runAiChat(parsed: z.infer<typeof aiChatSchema>) {
  const sessionId =
    parsed.sessionId || `sess_${crypto.randomBytes(8).toString('hex')}`;

  // Normalize message + conversationHistory across new and legacy shapes
  const legacyMessages = parsed.messages ?? [];
  let latestMessage = parsed.message?.trim() || '';
  let history: Array<{ role: 'customer' | 'assistant' | 'staff'; text: string }> = [];

  if (parsed.conversationHistory.length > 0) {
    history = parsed.conversationHistory
      .map((item) => ({
        role: item.role === 'user' ? ('customer' as const) : item.role,
        text: (item.text || item.content || '').trim(),
      }))
      .filter((item) => item.text.length > 0);
  } else if (legacyMessages.length > 1) {
    history = legacyMessages.slice(0, -1).map((m) => ({ role: m.role, text: m.text }));
  }

  if (!latestMessage && legacyMessages.length > 0) {
    latestMessage = legacyMessages[legacyMessages.length - 1].text;
  }

  if (!latestMessage) {
    return {
      statusCode: 400,
      body: { ok: false, success: false, error: 'Message cannot be empty.' },
    };
  }

  const clinicName =
    parsed.businessContext?.businessName ||
    parsed.knowledgeBase?.businessName ||
    'Meridian Desk';

  // Authoritative backend ownership gate: NEVER invoke AI while conversation is HUMAN-owned.
  const ownership = await checkAuthoritativeOwnership({
    sessionId,
    replyChannelId: parsed.replyChannelId || '',
    clientReportedMode: parsed.ownershipMode,
  });

  if (ownership.ownershipMode === 'HUMAN') {
    return {
      statusCode: 200,
      body: {
        ok: true,
        success: true,
        provider: 'human-handoff',
        sessionId,
        leadId: parsed.leadId || '',
        reply: '',
        intent: 'human_support',
        leadQualified: false,
        appointmentRequested: false,
        bookingConfirmed: false,
        appointmentStatus: 'none',
        calendarEventId: '',
        calendarEventUrl: '',
        customer: {
          fullName: parsed.customer?.fullName || '',
          email: parsed.customer?.email || '',
          phone: parsed.customer?.phone || '',
          service: parsed.customer?.service || '',
          preferredDate: parsed.customer?.preferredDate || '',
          preferredTime: parsed.customer?.preferredTime || '',
          timezone: parsed.timezone || parsed.knowledgeBase?.defaultTimezone || 'America/New_York',
        },
        nextAction: 'waiting_for_human_support',
        readyToBook: false,
        shouldEscalate: true,
        escalatedReason: 'Conversation is currently handled by human support.',
        suggestedFollowUp: '',
        ownershipMode: 'HUMAN',
        aiSuppressed: true,
        handoffTriggered: false,
        handoffCycleId: ownership.handoffCycleId,
        escalationCount: ownership.escalationCount,
        handoffStatus: ownership.handoffStatus || 'Waiting for human support',
      },
    };
  }

  // Explicit customer request for human support -> transition immediately without calling AI.
  if (detectHumanHandoffRequest(latestMessage)) {
    const handoff = await initiateHumanHandoff({
      sessionId,
      conversationId: parsed.conversationId || sessionId,
      replyChannelId: parsed.replyChannelId || '',
      clinicName,
      customerName: parsed.customer?.fullName || 'Website Visitor',
      customerEmail: parsed.customer?.email || '',
      customerPhone: parsed.customer?.phone || '',
      latestMessage,
      conversationHistory: [...history, { role: 'customer', text: latestMessage }],
      reason: 'Customer requested human support.',
    });

    return {
      statusCode: 200,
      body: {
        ok: true,
        success: true,
        provider: 'human-handoff',
        sessionId,
        leadId: parsed.leadId || '',
        reply: handoff.reply,
        intent: 'human_support_request',
        leadQualified: false,
        appointmentRequested: false,
        bookingConfirmed: false,
        appointmentStatus: 'none',
        calendarEventId: '',
        calendarEventUrl: '',
        customer: {
          fullName: parsed.customer?.fullName || '',
          email: parsed.customer?.email || '',
          phone: parsed.customer?.phone || '',
          service: parsed.customer?.service || '',
          preferredDate: parsed.customer?.preferredDate || '',
          preferredTime: parsed.customer?.preferredTime || '',
          timezone: parsed.timezone || parsed.knowledgeBase?.defaultTimezone || 'America/New_York',
        },
        nextAction: 'escalate_to_human',
        readyToBook: false,
        shouldEscalate: true,
        escalatedReason: 'Customer requested human support.',
        suggestedFollowUp: '',
        ownershipMode: 'HUMAN',
        aiSuppressed: false,
        handoffTriggered: handoff.handoffTriggered,
        handoffCycleId: handoff.handoffCycleId,
        escalationCount: handoff.escalationCount,
        handoffStatus: 'Waiting for human support',
        escalationEmail: handoff.emailDispatch,
      },
    };
  }

  if (parsed.provider === 'gemini-server') {
    const geminiOut = await runBuiltinGeminiChat(parsed, sessionId, latestMessage, history);
    if (geminiOut.statusCode === 200 && geminiOut.body && 'shouldEscalate' in geminiOut.body) {
      const postOwnership = await checkAuthoritativeOwnership({
        sessionId,
        replyChannelId: parsed.replyChannelId || '',
      });
      if (postOwnership.ownershipMode === 'HUMAN') {
        return {
          statusCode: 200,
          body: {
            ...geminiOut.body,
            reply: '',
            ownershipMode: 'HUMAN',
            aiSuppressed: true,
            handoffTriggered: false,
            handoffCycleId: postOwnership.handoffCycleId,
            escalationCount: postOwnership.escalationCount,
            handoffStatus: postOwnership.handoffStatus || 'Waiting for human support',
          },
        };
      }
      if (geminiOut.body.shouldEscalate) {
        const handoff = await initiateHumanHandoff({
          sessionId,
          conversationId: parsed.conversationId || sessionId,
          replyChannelId: parsed.replyChannelId || '',
          clinicName,
          customerName: parsed.customer?.fullName || 'Website Visitor',
          customerEmail: parsed.customer?.email || '',
          customerPhone: parsed.customer?.phone || '',
          latestMessage,
          conversationHistory: [...history, { role: 'customer', text: latestMessage }],
          reason: String(geminiOut.body.escalatedReason || 'AI escalated conversation to human support.'),
        });
        return {
          statusCode: 200,
          body: {
            ...geminiOut.body,
            reply: handoff.reply || geminiOut.body.reply,
            ownershipMode: 'HUMAN',
            aiSuppressed: false,
            handoffTriggered: handoff.handoffTriggered,
            handoffCycleId: handoff.handoffCycleId,
            escalationCount: handoff.escalationCount,
            handoffStatus: 'Waiting for human support',
            escalationEmail: handoff.emailDispatch,
          },
        };
      }
    }
    return geminiOut;
  }

  const n8nAgentUrl = getAiChatWebhookUrl();
  if (!n8nAgentUrl) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        success: false,
        provider: 'n8n',
        error: 'N8N_AI_CHAT_WEBHOOK_URL is not configured on the server.',
      },
    };
  }

  const inFlightKey = `${sessionId}::${latestMessage.toLowerCase()}`;
  if (inFlightRequests.has(inFlightKey)) {
    return {
      statusCode: 429,
      body: {
        ok: false,
        success: false,
        provider: 'n8n',
        error: 'This message is already being processed. Please wait for the current reply.',
      },
    };
  }

  const outgoingPayload = {
    sessionId,
    leadId: parsed.leadId || '',
    message: latestMessage,
    customer: {
      fullName: parsed.customer?.fullName || '',
      email: parsed.customer?.email || '',
      phone: parsed.customer?.phone || '',
      service: parsed.customer?.service || '',
    },
    timezone: parsed.timezone || parsed.knowledgeBase?.defaultTimezone || 'America/New_York',
    businessContext: {
      businessName:
        parsed.businessContext?.businessName ||
        parsed.knowledgeBase?.businessName ||
        'Meridian Advisory Services',
      services:
        parsed.businessContext?.services?.length
          ? parsed.businessContext.services
          : parsed.knowledgeBase?.services || [],
      appointmentDurationMinutes: parsed.businessContext?.appointmentDurationMinutes || 60,
    },
    conversationHistory: history.slice(-30).map((item) => ({
      role: item.role,
      text: item.text,
    })),
  };

  inFlightRequests.add(inFlightKey);
  try {
    const result = await postJsonWebhook(n8nAgentUrl, outgoingPayload, {
      timeoutMs: 25_000,
      maxRetries: 0, // Never retry AI Agent writes/booking actions automatically
      executionPrefix: 'ai',
    });

    if (!result.ok) {
      return {
        statusCode: result.httpStatus === 408 || result.httpStatus === 0 ? 504 : 502,
        body: {
          ok: false,
          success: false,
          provider: 'n8n',
          sessionId,
          executionId: result.executionId,
          httpStatus: result.httpStatus,
          error:
            result.errorDetails ||
            `The AI assistant webhook returned HTTP ${result.httpStatus}. Please try again shortly.`,
          errorDetails: result.errorDetails,
        },
      };
    }

    const normalized = normalizeN8nAgentResponse(
      result.parsedBody,
      sessionId,
      parsed.leadId || '',
      outgoingPayload.timezone,
      result.executionId,
      result.httpStatus,
      n8nAgentUrl,
    );

    if (!normalized) {
      return {
        statusCode: 502,
        body: {
          ok: false,
          success: false,
          provider: 'n8n',
          sessionId,
          executionId: result.executionId,
          httpStatus: result.httpStatus,
          error: 'The AI assistant returned an invalid or empty response format.',
          errorDetails: result.rawText ? result.rawText.slice(0, 400) : 'Empty response body',
        },
      };
    }

    // Race guard: if a staff/customer handoff switched ownership to HUMAN while AI was running,
    // discard the stale AI reply so it never interrupts a human-owned conversation.
    const postOwnership = await checkAuthoritativeOwnership({
      sessionId,
      replyChannelId: parsed.replyChannelId || '',
    });
    if (postOwnership.ownershipMode === 'HUMAN') {
      return {
        statusCode: 200,
        body: {
          ...normalized,
          reply: '',
          ownershipMode: 'HUMAN',
          aiSuppressed: true,
          handoffTriggered: false,
          handoffCycleId: postOwnership.handoffCycleId,
          escalationCount: postOwnership.escalationCount,
          handoffStatus: postOwnership.handoffStatus || 'Waiting for human support',
        },
      };
    }

    if (normalized.shouldEscalate) {
      const handoff = await initiateHumanHandoff({
        sessionId,
        conversationId: parsed.conversationId || sessionId,
        replyChannelId: parsed.replyChannelId || '',
        clinicName,
        customerName: normalized.customer.fullName || parsed.customer?.fullName || 'Website Visitor',
        customerEmail: normalized.customer.email || parsed.customer?.email || '',
        customerPhone: normalized.customer.phone || parsed.customer?.phone || '',
        latestMessage,
        conversationHistory: [...history, { role: 'customer', text: latestMessage }],
        reason: normalized.escalatedReason || 'AI escalated conversation to human support.',
      });

      return {
        statusCode: 200,
        body: {
          ...normalized,
          reply: handoff.reply || normalized.reply,
          ownershipMode: 'HUMAN',
          aiSuppressed: false,
          handoffTriggered: handoff.handoffTriggered,
          handoffCycleId: handoff.handoffCycleId,
          escalationCount: handoff.escalationCount,
          handoffStatus: 'Waiting for human support',
          escalationEmail: handoff.emailDispatch,
        },
      };
    }

    return {
      statusCode: 200,
      body: {
        ...normalized,
        ownershipMode: 'AI',
        aiSuppressed: false,
        handoffTriggered: false,
      },
    };
  } finally {
    inFlightRequests.delete(inFlightKey);
  }
}
