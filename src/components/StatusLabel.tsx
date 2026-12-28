export function statusTextClass(status: string): string {
  switch (status) {
    case 'Booked':
    case 'Confirmed':
    case 'Success':
    case 'Synced':
    case 'Sent':
    case 'Qualified':
    case 'Accepted':
      return 'text-emerald-700 font-medium';
    case 'Completed':
      return 'text-teal-700 font-medium';
    case 'No-show':
      return 'text-slate-700 font-medium';
    case 'Appointment Requested':
    case 'Pending Confirmation':
    case 'Pending':
    case 'Needs Review':
    case 'Waiting':
    case 'Scheduled':
    case 'Rescheduled':
    case 'Active':
    case 'Contacted':
      return 'text-amber-700 font-medium';
    case 'Lost':
    case 'Cancelled':
    case 'Canceled':
    case 'Rejected':
    case 'Failed':
    case 'Escalated':
    case 'Opted Out':
      return 'text-red-700 font-medium';
    case 'Running':
    case 'New':
    default:
      return 'text-blue-700 font-medium';
  }
}

export function StatusLabel({ status }: { status: string }) {
  return <span className={`text-xs whitespace-nowrap ${statusTextClass(status)}`}>{status}</span>;
}

function appointmentSlotTheme(status: string): { surface: string; label: string } {
  switch (status) {
    case 'Booked':
    case 'Confirmed':
    case 'Accepted':
      return {
        surface: 'bg-emerald-50/75',
        label: 'text-emerald-800',
      };
    case 'Completed':
      return {
        surface: 'bg-teal-50/85',
        label: 'text-teal-800',
      };
    case 'No-show':
      return {
        surface: 'bg-slate-100',
        label: 'text-slate-800',
      };
    case 'Rescheduled':
    case 'Pending Confirmation':
    case 'Pending':
    case 'Needs Review':
    case 'Waiting':
    case 'Scheduled':
      return {
        surface: 'bg-amber-50/85',
        label: 'text-amber-800',
      };
    case 'Cancelled':
    case 'Canceled':
    case 'Rejected':
    case 'Failed':
      return {
        surface: 'bg-red-50/75',
        label: 'text-red-800',
      };
    case 'Appointment Requested':
    case 'New':
    default:
      return {
        surface: 'bg-blue-50/75',
        label: 'text-blue-800',
      };
  }
}

function appointmentSlotSubtitle(
  status: string,
  bookingConfirmed: boolean,
): { text: string; className: string } {
  if (status === 'Cancelled' || status === 'Canceled') {
    return { text: 'No longer active', className: 'text-slate-600' };
  }
  if (status === 'Completed') {
    return { text: 'Visit completed', className: 'text-teal-700 font-medium' };
  }
  if (status === 'No-show') {
    return { text: 'Patient did not attend', className: 'text-slate-600 font-medium' };
  }
  if (status === 'Rescheduled') {
    return bookingConfirmed
      ? { text: 'Patient confirmed', className: 'text-emerald-700 font-medium' }
      : { text: 'Awaiting confirmation', className: 'text-slate-600' };
  }
  if (status === 'Confirmed') {
    return bookingConfirmed
      ? { text: 'Patient confirmed', className: 'text-emerald-700' }
      : { text: 'Awaiting confirmation', className: 'text-amber-800' };
  }
  return bookingConfirmed
    ? { text: 'Patient confirmed', className: 'text-emerald-700' }
    : { text: 'Awaiting confirmation', className: 'text-slate-600' };
}

export function AppointmentStatusSlot({
  status,
  bookingConfirmed,
  align = 'left',
}: {
  status: string;
  bookingConfirmed: boolean;
  align?: 'left' | 'right';
}) {
  const theme = appointmentSlotTheme(status);
  const subtitle = appointmentSlotSubtitle(status, bookingConfirmed);

  return (
    <div
      className={`inline-flex flex-col min-w-[146px] rounded-lg px-3 py-1.5 ${theme.surface} ${
        align === 'right' ? 'items-end text-right' : 'items-start text-left'
      }`}
    >
      <span className={`text-[13px] font-semibold leading-tight tracking-[-0.01em] whitespace-nowrap ${theme.label}`}>
        {status}
      </span>
      <span className={`text-[11px] leading-tight mt-0.5 whitespace-nowrap ${subtitle.className}`}>
        {subtitle.text}
      </span>
    </div>
  );
}

