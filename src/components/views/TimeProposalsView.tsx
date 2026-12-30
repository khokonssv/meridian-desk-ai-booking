import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import {
  fetchAdminTimeProposals,
  submitAdminTimeProposalDecision,
} from '../../lib/api';
import { syncAcceptedProposalToFirestore } from '../../lib/dataService';
import { auth } from '../../lib/firebase';
import { StatusLabel } from '../StatusLabel';
import type {
  TimeProposalDecision,
  TimeProposalDecisionResponse,
  TimeProposalErrorCode,
  TimeProposalRecord,
  TimeProposalStatus,
  UserRole,
} from '../../types';

interface Props {
  userRole: UserRole;
  onPendingCountChange?: (count: number) => void;
  onCalendarRefresh?: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const STATUS_DISPLAY: Record<TimeProposalStatus, string> = {
  pending: 'Pending',
  accepted: 'Accepted',
  rejected: 'Rejected',
  needs_review: 'Needs Review',
};

const STATUS_SORT_WEIGHT: Record<TimeProposalStatus, number> = {
  pending: 0,
  needs_review: 1,
  accepted: 2,
  rejected: 3,
};

function formatRangeInZone(startIso: string, endIso: string, timeZone: string): {
  primary: string;
  secondary: string;
} {
  if (!startIso) {
    return { primary: 'Not provided', secondary: '' };
  }
  const startDate = new Date(startIso);
  if (Number.isNaN(startDate.getTime())) {
    return { primary: startIso, secondary: '' };
  }
  const safeZone = (() => {
    const candidate = timeZone || 'Asia/Dhaka';
    try {
      Intl.DateTimeFormat(undefined, { timeZone: candidate });
      return candidate;
    } catch {
      return 'Asia/Dhaka';
    }
  })();

  const dateFmt = new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...(safeZone ? { timeZone: safeZone } : {}),
  });
  const timeFmt = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    ...(safeZone ? { timeZone: safeZone } : {}),
  });

  const primary = dateFmt.format(startDate);
  let secondary = timeFmt.format(startDate);
  if (endIso) {
    const endDate = new Date(endIso);
    if (!Number.isNaN(endDate.getTime())) {
      secondary = `${secondary} – ${timeFmt.format(endDate)}`;
    }
  }
  return { primary, secondary };
}

function formatReceivedAt(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

function parseIsoTimestampMs(value: string): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

function isAcceptedParseStatus(parseStatus: string): boolean {
  const norm = (parseStatus || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return !norm || norm === 'ready' || norm === 'ok' || norm === 'parsed';
}

function getAcceptValidationError(proposal: TimeProposalRecord | null): string | null {
  if (!proposal) return 'No proposal selected.';
  if (proposal.status !== 'pending' && proposal.status !== 'needs_review') {
    return `This proposal is already ${STATUS_DISPLAY[proposal.status]}.`;
  }
  if (proposal.hasDateConflict) {
    return (
      proposal.dateConflictNote ||
      'Cannot accept while proposed date sources conflict. Manual review required.'
    );
  }
  if (proposal.calendarId && proposal.calendarIdValid === false) {
    return (
      proposal.calendarIdError ||
      'Cannot accept until the Google Calendar ID is valid.'
    );
  }
  if (proposal.calendarEventIdValid === false) {
    return proposal.calendarEventId
      ? 'Cannot accept until the Google Calendar Event ID is valid.'
      : 'Cannot accept because the Google Calendar Event ID is missing.';
  }
  const startRaw = typeof proposal.proposedStart === 'string' ? proposal.proposedStart.trim() : '';
  const endRaw = typeof proposal.proposedEnd === 'string' ? proposal.proposedEnd.trim() : '';
  if (!startRaw || !endRaw) {
    return 'Cannot accept because proposed start or end timestamp is missing.';
  }
  const startMs = parseIsoTimestampMs(startRaw);
  const endMs = parseIsoTimestampMs(endRaw);
  if (startMs === null || endMs === null) {
    return 'Cannot accept because proposed start or end timestamp is invalid.';
  }
  if (endMs <= startMs) {
    return 'Cannot accept because proposed end time must be after start time.';
  }
  return null;
}

function isSafeHttpUrl(raw: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function TimeProposalsView({
  userRole,
  onPendingCountChange,
  onCalendarRefresh,
  onToast,
}: Props) {
  const [proposals, setProposals] = useState<TimeProposalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadErrorCode, setLoadErrorCode] = useState<TimeProposalErrorCode | ''>('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TimeProposalStatus>('all');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmDecision, setConfirmDecision] = useState<TimeProposalDecision | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>('');
  const [decisionBanner, setDecisionBanner] = useState<{
    proposalId: string;
    tone: 'success' | 'warning' | 'error';
    title: string;
    detail: string;
  } | null>(null);

  const submittingRef = useRef(false);
  const isMountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const knownProposalIdsRef = useRef<Set<string> | null>(null);

  const isAdmin = userRole === 'admin';

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadProposals = useCallback(async (options?: { background?: boolean }) => {
    const requestId = ++requestIdRef.current;

    if (!isAdmin) {
      if (!isMountedRef.current || requestId !== requestIdRef.current) return;
      setLoading(false);
      setRefreshing(false);
      setLoadError('Only verified administrators can view and manage appointment time proposals.');
      setLoadErrorCode('UNAUTHORIZED');
      return;
    }

    const isBackground = Boolean(options?.background && hasLoadedOnceRef.current);
    if (isBackground) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError('');
    setLoadErrorCode('');
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        if (!isMountedRef.current || requestId !== requestIdRef.current) return;
        setLoadError('Please sign in with an administrator account to load proposals.');
        setLoadErrorCode('UNAUTHORIZED');
        setProposals([]);
        onPendingCountChange?.(0);
        return;
      }

      const idToken = await currentUser.getIdToken();
      const res = await fetchAdminTimeProposals(idToken);
      if (!isMountedRef.current || requestId !== requestIdRef.current) return;

      setConfigured(res.configured !== false);

      if (!res.ok) {
        if (!isBackground) {
          setProposals([]);
          onPendingCountChange?.(0);
        }
        setLoadErrorCode(res.code || 'N8N_UNAVAILABLE');
        setLoadError(
          res.error ||
            (res.configured === false
              ? 'Appointment Time Proposals integration is not configured yet.'
              : 'Failed to load appointment time proposals.'),
        );
        return;
      }

      const rawList = Array.isArray(res.proposals) ? res.proposals : [];
      // Deduplicate by proposal ID so duplicate rows never appear in the dashboard.
      const dedupedMap = new Map<string, TimeProposalRecord>();
      for (const item of rawList) {
        if (item?.id) dedupedMap.set(item.id, item);
      }
      const list = Array.from(dedupedMap.values());

      // Notify administrator when a new proposal arrives after initial load.
      const currentIds = new Set(list.map((p) => p.id));
      if (knownProposalIdsRef.current !== null) {
        const newlyArrived = list.filter((p) => !knownProposalIdsRef.current!.has(p.id));
        if (newlyArrived.length > 0) {
          const description =
            newlyArrived.length === 1
              ? `${newlyArrived[0].customerName || 'A patient'} proposed a new time (${STATUS_DISPLAY[newlyArrived[0].status]}).`
              : `${newlyArrived.length} new proposals are now available for review.`;
          onToast('info', 'New appointment time proposal received.', description);
        }
      }
      knownProposalIdsRef.current = currentIds;

      hasLoadedOnceRef.current = true;
      setProposals(list);
      const pendingCount = list.filter(
        (p) => p.status === 'pending' || p.status === 'needs_review',
      ).length;
      onPendingCountChange?.(pendingCount);
    } catch (err) {
      if (!isMountedRef.current || requestId !== requestIdRef.current) return;
      if (!isBackground) {
        setProposals([]);
        onPendingCountChange?.(0);
      }
      setLoadErrorCode('N8N_UNAVAILABLE');
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load appointment time proposals.',
      );
    } finally {
      if (isMountedRef.current && requestId === requestIdRef.current) {
        setLoading(false);
        setRefreshing(false);
        setLastRefreshedAt(new Date().toISOString());
      }
    }
  }, [isAdmin, onPendingCountChange, onToast]);

  useEffect(() => {
    void loadProposals();
  }, [loadProposals]);

  // Automatic silent background polling every 12 seconds (Vercel serverless compatible),
  // paused during review confirmation or active submission.
  useEffect(() => {
    if (!isAdmin || !configured) return;
    const timer = window.setInterval(() => {
      if (submittingRef.current || confirmDecision || document.hidden) return;
      void loadProposals({ background: true });
    }, 12_000);
    const onFocusOrVisible = () => {
      if (document.hidden || submittingRef.current || confirmDecision) return;
      void loadProposals({ background: true });
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [isAdmin, configured, confirmDecision, loadProposals]);

  const counts = useMemo(() => {
    const out = { pending: 0, needs_review: 0, accepted: 0, rejected: 0 };
    for (const p of proposals) {
      out[p.status] += 1;
    }
    return out;
  }, [proposals]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...proposals]
      .filter((p) => {
        if (statusFilter !== 'all' && p.status !== statusFilter) return false;
        if (!q) return true;
        return (
          p.customerName.toLowerCase().includes(q) ||
          p.customerEmail.toLowerCase().includes(q) ||
          p.phone.toLowerCase().includes(q) ||
          p.leadId.toLowerCase().includes(q) ||
          p.service.toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const weightDiff = STATUS_SORT_WEIGHT[a.status] - STATUS_SORT_WEIGHT[b.status];
        if (weightDiff !== 0) return weightDiff;
        const tA = new Date(a.receivedAt || a.proposedStart || 0).getTime() || 0;
        const tB = new Date(b.receivedAt || b.proposedStart || 0).getTime() || 0;
        if (tB !== tA) return tB - tA;
        const numA = Number(a.id);
        const numB = Number(b.id);
        if (Number.isFinite(numA) && Number.isFinite(numB)) {
          return numB - numA;
        }
        return b.id.localeCompare(a.id);
      });
  }, [proposals, search, statusFilter]);

  const selected = useMemo(
    () => proposals.find((p) => p.id === selectedId) || null,
    [proposals, selectedId],
  );

  const selectedAcceptError = useMemo(
    () => getAcceptValidationError(selected),
    [selected],
  );
  const selectedCanAccept = Boolean(selected && !selectedAcceptError);

  const selectedCanReject = Boolean(
    selected && (selected.status === 'pending' || selected.status === 'needs_review'),
  );

  async function executeDecision(decision: TimeProposalDecision) {
    if (!selected || submitting || submittingRef.current) return;
    if (decision === 'accept' && !selectedCanAccept) return;

    const currentUser = auth.currentUser;
    if (!currentUser) {
      setDecisionBanner({
        proposalId: selected.id,
        tone: 'error',
        title: 'Unauthorized administrator',
        detail: 'Your session expired. Sign in again as a verified administrator.',
      });
      setConfirmDecision(null);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setDecisionBanner(null);

    try {
      const idToken = await currentUser.getIdToken();
      const res: TimeProposalDecisionResponse = await submitAdminTimeProposalDecision(
        selected.id,
        decision,
        idToken,
      );

      if (res.code === 'NOT_CONFIGURED' || res.configured === false) {
        setConfigured(false);
        setDecisionBanner({
          proposalId: selected.id,
          tone: 'error',
          title: 'Integration not configured',
          detail:
            res.error ||
            'Set N8N_PROPOSAL_DECISION_WEBHOOK_URL and N8N_PROPOSAL_API_TOKEN on the server.',
        });
        onToast('error', 'Not configured', res.error || 'n8n decision webhook is not configured.');
        return;
      }

      if (res.code === 'NOT_FOUND') {
        setDecisionBanner({
          proposalId: selected.id,
          tone: 'error',
          title: 'Proposal not found',
          detail: res.error || 'This proposal no longer exists. Refreshing list…',
        });
        onToast('error', 'Proposal not found', res.error);
        await loadProposals({ background: true });
        return;
      }

      if (res.code === 'ALREADY_PROCESSED' || res.code === 'ALREADY_PROCESSING') {
        setDecisionBanner({
          proposalId: selected.id,
          tone: 'warning',
          title: 'Proposal already processed',
          detail: res.error || 'This proposal was already decided. Refreshing list…',
        });
        onToast('info', 'Proposal already processed', res.error);
        await loadProposals();
        return;
      }

      if (res.code === 'UNAUTHORIZED') {
        setDecisionBanner({
          proposalId: selected.id,
          tone: 'error',
          title: 'Unauthorized administrator',
          detail: res.error || 'Only verified administrators can accept or reject proposals.',
        });
        onToast('error', 'Unauthorized', res.error);
        return;
      }

      if (
        res.code === 'INVALID_CALENDAR_ID' ||
        res.code === 'DATE_CONFLICT' ||
        res.code === 'INVALID_REQUEST'
      ) {
        const title =
          res.code === 'DATE_CONFLICT'
            ? 'Conflicting proposed dates — Accept blocked'
            : res.code === 'INVALID_CALENDAR_ID'
              ? 'Invalid or incomplete Calendar ID — Accept blocked'
              : 'Verification failed — Accept blocked';
        const detailParts = [
          res.error ||
            'This proposal cannot be accepted automatically until the validation issue is corrected.',
          res.failedNode ? `Failed node: ${res.failedNode}.` : '',
          res.googleApiError && !(res.error || '').includes(res.googleApiError)
            ? `Google API error: ${res.googleApiError}`
            : '',
        ].filter(Boolean);
        setDecisionBanner({
          proposalId: selected.id,
          tone: 'error',
          title,
          detail: detailParts.join(' '),
        });
        onToast('error', title, detailParts.join(' '));
        await loadProposals();
        return;
      }

      if (res.code === 'CALENDAR_UPDATE_FAILED') {
        // Never mark Accepted if Calendar update failed; show exact node & Google API error.
        const detailParts = [
          res.error ||
            'Google Calendar could not be updated. The original appointment was preserved and this proposal is marked Needs Review.',
          res.failedNode ? `Failed node: ${res.failedNode}.` : '',
          res.googleApiError && !(res.error || '').includes(res.googleApiError)
            ? `Google API error: ${res.googleApiError}`
            : '',
        ].filter(Boolean);
        setDecisionBanner({
          proposalId: selected.id,
          tone: 'error',
          title: 'Calendar update failed (marked Needs Review)',
          detail: detailParts.join(' '),
        });
        onToast('error', 'Calendar update failed', detailParts.join(' '));
        await loadProposals();
        return;
      }

      const syncCalendarAfterAccept = async (
        proposal: TimeProposalRecord,
        decisionRes: TimeProposalDecisionResponse,
      ): Promise<{ ok: boolean; warning?: string }> => {
        try {
          const syncResult = await syncAcceptedProposalToFirestore({
            leadId: proposal.leadId,
            calendarId: proposal.calendarId,
            calendarEventId: decisionRes.calendarEventId || proposal.calendarEventId,
            calendarEventUrl: decisionRes.calendarEventUrl || proposal.calendarEventUrl,
            proposedStart: decisionRes.updatedStart || proposal.proposedStart,
            proposedEnd: decisionRes.updatedEnd || proposal.proposedEnd,
            timeZone: proposal.timeZone || 'Asia/Dhaka',
          });
          if (onCalendarRefresh) {
            await onCalendarRefresh();
          }
          if (!syncResult.synced) {
            return {
              ok: false,
              warning:
                syncResult.reason === 'not_found'
                  ? 'No matching dashboard appointment record was found to move automatically.'
                  : 'The proposal timestamp could not be parsed for the dashboard calendar.',
            };
          }
          return { ok: true };
        } catch (syncErr) {
          const detail =
            syncErr instanceof Error ? syncErr.message : 'Unable to refresh dashboard calendar.';
          return {
            ok: false,
            warning: `Dashboard calendar refresh failed: ${detail}`,
          };
        }
      };

      if (res.partialSuccess && res.code === 'EMAIL_FAILED') {
        const accepted = res.status === 'accepted';
        const calendarSync =
          accepted && res.calendarUpdated
            ? await syncCalendarAfterAccept(selected, res)
            : { ok: true as const };
        const detailParts = [
          res.message || '',
          res.warning ? `Email details: ${res.warning}` : '',
          !calendarSync.ok && calendarSync.warning
            ? `Google Calendar was updated, but ${calendarSync.warning}`
            : '',
        ].filter(Boolean);
        setDecisionBanner({
          proposalId: selected.id,
          tone: 'warning',
          title: accepted
            ? !calendarSync.ok
              ? 'Calendar updated — email & dashboard sync need attention'
              : 'Calendar updated — patient email failed'
            : 'Proposal rejected — patient email failed',
          detail: detailParts.join(' '),
        });
        onToast(
          'info',
          accepted ? 'Accepted (email failed)' : 'Rejected (email failed)',
          detailParts.join(' ') || res.message,
        );
        await loadProposals();
        return;
      }

      if (!res.ok) {
        setDecisionBanner({
          proposalId: selected.id,
          tone: 'error',
          title: 'n8n integration unavailable',
          detail: res.error || 'Unable to complete the proposal decision.',
        });
        onToast('error', 'Action failed', res.error);
        return;
      }

      if (decision === 'accept' && res.calendarUpdated) {
        const calendarSync = await syncCalendarAfterAccept(selected, res);
        await loadProposals();
        if (!calendarSync.ok) {
          const warnMsg =
            `The appointment was updated in Google Calendar and the proposal is Accepted, but the dashboard calendar could not fully refresh. ${calendarSync.warning || ''}`.trim();
          setDecisionBanner({
            proposalId: selected.id,
            tone: 'warning',
            title: 'Google Calendar updated — dashboard refresh warning',
            detail: warnMsg,
          });
          onToast('info', 'Calendar updated (refresh warning)', warnMsg);
          return;
        }
      } else {
        await loadProposals();
      }

      setDecisionBanner({
        proposalId: selected.id,
        tone: 'success',
        title: decision === 'accept' ? 'Proposed time accepted' : 'Proposed time rejected',
        detail:
          res.message ||
          (decision === 'accept'
            ? 'The existing Google Calendar event and dashboard calendar were updated, and the patient was emailed.'
            : 'The original Google Calendar event was left unchanged and the patient was emailed.'),
      });
      onToast(
        'success',
        decision === 'accept' ? 'Proposed time accepted' : 'Proposed time rejected',
        res.message,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach server.';
      setDecisionBanner({
        proposalId: selected.id,
        tone: 'error',
        title: 'Decision request failed',
        detail: msg,
      });
      onToast('error', 'Decision request failed', msg);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      setConfirmDecision(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header & Summary Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Appointment Time Proposals</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Review patient-proposed Google Calendar reschedules. A proposal is not confirmed until accepted and updated in Google Calendar.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
          {lastRefreshedAt ? (
            <span className="text-[11px] text-slate-400">
              Updated {formatReceivedAt(lastRefreshedAt)} · Auto-sync 12s
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => void loadProposals({ background: hasLoadedOnceRef.current })}
            disabled={loading || refreshing || submitting}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`} />
            Refresh Proposals
          </button>
        </div>
      </div>

      {/* Status Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('pending')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            statusFilter === 'pending'
              ? 'bg-amber-50 border-amber-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Pending</p>
          <p className="text-2xl font-semibold text-amber-700 mt-1 tabular-nums">
            {counts.pending}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('needs_review')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            statusFilter === 'needs_review'
              ? 'bg-amber-50 border-amber-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Needs Review</p>
          <p className="text-2xl font-semibold text-slate-800 mt-1 tabular-nums">
            {counts.needs_review}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('accepted')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            statusFilter === 'accepted'
              ? 'bg-emerald-50 border-emerald-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Accepted</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-1 tabular-nums">
            {counts.accepted}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('rejected')}
          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
            statusFilter === 'rejected'
              ? 'bg-red-50 border-red-300'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Rejected</p>
          <p className="text-2xl font-semibold text-red-700 mt-1 tabular-nums">
            {counts.rejected}
          </p>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by patient name, email, phone, Lead ID, or service…"
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'pending', label: 'Pending' },
              { id: 'needs_review', label: 'Needs Review' },
              { id: 'accepted', label: 'Accepted' },
              { id: 'rejected', label: 'Rejected' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* State Panels */}
      {!isAdmin ? (
        <div className="bg-red-50 border border-red-200 rounded-xl p-6 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-red-900">Unauthorized administrator</h3>
            <p className="text-xs text-red-800 leading-relaxed">
              Only verified administrators can view, accept, or reject patient-proposed appointment times.
            </p>
          </div>
        </div>
      ) : loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 flex flex-col items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-slate-700" />
          <p className="text-sm">Loading appointment time proposals…</p>
        </div>
      ) : !configured || loadErrorCode === 'NOT_CONFIGURED' || loadErrorCode === 'INVALID_CONFIG' ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-amber-900">
              Time Proposals n8n integration not configured
            </h3>
            <p className="text-xs text-amber-900/90 leading-relaxed max-w-2xl">
              {loadError ||
                'Connect the n8n proposal list and decision webhooks on the server to load live patient proposals. No fake proposals or local approvals are shown.'}
            </p>
            <div className="text-[11px] font-mono text-amber-900 bg-white/70 border border-amber-200 rounded-lg p-3 space-y-1">
              <div>N8N_PROPOSAL_LIST_WEBHOOK_URL</div>
              <div>N8N_PROPOSAL_DECISION_WEBHOOK_URL</div>
              <div>N8N_PROPOSAL_API_TOKEN</div>
            </div>
          </div>
        </div>
      ) : loadError ? (
        <div className="bg-red-50 border border-red-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-red-900">
                {loadErrorCode === 'UNAUTHORIZED'
                  ? 'Unauthorized administrator'
                  : 'Failed to load proposals'}
              </h3>
              <p className="text-xs text-red-800 leading-relaxed">{loadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadProposals()}
            className="px-3.5 py-2 text-xs font-medium bg-white text-red-800 border border-red-300 rounded-lg hover:bg-red-100 self-start sm:self-auto cursor-pointer"
          >
            Try Again
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <CalendarClock className="w-7 h-7 text-slate-400 mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-slate-800">
              {proposals.length === 0
                ? 'No appointment time proposals yet'
                : 'No proposals match your filter'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {proposals.length === 0
                ? 'When a patient proposes a new time on a Google Calendar invite and n8n records it, the request will appear here for review.'
                : 'Try switching status filters or clearing your search query.'}
            </p>
          </div>
          {proposals.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setSearch('');
              }}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Show All Proposals ({proposals.length})
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden lg:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-3 px-4">Patient</th>
                    <th className="py-3 px-3">Lead / Service</th>
                    <th className="py-3 px-3">Original Time</th>
                    <th className="py-3 px-3">Proposed Time</th>
                    <th className="py-3 px-3">Time Zone</th>
                    <th className="py-3 px-3">Received</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filtered.map((p) => {
                    const orig = formatRangeInZone(p.originalStart, p.originalEnd, p.timeZone);
                    const prop = formatRangeInZone(p.proposedStart, p.proposedEnd, p.timeZone);
                    const isPending = p.status === 'pending';
                    return (
                      <tr
                        key={p.id}
                        onClick={() => {
                          setSelectedId(p.id);
                          setDecisionBanner(null);
                        }}
                        className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                          isPending ? 'bg-amber-50/30' : ''
                        }`}
                      >
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-slate-900">{p.customerName}</div>
                          <div className="text-slate-500 mt-0.5">{p.customerEmail || '—'}</div>
                          {p.phone ? <div className="text-slate-500">{p.phone}</div> : null}
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-mono text-[11px] text-slate-700">
                            {p.leadId || '—'}
                          </div>
                          <div className="text-slate-600 mt-0.5">{p.service || '—'}</div>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="text-slate-800">{orig.primary}</div>
                          {orig.secondary ? (
                            <div className="text-slate-500 mt-0.5">{orig.secondary}</div>
                          ) : null}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="font-medium text-slate-900">{prop.primary}</div>
                          {prop.secondary ? (
                            <div className="text-[#164E52] font-medium mt-0.5">
                              {prop.secondary}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3.5 px-3 text-slate-600 whitespace-nowrap">
                          {p.timeZone}
                        </td>
                        <td className="py-3.5 px-3 text-slate-500 whitespace-nowrap">
                          {formatReceivedAt(p.receivedAt)}
                        </td>
                        <td className="py-3.5 px-3">
                          <StatusLabel status={STATUS_DISPLAY[p.status]} />
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(p.id);
                              setDecisionBanner(null);
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-white cursor-pointer"
                          >
                            {isPending || p.status === 'needs_review' ? 'Review' : 'View'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile / Tablet Cards */}
          <div className="lg:hidden space-y-3">
            {filtered.map((p) => {
              const orig = formatRangeInZone(p.originalStart, p.originalEnd, p.timeZone);
              const prop = formatRangeInZone(p.proposedStart, p.proposedEnd, p.timeZone);
              const isPending = p.status === 'pending';
              return (
                <div
                  key={p.id}
                  onClick={() => {
                    setSelectedId(p.id);
                    setDecisionBanner(null);
                  }}
                  className={`p-4 rounded-xl border space-y-3 cursor-pointer ${
                    isPending
                      ? 'bg-amber-50/40 border-amber-200'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {p.customerName}
                      </p>
                      <p className="text-xs text-slate-500 truncate">{p.customerEmail || '—'}</p>
                      {p.phone ? <p className="text-xs text-slate-500">{p.phone}</p> : null}
                    </div>
                    <StatusLabel status={STATUS_DISPLAY[p.status]} />
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-200/70">
                    <div>
                      <p className="text-[11px] text-slate-500">Original</p>
                      <p className="text-slate-800 mt-0.5">{orig.primary}</p>
                      <p className="text-slate-500">{orig.secondary}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Proposed</p>
                      <p className="font-medium text-slate-900 mt-0.5">{prop.primary}</p>
                      <p className="font-medium text-[#164E52]">{prop.secondary}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-2 border-t border-slate-200/70">
                    <span>
                      {p.service || '—'} · {p.timeZone}
                    </span>
                    <span className="font-mono">{p.leadId || '—'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Proposal Detail Modal / Slide-over */}
      {selected ? (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-slate-900/40 p-0 sm:p-4">
          <div className="w-full sm:max-w-lg h-full sm:h-auto sm:max-h-[92vh] bg-white sm:rounded-2xl shadow-xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="text-base font-semibold text-slate-900 truncate">
                    {selected.customerName}
                  </h3>
                  <StatusLabel status={STATUS_DISPLAY[selected.status]} />
                </div>
                <p className="text-xs text-slate-500 mt-0.5 font-mono">
                  Proposal: {selected.id}
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setSelectedId(null);
                  setConfirmDecision(null);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                aria-label="Close proposal details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {decisionBanner && decisionBanner.proposalId === selected.id ? (
                <div
                  className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                    decisionBanner.tone === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : decisionBanner.tone === 'warning'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  {decisionBanner.tone === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : decisionBanner.tone === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <p className="font-semibold">{decisionBanner.title}</p>
                    <p className="leading-relaxed">{decisionBanner.detail}</p>
                  </div>
                </div>
              ) : null}

              {selected.status === 'needs_review' ||
              !isAcceptedParseStatus(selected.parseStatus) ||
              selected.hasDateConflict ||
              (selected.calendarId && selected.calendarIdValid === false) ||
              selected.calendarEventIdValid === false ||
              selected.googleApiError ? (
                <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1.5 min-w-0">
                    <p className="font-semibold">Proposal details need review</p>
                    <p className="leading-relaxed">
                      {selected.parseNote ||
                        selected.dateConflictNote ||
                        selected.calendarIdError ||
                        'The proposed date, time, or calendar update could not be completed automatically. Review the details below before retrying.'}
                    </p>
                    {selected.hasDateConflict &&
                    (selected.subjectProposedStart ||
                      selected.bodyProposedStart ||
                      selected.calendarProposedStart) ? (
                      <div className="mt-1 p-2.5 rounded-lg bg-white/80 border border-amber-200 text-[11px] font-mono space-y-0.5 break-all">
                        {selected.subjectProposedStart ? (
                          <div>Subject: {selected.subjectProposedStart}</div>
                        ) : null}
                        {selected.bodyProposedStart ? (
                          <div>Body: {selected.bodyProposedStart}</div>
                        ) : null}
                        {selected.calendarProposedStart ? (
                          <div>Calendar Event: {selected.calendarProposedStart}</div>
                        ) : null}
                      </div>
                    ) : null}
                    {selected.failedNode ? (
                      <p className="text-[11px] font-mono break-all">
                        Failed node: {selected.failedNode}
                      </p>
                    ) : null}
                    {selected.googleApiError ? (
                      <p className="text-[11px] font-mono break-all text-red-800">
                        Error: {selected.googleApiError}
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {/* Time Comparison */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Original Appointment
                  </p>
                  {(() => {
                    const orig = formatRangeInZone(
                      selected.originalStart,
                      selected.originalEnd,
                      selected.timeZone,
                    );
                    return (
                      <div className="mt-1.5">
                        <p className="text-sm font-semibold text-slate-900">{orig.primary}</p>
                        <p className="text-xs text-slate-600 mt-0.5">{orig.secondary || '—'}</p>
                      </div>
                    );
                  })()}
                </div>
                <div className="p-3.5 rounded-xl border border-[#C4A46B]/50 bg-[#FAF9F5]">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-[#164E52]">
                    Proposed New Time
                  </p>
                  {(() => {
                    const prop = formatRangeInZone(
                      selected.proposedStart,
                      selected.proposedEnd,
                      selected.timeZone,
                    );
                    return (
                      <div className="mt-1.5">
                        <p className="text-sm font-semibold text-[#103B3E]">{prop.primary}</p>
                        <p className="text-xs text-[#164E52] font-medium mt-0.5">
                          {prop.secondary || '—'}
                        </p>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Patient Info */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Patient &amp; Treatment
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50/60 border border-slate-200 rounded-xl p-3.5">
                  <div>
                    <p className="text-slate-500">Patient Email</p>
                    <p className="text-slate-900 font-medium mt-0.5 flex items-center gap-1.5 break-all">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {selected.customerEmail || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Phone Number</p>
                    <p className="text-slate-900 font-medium mt-0.5 flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {selected.phone || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Treatment / Service</p>
                    <p className="text-slate-900 font-medium mt-0.5">{selected.service || '—'}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Time Zone</p>
                    <p className="text-slate-900 font-medium mt-0.5">{selected.timeZone}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Proposal Received</p>
                    <p className="text-slate-900 mt-0.5">{formatReceivedAt(selected.receivedAt)}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Parse Status</p>
                    <p className="text-slate-900 mt-0.5 capitalize">{selected.parseStatus}</p>
                  </div>
                </div>
              </div>

              {/* References */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  References
                </h4>
                <div className="space-y-2 text-xs border border-slate-200 rounded-xl p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Lead Reference</span>
                    <span className="font-mono text-slate-900">{selected.leadId || '—'}</span>
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-slate-500 shrink-0">Calendar ID</span>
                    <span
                      className={`font-mono break-all text-right ${
                        selected.calendarIdValid === false
                          ? 'text-red-700 font-medium'
                          : 'text-slate-900'
                      }`}
                    >
                      {selected.calendarId || '—'}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-slate-500 shrink-0">Google Calendar Event</span>
                    <span
                      className={`font-mono break-all text-right ${
                        selected.calendarEventIdValid === false
                          ? 'text-red-700 font-medium'
                          : 'text-slate-900'
                      }`}
                    >
                      {selected.calendarEventId || '—'}
                    </span>
                  </div>
                  {isSafeHttpUrl(selected.calendarEventUrl) ? (
                    <div className="pt-1 flex justify-end">
                      <a
                        href={selected.calendarEventUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#164E52] hover:underline"
                      >
                        Open Calendar Event
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Patient Notes */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Patient Notes
                </h4>
                <p className="text-xs text-slate-700 leading-relaxed border border-slate-200 rounded-xl p-3.5 bg-white whitespace-pre-wrap">
                  {selected.notes || 'No notes provided with this proposal.'}
                </p>
              </div>

              {selected.status === 'accepted' || selected.status === 'rejected' ? (
                <div className="text-xs text-slate-500 border-t border-slate-200 pt-3 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Status: <strong className="text-slate-800">{STATUS_DISPLAY[selected.status]}</strong>
                  </span>
                  {selected.decidedAt ? (
                    <span>Updated {formatReceivedAt(selected.decidedAt)}</span>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Footer Actions */}
            {selected.status === 'pending' || selected.status === 'needs_review' ? (
              <div className="px-5 py-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2.5">
                <button
                  type="button"
                  disabled={!selectedCanReject || submitting}
                  onClick={() => setConfirmDecision('reject')}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Reject Proposed Time
                </button>
                <button
                  type="button"
                  disabled={!selectedCanAccept || submitting}
                  onClick={() => setConfirmDecision('accept')}
                  title={selectedAcceptError || undefined}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-lg hover:bg-[#103B3E] disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Accept Proposed Time
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Confirmation Dialog */}
      {selected && confirmDecision ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-slate-900">
                {confirmDecision === 'accept'
                  ? 'Accept Proposed Time?'
                  : 'Reject Proposed Time?'}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {confirmDecision === 'accept'
                  ? 'This will update the existing Google Calendar event to the proposed start and end times (preserving attendees and details), notify attendees, and send a confirmation email to the patient. No duplicate event will be created.'
                  : 'This will mark the proposal Rejected, leave the original Google Calendar event unchanged (not cancelled), and send a polite email asking the patient to contact Meridian Desk Customer Support.'}
              </p>
            </div>

            {(() => {
              const prop = formatRangeInZone(
                selected.proposedStart,
                selected.proposedEnd,
                selected.timeZone,
              );
              return (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="font-semibold text-slate-900">{selected.customerName}</div>
                  <div className="text-slate-600">
                    Proposed: {prop.primary}
                    {prop.secondary ? ` · ${prop.secondary}` : ''} ({selected.timeZone})
                  </div>
                </div>
              );
            })()}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmDecision(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void executeDecision(confirmDecision)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-50 cursor-pointer ${
                  confirmDecision === 'accept'
                    ? 'bg-[#164E52] hover:bg-[#103B3E]'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                {submitting
                  ? 'Processing…'
                  : confirmDecision === 'accept'
                    ? 'Confirm Accept'
                    : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
