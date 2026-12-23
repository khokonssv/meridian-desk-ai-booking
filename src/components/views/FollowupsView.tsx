import { useMemo, useState } from 'react';
import { Send, Plus, Ban, Loader2, X } from 'lucide-react';
import { FOLLOWUP_SEQUENCE_BLUEPRINT } from '../../data/defaultConfig';
import { queueFollowupViaN8n, stopFollowupViaN8n } from '../../lib/api';
import {
  createFollowup,
  recordAutomationLog,
  updateFollowup,
  updateLead,
} from '../../lib/dataService';
import { formatDateTime, generateId } from '../../lib/formatters';
import { StatusLabel } from '../StatusLabel';
import type { FollowupRecord, IntegrationStatus, LeadRecord } from '../../types';

interface Props {
  leads: LeadRecord[];
  followups: FollowupRecord[];
  integrationStatus: IntegrationStatus | null;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export function FollowupsView({
  leads,
  followups,
  integrationStatus,
  onRefresh,
  onToast,
}: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedLeadId, setSelectedLeadId] = useState(leads[0]?.leadId || '');
  const [stepLabel, setStepLabel] = useState('Manual Follow-Up');
  const [channel, setChannel] = useState<'Email' | 'Phone' | 'Manual Note'>('Email');
  const [scheduledAt, setScheduledAt] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');

  const leadsNeedingFollowup = useMemo(() => {
    return leads.filter((l) => !l.followUpOptOut && !['Booked', 'Lost'].includes(l.status));
  }, [leads]);

  async function handleCreateFollowup(e: React.FormEvent) {
    e.preventDefault();
    const lead = leads.find((l) => l.leadId === selectedLeadId);
    if (!lead || !message.trim()) {
      onToast('error', 'Select a lead and write a message');
      return;
    }
    setSaving(true);
    try {
      await createFollowup({
        followupId: generateId('flw'),
        leadId: lead.leadId,
        leadName: lead.fullName,
        leadEmail: lead.email,
        stepLabel: stepLabel.trim() || 'Manual Follow-Up',
        scheduledAt: scheduledAt || new Date().toISOString().slice(0, 16),
        status: 'Pending',
        channel,
        message: message.trim(),
        optOut: false,
        sentAt: '',
      });
      setModalOpen(false);
      setMessage('');
      onToast('success', 'Follow-up task saved');
      await onRefresh();
    } catch (err) {
      onToast('error', 'Failed to save follow-up', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function handleQueueLead(lead: LeadRecord) {
    if (lead.status === 'Booked') {
      onToast('error', 'Already confirmed', 'Follow-ups are never queued for confirmed bookings.');
      return;
    }
    if (!lead.followupConsent) {
      onToast('error', 'Consent required', 'Customer must explicitly consent before queueing follow-ups.');
      return;
    }
    setBusyId(lead.leadId);
    try {
      const res = await queueFollowupViaN8n({
        leadId: lead.leadId,
        email: lead.email,
        firstName: lead.fullName.split(/\s+/)[0] || lead.fullName,
        service: lead.service,
        appointmentStatus: 'requested',
        followupConsent: true,
      });

      await updateLead(lead.leadId, {
        followupQueueStatus: res.queued ? 'queued' : 'failed',
      });
      await recordAutomationLog({
        executionId: res.executionId || generateId('exec'),
        workflowName: 'Appointment Follow-Up Queue',
        leadId: lead.leadId,
        status: res.queued ? 'Success' : 'Failed',
        responseMessage: res.message,
        errorDetails: res.errorDetails || '',
        payloadSummary: `${lead.fullName} · ${lead.service}`,
        httpStatus: res.httpStatus,
        endpointType: 'production',
      });

      onToast(res.queued ? 'success' : 'error', res.message);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Queue failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId('');
    }
  }

  async function handleSendItem(item: FollowupRecord) {
    const lead = leads.find((l) => l.leadId === item.leadId);
    if (!lead) return;
    if (item.optOut || lead.followUpOptOut) {
      onToast('error', 'Lead opted out', 'Future follow-ups are stopped for this customer.');
      return;
    }
    if (lead.status === 'Booked') {
      onToast('error', 'Appointment booked', 'Never queue follow-ups after confirmation.');
      return;
    }
    if (!lead.followupConsent) {
      onToast('error', 'Consent required', 'Explicit customer consent is required before queueing.');
      return;
    }

    setBusyId(item.followupId);
    try {
      const result = await queueFollowupViaN8n({
        leadId: lead.leadId,
        email: lead.email,
        firstName: lead.fullName.split(/\s+/)[0] || lead.fullName,
        service: lead.service,
        appointmentStatus: 'requested',
        followupConsent: true,
      });

      await updateFollowup(item.followupId, {
        status: result.queued ? 'Scheduled' : 'Pending',
        sentAt: result.queued ? new Date().toISOString() : '',
      });
      await updateLead(lead.leadId, {
        followupQueueStatus: result.queued ? 'queued' : 'failed',
      });

      onToast(result.queued ? 'success' : 'error', result.message);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Send failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId('');
    }
  }

  async function handleStopFollowups(leadId: string, followupId?: string) {
    setBusyId(followupId || leadId);
    try {
      const res = await stopFollowupViaN8n({ leadId, optedOut: true });
      await updateLead(leadId, {
        followUpOptOut: true,
        followupQueueStatus: 'stopped',
      });
      if (followupId) {
        await updateFollowup(followupId, { status: 'Opted Out', optOut: true });
      }
      await recordAutomationLog({
        executionId: res.executionId || generateId('exec'),
        workflowName: 'Appointment Follow-Up Stop',
        leadId,
        status: res.ok ? 'Success' : 'Failed',
        responseMessage: res.message,
        errorDetails: res.errorDetails || '',
        payloadSummary: `Stopped automated follow-ups for ${leadId}`,
        httpStatus: res.httpStatus,
        endpointType: 'production',
      });
      onToast(res.stopped ? 'info' : 'error', res.message);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Action failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-700">
        Connected endpoints: <code className="font-mono">{integrationStatus?.n8nFollowupQueueUrl}</code>{' '}
        &amp; <code className="font-mono">{integrationStatus?.n8nFollowupStopUrl}</code>. Follow-ups are
        strictly blocked without explicit consent or once an appointment is confirmed.
      </div>

      {/* Sequence Blueprint */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Follow-Up Sequence Blueprint</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Automated n8n sequence controlled by consent and booking confirmation
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {FOLLOWUP_SEQUENCE_BLUEPRINT.map((step) => (
            <div key={step.step} className="border border-slate-200 rounded-lg p-4 space-y-1.5">
              <p className="text-xs text-slate-500">
                {step.step} · {step.timing}
              </p>
              <h3 className="text-sm font-semibold text-slate-900">{step.title}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">{step.description}</p>
              <p className="text-xs pt-1 font-medium text-emerald-700">Connected to n8n</p>
            </div>
          ))}
        </div>
      </div>

      {/* Active Lead Follow-up Queue */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Leads Follow-Up Status</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {leadsNeedingFollowup.length} non-booked active leads
            </p>
          </div>
          <button
            type="button"
            disabled={leads.length === 0}
            onClick={() => {
              setSelectedLeadId(leadsNeedingFollowup[0]?.leadId || leads[0]?.leadId || '');
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Follow-Up Note
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-3 px-5 font-medium">Lead</th>
                <th className="py-3 px-4 font-medium">Consent</th>
                <th className="py-3 px-4 font-medium">Queue Status</th>
                <th className="py-3 px-4 font-medium">Lead Status</th>
                <th className="py-3 px-5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {leads.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-xs text-slate-500">
                    No leads recorded yet.
                  </td>
                </tr>
              ) : (
                leads.map((lead) => (
                  <tr key={lead.leadId} className="hover:bg-slate-50">
                    <td className="py-3 px-5">
                      <p className="font-medium text-slate-900">{lead.fullName}</p>
                      <p className="text-xs text-slate-500">{lead.email}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      {lead.followupConsent ? 'Consented' : 'No consent'}
                    </td>
                    <td className="py-3 px-4 text-xs capitalize">
                      <StatusLabel
                        status={
                          lead.followUpOptOut
                            ? 'Opted Out'
                            : lead.followupQueueStatus === 'queued'
                              ? 'Scheduled'
                              : lead.followupQueueStatus === 'stopped'
                                ? 'Paused'
                                : lead.followupQueueStatus === 'failed'
                                  ? 'Failed'
                                  : 'Pending'
                        }
                      />
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={lead.status} />
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={
                            lead.followUpOptOut ||
                            lead.status === 'Booked' ||
                            !lead.followupConsent ||
                            busyId === lead.leadId
                          }
                          onClick={() => void handleQueueLead(lead)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-40 cursor-pointer"
                        >
                          {busyId === lead.leadId ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Send className="w-3 h-3" />
                          )}
                          Queue
                        </button>
                        <button
                          type="button"
                          disabled={lead.followUpOptOut || busyId === lead.leadId}
                          onClick={() => void handleStopFollowups(lead.leadId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-200 text-slate-700 rounded-md hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                        >
                          <Ban className="w-3 h-3" />
                          Stop
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Follow-up History */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Manual Follow-Up History</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-3 px-5 font-medium">Lead</th>
                <th className="py-3 px-4 font-medium">Step / Channel</th>
                <th className="py-3 px-4 font-medium">Scheduled</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {followups.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                    No manual follow-up tasks saved yet.
                  </td>
                </tr>
              ) : (
                followups.map((item) => (
                  <tr key={item.followupId} className="hover:bg-slate-50">
                    <td className="py-3 px-5">
                      <p className="font-medium text-slate-900">{item.leadName}</p>
                      <p className="text-xs text-slate-500">{item.leadEmail}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      {item.stepLabel} · {item.channel}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 tabular-nums">
                      {item.scheduledAt || formatDateTime(item.createdAt)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={item.status} />
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        disabled={item.optOut || busyId === item.followupId}
                        onClick={() => void handleSendItem(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-40 cursor-pointer"
                      >
                        Queue n8n
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-semibold text-slate-900">Create Follow-Up</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateFollowup} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Lead</label>
                <select
                  value={selectedLeadId}
                  onChange={(e) => setSelectedLeadId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {leads.map((l) => (
                    <option key={l.leadId} value={l.leadId}>
                      {l.fullName} ({l.email}){l.followUpOptOut ? ' — Opted Out' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Step Label</label>
                  <input
                    value={stepLabel}
                    onChange={(e) => setStepLabel(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Channel</label>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as 'Email' | 'Phone' | 'Manual Note')}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="Email">Email</option>
                    <option value="Phone">Phone</option>
                    <option value="Manual Note">Manual Note</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Scheduled Date / Time
                </label>
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Message *</label>
                <textarea
                  rows={4}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write the follow-up message…"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg cursor-pointer"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  Save Follow-Up
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
