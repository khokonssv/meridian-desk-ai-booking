import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MailWarning,
  Plus,
  Send,
  UserCheck,
} from 'lucide-react';
import {
  notifyStaffHandoffReply,
  returnConversationToAiViaApi,
  sendAiChatMessage,
} from '../../lib/api';
import {
  appendConversationMessage,
  createConversation,
  publishStaffLiveReply,
  subscribeToConversationMessages,
  subscribeToEscalationEvents,
  updateConversation,
} from '../../lib/dataService';
import { auth } from '../../lib/firebase';
import { formatDateTime, generateId, parseDurationMinutes } from '../../lib/formatters';
import { StatusLabel } from '../StatusLabel';
import type {
  ChatMessage,
  ConversationMessageRecord,
  ConversationRecord,
  EscalationEmailStatus,
  EscalationEventRecord,
  OwnershipMode,
  PublicSettings,
} from '../../types';

interface Props {
  conversations: ConversationRecord[];
  publicSettings: PublicSettings;
  geminiConfigured: boolean;
  n8nAiChatConfigured: boolean;
  currentStaffUser?: { uid: string; name: string; email: string } | null;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

function messageTimestampMs(value: unknown, fallbackIso?: string): number {
  if (typeof value === 'object' && value !== null) {
    if ('toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
      return (value as { toDate: () => Date }).toDate().getTime();
    }
    if ('seconds' in value && typeof (value as { seconds: number }).seconds === 'number') {
      return (value as { seconds: number }).seconds * 1000;
    }
  }
  if (fallbackIso) {
    const parsed = Date.parse(fallbackIso);
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

function emailStatusCopy(status?: EscalationEmailStatus): {
  label: string;
  tone: 'success' | 'warn' | 'error' | 'neutral';
} {
  switch (status) {
    case 'sent':
      return { label: 'Escalation email sent', tone: 'success' };
    case 'failed':
      return { label: 'Escalation email failed', tone: 'error' };
    case 'no_recipients':
      return { label: 'No recipient emails configured', tone: 'warn' };
    case 'unconfigured':
      return { label: 'Email webhook not configured', tone: 'warn' };
    case 'pending':
      return { label: 'Escalation email pending', tone: 'neutral' };
    default:
      return { label: '', tone: 'neutral' };
  }
}

export function ConversationsView({
  conversations,
  publicSettings,
  geminiConfigured,
  n8nAiChatConfigured,
  currentStaffUser,
  onRefresh,
  onToast,
}: Props) {
  const [selectedId, setSelectedId] = useState<string>(conversations[0]?.conversationId || '');
  const [messageInput, setMessageInput] = useState('');
  const [mode, setMode] = useState<'simulate' | 'staff'>('staff');
  const [sending, setSending] = useState(false);
  const [returningToAi, setReturningToAi] = useState(false);
  const [confirmReturnOpen, setConfirmReturnOpen] = useState(false);
  const [subMessages, setSubMessages] = useState<ConversationMessageRecord[]>([]);
  const [escalationEvents, setEscalationEvents] = useState<EscalationEventRecord[]>([]);
  const threadScrollRef = useRef<HTMLDivElement>(null);

  // Subscribe to escalation events so escalations on existing AI conversations surface immediately
  useEffect(() => {
    return subscribeToEscalationEvents((events) => {
      setEscalationEvents(events);
    });
  }, []);

  // Build map of newest escalation event per conversationId
  const latestEventByConv = useMemo(() => {
    const map = new Map<string, EscalationEventRecord>();
    for (const ev of escalationEvents) {
      if (!ev.conversationId) continue;
      const existing = map.get(ev.conversationId);
      if (!existing) {
        map.set(ev.conversationId, ev);
        continue;
      }
      if (messageTimestampMs(ev.createdAt) > messageTimestampMs(existing.createdAt)) {
        map.set(ev.conversationId, ev);
      }
    }
    return map;
  }, [escalationEvents]);

  function resolveOwnership(conv: ConversationRecord): {
    ownershipMode: OwnershipMode;
    handoffStatus: string;
    emailStatus: EscalationEmailStatus;
    emailError: string;
    escalationReason: string;
    escalationCount: number;
    cycleId: string;
    recipients: string[];
  } {
    const latestEv = latestEventByConv.get(conv.conversationId);
    const evTime = latestEv ? messageTimestampMs(latestEv.createdAt) : 0;
    const convUpdatedTime = messageTimestampMs(conv.updatedAt);

    // If a newer escalation event arrived than the conversation doc's last staff update,
    // treat it as actively HUMAN-owned (handles turn-2+ escalations & re-escalations after return).
    const eventIsNewerThanConv =
      Boolean(latestEv) &&
      latestEv?.handoffCycleId !== conv.currentHandoffCycleId &&
      evTime > convUpdatedTime;

    const ownershipMode: OwnershipMode = eventIsNewerThanConv
      ? 'HUMAN'
      : conv.ownershipMode === 'HUMAN' || conv.shouldEscalate || conv.status === 'Escalated'
        ? 'HUMAN'
        : 'AI';

    const handoffStatus =
      ownershipMode === 'HUMAN'
        ? conv.assignedSupportUserId && !eventIsNewerThanConv
          ? conv.handoffStatus || 'Human assigned'
          : 'Waiting for human support'
        : conv.handoffStatus || 'AI assistant active';

    const emailStatus: EscalationEmailStatus =
      (eventIsNewerThanConv ? latestEv?.emailStatus : conv.escalationEmailStatus) ||
      latestEv?.emailStatus ||
      'none';

    const emailError =
      (eventIsNewerThanConv ? latestEv?.error : conv.escalationEmailError) ||
      latestEv?.error ||
      '';

    const escalationReason =
      (eventIsNewerThanConv ? latestEv?.reason : conv.escalatedReason) ||
      latestEv?.reason ||
      '';

    const escalationCount = Math.max(
      conv.escalationCount || 0,
      latestEv?.escalationCount || 0,
      ownershipMode === 'HUMAN' ? 1 : 0,
    );

    const cycleId =
      (eventIsNewerThanConv ? latestEv?.handoffCycleId : conv.currentHandoffCycleId) ||
      latestEv?.handoffCycleId ||
      '';

    const recipients = latestEv?.recipients || [];

    return {
      ownershipMode,
      handoffStatus,
      emailStatus,
      emailError,
      escalationReason,
      escalationCount,
      cycleId,
      recipients,
    };
  }

  const active =
    conversations.find((c) => c.conversationId === selectedId) || conversations[0] || null;

  const activeMeta = active ? resolveOwnership(active) : null;

  // Real-time subscription to active conversation's structured messages subcollection
  useEffect(() => {
    setConfirmReturnOpen(false);
    setSubMessages([]);
    if (!active?.conversationId) return;
    return subscribeToConversationMessages(active.conversationId, (rows) => {
      setSubMessages(rows);
    });
  }, [active?.conversationId]);

  // Default to Staff Reply when opening a HUMAN-owned conversation
  useEffect(() => {
    if (!activeMeta) return;
    if (activeMeta.ownershipMode === 'HUMAN') {
      setMode('staff');
    }
  }, [active?.conversationId, activeMeta?.ownershipMode]);

  // Merge base conversation messages array with live structured subcollection messages
  const mergedMessages = useMemo<ChatMessage[]>(() => {
    if (!active) return [];
    const byId = new Map<string, ChatMessage>();
    for (const m of active.messages || []) {
      byId.set(m.id, {
        ...m,
        senderType:
          m.senderType ||
          (m.role === 'customer' ? 'CUSTOMER' : m.role === 'staff' ? 'HUMAN' : 'AI'),
      });
    }
    for (const sub of subMessages) {
      if (byId.has(sub.messageId)) continue;
      const role: ChatMessage['role'] =
        sub.senderType === 'CUSTOMER'
          ? 'customer'
          : sub.senderType === 'HUMAN'
            ? 'staff'
            : 'assistant';
      const tsMs = messageTimestampMs(sub.createdAt);
      byId.set(sub.messageId, {
        id: sub.messageId,
        role,
        senderType: sub.senderType,
        senderId: sub.senderId,
        senderName: sub.senderName,
        text: sub.message,
        timestamp: tsMs ? new Date(tsMs).toISOString() : new Date().toISOString(),
      });
    }
    return Array.from(byId.values()).sort((a, b) => {
      const tA = messageTimestampMs(a.timestamp);
      const tB = messageTimestampMs(b.timestamp);
      if (tA && tB && tA !== tB) return tA - tB;
      return 0;
    });
  }, [active, subMessages]);

  useEffect(() => {
    if (threadScrollRef.current) {
      threadScrollRef.current.scrollTop = threadScrollRef.current.scrollHeight;
    }
  }, [mergedMessages.length, active?.conversationId]);

  async function handleStartTestSession() {
    const convId = generateId('conv');
    const nowIso = new Date().toISOString();
    try {
      await createConversation({
        conversationId: convId,
        leadId: '',
        customerName: 'AI Simulator Session',
        customerEmail: '',
        messages: [
          {
            id: generateId('msg'),
            role: 'assistant',
            senderType: 'AI',
            senderName: publicSettings.assistantName,
            text: `Hello, I'm ${publicSettings.assistantName}. Ask a sample customer question to test responses against your current business knowledge base.`,
            timestamp: nowIso,
          },
        ],
        intent: 'Test Session',
        readyToBook: false,
        shouldEscalate: false,
        escalatedReason: '',
        ownershipMode: 'AI',
        handoffStatus: 'AI assistant active',
        escalationCount: 0,
        lastMessageAt: nowIso,
        status: 'Active',
        source: 'admin-simulator',
      });
      await onRefresh();
      setSelectedId(convId);
      setMode('simulate');
      onToast('success', 'New conversation started');
    } catch (err) {
      onToast('error', 'Failed to start conversation', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleReturnToAi() {
    if (!active || returningToAi) return;
    setReturningToAi(true);
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      if (token) {
        await returnConversationToAiViaApi(
          {
            conversationId: active.conversationId,
            sessionId: active.sessionId || active.conversationId,
            replyChannelId: active.replyChannelId || '',
          },
          token,
        ).catch((err) => {
          console.warn('Server return-to-AI sync warning:', err);
        });
      }

      const nowIso = new Date().toISOString();
      await updateConversation(active.conversationId, {
        messages: mergedMessages,
        ownershipMode: 'AI',
        assignedSupportUserId: '',
        assignedSupportName: '',
        handoffStatus: 'AI assistant active',
        currentHandoffCycleId: '',
        shouldEscalate: false,
        status: active.bookingConfirmed || active.leadQualified || active.readyToBook ? 'Qualified' : 'Active',
        lastMessageAt: nowIso,
      });

      if (active.replyChannelId && active.replyChannelId.length >= 32) {
        const allStaffMessages = mergedMessages
          .filter((m) => m.role === 'staff')
          .map((m) => ({
            id: m.id,
            role: 'staff' as const,
            text: m.text,
            timestamp: m.timestamp,
            ...(m.senderName ? { senderName: m.senderName } : {}),
          }));
        await publishStaffLiveReply(active.replyChannelId, allStaffMessages, {
          ownershipMode: 'AI',
          handoffStatus: 'AI assistant active',
          conversationId: active.conversationId,
          sessionId: active.sessionId || active.conversationId,
          handoffCycleId: '',
          escalationCount: activeMeta?.escalationCount || 0,
        });
      }

      setConfirmReturnOpen(false);
      onToast(
        'success',
        'Returned to AI Assistant',
        'Full conversation history and session ID are preserved for the AI assistant.',
      );
      await onRefresh();
    } catch (err) {
      onToast(
        'error',
        'Could not return to AI Assistant',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setReturningToAi(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = messageInput.trim();
    if (!text || !active || !activeMeta || sending) return;

    // Never allow simulator AI call while HUMAN owns the conversation
    if (mode === 'simulate' && activeMeta.ownershipMode === 'HUMAN') {
      onToast(
        'info',
        'AI is paused',
        'This conversation is owned by Human Support. Send a Staff Reply or click Return to AI Assistant first.',
      );
      return;
    }

    setSending(true);
    setMessageInput('');

    const nowIso = new Date().toISOString();
    const staffUid = currentStaffUser?.uid || auth.currentUser?.uid || 'staff';
    const staffName =
      currentStaffUser?.name || auth.currentUser?.displayName || auth.currentUser?.email || 'Human Support';

    try {
      if (mode === 'staff') {
        const staffMsg: ChatMessage = {
          id: generateId('msg'),
          role: 'staff',
          senderType: 'HUMAN',
          senderId: staffUid,
          senderName: staffName,
          text,
          timestamp: nowIso,
        };
        const nextMessages = [...mergedMessages, staffMsg];
        const sessionId = active.sessionId || active.conversationId;

        const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
        if (token) {
          await notifyStaffHandoffReply(
            {
              conversationId: active.conversationId,
              sessionId,
              replyChannelId: active.replyChannelId || '',
              message: text,
            },
            token,
          ).catch((err) => {
            console.warn('Server staff-reply notification warning:', err);
          });
        }

        await appendConversationMessage({
          messageId: staffMsg.id,
          conversationId: active.conversationId,
          sessionId,
          senderType: 'HUMAN',
          senderId: staffUid,
          senderName: staffName,
          message: text,
          replyChannelId: active.replyChannelId || undefined,
          handoffCycleId: activeMeta.cycleId || undefined,
        }).catch(() => {});

        await updateConversation(active.conversationId, {
          messages: nextMessages,
          ownershipMode: 'HUMAN',
          assignedSupportUserId: staffUid,
          assignedSupportName: staffName,
          handoffStatus: 'Human assigned',
          shouldEscalate: true,
          status: 'Escalated',
          lastMessageAt: nowIso,
          ...(activeMeta.cycleId ? { currentHandoffCycleId: activeMeta.cycleId } : {}),
          ...(activeMeta.escalationCount ? { escalationCount: activeMeta.escalationCount } : {}),
        });

        if (active.replyChannelId && active.replyChannelId.length >= 32) {
          const allStaffMessages = nextMessages
            .filter((m) => m.role === 'staff')
            .map((m) => ({
              id: m.id,
              role: 'staff' as const,
              text: m.text,
              timestamp: m.timestamp,
              senderName: m.senderName || staffName,
            }));
          await publishStaffLiveReply(active.replyChannelId, allStaffMessages, {
            ownershipMode: 'HUMAN',
            handoffStatus: 'Human assigned',
            conversationId: active.conversationId,
            sessionId,
            handoffCycleId: activeMeta.cycleId,
            escalationCount: activeMeta.escalationCount || 1,
            assignedSupportName: staffName,
          });
          onToast('success', 'Human reply delivered', 'Sent to the customer’s live chat widget.');
        } else {
          onToast(
            'info',
            'Reply saved to conversation',
            'This older chat started before live staff reply sync was enabled.',
          );
        }
        await onRefresh();
      } else {
        const customerMsg: ChatMessage = {
          id: generateId('msg'),
          role: 'customer',
          senderType: 'CUSTOMER',
          senderName: active.customerName || 'Visitor',
          text,
          timestamp: nowIso,
        };
        const updatedWithCustomer = [...mergedMessages, customerMsg];
        const serviceName = active.service || publicSettings.services[0]?.name || 'Consultation';
        const srvObj = publicSettings.services.find((s) => s.name === serviceName);
        const aiResult = await sendAiChatMessage(
          updatedWithCustomer.map((m) => ({ role: m.role, text: m.text })),
          publicSettings,
          {
            sessionId: active.sessionId || active.conversationId,
            conversationId: active.conversationId,
            replyChannelId: active.replyChannelId || '',
            ownershipMode: 'AI',
            leadId: active.leadId || '',
            customer: {
              fullName: active.customerName || '',
              email: active.customerEmail || '',
              phone: active.customerPhone || '',
              service: serviceName,
            },
            timezone: active.timezone || publicSettings.defaultTimezone || 'America/New_York',
            appointmentDurationMinutes: parseDurationMinutes(srvObj?.duration || '60 min'),
          },
        );
        const assistantMsg: ChatMessage = {
          id: generateId('msg'),
          role: 'assistant',
          senderType: 'AI',
          senderName: publicSettings.assistantName,
          text: aiResult.reply,
          timestamp: new Date().toISOString(),
        };
        const finalMessages = aiResult.reply
          ? [...updatedWithCustomer, assistantMsg]
          : updatedWithCustomer;
        const confirmed = Boolean(aiResult.bookingConfirmed && aiResult.calendarEventId);
        const transitionedToHuman = aiResult.ownershipMode === 'HUMAN' || aiResult.shouldEscalate;

        await updateConversation(active.conversationId, {
          messages: finalMessages,
          sessionId: aiResult.sessionId || active.sessionId || active.conversationId,
          leadId: aiResult.leadId || active.leadId || '',
          customerName: aiResult.customer.fullName || active.customerName,
          customerEmail: aiResult.customer.email || active.customerEmail,
          customerPhone: aiResult.customer.phone || active.customerPhone || '',
          service: aiResult.customer.service || active.service || '',
          preferredDate: aiResult.customer.preferredDate || active.preferredDate || '',
          preferredTime: aiResult.customer.preferredTime || active.preferredTime || '',
          timezone: aiResult.customer.timezone || active.timezone || publicSettings.defaultTimezone,
          intent: aiResult.intent,
          readyToBook: aiResult.readyToBook,
          shouldEscalate: transitionedToHuman,
          escalatedReason: aiResult.escalatedReason,
          leadQualified: aiResult.leadQualified,
          appointmentRequested: aiResult.appointmentRequested,
          bookingConfirmed: confirmed,
          appointmentStatus: confirmed ? 'confirmed' : aiResult.appointmentStatus,
          calendarEventId: aiResult.calendarEventId || active.calendarEventId || '',
          calendarEventUrl: aiResult.calendarEventUrl || active.calendarEventUrl || '',
          nextAction: aiResult.nextAction || 'none',
          ownershipMode: transitionedToHuman ? 'HUMAN' : 'AI',
          handoffStatus: transitionedToHuman ? 'Waiting for human support' : 'AI assistant active',
          lastMessageAt: new Date().toISOString(),
          ...(aiResult.handoffCycleId ? { currentHandoffCycleId: aiResult.handoffCycleId } : {}),
          ...(typeof aiResult.escalationCount === 'number'
            ? { escalationCount: aiResult.escalationCount }
            : {}),
          ...(aiResult.escalationEmail
            ? {
                escalationEmailStatus: aiResult.escalationEmail.emailStatus,
                escalationEmailError: aiResult.escalationEmail.error,
                lastEscalationEventId: aiResult.escalationEmail.eventId,
                lastEscalationAt: aiResult.escalationEmail.createdAt,
              }
            : {}),
          status: transitionedToHuman
            ? 'Escalated'
            : confirmed || aiResult.leadQualified || aiResult.readyToBook
              ? 'Qualified'
              : 'Active',
        });
        await onRefresh();
      }
    } catch (err) {
      onToast('error', 'Message failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSending(false);
    }
  }

  const emailBadge = activeMeta ? emailStatusCopy(activeMeta.emailStatus) : { label: '', tone: 'neutral' as const };

  return (
    <div className="space-y-4">
      {!n8nAiChatConfigured && !geminiConfigured ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900">
          Neither the n8n AI Agent webhook (<code className="font-mono">N8N_AI_CHAT_WEBHOOK_URL</code>) nor{' '}
          <code className="font-mono">GEMINI_API_KEY</code> is configured on the server.
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[580px]">
        {/* Left List */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Conversations</h2>
            <button
              type="button"
              onClick={() => void handleStartTestSession()}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Test AI Chat
            </button>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {conversations.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-xs text-slate-500">No AI conversations logged yet.</p>
                <button
                  type="button"
                  onClick={() => void handleStartTestSession()}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg cursor-pointer"
                >
                  Start Test Conversation
                </button>
              </div>
            ) : (
              conversations.map((conv) => {
                const isSelected = active?.conversationId === conv.conversationId;
                const meta = resolveOwnership(conv);
                const isHuman = meta.ownershipMode === 'HUMAN';
                return (
                  <button
                    key={conv.conversationId}
                    type="button"
                    onClick={() => setSelectedId(conv.conversationId)}
                    className={`w-full text-left p-4 transition-colors cursor-pointer border-l-2 ${
                      isHuman
                        ? isSelected
                          ? 'bg-amber-50/90 border-l-amber-500'
                          : 'bg-amber-50/40 hover:bg-amber-50/70 border-l-amber-400'
                        : isSelected
                          ? 'bg-slate-100 border-l-blue-600'
                          : 'hover:bg-slate-50 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {conv.customerName || 'Visitor'}
                      </p>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide shrink-0 ${
                          isHuman ? 'text-amber-800' : 'text-slate-500'
                        }`}
                      >
                        {isHuman ? (
                          <UserCheck className="w-3 h-3 text-amber-600" />
                        ) : (
                          <Bot className="w-3 h-3 text-slate-400" />
                        )}
                        {meta.ownershipMode}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <p className="text-xs text-slate-600 truncate">
                        {isHuman ? meta.handoffStatus : conv.intent || 'Inquiry'}
                      </p>
                      <StatusLabel status={isHuman ? 'Escalated' : conv.status} />
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                      {conv.messages.length} msgs · {formatDateTime(conv.updatedAt)}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Thread */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
          {!active || !activeMeta ? (
            <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
              Select a conversation or start a test AI session to inspect responses.
            </div>
          ) : (
            <>
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {active.customerName || 'Website Visitor'}
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border ${
                        activeMeta.ownershipMode === 'HUMAN'
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      {activeMeta.ownershipMode === 'HUMAN' ? (
                        <UserCheck className="w-3 h-3 text-amber-600" />
                      ) : (
                        <Bot className="w-3 h-3 text-slate-500" />
                      )}
                      {activeMeta.ownershipMode === 'HUMAN'
                        ? `HUMAN · ${activeMeta.handoffStatus}`
                        : 'AI Assistant Active'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {active.intent || 'General Inquiry'} ·{' '}
                    {active.bookingConfirmed
                      ? 'Booking confirmed'
                      : active.leadQualified || active.readyToBook
                        ? 'Qualified / Ready to book'
                        : 'Exploring'}{' '}
                    · <span className="capitalize">{active.source}</span>
                    {activeMeta.escalationCount > 0
                      ? ` · Escalations: ${activeMeta.escalationCount}`
                      : ''}
                  </p>
                  <p className="text-[11px] font-mono-data text-slate-400 mt-1 break-all">
                    Session: {active.sessionId || active.conversationId}
                    {active.leadId ? ` · Lead: ${active.leadId}` : ''}
                    {active.assignedSupportName ? ` · Assigned: ${active.assignedSupportName}` : ''}
                    {active.appointmentStatus && active.appointmentStatus !== 'none'
                      ? ` · Appt: ${active.appointmentStatus}`
                      : ''}
                  </p>
                  {active.bookingConfirmed && active.calendarEventId ? (
                    <div className="mt-1.5 inline-flex items-center gap-2 text-[11px] text-emerald-700 font-medium">
                      <span>Calendar Event: {active.calendarEventId}</span>
                      {active.calendarEventUrl ? (
                        <a
                          href={active.calendarEventUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 hover:underline"
                        >
                          Open <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeMeta.ownershipMode === 'HUMAN' ? (
                    <button
                      type="button"
                      disabled={returningToAi}
                      onClick={() => setConfirmReturnOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                    >
                      <Bot className="w-3.5 h-3.5 text-blue-600" />
                      Return to AI Assistant
                    </button>
                  ) : null}
                  <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setMode('staff')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        mode === 'staff' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Human Support Reply
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('simulate')}
                      disabled={activeMeta.ownershipMode === 'HUMAN'}
                      title={
                        activeMeta.ownershipMode === 'HUMAN'
                          ? 'AI is paused while Human Support owns this conversation'
                          : 'Test AI response as customer'
                      }
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        mode === 'simulate' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Ask as Customer (AI)
                    </button>
                  </div>
                </div>
              </div>

              {confirmReturnOpen ? (
                <div className="mx-5 mt-4 p-3.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="text-slate-700">
                    <p className="font-semibold text-slate-900">
                      Return this conversation to AI Assistant?
                    </p>
                    <p className="mt-0.5">
                      The full conversation history (including human replies) and session ID will be preserved so AI resumes with full context on the customer’s next message.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmReturnOpen(false)}
                      disabled={returningToAi}
                      className="px-3 py-1.5 border border-slate-300 bg-white text-slate-700 rounded-md font-medium hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReturnToAi()}
                      disabled={returningToAi}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                    >
                      {returningToAi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                      Confirm Return to AI
                    </button>
                  </div>
                </div>
              ) : null}

              {activeMeta.ownershipMode === 'HUMAN' ? (
                <div className="mx-5 mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg space-y-1.5 text-xs text-amber-900">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-medium">
                        AI Assistant is paused — {activeMeta.handoffStatus}
                      </p>
                      {activeMeta.escalationReason ? (
                        <p className="text-amber-800">{activeMeta.escalationReason}</p>
                      ) : null}
                    </div>
                  </div>
                  {emailBadge.label ? (
                    <div className="flex flex-wrap items-center gap-1.5 pl-6 text-[11px]">
                      {emailBadge.tone === 'success' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <MailWarning
                          className={`w-3.5 h-3.5 ${
                            emailBadge.tone === 'error' ? 'text-red-700' : 'text-amber-700'
                          }`}
                        />
                      )}
                      <span
                        className={
                          emailBadge.tone === 'success'
                            ? 'text-emerald-800 font-medium'
                            : emailBadge.tone === 'error'
                              ? 'text-red-800 font-medium'
                              : 'text-amber-800 font-medium'
                        }
                      >
                        {emailBadge.label}
                        {activeMeta.recipients.length > 0
                          ? ` (${activeMeta.recipients.join(', ')})`
                          : ''}
                      </span>
                      {activeMeta.emailError ? (
                        <span className="text-red-700">· {activeMeta.emailError}</span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div ref={threadScrollRef} className="flex-1 overflow-y-auto p-5 space-y-3">
                {mergedMessages.map((msg) => {
                  const senderType =
                    msg.senderType ||
                    (msg.role === 'customer' ? 'CUSTOMER' : msg.role === 'staff' ? 'HUMAN' : 'AI');
                  const label =
                    senderType === 'CUSTOMER'
                      ? msg.senderName || active.customerName || 'Customer'
                      : senderType === 'HUMAN'
                        ? `Human Support${msg.senderName ? ` · ${msg.senderName}` : ''}`
                        : `AI Assistant${msg.senderName ? ` · ${msg.senderName}` : ''}`;
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        senderType === 'CUSTOMER' ? 'items-start' : 'items-end'
                      }`}
                    >
                      <span className="text-[11px] text-slate-500 mb-1 flex items-center gap-1.5">
                        <span className="font-medium">{label}</span>
                        {msg.timestamp ? (
                          <span className="text-slate-400 tabular-nums">
                            · {formatDateTime(msg.timestamp)}
                          </span>
                        ) : null}
                      </span>
                      <div
                        className={`max-w-[80%] px-4 py-2.5 rounded-xl text-sm leading-relaxed whitespace-pre-wrap ${
                          senderType === 'CUSTOMER'
                            ? 'bg-slate-100 text-slate-900'
                            : senderType === 'HUMAN'
                              ? 'bg-slate-900 text-white'
                              : 'bg-blue-600 text-white'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  );
                })}
              </div>

              {mode === 'staff' && (!active.replyChannelId || active.replyChannelId.length < 32) ? (
                <div className="mx-5 mt-3 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-600">
                  Note: This older conversation started before live staff reply sync was enabled.
                  Staff replies are saved here, and new customer chats receive them in real time.
                </div>
              ) : null}

              <form onSubmit={handleSend} className="p-4 border-t border-slate-200 flex gap-2">
                <input
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  placeholder={
                    mode === 'simulate'
                      ? 'Type a customer question to trigger AI…'
                      : 'Write a human support reply to the customer…'
                  }
                  className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <button
                  type="submit"
                  disabled={sending || !messageInput.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  Send
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
