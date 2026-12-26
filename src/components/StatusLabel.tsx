export function statusTextClass(status: string): string {
  switch (status) {
    case 'Booked':
    case 'Confirmed':
    case 'Success':
    case 'Synced':
    case 'Sent':
    case 'Completed':
    case 'Qualified':
    case 'Accepted':
      return 'text-emerald-700 font-medium';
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
