import { useEffect, useState } from 'react';
import { AlertTriangle, KeyRound, Loader2, Mail, Plus, Save, Trash2, X } from 'lucide-react';
import { TIMEZONE_OPTIONS } from '../../data/defaultConfig';
import { syncEscalationRecipientsToServer } from '../../lib/api';
import {
  saveBusinessSettings,
  savePublicSettings,
  updateTeamMemberRole,
} from '../../lib/dataService';
import {
  getEffectiveEscalationEmails,
  isValidEscalationEmail,
  MAX_ESCALATION_RECIPIENTS,
  normalizeEscalationEmails,
} from '../../lib/escalationRecipients';
import { auth, mapAuthError, sendPasswordReset } from '../../lib/firebase';
import { generateId } from '../../lib/formatters';
import { StatusLabel } from '../StatusLabel';
import type {
  BusinessSettings,
  IntegrationStatus,
  PublicSettings,
  UserProfile,
  UserRole,
} from '../../types';

type SettingsTab =
  | 'profile'
  | 'ai'
  | 'services'
  | 'hours'
  | 'policies'
  | 'integrations'
  | 'notifications'
  | 'team';

interface Props {
  publicSettings: PublicSettings;
  businessSettings: BusinessSettings;
  integrationStatus: IntegrationStatus | null;
  teamMembers: UserProfile[];
  userRole: UserRole;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export function SettingsView({
  publicSettings,
  businessSettings,
  integrationStatus,
  teamMembers,
  userRole,
  onRefresh,
  onToast,
}: Props) {
  const [tab, setTab] = useState<SettingsTab>('profile');
  const [pub, setPub] = useState<PublicSettings>(publicSettings);
  const [biz, setBiz] = useState<BusinessSettings>(() => {
    const migrated = getEffectiveEscalationEmails(businessSettings);
    return {
      ...businessSettings,
      escalationEmail: migrated[0] || businessSettings.escalationEmail || '',
      escalationEmails: migrated,
    };
  });
  const [newRecipientEmail, setNewRecipientEmail] = useState('');
  const [recipientError, setRecipientError] = useState('');
  const [savingRecipients, setSavingRecipients] = useState(false);
  const [locationsText, setLocationsText] = useState(publicSettings.locations.join(', '));
  const [saving, setSaving] = useState(false);
  const [sendingResetUid, setSendingResetUid] = useState('');

  const isAdmin = userRole === 'admin';
  const configuredRecipients = getEffectiveEscalationEmails(biz);

  useEffect(() => {
    const migrated = getEffectiveEscalationEmails(businessSettings);
    setBiz({
      ...businessSettings,
      escalationEmail: migrated[0] || businessSettings.escalationEmail || '',
      escalationEmails: migrated,
    });
  }, [businessSettings]);

  function handleAddRecipient() {
    if (!isAdmin) return;
    const raw = newRecipientEmail.trim();
    if (!raw) {
      setRecipientError('Enter an email address to add.');
      return;
    }
    const clean = raw.toLowerCase();
    if (!isValidEscalationEmail(clean)) {
      setRecipientError('Please enter a valid email address (e.g. support@clinic.com).');
      return;
    }
    if (configuredRecipients.some((e) => e.toLowerCase() === clean)) {
      setRecipientError('This email address is already in the escalation recipient list.');
      return;
    }
    if (configuredRecipients.length >= MAX_ESCALATION_RECIPIENTS) {
      setRecipientError(`Maximum of ${MAX_ESCALATION_RECIPIENTS} recipients allowed.`);
      return;
    }
    const next = [...configuredRecipients, clean];
    setBiz((prev) => ({
      ...prev,
      escalationEmail: next[0] || '',
      escalationEmails: next,
    }));
    setNewRecipientEmail('');
    setRecipientError('');
  }

  function handleRemoveRecipient(emailToRemove: string) {
    if (!isAdmin) return;
    const next = configuredRecipients.filter(
      (e) => e.toLowerCase() !== emailToRemove.toLowerCase(),
    );
    setBiz((prev) => ({
      ...prev,
      escalationEmail: next[0] || '',
      escalationEmails: next,
    }));
    setRecipientError('');
  }

  async function syncRecipientsWithBackend(nextBiz: BusinessSettings) {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    const token = await currentUser.getIdToken();
    const { emails } = normalizeEscalationEmails(nextBiz);
    await syncEscalationRecipientsToServer(
      { escalationEmail: emails[0] || '', escalationEmails: emails },
      token,
    ).catch((err) => {
      console.warn('Server recipient cache sync skipped:', err);
    });
  }

  async function handleSaveRecipientsOnly() {
    if (!isAdmin) {
      onToast('error', 'Admin access required', 'Only administrators can update escalation emails.');
      return;
    }
    setSavingRecipients(true);
    try {
      const { emails } = normalizeEscalationEmails(biz);
      const nextBiz: BusinessSettings = {
        ...biz,
        escalationEmail: emails[0] || '',
        escalationEmails: emails,
      };
      await saveBusinessSettings(nextBiz);
      await syncRecipientsWithBackend(nextBiz);
      setBiz(nextBiz);
      onToast(
        'success',
        'Escalation recipients saved',
        emails.length > 0
          ? `${emails.length} recipient${emails.length === 1 ? '' : 's'} configured for human support alerts.`
          : 'Recipient list cleared. No escalation alert emails will be sent until you add one.',
      );
      await onRefresh();
    } catch (err) {
      onToast('error', 'Unable to save recipients', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingRecipients(false);
    }
  }

  async function handleSaveAll() {
    if (!isAdmin) {
      onToast('error', 'Admin access required', 'Only administrators can update workspace settings.');
      return;
    }
    setSaving(true);
    try {
      const { emails } = normalizeEscalationEmails(biz);
      const nextBiz: BusinessSettings = {
        ...biz,
        escalationEmail: emails[0] || '',
        escalationEmails: emails,
      };
      const nextPub: PublicSettings = {
        ...pub,
        locations: locationsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 10),
      };
      await Promise.all([savePublicSettings(nextPub), saveBusinessSettings(nextBiz)]);
      await syncRecipientsWithBackend(nextBiz);
      setBiz(nextBiz);
      onToast('success', 'Settings saved to Firestore');
      await onRefresh();
    } catch (err) {
      onToast('error', 'Unable to save settings', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  }

  async function handleRoleChange(member: UserProfile, role: UserRole) {
    if (!isAdmin) return;
    try {
      await updateTeamMemberRole(member.uid, member.name, role);
      onToast('success', `Updated ${member.name} to ${role}`);
      await onRefresh();
    } catch (err) {
      onToast('error', 'Role update failed', err instanceof Error ? err.message : undefined);
    }
  }

  async function handleSendResetLink(member: UserProfile) {
    if (!isAdmin || !member.email) return;
    setSendingResetUid(member.uid);
    try {
      await sendPasswordReset(member.email);
      onToast('success', 'Password reset link sent', `Sent a reset link to ${member.email}.`);
    } catch (err) {
      onToast('error', 'Could not send reset link', mapAuthError(err));
    } finally {
      setSendingResetUid('');
    }
  }

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'profile', label: 'Business Profile' },
    { id: 'ai', label: 'AI Assistant' },
    { id: 'services', label: 'Services & Pricing' },
    { id: 'hours', label: 'Business Hours' },
    { id: 'policies', label: 'Policies & FAQs' },
    { id: 'integrations', label: 'n8n & CRM' },
    { id: 'notifications', label: 'Notifications' },
    { id: 'team', label: 'Team Members' },
  ];

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                tab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab !== 'team' ? (
          <button
            type="button"
            disabled={saving || !isAdmin}
            onClick={() => void handleSaveAll()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-xs font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Settings
          </button>
        ) : null}
      </div>

      {!isAdmin ? (
        <div className="bg-slate-100 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-700">
          You have read-only access to workspace settings. Sign in with an administrator account to
          save changes.
        </div>
      ) : null}

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        {tab === 'profile' ? (
          <div className="max-w-2xl space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Business Name</label>
              <input
                value={pub.businessName}
                onChange={(e) => setPub({ ...pub, businessName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Business Description
              </label>
              <textarea
                rows={4}
                value={pub.description}
                onChange={(e) => setPub({ ...pub, description: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Locations (comma-separated)
              </label>
              <input
                value={locationsText}
                onChange={(e) => setLocationsText(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Default Timezone
              </label>
              <select
                value={pub.defaultTimezone}
                onChange={(e) => setPub({ ...pub, defaultTimezone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}

        {tab === 'ai' ? (
          <div className="max-w-2xl space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Assistant Name
                </label>
                <input
                  value={pub.assistantName}
                  onChange={(e) => setPub({ ...pub, assistantName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tone</label>
                <input
                  value={pub.assistantTone}
                  onChange={(e) => setPub({ ...pub, assistantTone: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>
            <div className="border-t border-slate-200 pt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Human Support &amp; Escalation
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Every recipient below receives an escalation email when a customer requests human support.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!isAdmin || savingRecipients}
                  onClick={() => void handleSaveRecipientsOnly()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {savingRecipients ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Save Changes
                </button>
              </div>

              {configuredRecipients.length === 0 ? (
                <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>
                    No escalation email recipients are configured. Human support handoffs will still pause the AI assistant, but no email notifications can be delivered until you add at least one valid email.
                  </span>
                </div>
              ) : (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {configuredRecipients.map((email) => (
                    <div
                      key={email}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                        <span className="text-slate-800 truncate">{email}</span>
                      </div>
                      {isAdmin ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveRecipient(email)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md cursor-pointer shrink-0"
                          aria-label={`Remove ${email}`}
                        >
                          <X className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {isAdmin ? (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700">
                    Add Escalation Recipient Email
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="email"
                      value={newRecipientEmail}
                      onChange={(e) => {
                        setNewRecipientEmail(e.target.value);
                        if (recipientError) setRecipientError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddRecipient();
                        }
                      }}
                      placeholder="support@yourbusiness.com"
                      className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={handleAddRecipient}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Email
                    </button>
                  </div>
                  {recipientError ? (
                    <p className="text-xs text-red-600">{recipientError}</p>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Up to {MAX_ESCALATION_RECIPIENTS} recipients. Duplicate emails are ignored automatically. Click Save Changes or Save Settings to persist.
                    </p>
                  )}
                </div>
              ) : null}
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-2 text-xs text-slate-600">
              <p className="font-semibold text-slate-900">Enforced AI Safety Guardrails</p>
              <p>• Never invents prices outside Services &amp; Pricing.</p>
              <p>• Never invents real-time calendar availability.</p>
              <p>• Never confirms appointments without a successful calendar booking event.</p>
              <p>• Escalates uncertain, billing, or complex inquiries to human staff and pauses AI until returned.</p>
              <p className="pt-2">
                Server Gemini Connection:{' '}
                <StatusLabel
                  status={integrationStatus?.geminiConfigured ? 'Connected' : 'Pending'}
                />
              </p>
              <p>
                Escalation Email Webhook:{' '}
                <StatusLabel
                  status={integrationStatus?.n8nEscalationEmailConfigured ? 'Connected' : 'Pending'}
                />
              </p>
            </div>
          </div>
        ) : null}

        {tab === 'services' ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Services &amp; Official Pricing</h3>
              <button
                type="button"
                onClick={() =>
                  setPub({
                    ...pub,
                    services: [
                      ...pub.services,
                      {
                        id: generateId('srv'),
                        name: 'New Service',
                        duration: '30 min',
                        priceLabel: 'Contact for quote',
                        description: '',
                      },
                    ],
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Service
              </button>
            </div>
            <div className="space-y-4">
              {pub.services.map((srv, idx) => (
                <div key={srv.id} className="border border-slate-200 rounded-lg p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      value={srv.name}
                      onChange={(e) => {
                        const next = [...pub.services];
                        next[idx] = { ...srv, name: e.target.value };
                        setPub({ ...pub, services: next });
                      }}
                      placeholder="Service name"
                      className="px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                    <input
                      value={srv.duration}
                      onChange={(e) => {
                        const next = [...pub.services];
                        next[idx] = { ...srv, duration: e.target.value };
                        setPub({ ...pub, services: next });
                      }}
                      placeholder="Duration"
                      className="px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                    <div className="flex gap-2">
                      <input
                        value={srv.priceLabel}
                        onChange={(e) => {
                          const next = [...pub.services];
                          next[idx] = { ...srv, priceLabel: e.target.value };
                          setPub({ ...pub, services: next });
                        }}
                        placeholder="Official price label"
                        className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPub({ ...pub, services: pub.services.filter((s) => s.id !== srv.id) })
                        }
                        className="p-2 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                        aria-label="Remove service"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <input
                    value={srv.description}
                    onChange={(e) => {
                      const next = [...pub.services];
                      next[idx] = { ...srv, description: e.target.value };
                      setPub({ ...pub, services: next });
                    }}
                    placeholder="Short description"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {tab === 'hours' ? (
          <div className="max-w-xl divide-y divide-slate-100">
            {pub.businessHours.map((h, idx) => (
              <div key={h.day} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm font-medium text-slate-900 w-28">{h.day}</span>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={h.closed}
                    onChange={(e) => {
                      const next = [...pub.businessHours];
                      next[idx] = { ...h, closed: e.target.checked };
                      setPub({ ...pub, businessHours: next });
                    }}
                  />
                  Closed
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    disabled={h.closed}
                    value={h.open}
                    onChange={(e) => {
                      const next = [...pub.businessHours];
                      next[idx] = { ...h, open: e.target.value };
                      setPub({ ...pub, businessHours: next });
                    }}
                    className="px-2 py-1 text-xs border border-slate-200 rounded disabled:opacity-40"
                  />
                  <span className="text-xs text-slate-400">to</span>
                  <input
                    type="time"
                    disabled={h.closed}
                    value={h.close}
                    onChange={(e) => {
                      const next = [...pub.businessHours];
                      next[idx] = { ...h, close: e.target.value };
                      setPub({ ...pub, businessHours: next });
                    }}
                    className="px-2 py-1 text-xs border border-slate-200 rounded disabled:opacity-40"
                  />
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {tab === 'policies' ? (
          <div className="space-y-6 max-w-3xl">
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Booking Policy
                </label>
                <textarea
                  rows={3}
                  value={pub.bookingPolicy}
                  onChange={(e) => setPub({ ...pub, bookingPolicy: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Cancellation Policy
                </label>
                <textarea
                  rows={3}
                  value={pub.cancellationPolicy}
                  onChange={(e) => setPub({ ...pub, cancellationPolicy: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">FAQs</h3>
                <button
                  type="button"
                  onClick={() =>
                    setPub({
                      ...pub,
                      faqs: [...pub.faqs, { id: generateId('faq'), question: '', answer: '' }],
                    })
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add FAQ
                </button>
              </div>
              {pub.faqs.map((faq, idx) => (
                <div key={faq.id} className="border border-slate-200 rounded-lg p-4 space-y-2">
                  <div className="flex gap-2">
                    <input
                      value={faq.question}
                      onChange={(e) => {
                        const next = [...pub.faqs];
                        next[idx] = { ...faq, question: e.target.value };
                        setPub({ ...pub, faqs: next });
                      }}
                      placeholder="Question"
                      className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setPub({ ...pub, faqs: pub.faqs.filter((f) => f.id !== faq.id) })}
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={faq.answer}
                    onChange={(e) => {
                      const next = [...pub.faqs];
                      next[idx] = { ...faq, answer: e.target.value };
                      setPub({ ...pub, faqs: next });
                    }}
                    placeholder="Approved answer"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {tab === 'integrations' ? (
          <div className="max-w-3xl space-y-6">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-900">
                Active n8n Lead Intake Endpoint Mode
              </label>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setBiz({ ...biz, n8nMode: 'test' })}
                  className={`px-4 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                    biz.n8nMode === 'test'
                      ? 'border-blue-600 bg-blue-50 text-blue-800'
                      : 'border-slate-200 text-slate-700'
                  }`}
                >
                  Test Webhook (Recommended until published)
                </button>
                <button
                  type="button"
                  onClick={() => setBiz({ ...biz, n8nMode: 'production' })}
                  className={`px-4 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                    biz.n8nMode === 'production'
                      ? 'border-blue-600 bg-blue-50 text-blue-800'
                      : 'border-slate-200 text-slate-700'
                  }`}
                >
                  Production Webhook
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">Lead Intake (Production)</p>
                  <p className="font-mono-data text-slate-600 break-all">
                    {integrationStatus?.n8nProductionUrl}
                  </p>
                </div>
                <StatusLabel status={biz.n8nMode === 'production' ? 'Active' : 'Pending'} />
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">Calendar Availability</p>
                  <p className="font-mono-data text-slate-600 break-all">
                    {integrationStatus?.n8nAvailabilityUrl}
                  </p>
                </div>
                <StatusLabel status={integrationStatus?.calendarAvailabilityConfigured ? 'Synced' : 'Pending'} />
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">Appointment Booking</p>
                  <p className="font-mono-data text-slate-600 break-all">
                    {integrationStatus?.n8nAppointmentBookUrl}
                  </p>
                </div>
                <StatusLabel status={integrationStatus?.calendarBookConfigured ? 'Synced' : 'Pending'} />
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">Follow-Up Queue</p>
                  <p className="font-mono-data text-slate-600 break-all">
                    {integrationStatus?.n8nFollowupQueueUrl}
                  </p>
                </div>
                <StatusLabel status={integrationStatus?.followupWebhookConfigured ? 'Synced' : 'Pending'} />
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">Follow-Up Stop</p>
                  <p className="font-mono-data text-slate-600 break-all">
                    {integrationStatus?.n8nFollowupStopUrl}
                  </p>
                </div>
                <StatusLabel status={integrationStatus?.followupWebhookConfigured ? 'Synced' : 'Pending'} />
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">n8n Gemini AI Agent Webhook</p>
                  <p className="font-mono-data text-slate-600 break-all">
                    {integrationStatus?.n8nAiChatWebhookUrl || 'Not configured'}
                  </p>
                </div>
                <StatusLabel
                  status={integrationStatus?.n8nAiChatWebhookConfigured ? 'Synced' : 'Pending'}
                />
              </div>
              <div className="py-3 flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">Outbound Webhook Secret Header</p>
                  <p className="text-slate-500">Configured via server env N8N_WEBHOOK_SECRET</p>
                </div>
                <StatusLabel
                  status={integrationStatus?.n8nAuthHeaderConfigured ? 'Synced' : 'Pending'}
                />
              </div>
              <div className="py-3 flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">HubSpot CRM Integration</p>
                  <p className="text-slate-500">{biz.hubspotStatusNote}</p>
                </div>
                <StatusLabel status="Synced" />
              </div>
            </div>
          </div>
        ) : null}

        {tab === 'notifications' ? (
          <div className="max-w-lg space-y-4">
            {[
              {
                key: 'emailAlerts' as const,
                title: 'New Lead Email Alerts',
                desc: 'Notify staff when a customer submits the booking form.',
              },
              {
                key: 'escalationAlerts' as const,
                title: 'AI Escalation Alerts',
                desc: 'Flag conversations when Gemini detects a request needing human review.',
              },
              {
                key: 'dailyDigest' as const,
                title: 'Daily Summary Digest',
                desc: 'Prepared preference for scheduled n8n reporting.',
              },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-start justify-between gap-4 py-3 border-b border-slate-100 last:border-0 cursor-pointer"
              >
                <div>
                  <p className="text-sm font-medium text-slate-900">{item.title}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{item.desc}</p>
                </div>
                <input
                  type="checkbox"
                  checked={biz[item.key]}
                  onChange={(e) => setBiz({ ...biz, [item.key]: e.target.checked })}
                  className="mt-1"
                />
              </label>
            ))}
          </div>
        ) : null}

        {tab === 'team' ? (
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Team Members &amp; Roles</h3>
            {!isAdmin ? (
              <p className="text-xs text-slate-500">
                Only administrators can list and manage team member roles.
              </p>
            ) : teamMembers.length === 0 ? (
              <p className="text-xs text-slate-500">No team profiles loaded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2.5 pr-4 font-medium">Name</th>
                      <th className="py-2.5 px-4 font-medium">Email</th>
                      <th className="py-2.5 px-4 font-medium">Role</th>
                      <th className="py-2.5 pl-4 font-medium text-right">Access Link</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {teamMembers.map((member) => (
                      <tr key={member.uid}>
                        <td className="py-3 pr-4 font-medium text-slate-900">{member.name}</td>
                        <td className="py-3 px-4 text-slate-600">{member.email}</td>
                        <td className="py-3 px-4">
                          <select
                            value={member.role}
                            onChange={(e) =>
                              void handleRoleChange(member, e.target.value as UserRole)
                            }
                            className="px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white"
                          >
                            <option value="admin">admin</option>
                            <option value="manager">manager</option>
                            <option value="staff">staff</option>
                            <option value="doctor">doctor</option>
                          </select>
                        </td>
                        <td className="py-3 pl-4 text-right">
                          <button
                            type="button"
                            disabled={sendingResetUid === member.uid || !member.email}
                            onClick={() => void handleSendResetLink(member)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border border-[#DDE4DF] text-[#164E52] bg-[#FAF9F5] rounded-lg hover:bg-[#DCEAE3]/50 disabled:opacity-60 transition-colors cursor-pointer"
                          >
                            {sendingResetUid === member.uid ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <KeyRound className="w-3 h-3" />
                            )}
                            Send Reset Link
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
