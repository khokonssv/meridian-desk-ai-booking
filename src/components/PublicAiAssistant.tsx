import { useState, useRef, useEffect } from 'react';
import {
  MessageSquare,
  Send,
  X,
  Loader2,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ExternalLink,
  RotateCcw,
  Bell,
  Ban,
} from 'lucide-react';
import {
  queueFollowupViaN8n,
  sendAiAgentMessage,
  stopFollowupViaN8n,
  type AiChatResponse,
} from '../lib/api';
import {
  createConversation,
  persistPublicIntakeBatch,
  recordAutomationLog,
  subscribeToLiveStaffReplies,
} from '../lib/dataService';
import {
  buildSlotIsoRange,
  generateId,
  isValidEmail,
  parseDurationMinutes,
} from '../lib/formatters';
import type { ChatMessage, PublicSettings } from '../types';

const SESSION_STORAGE_KEY = 'meridian_ai_assistant_session_v1';

export interface AssistantSyncPayload {
  leadId?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  service?: string;
  preferredDate?: string;
  preferredTime?: string;
  timezone?: string;
  followupConsent?: boolean;
  optedOut?: boolean;
  bookingConfirmed?: boolean;
  appointmentStatus?: string;
  calendarEventId?: string;
  calendarEventUrl?: string;
}

interface StoredSessionState {
  sessionId: string;
  replyChannelId: string;
  hasSyncedReplyChannel: boolean;
  leadId: string;
  savedConvId: string;
  persistedEventId: string;
  intent: string;
  leadQualified: boolean;
  appointmentRequested: boolean;
  bookingConfirmed: boolean;
  appointmentStatus: string;
  calendarEventId: string;
  calendarEventUrl: string;
  followupConsent: boolean;
  followupStatus: string;
  optedOut: boolean;
  nextAction: string;
  readyToBook: boolean;
  escalatedReason: string;
  messages: ChatMessage[];
}

interface Props {
  publicSettings: PublicSettings;
  leadId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  selectedService: string;
  preferredDate: string;
  preferredTime: string;
  timezone: string;
  followupConsent: boolean;
  bookingConfirmed: boolean;
  calendarEventId: string;
  calendarEventUrl: string;
  onSyncFromAssistant: (data: AssistantSyncPayload) => void;
  onSelectBookingIntent: () => void;
}

function createWelcomeMessage(assistantName: string): ChatMessage {
  return {
    id: generateId('msg'),
    role: 'assistant',
    text: `Hello, I'm ${assistantName}. I can answer questions about our services and hours, check live availability, help book your appointment, or manage follow-up preferences.`,
    timestamp: new Date().toISOString(),
  };
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function generateReplyChannelId(): string {
  const bytes = new Uint8Array(20);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return `rc_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function loadStoredSession(assistantName: string): StoredSessionState {
  const fallback: StoredSessionState = {
    sessionId: generateId('sess'),
    replyChannelId: generateReplyChannelId(),
    hasSyncedReplyChannel: false,
    leadId: '',
    savedConvId: '',
    persistedEventId: '',
    intent: '',
    leadQualified: false,
    appointmentRequested: false,
    bookingConfirmed: false,
    appointmentStatus: 'none',
    calendarEventId: '',
    calendarEventUrl: '',
    followupConsent: false,
    followupStatus: 'none',
    optedOut: false,
    nextAction: 'none',
    readyToBook: false,
    escalatedReason: '',
    messages: [createWelcomeMessage(assistantName)],
  };

  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredSessionState>;
    if (!parsed.sessionId || !Array.isArray(parsed.messages) || parsed.messages.length === 0) {
      return fallback;
    }
    const validChannel =
      typeof parsed.replyChannelId === 'string' && parsed.replyChannelId.length >= 32
        ? parsed.replyChannelId
        : generateReplyChannelId();
    return {
      ...fallback,
      ...parsed,
      replyChannelId: validChannel,
      hasSyncedReplyChannel: Boolean(parsed.replyChannelId && parsed.hasSyncedReplyChannel),
      bookingConfirmed: Boolean(parsed.bookingConfirmed && parsed.calendarEventId),
    };
  } catch {
    return fallback;
  }
}

export function PublicAiAssistant({
  publicSettings,
  leadId: propLeadId,
  customerName,
  customerEmail,
  customerPhone,
  selectedService,
  preferredDate,
  preferredTime,
  timezone,
  followupConsent: propFollowupConsent,
  bookingConfirmed: propBookingConfirmed,
  calendarEventId: propCalendarEventId,
  calendarEventUrl: propCalendarEventUrl,
  onSyncFromAssistant,
  onSelectBookingIntent,
}: Props) {
  const [open, setOpen] = useState(false);
  const [unreadStaffCount, setUnreadStaffCount] = useState(0);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState('');
  const [sessionState, setSessionState] = useState<StoredSessionState>(() =>
    loadStoredSession(publicSettings.assistantName),
  );

  const inFlightRef = useRef(false);
  const openRef = useRef(open);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    openRef.current = open;
    if (open) setUnreadStaffCount(0);
  }, [open]);

  const effectiveLeadId = propLeadId || sessionState.leadId;
  const effectiveBookingConfirmed = Boolean(
    (propBookingConfirmed && propCalendarEventId) ||
      (sessionState.bookingConfirmed && sessionState.calendarEventId),
  );
  const effectiveCalendarEventId = propCalendarEventId || sessionState.calendarEventId;
  const effectiveCalendarEventUrl = propCalendarEventUrl || sessionState.calendarEventUrl;
  const effectiveConsent = propFollowupConsent || sessionState.followupConsent;

  // Persist session in sessionStorage so refreshes keep the same conversation & sessionId
  useEffect(() => {
    try {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sessionState));
    } catch {
      // Ignore storage quota errors
    }
  }, [sessionState]);

  // Listen in real time for human staff replies pushed from the Staff Dashboard
  useEffect(() => {
    const channelId = sessionState.replyChannelId;
    if (!channelId || channelId.length < 32) return;

    return subscribeToLiveStaffReplies(channelId, (staffReplies) => {
      setSessionState((prev) => {
        const existingIds = new Set(prev.messages.map((m) => m.id));
        const incomingNew = staffReplies.filter((m) => !existingIds.has(m.id));
        if (incomingNew.length === 0) return prev;
        if (!openRef.current) {
          setUnreadStaffCount((c) => c + incomingNew.length);
        }
        return {
          ...prev,
          messages: [
            ...prev.messages,
            ...incomingNew.map((m) => ({
              id: m.id,
              role: 'staff' as const,
              text: m.text,
              timestamp: m.timestamp || new Date().toISOString(),
            })),
          ],
        };
      });
    });
  }, [sessionState.replyChannelId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [sessionState.messages, open, loading, sessionState.appointmentStatus, sessionState.bookingConfirmed]);

  function handleResetSession() {
    const fresh: StoredSessionState = {
      sessionId: generateId('sess'),
      replyChannelId: generateReplyChannelId(),
      hasSyncedReplyChannel: false,
      leadId: '',
      savedConvId: '',
      persistedEventId: '',
      intent: '',
      leadQualified: false,
      appointmentRequested: false,
      bookingConfirmed: false,
      appointmentStatus: 'none',
      calendarEventId: '',
      calendarEventUrl: '',
      followupConsent: false,
      followupStatus: 'none',
      optedOut: false,
      nextAction: 'none',
      readyToBook: false,
      escalatedReason: '',
      messages: [createWelcomeMessage(publicSettings.assistantName)],
    };
    setSessionState(fresh);
    setUnreadStaffCount(0);
    setError('');
    setInput('');
  }

  async function persistConversationSnapshot(
    updatedMessages: ChatMessage[],
    response: AiChatResponse,
    opts: {
      leadId: string;
      customerName: string;
      customerEmail: string;
      customerPhone: string;
      service: string;
      preferredDate: string;
      preferredTime: string;
      timezone: string;
      followupConsent: boolean;
      followupStatus: string;
      optedOut: boolean;
    },
  ): Promise<string> {
    const convId = generateId('conv');
    try {
      await createConversation({
        conversationId: convId,
        leadId: opts.leadId,
        customerName: opts.customerName || 'Website Visitor',
        customerEmail: opts.customerEmail || '',
        customerPhone: opts.customerPhone || '',
        service: opts.service || '',
        preferredDate: opts.preferredDate || '',
        preferredTime: opts.preferredTime || '',
        timezone: opts.timezone || publicSettings.defaultTimezone,
        sessionId: response.sessionId || sessionState.sessionId,
        messages: updatedMessages,
        intent: response.intent,
        readyToBook: response.readyToBook,
        shouldEscalate: response.shouldEscalate,
        escalatedReason: response.escalatedReason,
        leadQualified: response.leadQualified,
        appointmentRequested: response.appointmentRequested,
        bookingConfirmed: response.bookingConfirmed,
        appointmentStatus: response.appointmentStatus,
        calendarEventId: response.calendarEventId,
        calendarEventUrl: response.calendarEventUrl,
        nextAction: response.nextAction,
        followupConsent: opts.followupConsent,
        followupStatus: opts.followupStatus,
        optedOut: opts.optedOut,
        replyChannelId: sessionState.replyChannelId,
        status: response.shouldEscalate
          ? 'Escalated'
          : response.bookingConfirmed || response.leadQualified || response.readyToBook
            ? 'Qualified'
            : 'Active',
        source: 'booking-page-assistant',
      });
      return convId;
    } catch (saveErr) {
      console.warn('Conversation log save skipped:', saveErr);
      return '';
    }
  }

  async function sendTurn(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading || inFlightRef.current) return;

    inFlightRef.current = true;
    setError('');

    const userMsg: ChatMessage = {
      id: generateId('msg'),
      role: 'customer',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };

    const previousHistory = sessionState.messages;
    const nextMessages = [...previousHistory, userMsg];

    setSessionState((prev) => ({
      ...prev,
      messages: nextMessages,
    }));
    setInput('');
    setLoading(true);

    const activeServiceObj = publicSettings.services.find((s) => s.name === selectedService);
    const appointmentDurationMinutes = parseDurationMinutes(activeServiceObj?.duration || '60 min');

    try {
      const response = await sendAiAgentMessage({
        sessionId: sessionState.sessionId,
        leadId: effectiveLeadId,
        message: trimmed,
        customer: {
          fullName: customerName.trim(),
          email: customerEmail.trim(),
          phone: customerPhone.trim(),
          service: selectedService.trim(),
        },
        timezone: timezone || publicSettings.defaultTimezone || 'America/New_York',
        appointmentDurationMinutes,
        knowledgeBase: publicSettings,
        conversationHistory: previousHistory.map((m) => ({ role: m.role, text: m.text })),
      });

      const assistantMsg: ChatMessage = {
        id: generateId('msg'),
        role: 'assistant',
        text: response.reply,
        timestamp: new Date().toISOString(),
      };
      const updatedMessages = [...nextMessages, assistantMsg];

      const mergedLeadId = response.leadId || effectiveLeadId;
      const mergedName = response.customer.fullName || customerName.trim();
      const mergedEmail = response.customer.email || customerEmail.trim();
      const mergedPhone = response.customer.phone || customerPhone.trim();
      const mergedService = response.customer.service || selectedService;
      const mergedDate = response.customer.preferredDate || preferredDate;
      const mergedTime = response.customer.preferredTime || preferredTime;
      const mergedTz = response.customer.timezone || timezone || publicSettings.defaultTimezone;

      const isConfirmed = Boolean(response.bookingConfirmed && response.calendarEventId);
      const lowerAction = (response.nextAction || '').toLowerCase();
      const lowerIntent = (response.intent || '').toLowerCase();

      const agentIndicatedOptOut =
        lowerAction.includes('stop_followup') ||
        lowerAction.includes('opt_out') ||
        lowerIntent.includes('opt_out') ||
        lowerIntent.includes('unsubscribe');

      const agentIndicatedConsent =
        !agentIndicatedOptOut &&
        (lowerAction.includes('followup_consent_granted') ||
          lowerAction.includes('queue_followup'));

      let nextFollowupConsent = effectiveConsent || agentIndicatedConsent;
      let nextOptedOut = sessionState.optedOut || agentIndicatedOptOut || isConfirmed;
      let nextFollowupStatus = sessionState.followupStatus;

      // Sync extracted details up to the booking page form
      onSyncFromAssistant({
        ...(mergedLeadId ? { leadId: mergedLeadId } : {}),
        ...(response.customer.fullName ? { fullName: response.customer.fullName } : {}),
        ...(response.customer.email ? { email: response.customer.email } : {}),
        ...(response.customer.phone ? { phone: response.customer.phone } : {}),
        ...(response.customer.service ? { service: response.customer.service } : {}),
        ...(response.customer.preferredDate ? { preferredDate: response.customer.preferredDate } : {}),
        ...(response.customer.preferredTime ? { preferredTime: response.customer.preferredTime } : {}),
        ...(response.customer.timezone ? { timezone: response.customer.timezone } : {}),
        ...(agentIndicatedConsent ? { followupConsent: true } : {}),
        ...(nextOptedOut ? { optedOut: true } : {}),
        ...(isConfirmed
          ? {
              bookingConfirmed: true,
              appointmentStatus: 'confirmed',
              calendarEventId: response.calendarEventId,
              calendarEventUrl: response.calendarEventUrl,
            }
          : {}),
      });

      // Handle confirmed booking persistence + follow-up stop (once per calendarEventId)
      let persistedEventId = sessionState.persistedEventId;
      if (isConfirmed && response.calendarEventId !== sessionState.persistedEventId) {
        nextFollowupStatus = 'stopped';
        const finalLeadId = mergedLeadId || generateId('lead');

        if (finalLeadId) {
          await stopFollowupViaN8n({ leadId: finalLeadId, optedOut: true }).catch(() => null);
        }

        if (mergedName.length >= 2 && isValidEmail(mergedEmail)) {
          const range =
            mergedDate && mergedTime
              ? buildSlotIsoRange(mergedDate, mergedTime, mergedTz, appointmentDurationMinutes)
              : null;

          try {
            await persistPublicIntakeBatch({
              leadId: finalLeadId,
              fullName: mergedName,
              email: mergedEmail,
              phone: mergedPhone,
              service: mergedService || publicSettings.services[0]?.name || 'Consultation',
              message: `Booked via ${publicSettings.assistantName} (session ${response.sessionId}).`,
              preferredDate: mergedDate,
              preferredTime: mergedTime,
              timezone: mergedTz,
              startAt: range?.startAt || '',
              endAt: range?.endAt || '',
              source: 'ai-assistant',
              followupConsent: nextFollowupConsent,
              followupQueueStatus: 'stopped',
              followUpOptOut: true,
              leadStatus: 'Booked',
              calendarEventId: response.calendarEventId,
              calendarEventUrl: response.calendarEventUrl,
              bookingConfirmed: true,
              webhookResult: {
                ok: true,
                executionId: response.executionId || generateId('ai'),
                endpointType: 'production',
                endpointUrl: '',
                httpStatus: response.httpStatus || 200,
                crmSaved: false,
                acknowledgementEmailSent: false,
                leadId: finalLeadId,
                appointmentStatus: 'requested',
                bookingConfirmed: false,
                message: response.reply.slice(0, 500),
                errorDetails: '',
              },
            });
            persistedEventId = response.calendarEventId;
          } catch (persistErr) {
            console.warn('AI booking persistence skipped:', persistErr);
          }
        }
      } else if (agentIndicatedOptOut && mergedLeadId) {
        nextFollowupStatus = 'stopped';
        await stopFollowupViaN8n({ leadId: mergedLeadId, optedOut: true }).catch(() => null);
      } else if (response.executionId) {
        // Record real n8n AI Agent execution log for milestone actions (qualified/availability/booking)
        const isMilestone =
          response.leadQualified ||
          response.appointmentRequested ||
          response.appointmentStatus === 'available' ||
          response.appointmentStatus === 'unavailable' ||
          agentIndicatedOptOut;
        if (isMilestone) {
          void recordAutomationLog({
            executionId: response.executionId,
            workflowName: 'n8n Gemini AI Agent',
            leadId: mergedLeadId,
            status: response.success ? 'Success' : 'Failed',
            responseMessage: response.reply.slice(0, 400),
            errorDetails: response.errorDetails || '',
            payloadSummary: `Session ${response.sessionId} · intent=${response.intent} · status=${response.appointmentStatus}`,
            httpStatus: response.httpStatus || 200,
            endpointType: 'production',
          }).catch(() => {});
        }
      }

      // Save create-only conversation snapshot on first turn, reply-channel upgrade, staff reply follow-up, or milestone
      let savedConvId = sessionState.savedConvId;
      let hasSyncedReplyChannel = sessionState.hasSyncedReplyChannel;
      const hasStaffInThread = previousHistory.some((m) => m.role === 'staff');
      const shouldSnapshot =
        !savedConvId ||
        !hasSyncedReplyChannel ||
        hasStaffInThread ||
        (isConfirmed && !sessionState.bookingConfirmed) ||
        (response.leadQualified && !sessionState.leadQualified) ||
        (agentIndicatedOptOut && !sessionState.optedOut) ||
        (response.shouldEscalate && !sessionState.escalatedReason);

      if (shouldSnapshot) {
        const newConvId = await persistConversationSnapshot(updatedMessages, response, {
          leadId: mergedLeadId,
          customerName: mergedName,
          customerEmail: mergedEmail,
          customerPhone: mergedPhone,
          service: mergedService,
          preferredDate: mergedDate,
          preferredTime: mergedTime,
          timezone: mergedTz,
          followupConsent: nextFollowupConsent,
          followupStatus: nextFollowupStatus,
          optedOut: nextOptedOut,
        });
        if (newConvId) {
          savedConvId = newConvId;
          hasSyncedReplyChannel = true;
        }
      }

      setSessionState((prev) => ({
        ...prev,
        sessionId: response.sessionId || prev.sessionId,
        hasSyncedReplyChannel,
        leadId: mergedLeadId,
        savedConvId,
        persistedEventId,
        intent: response.intent,
        leadQualified: response.leadQualified || prev.leadQualified,
        appointmentRequested: response.appointmentRequested || prev.appointmentRequested,
        bookingConfirmed: isConfirmed || prev.bookingConfirmed,
        appointmentStatus: isConfirmed
          ? 'confirmed'
          : response.appointmentStatus || prev.appointmentStatus,
        calendarEventId: response.calendarEventId || prev.calendarEventId,
        calendarEventUrl: response.calendarEventUrl || prev.calendarEventUrl,
        followupConsent: nextFollowupConsent,
        followupStatus: nextFollowupStatus,
        optedOut: nextOptedOut,
        nextAction: response.nextAction || 'none',
        readyToBook: response.readyToBook,
        escalatedReason: response.shouldEscalate
          ? response.escalatedReason || 'Needs human staff review'
          : '',
        messages: updatedMessages,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach AI assistant.');
    } finally {
      setLoading(false);
      inFlightRef.current = false;
    }
  }

  async function handleFollowupConsentClick() {
    if (actionBusy || effectiveBookingConfirmed || sessionState.optedOut) return;
    setActionBusy(true);
    setError('');

    try {
      const canQueueNow =
        Boolean(effectiveLeadId) && isValidEmail(customerEmail) && customerName.trim().length >= 2;

      let nextStatus = 'consented';
      if (canQueueNow) {
        const res = await queueFollowupViaN8n({
          leadId: effectiveLeadId,
          email: customerEmail.trim(),
          firstName: customerName.trim().split(/\s+/)[0] || customerName.trim(),
          service: selectedService || publicSettings.services[0]?.name || 'Consultation',
          appointmentStatus: 'requested',
          followupConsent: true,
        });
        nextStatus = res.queued ? 'queued' : 'failed';
        void recordAutomationLog({
          executionId: res.executionId || generateId('exec'),
          workflowName: 'Appointment Follow-Up Queue (Assistant)',
          leadId: effectiveLeadId,
          status: res.queued ? 'Success' : 'Failed',
          responseMessage: res.message,
          errorDetails: res.errorDetails || '',
          payloadSummary: `Customer consented in session ${sessionState.sessionId}`,
          httpStatus: res.httpStatus,
          endpointType: 'production',
        }).catch(() => {});
      }

      onSyncFromAssistant({ followupConsent: true, optedOut: false });
      setSessionState((prev) => ({
        ...prev,
        followupConsent: true,
        followupStatus: nextStatus,
        messages: [
          ...prev.messages,
          {
            id: generateId('msg'),
            role: 'assistant',
            text:
              nextStatus === 'queued'
                ? 'Thank you! Follow-up reminders have been queued. They will stop automatically once your appointment is confirmed or if you opt out.'
                : 'Your follow-up consent has been noted. Once your appointment request is submitted with your contact details, reminders can be queued.',
            timestamp: new Date().toISOString(),
          },
        ],
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save follow-up consent.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleOptOutClick() {
    if (actionBusy || sessionState.optedOut) return;
    setActionBusy(true);
    setError('');

    try {
      if (effectiveLeadId) {
        const res = await stopFollowupViaN8n({ leadId: effectiveLeadId, optedOut: true });
        void recordAutomationLog({
          executionId: res.executionId || generateId('exec'),
          workflowName: 'Appointment Follow-Up Stop (Assistant)',
          leadId: effectiveLeadId,
          status: res.ok ? 'Success' : 'Failed',
          responseMessage: res.message,
          errorDetails: res.errorDetails || '',
          payloadSummary: `Customer opted out in session ${sessionState.sessionId}`,
          httpStatus: res.httpStatus,
          endpointType: 'production',
        }).catch(() => {});
      }

      onSyncFromAssistant({ followupConsent: false, optedOut: true });
      setSessionState((prev) => ({
        ...prev,
        followupConsent: false,
        followupStatus: 'stopped',
        optedOut: true,
        messages: [
          ...prev.messages,
          {
            id: generateId('msg'),
            role: 'assistant',
            text: 'You have been opted out of automated follow-ups. We will not send follow-up reminders for this session.',
            timestamp: new Date().toISOString(),
          },
        ],
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process opt-out request.');
    } finally {
      setActionBusy(false);
    }
  }

  const showConsentActions =
    !effectiveBookingConfirmed &&
    !sessionState.optedOut &&
    (sessionState.leadQualified ||
      sessionState.appointmentRequested ||
      sessionState.nextAction.toLowerCase().includes('consent') ||
      sessionState.nextAction.toLowerCase().includes('followup'));

  return (
    <>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2.5 px-4 py-3 bg-slate-900 text-white text-sm font-medium rounded-xl hover:bg-slate-800 transition-colors shadow-sm cursor-pointer"
        >
          <MessageSquare className="w-4 h-4" />
          <span>Ask {publicSettings.assistantName}</span>
          {unreadStaffCount > 0 ? (
            <span className="ml-0.5 inline-flex items-center justify-center min-w-5 h-5 px-1.5 text-[11px] font-semibold bg-emerald-500 text-white rounded-full">
              {unreadStaffCount}
            </span>
          ) : null}
        </button>
      ) : (
        <aside className="fixed bottom-5 right-5 z-40 w-[calc(100vw-2.5rem)] max-w-sm bg-white border border-slate-200 rounded-xl shadow-lg flex flex-col max-h-[580px]">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 truncate">
                {publicSettings.assistantName}
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {effectiveBookingConfirmed
                  ? 'Appointment confirmed'
                  : sessionState.intent
                    ? sessionState.intent.replace(/_/g, ' ')
                    : 'Availability & appointment assistant'}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleResetSession}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="Start new conversation"
                title="New conversation"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="Close assistant"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[240px]">
            {sessionState.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'customer' ? 'items-end' : 'items-start'}`}
              >
                {msg.role === 'staff' ? (
                  <span className="text-[11px] font-medium text-slate-500 mb-1 px-1">
                    Support Team
                  </span>
                ) : null}
                <div
                  className={`max-w-[85%] px-3.5 py-2.5 rounded-xl text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'customer'
                      ? 'bg-blue-600 text-white'
                      : msg.role === 'staff'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-800'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            ))}

            {loading ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 px-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Checking with booking assistant…
              </div>
            ) : null}

            {sessionState.escalatedReason ? (
              <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>Flagged for human staff review: {sessionState.escalatedReason}</span>
              </div>
            ) : null}

            {effectiveBookingConfirmed && effectiveCalendarEventId ? (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg space-y-1.5 text-xs text-emerald-900">
                <div className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  Appointment Confirmed
                </div>
                <p className="font-mono-data text-[11px] break-all">
                  Event ID: {effectiveCalendarEventId}
                </p>
                {effectiveCalendarEventUrl && isSafeHttpUrl(effectiveCalendarEventUrl) ? (
                  <a
                    href={effectiveCalendarEventUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-emerald-800 hover:underline pt-0.5"
                  >
                    Open Google Calendar Event
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ) : null}
              </div>
            ) : null}

            {!effectiveBookingConfirmed && sessionState.appointmentStatus === 'available' ? (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg space-y-2 text-xs text-emerald-900">
                <p className="font-medium">This time appears available (not yet confirmed).</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void sendTurn('Yes, please confirm and book that appointment.')}
                    className="px-2.5 py-1.5 bg-emerald-700 text-white rounded-md font-medium hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                  >
                    Confirm Booking
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void sendTurn('I would like to choose a different date and time.')}
                    className="px-2.5 py-1.5 border border-emerald-300 text-emerald-900 rounded-md font-medium hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                  >
                    Choose Another Time
                  </button>
                </div>
              </div>
            ) : null}

            {!effectiveBookingConfirmed && sessionState.appointmentStatus === 'unavailable' ? (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg space-y-2 text-xs text-red-900">
                <p className="font-medium">That time slot is unavailable.</p>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void sendTurn('What other times are available?')}
                  className="px-2.5 py-1.5 border border-red-300 text-red-900 rounded-md font-medium hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                >
                  Choose Another Time
                </button>
              </div>
            ) : null}

            {showConsentActions && !effectiveConsent ? (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs text-slate-700">
                <p className="font-medium text-slate-900">Follow-up reminders (optional)</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={actionBusy || loading}
                    onClick={() => void handleFollowupConsentClick()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-900 text-white rounded-md font-medium hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Bell className="w-3 h-3" />
                    Yes, send follow-ups
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy || loading}
                    onClick={() => void handleOptOutClick()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 text-slate-700 rounded-md font-medium hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                  >
                    <Ban className="w-3 h-3" />
                    No follow-ups
                  </button>
                </div>
              </div>
            ) : null}

            {sessionState.optedOut && !effectiveBookingConfirmed ? (
              <div className="p-2.5 bg-slate-100 border border-slate-200 rounded-lg text-[11px] text-slate-600">
                Follow-up reminders are opted out for this session.
              </div>
            ) : null}

            {!effectiveBookingConfirmed && sessionState.readyToBook ? (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSelectBookingIntent();
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5" />
                Open Appointment Booking Form
              </button>
            ) : null}

            {error ? (
              <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {error}
              </div>
            ) : null}
          </div>

          <div className="p-3 border-t border-slate-200">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendTurn(input);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about services, times, or booking…"
                maxLength={1000}
                className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
            <p className="text-[11px] text-slate-500 mt-2">
              Bookings are confirmed only with a Google Calendar event ID.
            </p>
          </div>
        </aside>
      )}
    </>
  );
}
