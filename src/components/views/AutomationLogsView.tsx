import { useMemo, useState } from 'react';
import { Loader2, Play, X } from 'lucide-react';
import { submitLeadToN8n } from '../../lib/api';
import { recordAutomationLog } from '../../lib/dataService';
import { formatDateTime, generateId } from '../../lib/formatters';
import { StatusLabel } from '../StatusLabel';
import type {
  AutomationLogRecord,
  AutomationStatus,
  IntegrationStatus,
  WebhookMode,
} from '../../types';

interface Props {
  logs: AutomationLogRecord[];
  integrationStatus: IntegrationStatus | null;
  n8nMode: WebhookMode;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export function AutomationLogsView({
  logs,
  integrationStatus,
  n8nMode,
  onRefresh,
  onToast,
}: Props) {
  const [statusFilter, setStatusFilter] = useState<'All' | AutomationStatus>('All');
  const [selected, setSelected] = useState<AutomationLogRecord | null>(null);
  const [testing, setTesting] = useState(false);

  const filtered = useMemo(() => {
    if (statusFilter === 'All') return logs;
    return logs.filter((l) => l.status === statusFilter);
  }, [logs, statusFilter]);

  async function handleTestWebhook() {
    setTesting(true);
    const leadId = generateId('testlead');
    try {
      const res = await submitLeadToN8n({
        leadId,
        source: 'dashboard-test',
        fullName: 'Webhook Test User',
        email: 'webhook-test@example.com',
        phone: '+15551234567',
        service: 'Consultation',
        message: 'Connectivity verification from Meridian Desk automation logs.',
        preferredDate: '2027-01-15',
        preferredTime: '10:00 AM',
        timezone: 'America/New_York',
        mode: 'test',
        skipDuplicateCheck: true,
      });

      await recordAutomationLog({
        executionId: res.executionId || generateId('exec'),
        workflowName: 'AI Booking Lead Intake (Test Ping)',
        leadId,
        status: res.ok ? 'Success' : 'Failed',
        responseMessage: res.message,
        errorDetails: res.errorDetails,
        payloadSummary: 'Test ping payload sent to n8n webhook-test endpoint',
        httpStatus: res.httpStatus,
        endpointType: 'test',
      });

      onToast(
        res.ok ? 'success' : 'error',
        res.ok ? 'Test webhook succeeded' : 'Test webhook returned an error',
        res.message,
      );
      await onRefresh();
    } catch (err) {
      onToast('error', 'Test webhook failed', err instanceof Error ? err.message : undefined);
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-1">
            {(['All', 'Success', 'Pending', 'Failed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer ${
                  statusFilter === st ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500">
            Logs reflect webhook dispatches from this app. Live n8n server execution history requires
            connecting an n8n execution-data callback to <code className="font-mono">/api/n8n/events</code>.
          </p>
        </div>

        <button
          type="button"
          disabled={testing}
          onClick={() => void handleTestWebhook()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          Send Test Webhook (test URL)
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-3 px-5 font-medium">Workflow</th>
                <th className="py-3 px-4 font-medium">Execution ID</th>
                <th className="py-3 px-4 font-medium">Lead ID</th>
                <th className="py-3 px-4 font-medium">Endpoint</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-5 font-medium text-right">Trigger Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-xs text-slate-500">
                    No automation logs recorded yet. Active mode: {n8nMode}.
                  </td>
                </tr>
              ) : (
                filtered.map((log) => (
                  <tr
                    key={log.executionId}
                    onClick={() => setSelected(log)}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="py-3 px-5 font-medium text-slate-900">{log.workflowName}</td>
                    <td className="py-3 px-4 font-mono-data text-xs text-slate-600">
                      {log.executionId}
                    </td>
                    <td className="py-3 px-4 font-mono-data text-xs text-slate-600">
                      {log.leadId || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 capitalize">
                      {log.endpointType} {log.httpStatus ? `(${log.httpStatus})` : ''}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={log.status} />
                    </td>
                    <td className="py-3 px-5 text-right text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(log.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {integrationStatus?.recentCallbackEvents &&
      integrationStatus.recentCallbackEvents.length > 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Recent Inbound Callbacks (/api/n8n/events)
          </h3>
          <div className="divide-y divide-slate-100 text-xs">
            {integrationStatus.recentCallbackEvents.map((ev) => (
              <div key={ev.executionId} className="py-2.5 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-slate-900">{ev.workflowName}</p>
                  <p className="text-slate-500">{ev.responseMessage}</p>
                </div>
                <StatusLabel status={ev.status} />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {selected ? (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{selected.workflowName}</h2>
                <p className="text-xs font-mono-data text-slate-500 mt-0.5">
                  {selected.executionId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-slate-500">Status</p>
                <p className="mt-0.5">
                  <StatusLabel status={selected.status} />
                </p>
              </div>
              <div>
                <p className="text-slate-500">HTTP Status</p>
                <p className="font-mono-data text-slate-900 mt-0.5">{selected.httpStatus || 'N/A'}</p>
              </div>
            </div>
            <div className="space-y-1 text-xs">
              <p className="font-medium text-slate-700">Payload Summary</p>
              <p className="p-3 bg-slate-50 rounded-lg text-slate-700">{selected.payloadSummary}</p>
            </div>
            <div className="space-y-1 text-xs">
              <p className="font-medium text-slate-700">Response Message</p>
              <p className="p-3 bg-slate-50 rounded-lg text-slate-700 whitespace-pre-wrap">
                {selected.responseMessage || '—'}
              </p>
            </div>
            {selected.errorDetails ? (
              <div className="space-y-1 text-xs">
                <p className="font-medium text-red-700">Error Details</p>
                <p className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 whitespace-pre-wrap break-words">
                  {selected.errorDetails}
                </p>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
