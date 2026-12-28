import { useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AreaChart,
  Area,
} from 'recharts';
import { ArrowRight, ExternalLink, Plus } from 'lucide-react';
import { StatusLabel } from '../StatusLabel';
import { getNoShowRate } from '../../lib/appointmentStatus';
import { formatDateTime, formatIsoDateDisplay, isSameLocalDay, toMillis } from '../../lib/formatters';
import type {
  AppointmentRecord,
  AutomationLogRecord,
  DoctorRecord,
  FollowupRecord,
  LeadRecord,
  NavSection,
} from '../../types';

interface Props {
  leads: LeadRecord[];
  appointments: AppointmentRecord[];
  doctors: DoctorRecord[];
  followups: FollowupRecord[];
  logs: AutomationLogRecord[];
  loading: boolean;
  onNavigate: (section: NavSection) => void;
  onSelectDoctor?: (doctorId: string) => void;
  onOpenBookingPage: () => void;
  onAddLeadClick: () => void;
}

export function DashboardView({
  leads,
  appointments,
  doctors,
  followups,
  logs,
  loading,
  onNavigate,
  onSelectDoctor,
  onOpenBookingPage,
  onAddLeadClick,
}: Props) {
  const metrics = useMemo(() => {
    const totalLeads = leads.length;
    const newToday = leads.filter((l) => isSameLocalDay(l.createdAt)).length;
    const qualified = leads.filter((l) =>
      ['Qualified', 'Appointment Requested', 'Booked'].includes(l.status),
    ).length;
    const pendingAppointments = appointments.filter(
      (a) =>
        ['Requested', 'Pending Confirmation'].includes(a.status) ||
        (a.status === 'Rescheduled' && !a.bookingConfirmed),
    ).length;
    const confirmedAppointments = appointments.filter(
      (a) => (a.status === 'Confirmed' || a.status === 'Rescheduled') && a.bookingConfirmed,
    ).length;
    const cancelledAppointments = appointments.filter((a) => a.status === 'Cancelled').length;
    const followupsQueued = leads.filter(
      (l) => !l.followUpOptOut && l.followupQueueStatus === 'queued',
    ).length + followups.filter((f) => !f.optOut && ['Scheduled', 'Pending'].includes(f.status)).length;
    const conversionRate =
      totalLeads > 0 ? Math.round((confirmedAppointments / totalLeads) * 1000) / 10 : 0;
    const {
      completed: completedAppointments,
      noShow: noShowAppointments,
      rate: noShowRate,
    } = getNoShowRate(appointments);

    return {
      totalLeads,
      newToday,
      qualified,
      pendingAppointments,
      confirmedAppointments,
      completedAppointments,
      noShowAppointments,
      cancelledAppointments,
      followupsQueued,
      conversionRate,
      noShowRate,
    };
  }, [leads, appointments, followups]);

  const statusChartData = useMemo(() => {
    const order = ['New', 'Contacted', 'Qualified', 'Appointment Requested', 'Booked', 'Lost'];
    return order.map((status) => ({
      status: status === 'Appointment Requested' ? 'Requested' : status,
      count: leads.filter((l) => l.status === status).length,
    }));
  }, [leads]);

  const trendChartData = useMemo(() => {
    const buckets = new Map<string, number>();
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const label = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(d);
      buckets.set(label, 0);
    }
    for (const appt of appointments) {
      const ms = toMillis(appt.createdAt);
      if (!ms) continue;
      const label = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(
        new Date(ms),
      );
      if (buckets.has(label)) {
        buckets.set(label, (buckets.get(label) || 0) + 1);
      }
    }
    return Array.from(buckets.entries()).map(([date, requests]) => ({ date, requests }));
  }, [appointments]);

  const recentLeads = leads.slice(0, 5);
  const upcomingAppointments = appointments
    .filter(
      (a) =>
        a.status !== 'Cancelled' &&
        a.status !== 'Completed' &&
        a.status !== 'No-show',
    )
    .slice(0, 5);
  const recentLogs = logs.slice(0, 5);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {Array.from({ length: 11 }).map((_, i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl p-4 h-24 animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl h-72 animate-pulse" />
          <div className="bg-white border border-slate-200 rounded-xl h-72 animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Metrics Row — Strictly Calculated From Actual Firestore Records */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Leads', value: metrics.totalLeads },
          { label: 'New Today', value: metrics.newToday },
          { label: 'Qualified', value: metrics.qualified },
          { label: 'Pending Appts', value: metrics.pendingAppointments },
          { label: 'Confirmed', value: metrics.confirmedAppointments },
          { label: 'Completed', value: metrics.completedAppointments },
          { label: 'No-show', value: metrics.noShowAppointments },
          { label: 'Cancelled', value: metrics.cancelledAppointments },
          { label: 'Follow-up Queue', value: metrics.followupsQueued },
          { label: 'Conversion Rate', value: `${metrics.conversionRate}%` },
          {
            label: 'No-show Rate',
            value: metrics.noShowRate === null ? '—' : `${metrics.noShowRate}%`,
          },
        ].map((item) => (
          <div key={item.label} className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">{item.label}</p>
            <p className="text-2xl font-semibold text-slate-900 tabular-nums mt-2">{item.value}</p>
          </div>
        ))}
      </div>

      {/* Empty Database Prompt */}
      {leads.length === 0 && appointments.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-xl">
            <h2 className="text-base font-semibold text-slate-900">
              No lead records yet in Firestore
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Every metric on this dashboard is calculated from live database records. Submit your
              first inquiry from the public booking page to test the n8n lead-intake webhook, or add
              a lead manually.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenBookingPage}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 transition-colors cursor-pointer"
            >
              Open Booking Page
              <ExternalLink className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onAddLeadClick}
              className="inline-flex items-center gap-2 px-4 py-2 border border-slate-200 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Lead
            </button>
          </div>
        </div>
      ) : null}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Lead Pipeline Breakdown</h2>
            <p className="text-xs text-slate-500 mt-0.5">Live distribution across lead statuses</p>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={statusChartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="status" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Appointment Request Trend</h2>
            <p className="text-xs text-slate-500 mt-0.5">Requests received over the last 7 days</p>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendChartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="requests"
                  stroke="#0f172a"
                  strokeWidth={2}
                  fill="#cbd5e1"
                  fillOpacity={0.35}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Leads + Upcoming Appointments + Automation Activity */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Recent Leads</h2>
            <button
              type="button"
              onClick={() => onNavigate('leads')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-5 font-medium">Name</th>
                  <th className="py-2.5 px-4 font-medium">Service</th>
                  <th className="py-2.5 px-4 font-medium">Doctor</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">CRM Sync</th>
                  <th className="py-2.5 px-5 font-medium text-right">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {recentLeads.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                      No leads recorded yet.
                    </td>
                  </tr>
                ) : (
                  recentLeads.map((lead) => (
                    <tr key={lead.leadId} className="hover:bg-slate-50">
                      <td className="py-3 px-5">
                        <p className="font-medium text-slate-900">{lead.fullName}</p>
                        <p className="text-xs text-slate-500">{lead.email}</p>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{lead.service}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {lead.doctorName || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={lead.status} />
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={lead.hubspotSynced ? 'Synced' : 'Pending'} />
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

        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Upcoming Appointments</h2>
              <button
                type="button"
                onClick={() => onNavigate('appointments')}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                Manage
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {upcomingAppointments.length === 0 ? (
                <p className="p-5 text-xs text-slate-500 text-center">No upcoming requests.</p>
              ) : (
                upcomingAppointments.map((appt) => (
                  <div key={appt.appointmentId} className="px-5 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{appt.fullName}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {appt.service} · {formatIsoDateDisplay(appt.preferredDate)} · {appt.preferredTime}
                      </p>
                      {appt.doctorName ? (
                        <p className="text-[11px] text-blue-700 mt-0.5">{appt.doctorName}</p>
                      ) : null}
                    </div>
                    <div className="text-right shrink-0">
                      <StatusLabel status={appt.status} />
                      {appt.status === 'Rescheduled' && appt.bookingConfirmed ? (
                        <p className="text-[11px] text-emerald-700 font-medium whitespace-nowrap">
                          Confirmed
                        </p>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Recent Automation Activity</h2>
              <button
                type="button"
                onClick={() => onNavigate('automation-logs')}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                Logs
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {recentLogs.length === 0 ? (
                <p className="p-5 text-xs text-slate-500 text-center">No webhook events logged yet.</p>
              ) : (
                recentLogs.map((log) => (
                  <div key={log.executionId} className="px-5 py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-slate-900 truncate">{log.workflowName}</p>
                      <StatusLabel status={log.status} />
                    </div>
                    <p className="text-xs text-slate-500 truncate">
                      {log.endpointType} · {formatDateTime(log.createdAt)}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Connected Doctor Dashboard Summary */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Doctors &amp; Assigned Patients</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Connected directly to online booking availability and patient transfers
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('doctors')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
          >
            Open Doctor Dashboard <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        {doctors.length === 0 ? (
          <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-600">
              No doctors configured yet. Add doctors and working hours in Doctor Dashboard so
              patients can select a doctor during booking.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('doctors')}
              className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Configure Doctors
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
            {doctors.map((doc) => {
              const docAppts = appointments.filter((a) => a.doctorId === doc.doctorId);
              const pendingCount = docAppts.filter(
                (a) =>
                  ['Requested', 'Pending Confirmation'].includes(a.status) ||
                  (a.status === 'Rescheduled' && !a.bookingConfirmed),
              ).length;
              const confirmedCount = docAppts.filter(
                (a) => (a.status === 'Confirmed' || a.status === 'Rescheduled') && a.bookingConfirmed,
              ).length;
              const leadCount = leads.filter((l) => l.doctorId === doc.doctorId).length;
              return (
                <button
                  key={doc.doctorId}
                  type="button"
                  onClick={() => {
                    if (onSelectDoctor) {
                      onSelectDoctor(doc.doctorId);
                    } else {
                      onNavigate('doctors');
                    }
                  }}
                  className="p-5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">{doc.name}</p>
                      <p className="text-xs text-slate-500 truncate">{doc.specialty}</p>
                    </div>
                    <span
                      className={`text-[11px] font-medium shrink-0 ${
                        doc.active ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {doc.active ? 'Active' : 'Paused'}
                    </span>
                  </div>
                  <div className="mt-3 flex items-center gap-3 text-xs text-slate-600 tabular-nums">
                    <span>{leadCount} leads</span>
                    <span>·</span>
                    <span>{pendingCount} pending</span>
                    <span>·</span>
                    <span>{confirmedCount} confirmed</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
