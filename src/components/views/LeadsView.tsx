import { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  X,
  Send,
  Trash2,
  Loader2,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import { PREFERRED_TIME_SLOTS, TIMEZONE_OPTIONS } from '../../data/defaultConfig';
import { queueFollowupViaN8n, stopFollowupViaN8n, submitLeadToN8n } from '../../lib/api';
import {
  createManualLead,
  deleteLead,
  recordAutomationLog,
  updateLead,
} from '../../lib/dataService';
import {
  formatDateTime,
  formatIsoDateDisplay,
  generateId,
  isValidEmail,
  toMillis,
} from '../../lib/formatters';
import { StatusLabel } from '../StatusLabel';
import type {
  AppointmentRecord,
  DoctorRecord,
  LeadRecord,
  LeadStatus,
  PublicSettings,
  UserRole,
  WebhookMode,
} from '../../types';

const STATUS_OPTIONS: LeadStatus[] = [
  'New',
  'Contacted',
  'Qualified',
  'Appointment Requested',
  'Booked',
  'Lost',
];

interface Props {
  leads: LeadRecord[];
  appointments: AppointmentRecord[];
  doctors: DoctorRecord[];
  publicSettings: PublicSettings;
  n8nMode: WebhookMode;
  userRole: UserRole;
  showAddModalSignal: number;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export function LeadsView({
  leads,
  appointments,
  doctors,
  publicSettings,
  n8nMode,
  userRole,
  showAddModalSignal,
  onRefresh,
  onToast,
}: Props) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | LeadStatus>('All');
  const [dateFilter, setDateFilter] = useState('');
  const [selectedLead, setSelectedLead] = useState<LeadRecord | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<LeadRecord | null>(null);
  const [lastSignal, setLastSignal] = useState(showAddModalSignal);
  const [saving, setSaving] = useState(false);
  const [resending, setResending] = useState(false);

  // Sync top bar "Add Lead" trigger
  if (showAddModalSignal !== lastSignal) {
    setLastSignal(showAddModalSignal);
    if (showAddModalSignal > 0) {
      setEditingLead(null);
      setModalOpen(true);
    }
  }

  // Form state
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formService, setFormService] = useState(
    publicSettings.services[0]?.name || 'Consultation',
  );
  const [formMessage, setFormMessage] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formTime, setFormTime] = useState('10:00 AM');
  const [formTz, setFormTz] = useState(publicSettings.defaultTimezone || 'America/New_York');
  const [formSource, setFormSource] = useState('manual');
  const [formStatus, setFormStatus] = useState<LeadStatus>('New');
  const [formDoctorId, setFormDoctorId] = useState('');
  const [formNotes, setFormNotes] = useState('');

  function openAddModal() {
    setEditingLead(null);
    setFormName('');
    setFormEmail('');
    setFormPhone('');
    setFormService(publicSettings.services[0]?.name || 'Consultation');
    setFormMessage('');
    setFormDate('');
    setFormTime('10:00 AM');
    setFormTz(publicSettings.defaultTimezone || 'America/New_York');
    setFormSource('manual');
    setFormStatus('New');
    setFormDoctorId('');
    setFormNotes('');
    setModalOpen(true);
  }

  function openEditModal(lead: LeadRecord) {
    setEditingLead(lead);
    setFormName(lead.fullName);
    setFormEmail(lead.email);
    setFormPhone(lead.phone);
    setFormService(lead.service);
    setFormMessage(lead.message);
    setFormDate(lead.preferredDate);
    setFormTime(lead.preferredTime || '10:00 AM');
    setFormTz(lead.timezone || 'America/New_York');
    setFormSource(lead.source || 'website');
    setFormStatus(lead.status);
    setFormDoctorId(lead.doctorId || '');
    setFormNotes(lead.notes || '');
    setModalOpen(true);
  }

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (statusFilter !== 'All' && lead.status !== statusFilter) return false;
      if (dateFilter) {
        const createdMs = toMillis(lead.createdAt);
        const createdIso = createdMs ? new Date(createdMs).toISOString().slice(0, 10) : '';
        if (createdIso !== dateFilter && lead.preferredDate !== dateFilter) return false;
      }
      if (!q) return true;
      return (
        lead.fullName.toLowerCase().includes(q) ||
        lead.email.toLowerCase().includes(q) ||
        lead.service.toLowerCase().includes(q) ||
        lead.leadId.toLowerCase().includes(q) ||
        lead.phone.toLowerCase().includes(q) ||
        (lead.doctorName || '').toLowerCase().includes(q)
      );
    });
  }, [leads, search, statusFilter, dateFilter]);

  async function handleSaveLead(e: React.FormEvent) {
    e.preventDefault();
    if (formName.trim().length < 2 || !isValidEmail(formEmail)) {
      onToast('error', 'Validation error', 'Provide a valid full name and email address.');
      return;
    }

    const assignedDoc = doctors.find((d) => d.doctorId === formDoctorId);
    setSaving(true);
    try {
      if (editingLead) {
        await updateLead(editingLead.leadId, {
          fullName: formName.trim(),
          email: formEmail.trim(),
          phone: formPhone.trim(),
          service: formService,
          message: formMessage.trim(),
          preferredDate: formDate,
          preferredTime: formTime,
          timezone: formTz,
          source: formSource,
          status: formStatus,
          notes: formNotes.trim(),
          doctorId: assignedDoc?.doctorId || '',
          doctorName: assignedDoc?.name || '',
        });
        onToast('success', 'Lead updated');
        if (selectedLead?.leadId === editingLead.leadId) {
          setSelectedLead({
            ...selectedLead,
            fullName: formName.trim(),
            email: formEmail.trim(),
            phone: formPhone.trim(),
            service: formService,
            message: formMessage.trim(),
            preferredDate: formDate,
            preferredTime: formTime,
            timezone: formTz,
            source: formSource,
            status: formStatus,
            notes: formNotes.trim(),
            doctorId: assignedDoc?.doctorId || '',
            doctorName: assignedDoc?.name || '',
          });
        }
      } else {
        const leadId = generateId('lead');
        await createManualLead({
          leadId,
          fullName: formName.trim(),
          email: formEmail.trim(),
          phone: formPhone.trim(),
          service: formService,
          message: formMessage.trim(),
          preferredDate: formDate,
          preferredTime: formTime,
          timezone: formTz,
          source: formSource,
          status: formStatus,
          hubspotSynced: false,
          acknowledgementEmailSent: false,
          webhookMode: 'manual',
          webhookStatus: 'Pending',
          followUpOptOut: false,
          followupConsent: false,
          followupQueueStatus: 'none',
          notes: formNotes.trim(),
          lastContactedAt: '',
          doctorId: assignedDoc?.doctorId || '',
          doctorName: assignedDoc?.name || '',
        });
        onToast('success', 'Lead added to Firestore', `Reference ID: ${leadId}`);
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Unable to save lead', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickStatus(lead: LeadRecord, status: LeadStatus) {
    try {
      await updateLead(lead.leadId, {
        status,
        lastContactedAt:
          status === 'Contacted' || status === 'Qualified'
            ? new Date().toISOString()
            : lead.lastContactedAt,
      });
      if (selectedLead?.leadId === lead.leadId) {
        setSelectedLead({ ...selectedLead, status });
      }
      onToast('success', `Status changed to ${status}`);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Status update failed', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleResendWebhook(lead: LeadRecord) {
    setResending(true);
    try {
      const res = await submitLeadToN8n({
        leadId: lead.leadId,
        source: lead.source || 'dashboard',
        fullName: lead.fullName,
        email: lead.email,
        phone: lead.phone,
        service: lead.service,
        message: lead.message,
        preferredDate: lead.preferredDate,
        preferredTime: lead.preferredTime,
        timezone: lead.timezone || 'America/New_York',
        doctorId: lead.doctorId || '',
        doctorName: lead.doctorName || '',
        mode: n8nMode,
        skipDuplicateCheck: true,
      });

      await updateLead(lead.leadId, {
        hubspotSynced: res.crmSaved || lead.hubspotSynced,
        acknowledgementEmailSent: res.acknowledgementEmailSent || lead.acknowledgementEmailSent,
        webhookMode: res.endpointType,
        webhookStatus: res.ok ? 'Success' : 'Failed',
      });

      await recordAutomationLog({
        executionId: res.executionId || generateId('exec'),
        workflowName: 'AI Booking Lead Intake (Manual Sync)',
        leadId: lead.leadId,
        status: res.ok ? 'Success' : 'Failed',
        responseMessage: res.message,
        errorDetails: res.errorDetails,
        payloadSummary: `${lead.fullName} · ${lead.service}`,
        httpStatus: res.httpStatus,
        endpointType: res.endpointType,
      });

      onToast(
        res.ok ? 'success' : 'error',
        res.ok ? 'Webhook delivered to n8n' : 'Webhook failed',
        res.message,
      );
      await onRefresh();
      setSelectedLead({
        ...lead,
        hubspotSynced: res.crmSaved || lead.hubspotSynced,
        acknowledgementEmailSent: res.acknowledgementEmailSent || lead.acknowledgementEmailSent,
        webhookStatus: res.ok ? 'Success' : 'Failed',
      });
    } catch (err) {
      onToast('error', 'Webhook error', err instanceof Error ? err.message : undefined);
    } finally {
      setResending(false);
    }
  }

  async function handleDelete(lead: LeadRecord) {
    if (userRole !== 'admin') return;
    try {
      await deleteLead(lead.leadId);
      setSelectedLead(null);
      onToast('info', 'Lead removed');
      await onRefresh();
    } catch (err) {
      onToast('error', 'Delete failed', err instanceof Error ? err.message : undefined);
    }
  }

  const linkedAppointments = selectedLead
    ? appointments.filter((a) => a.leadId === selectedLead.leadId)
    : [];

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, email, phone, service, or ID…"
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            aria-label="Filter by date"
          />
          {dateFilter ? (
            <button
              type="button"
              onClick={() => setDateFilter('')}
              className="text-xs text-slate-500 hover:text-slate-800 whitespace-nowrap cursor-pointer"
            >
              Clear date
            </button>
          ) : null}
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Lead
          </button>
        </div>

        {/* Status Segmented Filter */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {(['All', ...STATUS_OPTIONS] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                statusFilter === status
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-3 px-5 font-medium">Customer</th>
                <th className="py-3 px-4 font-medium">Service</th>
                <th className="py-3 px-4 font-medium">Doctor</th>
                <th className="py-3 px-4 font-medium">Preferred Slot</th>
                <th className="py-3 px-4 font-medium">Source</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">HubSpot Sync</th>
                <th className="py-3 px-5 font-medium text-right">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredLeads.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-sm text-slate-500">
                    No matching leads found.
                  </td>
                </tr>
              ) : (
                filteredLeads.map((lead) => (
                  <tr
                    key={lead.leadId}
                    onClick={() => setSelectedLead(lead)}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="py-3 px-5">
                      <p className="font-medium text-slate-900">{lead.fullName}</p>
                      <p className="text-xs text-slate-500">
                        {lead.email}
                        {lead.phone ? ` · ${lead.phone}` : ''}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{lead.service}</td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {lead.doctorName || <span className="text-slate-400">Unassigned</span>}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                      {lead.preferredDate ? formatIsoDateDisplay(lead.preferredDate) : '—'}
                      {lead.preferredTime ? ` · ${lead.preferredTime}` : ''}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 capitalize">{lead.source}</td>
                    <td className="py-3 px-4">
                      <StatusLabel status={lead.status} />
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={lead.hubspotSynced ? 'Synced' : lead.webhookStatus} />
                    </td>
                    <td className="py-3 px-5 text-right text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(lead.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Lead Detail Drawer */}
      {selectedLead ? (
        <div className="fixed inset-0 z-50 bg-slate-900/30 flex justify-end">
          <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 overflow-y-auto p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">{selectedLead.fullName}</h2>
                <p className="text-xs font-mono-data text-slate-500 mt-0.5">{selectedLead.leadId}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLead(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close lead details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Email</p>
                <p className="text-slate-900 break-all">{selectedLead.email}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Phone</p>
                <p className="font-mono-data text-slate-900">{selectedLead.phone || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Service</p>
                <p className="text-slate-900">{selectedLead.service}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Preferred Slot</p>
                <p className="text-slate-900">
                  {selectedLead.preferredDate
                    ? formatIsoDateDisplay(selectedLead.preferredDate)
                    : 'Not specified'}{' '}
                  {selectedLead.preferredTime ? `· ${selectedLead.preferredTime}` : ''}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Timezone</p>
                <p className="text-slate-900">{selectedLead.timezone || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Source</p>
                <p className="text-slate-900 capitalize">{selectedLead.source}</p>
              </div>
              <div className="col-span-2">
                <p className="text-xs text-slate-500">Assigned Doctor</p>
                <p className="text-slate-900">{selectedLead.doctorName || 'Unassigned'}</p>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-2">
              <label htmlFor="lead-status-select" className="block text-xs font-medium text-slate-700">
                Lead Status
              </label>
              <select
                id="lead-status-select"
                value={selectedLead.status}
                onChange={(e) => void handleQuickStatus(selectedLead, e.target.value as LeadStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-2">
              <h3 className="text-xs font-medium text-slate-700">Customer Message</h3>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap bg-slate-50 p-3.5 rounded-lg">
                {selectedLead.message || 'No message provided.'}
              </p>
            </div>

            <div className="border-t border-slate-200 pt-4 grid grid-cols-2 gap-4 text-xs">
              <div>
                <p className="text-slate-500">HubSpot CRM Sync</p>
                <p className="mt-1">
                  <StatusLabel status={selectedLead.hubspotSynced ? 'Synced' : 'Pending'} />
                </p>
              </div>
              <div>
                <p className="text-slate-500">Acknowledgement Email</p>
                <p className="mt-1">
                  <StatusLabel
                    status={selectedLead.acknowledgementEmailSent ? 'Sent' : 'Pending'}
                  />
                </p>
              </div>
              <div>
                <p className="text-slate-500">Webhook Mode</p>
                <p className="text-slate-900 mt-1 capitalize">{selectedLead.webhookMode}</p>
              </div>
              <div>
                <p className="text-slate-500">Follow-up Consent &amp; Queue</p>
                <p className="text-slate-900 mt-1 capitalize">
                  {selectedLead.followUpOptOut
                    ? 'Opted Out'
                    : selectedLead.followupConsent
                      ? `Consented (${selectedLead.followupQueueStatus || 'none'})`
                      : `No consent (${selectedLead.followupQueueStatus || 'none'})`}
                </p>
              </div>
            </div>

            {linkedAppointments.length > 0 ? (
              <div className="border-t border-slate-200 pt-4 space-y-2">
                <h3 className="text-xs font-medium text-slate-700">Linked Appointments</h3>
                {linkedAppointments.map((appt) => (
                  <div
                    key={appt.appointmentId}
                    className="flex items-center justify-between gap-3 p-3 bg-slate-50 rounded-lg text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">
                        {formatIsoDateDisplay(appt.preferredDate)} · {appt.preferredTime}
                      </p>
                      <p className="text-slate-500">{appt.service}</p>
                      {appt.calendarEventId ? (
                        <p className="font-mono-data text-[11px] text-slate-500 truncate mt-0.5">
                          Event: {appt.calendarEventId}{' '}
                          {appt.calendarEventUrl ? (
                            <a
                              href={appt.calendarEventUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 text-blue-600 hover:underline ml-1"
                            >
                              Open <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : null}
                        </p>
                      ) : null}
                    </div>
                    <StatusLabel status={appt.status} />
                  </div>
                ))}
              </div>
            ) : null}

            <div className="border-t border-slate-200 pt-4 space-y-2">
              <h3 className="text-xs font-medium text-slate-700">Internal Staff Notes</h3>
              <p className="text-sm text-slate-700 whitespace-pre-wrap">
                {selectedLead.notes || 'No internal notes recorded.'}
              </p>
            </div>

            <div className="border-t border-slate-200 pt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => openEditModal(selectedLead)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Edit Details
              </button>
              <button
                type="button"
                disabled={resending}
                onClick={() => void handleResendWebhook(selectedLead)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {resending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                Send to n8n ({n8nMode})
              </button>
              <button
                type="button"
                disabled={selectedLead.followUpOptOut || selectedLead.status === 'Booked' || !selectedLead.followupConsent}
                onClick={() => {
                  void (async () => {
                    const res = await queueFollowupViaN8n({
                      leadId: selectedLead.leadId,
                      email: selectedLead.email,
                      firstName: selectedLead.fullName.split(/\s+/)[0] || selectedLead.fullName,
                      service: selectedLead.service,
                      appointmentStatus: 'requested',
                      followupConsent: selectedLead.followupConsent,
                    });
                    await updateLead(selectedLead.leadId, {
                      followupQueueStatus: res.queued ? 'queued' : 'failed',
                    });
                    await recordAutomationLog({
                      executionId: res.executionId || generateId('exec'),
                      workflowName: 'Appointment Follow-Up Queue',
                      leadId: selectedLead.leadId,
                      status: res.ok ? 'Success' : 'Failed',
                      responseMessage: res.message,
                      errorDetails: res.errorDetails || '',
                      payloadSummary: `${selectedLead.fullName} · Consent: ${selectedLead.followupConsent}`,
                      httpStatus: res.httpStatus,
                      endpointType: 'production',
                    });
                    onToast(res.queued ? 'success' : 'error', res.message);
                    await onRefresh();
                  })();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                Queue Follow-Up
              </button>
              <button
                type="button"
                disabled={selectedLead.followUpOptOut}
                onClick={() => {
                  void (async () => {
                    const res = await stopFollowupViaN8n({ leadId: selectedLead.leadId, optedOut: true });
                    await updateLead(selectedLead.leadId, {
                      followUpOptOut: true,
                      followupQueueStatus: 'stopped',
                    });
                    await recordAutomationLog({
                      executionId: res.executionId || generateId('exec'),
                      workflowName: 'Appointment Follow-Up Stop',
                      leadId: selectedLead.leadId,
                      status: res.ok ? 'Success' : 'Failed',
                      responseMessage: res.message,
                      errorDetails: res.errorDetails || '',
                      payloadSummary: `Stopped follow-ups for ${selectedLead.leadId}`,
                      httpStatus: res.httpStatus,
                      endpointType: 'production',
                    });
                    setSelectedLead({ ...selectedLead, followUpOptOut: true, followupQueueStatus: 'stopped' });
                    onToast(res.stopped ? 'info' : 'error', res.message);
                    await onRefresh();
                  })();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                Stop Follow-Ups
              </button>
              {userRole === 'admin' ? (
                <button
                  type="button"
                  onClick={() => void handleDelete(selectedLead)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 ml-auto cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Add / Edit Lead Modal */}
      {modalOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-semibold text-slate-900">
                {editingLead ? 'Edit Lead' : 'Add Lead'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveLead} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full name *</label>
                  <input
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email *</label>
                  <input
                    required
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Service</label>
                  <select
                    value={formService}
                    onChange={(e) => setFormService(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {publicSettings.services.map((s) => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preferred date
                  </label>
                  <input
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preferred time
                  </label>
                  <select
                    value={formTime}
                    onChange={(e) => setFormTime(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {PREFERRED_TIME_SLOTS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Timezone</label>
                  <select
                    value={formTz}
                    onChange={(e) => setFormTz(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {TIMEZONE_OPTIONS.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as LeadStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Doctor
                  </label>
                  <select
                    value={formDoctorId}
                    onChange={(e) => setFormDoctorId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">Unassigned</option>
                    {doctors.map((d) => (
                      <option key={d.doctorId} value={d.doctorId}>
                        {d.name} ({d.specialty})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Source</label>
                  <input
                    value={formSource}
                    onChange={(e) => setFormSource(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Customer message
                </label>
                <textarea
                  rows={3}
                  value={formMessage}
                  onChange={(e) => setFormMessage(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Internal notes
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  {editingLead ? 'Save Changes' : 'Create Lead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
