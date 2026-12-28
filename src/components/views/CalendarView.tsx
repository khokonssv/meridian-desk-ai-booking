import { useState } from 'react';
import { formatIsoDateDisplay, getTodayIso } from '../../lib/formatters';
import { StatusLabel } from '../StatusLabel';
import type { AppointmentRecord, IntegrationStatus } from '../../types';

interface Props {
  appointments: AppointmentRecord[];
  integrationStatus: IntegrationStatus | null;
}

export function CalendarView({ appointments, integrationStatus }: Props) {
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState(getTodayIso());

  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(
    monthCursor,
  );

  const selectedDayItems = appointments.filter((a) => a.preferredDate === selectedDay);

  const calendarRoutes = [
    {
      method: 'GET',
      path: '/api/calendar/availability',
      configured: Boolean(integrationStatus?.calendarAvailabilityConfigured),
    },
    {
      method: 'POST',
      path: '/api/appointments/book',
      configured: Boolean(integrationStatus?.calendarBookConfigured),
    },
    {
      method: 'PATCH',
      path: '/api/appointments/reschedule',
      configured: Boolean(integrationStatus?.calendarRescheduleConfigured),
    },
    {
      method: 'DELETE',
      path: '/api/appointments/cancel',
      configured: Boolean(integrationStatus?.calendarCancelConfigured),
    },
  ];

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{monthLabel}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Requested &amp; confirmed appointments from Firestore
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMonthCursor(new Date(year, month - 1, 1))}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                setMonthCursor(new Date(now.getFullYear(), now.getMonth(), 1));
                setSelectedDay(getTodayIso());
              }}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setMonthCursor(new Date(year, month + 1, 1))}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 border-b border-slate-200 text-xs text-slate-500">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
            <div key={d} className="py-2 text-center font-medium">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {Array.from({ length: firstDay }).map((_, idx) => (
            <div key={`p-${idx}`} className="min-h-24 border-b border-r border-slate-100 bg-slate-50/40" />
          ))}
          {Array.from({ length: daysInMonth }).map((_, idx) => {
            const dayNum = idx + 1;
            const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
            const dayAppts = appointments.filter((a) => a.preferredDate === iso);
            const active = iso === selectedDay;

            return (
              <button
                key={iso}
                type="button"
                onClick={() => setSelectedDay(iso)}
                className={`min-h-24 border-b border-r border-slate-100 p-2 text-left align-top transition-colors cursor-pointer ${
                  active ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                }`}
              >
                <p
                  className={`text-xs tabular-nums ${
                    active ? 'font-semibold text-blue-700' : 'text-slate-600'
                  }`}
                >
                  {dayNum}
                </p>
                {dayAppts.length > 0 ? (
                  <p className="text-[11px] text-slate-700 mt-1.5 font-medium tabular-nums">
                    {dayAppts.length} {dayAppts.length === 1 ? 'request' : 'requests'}
                  </p>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="xl:col-span-4 space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Agenda · {formatIsoDateDisplay(selectedDay)}
          </h3>
          {selectedDayItems.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              No appointment requests on this date. Real-time Google Calendar slots are not yet
              connected.
            </p>
          ) : (
            <div className="space-y-3">
              {selectedDayItems.map((appt) => (
                <div key={appt.appointmentId} className="border border-slate-200 rounded-lg p-3.5 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900">{appt.fullName}</p>
                    <div className="text-right shrink-0">
                      <StatusLabel status={appt.status} />
                      {appt.status === 'Rescheduled' && appt.bookingConfirmed ? (
                        <p className="text-[11px] text-emerald-700 font-medium whitespace-nowrap">
                          Confirmation: Confirmed
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <p className="text-xs text-slate-600">
                    {appt.service} · {appt.preferredTime} ({appt.timezone})
                  </p>
                  <p className="text-xs text-slate-500">{appt.email}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Google Calendar API Layer</h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            Modular server-side routes prepared for your future n8n Google Calendar workflow.
          </p>
          <div className="divide-y divide-slate-100 text-xs">
            {calendarRoutes.map((r) => (
              <div key={r.path} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono-data text-slate-900">{r.method}</span>{' '}
                  <span className="font-mono-data text-slate-600 break-all">{r.path}</span>
                </div>
                <StatusLabel status={r.configured ? 'Connected' : 'Pending'} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
