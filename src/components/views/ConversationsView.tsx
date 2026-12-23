import { useState } from 'react';
import { Send, Plus, Loader2, AlertTriangle, ExternalLink } from 'lucide-react';
import { sendAiChatMessage } from '../../lib/api';
import {
  createConversation,
  publishStaffLiveReply,
  updateConversation,
} from '../../lib/dataService';
import { formatDateTime, generateId, parseDurationMinutes } from '../../lib/formatters';
import { StatusLabel } from '../StatusLabel';
import type { ChatMessage, ConversationRecord, PublicSettings } from '../../types';

interface Props {
  conversations: ConversationRecord[];
  publicSettings: PublicSettings;
  geminiConfigured: boolean;
  n8nAiChatConfigured: boolean;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export function ConversationsView({
  conversations,
  publicSettings,
  geminiConfigured,
  n8nAiChatConfigured,
  onRefresh,
  onToast,
}: Props) {
  const [selectedId, setSelectedId] = useState<string>(conversations[0]?.conversationId || '');
  const [messageInput, setMessageInput] = useState('');
  const [mode, setMode] = useState<'simulate' | 'staff'>('simulate');
  const [sending, setSending] = useState(false);

  const active =
    conversations.find((c) => c.conversationId === selectedId) || conversations[0] || null;

  async function handleStartTestSession() {
    const convId = generateId('conv');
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
            text: `Hello, I'm ${publicSettings.assistantName}. Ask a sample customer question to test responses against your current business knowledge base.`,
            timestamp: new Date().toISOString(),
          },
        ],
        intent: 'Test Session',
        readyToBook: false,
        shouldEscalate: false,
        escalatedReason: '',
        status: 'Active',
        source: 'admin-simulator',
      });
      await onRefresh();
      setSelectedId(convId);
      onToast('success', 'New conversation started');
    } catch (err) {
      onToast('error', 'Failed to start conversation', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = messageInput.trim();
    if (!text || !active || sending) return;

    setSending(true);
    setMessageInput('');

    try {
      if (mode === 'staff') {
        const staffMsg: ChatMessage = {
          id: generateId('msg'),
          role: 'staff',
          text,
          timestamp: new Date().toISOString(),
        };
        const nextMessages = [...active.messages, staffMsg];
        await updateConversation(active.conversationId, {
          messages: nextMessages,
          shouldEscalate: false,
          status: 'Active',
        });

        if (active.replyChannelId && active.replyChannelId.length >= 32) {
          const allStaffMessages = nextMessages
            .filter((m) => m.role === 'staff')
            .map((m) => ({
              id: m.id,
              role: 'staff' as const,
              text: m.text,
              timestamp: m.timestamp,
            }));
          await publishStaffLiveReply(active.replyChannelId, allStaffMessages);
          onToast('success', 'Staff reply delivered', 'Sent to the customer’s live chat widget.');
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
          text,
          timestamp: new Date().toISOString(),
        };
        const updatedWithCustomer = [...active.messages, customerMsg];
        const serviceName = active.service || publicSettings.services[0]?.name || 'Consultation';
        const srvObj = publicSettings.services.find((s) => s.name === serviceName);
        const aiResult = await sendAiChatMessage(
          updatedWithCustomer.map((m) => ({ role: m.role, text: m.text })),
          publicSettings,
          {
            sessionId: active.sessionId || active.conversationId,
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
          text: aiResult.reply,
          timestamp: new Date().toISOString(),
        };
        const confirmed = Boolean(aiResult.bookingConfirmed && aiResult.calendarEventId);
        await updateConversation(active.conversationId, {
          messages: [...updatedWithCustomer, assistantMsg],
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
          shouldEscalate: aiResult.shouldEscalate,
          escalatedReason: aiResult.escalatedReason,
          leadQualified: aiResult.leadQualified,
          appointmentRequested: aiResult.appointmentRequested,
          bookingConfirmed: confirmed,
          appointmentStatus: confirmed ? 'confirmed' : aiResult.appointmentStatus,
          calendarEventId: aiResult.calendarEventId || active.calendarEventId || '',
          calendarEventUrl: aiResult.calendarEventUrl || active.calendarEventUrl || '',
          nextAction: aiResult.nextAction || 'none',
          status: aiResult.shouldEscalate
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
                return (
                  <button
                    key={conv.conversationId}
                    type="button"
                    onClick={() => setSelectedId(conv.conversationId)}
                    className={`w-full text-left p-4 transition-colors cursor-pointer ${
                      isSelected ? 'bg-slate-100' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {conv.customerName || 'Visitor'}
                      </p>
                      <StatusLabel status={conv.status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-1 truncate">
                      {conv.intent || 'Inquiry'} · {conv.messages.length} messages
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                      {formatDateTime(conv.updatedAt)}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Thread */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
          {!active ? (
            <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
              Select a conversation or start a test AI session to inspect responses.
            </div>
          ) : (
            <>
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900">{active.customerName}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {active.intent || 'General Inquiry'} ·{' '}
                    {active.bookingConfirmed
                      ? 'Booking confirmed'
                      : active.leadQualified || active.readyToBook
                        ? 'Qualified / Ready to book'
                        : 'Exploring'}{' '}
                    · <span className="capitalize">{active.source}</span>
                  </p>
                  <p className="text-[11px] font-mono-data text-slate-400 mt-1 break-all">
                    Session: {active.sessionId || active.conversationId}
                    {active.leadId ? ` · Lead: ${active.leadId}` : ''}
                    {active.appointmentStatus && active.appointmentStatus !== 'none'
                      ? ` · Appt: ${active.appointmentStatus}`
                      : ''}
                    {active.optedOut
                      ? ' · Follow-ups: Opted out'
                      : active.followupConsent
                        ? ` · Follow-ups: Consented${active.followupStatus ? ` (${active.followupStatus})` : ''}`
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
                <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setMode('simulate')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      mode === 'simulate' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Ask as Customer (AI)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('staff')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      mode === 'staff' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Staff Reply
                  </button>
                </div>
              </div>

              {active.shouldEscalate ? (
                <div className="mx-5 mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                  <span>
                    Escalated for human review:{' '}
                    {active.escalatedReason || 'Question requires staff confirmation.'}
                  </span>
                </div>
              ) : null}

              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {active.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === 'customer' ? 'items-start' : 'items-end'
                    }`}
                  >
                    <span className="text-[11px] text-slate-400 mb-1 capitalize">{msg.role}</span>
                    <div
                      className={`max-w-[80%] px-4 py-2.5 rounded-xl text-sm leading-relaxed whitespace-pre-wrap ${
                        msg.role === 'customer'
                          ? 'bg-slate-100 text-slate-900'
                          : msg.role === 'staff'
                            ? 'bg-slate-900 text-white'
                            : 'bg-blue-600 text-white'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                ))}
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
                      ? 'Type a customer question to trigger Gemini…'
                      : 'Write a human staff response…'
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
