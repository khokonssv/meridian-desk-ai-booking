import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  fetchAdminAutomationLogs,
  fetchAdminExecutionDetail,
  submitLeadToN8n,
} from '../../lib/api';
import { recordAutomationLog } from '../../lib/dataService';
import { auth } from '../../lib/firebase';
import { formatDateTime, generateId } from '../../lib/formatters';
import { StatusLabel } from '../StatusLabel';
import type {
  AutomationLogRecord,
  AutomationStatus,
  IntegrationStatus,
  N8nExecutionDetail,
  N8nExecutionRecord,
  N8nExecutionStatus,
  N8nExecutionSummary,
  N8nWorkflowOption,
  UserRole,
  WebhookMode,
} from '../../types';

interface Props {
  logs: AutomationLogRecord[];
  integrationStatus: IntegrationStatus | null;
  n8nMode: WebhookMode;
  userRole: UserRole;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const EXEC_STATUS_LABEL: Record<N8nExecutionStatus, string> = {
  success: 'Success',
  error: 'Failed',
  running: 'Running',
  waiting: 'Waiting',
  canceled: 'Canceled',
  unknown: 'Pending',
};

function formatDuration(durationMs: number | null): string {
  if (durationMs === null || durationMs < 0) return '—';
  if (durationMs < 1000) return `${durationMs} ms`;
  const secs = durationMs / 1000;
  if (secs < 60) return `${secs.toFixed(secs < 10 ? 1 : 0)} s`;
  const mins = Math.floor(secs / 60);
  const rem = Math.round(secs % 60);
  return `${mins}m ${rem}s`;
}

function isSafeHttpUrl(raw: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function AutomationLogsView({
  logs,
  integrationStatus,
  n8nMode,
  userRole,
  onRefresh,
  onToast,
}: Props) {
  const isAdmin = userRole === 'admin';
  const [activeTab, setActiveTab] = useState<'n8n' | 'dispatch'>(isAdmin ? 'n8n' : 'dispatch');

  // Existing app dispatch logs state (preserved)
  const [statusFilter, setStatusFilter] = useState<'All' | AutomationStatus>('All');
  const [selected, setSelected] = useState<AutomationLogRecord | null>(null);
  const [testing, setTesting] = useState(false);

  // Centralized n8n executions state
  const [execLoading, setExecLoading] = useState(false);
  const [execConfigured, setExecConfigured] = useState(true);
  const [execError, setExecError] = useState('');
  const [execErrorCode, setExecErrorCode] = useState('');
  const [executions, setExecutions] = useState<N8nExecutionRecord[]>([]);
  const [capturedErrors, setCapturedErrors] = useState<N8nExecutionRecord[]>([]);
  const [workflows, setWorkflows] = useState<N8nWorkflowOption[]>([]);
  const [summary, setSummary] = useState<N8nExecutionSummary>({
    total: 0,
    successful: 0,
    failed: 0,
    running: 0,
    waiting: 0,
    successRate: null,
  });
  const [totalCount, setTotalCount] = useState(0);
  const [unresolvedWorkflows, setUnresolvedWorkflows] = useState<string[]>([]);

  const [workflowFilter, setWorkflowFilter] = useState('');
  const [execStatusFilter, setExecStatusFilter] = useState<
    'all' | 'error' | 'success' | 'running' | 'waiting'
  >('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const [currentCursor, setCurrentCursor] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>('');

  const [detailOpen, setDetailOpen] = useState<N8nExecutionRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<N8nExecutionDetail | null>(null);
  const [detailError, setDetailError] = useState('');

  const requestIdRef = useRef(0);

  const filtered = useMemo(() => {
    if (statusFilter === 'All') return logs;
    return logs.filter((l) => l.status === statusFilter);
  }, [logs, statusFilter]);

  const loadN8nLogs = useCallback(
    async (cursorOverride?: string) => {
      if (!isAdmin) return;
      const requestId = ++requestIdRef.current;
      const cursorToUse = cursorOverride !== undefined ? cursorOverride : currentCursor;

      setExecLoading(true);
      setExecError('');
      setExecErrorCode('');
      try {
        const user = auth.currentUser;
        if (!user) {
          if (requestId !== requestIdRef.current) return;
          setExecError('Sign in with a verified administrator account to load n8n executions.');
          setExecErrorCode('UNAUTHORIZED');
          return;
        }
        const idToken = await user.getIdToken();
        const selectedWf = workflows.find(
          (w) => (w.id || w.name) === workflowFilter,
        );
        const res = await fetchAdminAutomationLogs(idToken, {
          limit: 25,
          cursor: cursorToUse || undefined,
          workflowId: selectedWf?.id || undefined,
          workflowName: selectedWf && !selectedWf.id ? selectedWf.name : undefined,
          status: execStatusFilter,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        });

        if (requestId !== requestIdRef.current) return;

        setExecConfigured(res.configured !== false);
        setWorkflows(res.workflows);
        setCapturedErrors(res.capturedErrors);
        setSummary(res.summary);
        setTotalCount(res.pagination.totalCount ?? res.summary.total);
        setUnresolvedWorkflows(res.unresolvedWorkflows || []);
        setNextCursor(res.pagination.nextCursor);
        setLastRefreshedAt(new Date().toISOString());

        if (!res.ok) {
          setExecutions([]);
          setExecErrorCode(res.code || 'N8N_UNAVAILABLE');
          setExecError(res.error || 'Unable to load n8n execution history.');
          return;
        }

        setExecutions(res.executions);
      } catch (err) {
        if (requestId !== requestIdRef.current) return;
        setExecutions([]);
        setExecErrorCode('N8N_UNAVAILABLE');
        setExecError(err instanceof Error ? err.message : 'Unable to reach automation logs API.');
      } finally {
        if (requestId === requestIdRef.current) {
          setExecLoading(false);
        }
      }
    },
    [isAdmin, currentCursor, workflows, workflowFilter, execStatusFilter, startDate, endDate],
  );

  // Trigger initial & filter-change load without creating a workflow-list loop
  useEffect(() => {
    if (!isAdmin || activeTab !== 'n8n') return;
    void loadN8nLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, activeTab, workflowFilter, execStatusFilter, startDate, endDate, currentCursor]);

  // Automatic refresh every 45 seconds when enabled & configured
  useEffect(() => {
    if (!isAdmin || activeTab !== 'n8n' || !autoRefresh || !execConfigured) return;
    const timer = window.setInterval(() => {
      void loadN8nLogs();
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [isAdmin, activeTab, autoRefresh, execConfigured, loadN8nLogs]);

  async function openExecutionDetails(record: N8nExecutionRecord) {
    setDetailOpen(record);
    setDetailData(null);
    setDetailError('');
    setDetailLoading(true);
    try {
      const user = auth.currentUser;
      if (!user) {
        setDetailError('Please sign in again as a verified administrator.');
        return;
      }
      const idToken = await user.getIdToken();
      const res = await fetchAdminExecutionDetail(record.executionId, idToken);
      if (!res.ok || !res.execution) {
        setDetailError(res.error || 'Unable to load execution details.');
        return;
      }
      setDetailData(res.execution);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Unable to load execution details.');
    } finally {
      setDetailLoading(false);
    }
  }

  function resetPagination() {
    setCursorHistory([]);
    setCurrentCursor('');
    setNextCursor(null);
  }

  function handleNextPage() {
    if (!nextCursor) return;
    setCursorHistory((prev) => [...prev, currentCursor]);
    setCurrentCursor(nextCursor);
  }

  function handlePrevPage() {
    if (cursorHistory.length === 0) return;
    const prevStack = [...cursorHistory];
    const prevCursor = prevStack.pop() || '';
    setCursorHistory(prevStack);
    setCurrentCursor(prevCursor);
  }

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
      {/* Top Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl self-start">
          {isAdmin ? (
            <button
              type="button"
              onClick={() => setActiveTab('n8n')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                activeTab === 'n8n'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Live n8n Executions
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setActiveTab('dispatch')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              activeTab === 'dispatch'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            App Dispatch Logs ({logs.length})
          </button>
        </div>

        {activeTab === 'n8n' && isAdmin ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="rounded border-slate-300 text-slate-900 focus:ring-slate-900/20"
              />
              Auto-refresh (45s)
            </label>
            <button
              type="button"
              disabled={execLoading}
              onClick={() => void loadN8nLogs()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${execLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        ) : null}
      </div>

      {activeTab === 'n8n' && isAdmin ? (
        <div className="space-y-5">
          {/* Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Total Executions</p>
              <p className="text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
                {summary.total}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Successful</p>
              <p className="text-2xl font-semibold text-emerald-700 mt-1 tabular-nums">
                {summary.successful}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Failed</p>
              <p className="text-2xl font-semibold text-red-700 mt-1 tabular-nums">
                {summary.failed}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Currently Running</p>
              <p className="text-2xl font-semibold text-blue-700 mt-1 tabular-nums">
                {summary.running}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Success Rate</p>
              <p className="text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
                {typeof summary.successRate === 'number' ? `${summary.successRate}%` : '—'}
              </p>
            </div>
          </div>

          {execConfigured && !execError && unresolvedWorkflows.length > 0 ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Unresolved Meridian Desk workflow IDs ({unresolvedWorkflows.length}):{' '}
                <span className="font-medium">{unresolvedWorkflows.join(', ')}</span>. Only
                verified Meridian Desk workflows are queried.
              </p>
            </div>
          ) : null}

          {/* Filters */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Workflow
                </label>
                <select
                  value={workflowFilter}
                  onChange={(e) => {
                    resetPagination();
                    setWorkflowFilter(e.target.value);
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
                >
                  <option value="">All workflows</option>
                  {workflows.map((wf) => (
                    <option key={wf.id || wf.name} value={wf.id || wf.name}>
                      {wf.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  From Date
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    resetPagination();
                    setStartDate(e.target.value);
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  To Date
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    resetPagination();
                    setEndDate(e.target.value);
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'error', label: 'Failed' },
                    { id: 'success', label: 'Successful' },
                    { id: 'running', label: 'Running' },
                    { id: 'waiting', label: 'Waiting' },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      resetPagination();
                      setExecStatusFilter(st.id);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer ${
                      execStatusFilter === st.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
              {lastRefreshedAt ? (
                <p className="text-[11px] text-slate-400">
                  Last checked {formatDateTime(lastRefreshedAt)}
                </p>
              ) : null}
            </div>
          </div>

          {/* Unconfigured / Error / Loading / Table */}
          {execLoading && executions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-slate-700" />
              <p className="text-sm">Loading n8n execution history…</p>
            </div>
          ) : !execConfigured ||
            execErrorCode === 'NOT_CONFIGURED' ||
            execErrorCode === 'INVALID_CONFIG' ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-amber-900">
                  n8n Execution History API not configured
                </h3>
                <p className="text-xs text-amber-900/90 leading-relaxed max-w-2xl">
                  {execError ||
                    'Set N8N_API_KEY (and optionally N8N_BASE_URL) on the server to retrieve historical executions for all Meridian Desk workflows. No fake execution logs are shown.'}
                </p>
                <div className="text-[11px] font-mono text-amber-900 bg-white/70 border border-amber-200 rounded-lg p-3 space-y-1">
                  <div>N8N_BASE_URL=https://parvj.sg-node8n.serverdoor.com</div>
                  <div>N8N_API_KEY=&lt;your-n8n-public-api-key&gt;</div>
                  <div>N8N_ERROR_WEBHOOK_SECRET=&lt;shared-error-trigger-secret&gt;</div>
                </div>
              </div>
            </div>
          ) : execError ? (
            <div className="bg-red-50 border border-red-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                {execErrorCode === 'UNAUTHORIZED' ? (
                  <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-red-900">
                    {execErrorCode === 'UNAUTHORIZED'
                      ? 'n8n authentication error'
                      : 'Failed to load execution logs'}
                  </h3>
                  <p className="text-xs text-red-800 leading-relaxed">{execError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadN8nLogs()}
                className="px-3.5 py-2 text-xs font-medium bg-white text-red-800 border border-red-300 rounded-lg hover:bg-red-100 self-start sm:self-auto cursor-pointer"
              >
                Try Again
              </button>
            </div>
          ) : executions.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
              <Activity className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-sm font-medium text-slate-800">
                No executions match the current filters
              </p>
              <p className="text-xs text-slate-500">
                Try changing the workflow, status, or date range filter.
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-3 px-4">Workflow</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Started At</th>
                      <th className="py-3 px-3">Duration</th>
                      <th className="py-3 px-3">Failed Node</th>
                      <th className="py-3 px-3">Error Summary</th>
                      <th className="py-3 px-3">Execution ID</th>
                      <th className="py-3 px-4 text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {executions.map((ex) => (
                      <tr
                        key={`${ex.source}_${ex.executionId}`}
                        onClick={() => void openExecutionDetails(ex)}
                        className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                          ex.status === 'error' ? 'bg-red-50/30' : ''
                        }`}
                      >
                        <td className="py-3 px-4 font-medium text-slate-900 max-w-[230px]">
                          <div className="truncate">{ex.workflowName}</div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <StatusLabel status={EXEC_STATUS_LABEL[ex.status]} />
                        </td>
                        <td className="py-3 px-3 text-slate-600 whitespace-nowrap tabular-nums">
                          {ex.startedAt ? formatDateTime(ex.startedAt) : '—'}
                        </td>
                        <td className="py-3 px-3 text-slate-600 whitespace-nowrap tabular-nums">
                          {formatDuration(ex.durationMs)}
                        </td>
                        <td className="py-3 px-3 text-slate-700 font-mono text-[11px] max-w-[160px] truncate">
                          {ex.failedNode || '—'}
                        </td>
                        <td className="py-3 px-3 text-slate-600 max-w-[240px] truncate">
                          {ex.errorSummary || '—'}
                        </td>
                        <td className="py-3 px-3 font-mono-data text-[11px] text-slate-600 whitespace-nowrap">
                          {ex.executionId}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void openExecutionDetails(ex);
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-white cursor-pointer"
                          >
                            View details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {cursorHistory.length > 0 || nextCursor ? (
                <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Page {cursorHistory.length + 1}
                    {totalCount > 0 ? ` of ${Math.max(1, Math.ceil(totalCount / 25))} · ${totalCount} Meridian Desk executions` : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={cursorHistory.length === 0 || execLoading}
                      onClick={handlePrevPage}
                      className="px-3 py-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={!nextCursor || execLoading}
                      onClick={handleNextPage}
                      className="px-3 py-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* Captured Error Trigger Events (works even if REST API is unconfigured) */}
          {capturedErrors.length > 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Recent Error Trigger Captures (/api/n8n/error-logs)
                </h3>
                <span className="text-xs text-slate-500 tabular-nums">
                  {capturedErrors.length} captured
                </span>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {capturedErrors.map((ev) => (
                  <div
                    key={`${ev.workflowId}_${ev.executionId}_${ev.failedNode}`}
                    onClick={() => void openExecutionDetails(ev)}
                    className="py-2.5 flex items-center justify-between gap-4 hover:bg-slate-50 cursor-pointer rounded-lg px-2"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 truncate">{ev.workflowName}</p>
                      <p className="text-slate-600 truncate">
                        {ev.failedNode ? `[${ev.failedNode}] ` : ''}
                        {ev.errorSummary}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] font-mono text-slate-500">
                        {ev.executionId}
                      </span>
                      <StatusLabel status="Failed" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        /* Existing App Dispatch Logs Tab (100% preserved) */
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
                      statusFilter === st
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500">
                Logs reflect webhook dispatches from this app. Inbound callbacks post to{' '}
                <code className="font-mono">/api/n8n/events</code>.
              </p>
            </div>

            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTestWebhook()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {testing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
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
                  <div
                    key={ev.executionId}
                    className="py-2.5 flex items-center justify-between gap-4"
                  >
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
        </div>
      )}

      {/* n8n Execution Details Panel */}
      {detailOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-end p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl h-full sm:h-auto sm:max-h-[92vh] sm:rounded-2xl shadow-xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-900 truncate">
                  {detailData?.workflowName || detailOpen.workflowName}
                </h2>
                <p className="text-xs font-mono-data text-slate-500 mt-0.5">
                  Execution: {detailOpen.executionId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailOpen(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                aria-label="Close execution details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
              {detailLoading ? (
                <div className="py-10 flex flex-col items-center gap-2 text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <p>Fetching execution details…</p>
                </div>
              ) : detailError ? (
                <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-red-800">
                  {detailError}
                </div>
              ) : (
                (() => {
                  const item = detailData || detailOpen;
                  return (
                    <>
                      <div className="grid grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                        <div>
                          <p className="text-slate-500">Status</p>
                          <p className="mt-0.5">
                            <StatusLabel status={EXEC_STATUS_LABEL[item.status]} />
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Duration</p>
                          <p className="font-mono text-slate-900 mt-0.5">
                            {formatDuration(item.durationMs)}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Started At</p>
                          <p className="text-slate-900 mt-0.5">
                            {item.startedAt ? formatDateTime(item.startedAt) : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Failed Node</p>
                          <p className="font-mono text-slate-900 mt-0.5 break-all">
                            {item.failedNode || '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Workflow ID</p>
                          <p className="font-mono text-slate-900 mt-0.5">
                            {item.workflowId || '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Source</p>
                          <p className="text-slate-900 mt-0.5">
                            {item.source === 'error_trigger' ? 'Error Trigger' : 'n8n REST API'}
                          </p>
                        </div>
                      </div>

                      {isSafeHttpUrl(item.executionUrl) ? (
                        <a
                          href={item.executionUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#164E52] hover:underline"
                        >
                          Open Execution in n8n
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      ) : null}

                      {detailData?.errorMessage || item.errorSummary ? (
                        <div className="space-y-1">
                          <p className="font-medium text-red-700">Error Message</p>
                          <p className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-800 whitespace-pre-wrap break-words">
                            {detailData?.errorMessage || item.errorSummary}
                          </p>
                        </div>
                      ) : null}

                      {detailData?.errorDescription ? (
                        <div className="space-y-1">
                          <p className="font-medium text-slate-700">Error Description</p>
                          <p className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-700 whitespace-pre-wrap break-words">
                            {detailData.errorDescription}
                          </p>
                        </div>
                      ) : null}

                      {detailData?.errorStack ? (
                        <div className="space-y-1">
                          <p className="font-medium text-slate-700">Stack Trace (Redacted)</p>
                          <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg text-[11px] overflow-x-auto max-h-56 whitespace-pre-wrap break-words">
                            {detailData.errorStack}
                          </pre>
                        </div>
                      ) : null}
                    </>
                  );
                })()
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Existing App Dispatch Log Detail Modal */}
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
                <p className="font-mono-data text-slate-900 mt-0.5">
                  {selected.httpStatus || 'N/A'}
                </p>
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
