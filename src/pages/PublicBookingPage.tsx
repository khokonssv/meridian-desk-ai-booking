import { useState, useRef } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  Calendar,
  Clock,
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  Search,
} from 'lucide-react';
import { PREFERRED_TIME_SLOTS, TIMEZONE_OPTIONS } from '../data/defaultConfig';
import {
  bookAppointmentViaN8n,
  checkAppointmentAvailability,
  queueFollowupViaN8n,
  stopFollowupViaN8n,
  submitLeadToN8n,
} from '../lib/api';
import { persistPublicIntakeBatch } from '../lib/dataService';
import {
  buildSlotIsoRange,
  generateId,
  getTodayIso,
  isValidEmail,
  parseDurationMinutes,
} from '../lib/formatters';
import type {
  AppointmentBookResponse,
  AvailabilityResponse,
  FollowupQueueResponse,
  FollowupStopResponse,
  N8nLeadIntakeResponse,
  PublicSettings,
  WebhookMode,
} from '../types';
import { PublicAiAssistant, type AssistantSyncPayload } from '../components/PublicAiAssistant';

interface Props {
  publicSettings: PublicSettings;
  n8nMode: WebhookMode;
  onNavigateDashboard: () => void;
}

export function PublicBookingPage({ publicSettings, n8nMode, onNavigateDashboard }: Props) {
  const formRef = useRef<HTMLDivElement>(null);
  const [selectedService, setSelectedService] = useState(
    publicSettings.services[0]?.name || 'Consultation',
  );
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [preferredDate, setPreferredDate] = useState('');
  const [preferredTime, setPreferredTime] = useState('10:00 AM');
  const [timezone, setTimezone] = useState(publicSettings.defaultTimezone || 'America/New_York');
  const [message, setMessage] = useState('');
  const [followupConsent, setFollowupConsent] = useState(false);
  const [sharedLeadId, setSharedLeadId] = useState('');
  const [assistantBooking, setAssistantBooking] = useState<{
    confirmed: boolean;
    calendarEventId: string;
    calendarEventUrl: string;
  } | null>(null);

  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const [availability, setAvailability] = useState<AvailabilityResponse | null>(null);
  const [availabilityError, setAvailabilityError] = useState('');

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitStepLabel, setSubmitStepLabel] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [conflictMessage, setConflictMessage] = useState('');

  const [result, setResult] = useState<{
    leadId: string;
    webhook: N8nLeadIntakeResponse;
    booking: AppointmentBookResponse | null;
    followupQueue: FollowupQueueResponse | null;
    followupStop: FollowupStopResponse | null;
    firestoreSaved: boolean;
    firestoreError?: string;
  } | null>(null);

  const activeServiceObj = publicSettings.services.find((s) => s.name === selectedService);
  const durationMinutes = parseDurationMinutes(activeServiceObj?.duration || '60 min');

  function clearAvailability() {
    setAvailability(null);
    setAvailabilityError('');
    setConflictMessage('');
  }

  function validate(): boolean {
    const nextErrors: Record<string, string> = {};
    if (fullName.trim().length < 2) nextErrors.fullName = 'Enter your full name.';
    if (!isValidEmail(email)) nextErrors.email = 'Enter a valid email address.';
    if (!phone.trim() || phone.trim().length < 7) {
      nextErrors.phone = 'Enter a phone number so our team can reach you.';
    }
    if (!selectedService) nextErrors.service = 'Select a service.';
    if (!preferredDate) nextErrors.preferredDate = 'Choose a preferred date.';
    if (!preferredTime) nextErrors.preferredTime = 'Choose a preferred time.';
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleCheckAvailability() {
    if (!preferredDate || !preferredTime) {
      setErrors((prev) => ({
        ...prev,
        preferredDate: !preferredDate ? 'Choose a date first.' : '',
      }));
      return;
    }
    const range = buildSlotIsoRange(preferredDate, preferredTime, timezone, durationMinutes);
    if (!range) {
      setAvailabilityError('Invalid date or time selection.');
      return;
    }

    setCheckingAvailability(true);
    setAvailability(null);
    setAvailabilityError('');
    setConflictMessage('');

    try {
      const res = await checkAppointmentAvailability({
        startAt: range.startAt,
        endAt: range.endAt,
        timezone,
        customerName: fullName.trim() || 'Guest',
        service: selectedService,
      });
      setAvailability(res);
    } catch (err) {
      setAvailabilityError(
        err instanceof Error ? err.message : 'Unable to check live availability right now.',
      );
    } finally {
      setCheckingAvailability(false);
    }
  }

  async function handleSubmitFlow(attemptDirectBook: boolean) {
    if (submitting || !validate()) return;

    const range = buildSlotIsoRange(preferredDate, preferredTime, timezone, durationMinutes);
    if (!range) {
      setSubmitError('Unable to compute appointment time range.');
      return;
    }

    if (attemptDirectBook && !availability?.available) {
      setSubmitError('Check slot availability before booking directly.');
      return;
    }

    if (assistantBooking?.confirmed && assistantBooking.calendarEventId) {
      setSubmitError('An appointment has already been confirmed for this session.');
      return;
    }

    setSubmitting(true);
    setSubmitError('');
    setConflictMessage('');
    setSubmitStepLabel('Submitting inquiry…');

    const leadId = sharedLeadId || generateId('lead');
    if (!sharedLeadId) setSharedLeadId(leadId);
    const cleanName = fullName.trim();
    const cleanEmail = email.trim();
    const cleanPhone = phone.trim();
    const cleanMessage = message.trim() || `Interested in ${selectedService}.`;

    try {
      // 1. Submit Lead Intake to n8n
      const webhookResult = await submitLeadToN8n({
        leadId,
        source: 'website',
        fullName: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        service: selectedService,
        message: cleanMessage,
        preferredDate,
        preferredTime,
        timezone,
        mode: n8nMode,
      });

      if (webhookResult.duplicate) {
        setSubmitError(webhookResult.message);
        return;
      }

      let bookingResult: AppointmentBookResponse | null = null;
      let followupQueueResult: FollowupQueueResponse | null = null;
      let followupStopResult: FollowupStopResponse | null = null;

      // 2. Direct Calendar Booking (only when availability confirmed & customer clicked Book)
      if (attemptDirectBook) {
        setSubmitStepLabel('Booking time slot on Google Calendar…');
        bookingResult = await bookAppointmentViaN8n({
          leadId,
          fullName: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          service: selectedService,
          notes: cleanMessage,
          startAt: range.startAt,
          endAt: range.endAt,
          timezone,
          source: 'website',
        });

        // Handle HTTP 409 slot taken
        if (bookingResult.unavailable || bookingResult.httpStatus === 409) {
          setAvailability(null);
          setConflictMessage(
            bookingResult.message ||
              'That time slot is no longer available. Please choose another date or time.',
          );
          return;
        }

        // 3. When booking is confirmed, immediately stop any follow-ups
        if (bookingResult.bookingConfirmed) {
          setSubmitStepLabel('Stopping automated follow-ups…');
          followupStopResult = await stopFollowupViaN8n({
            leadId,
            optedOut: true,
          }).catch(() => null);
        }
      }

      // 4. Queue follow-ups ONLY with explicit consent AND when NOT confirmed
      const isConfirmed = Boolean(
        bookingResult?.bookingConfirmed && bookingResult.calendarEventId,
      );
      if (!isConfirmed && followupConsent) {
        setSubmitStepLabel('Queueing consented follow-up…');
        const firstName = cleanName.split(/\s+/)[0] || cleanName;
        followupQueueResult = await queueFollowupViaN8n({
          leadId,
          email: cleanEmail,
          firstName,
          service: selectedService,
          appointmentStatus: 'requested',
          followupConsent: true,
        }).catch(() => null);
      }

      // 5. Persist atomically to Firestore
      setSubmitStepLabel('Saving record…');
      let firestoreSaved = false;
      let firestoreError = '';
      const followupQueueStatus: 'none' | 'queued' | 'stopped' | 'failed' | 'blocked' =
        isConfirmed
          ? 'stopped'
          : !followupConsent
            ? 'none'
            : followupQueueResult?.queued
              ? 'queued'
              : 'failed';

      try {
        await persistPublicIntakeBatch({
          leadId,
          fullName: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          service: selectedService,
          message: cleanMessage,
          preferredDate,
          preferredTime,
          timezone,
          startAt: range.startAt,
          endAt: range.endAt,
          source: 'website',
          followupConsent,
          followupQueueStatus,
          followUpOptOut: isConfirmed,
          leadStatus: isConfirmed ? 'Booked' : 'Appointment Requested',
          calendarEventId: bookingResult?.calendarEventId || '',
          calendarEventUrl: bookingResult?.calendarEventUrl || '',
          bookingConfirmed: isConfirmed,
          webhookResult,
        });
        firestoreSaved = true;
      } catch (dbErr) {
        firestoreError = dbErr instanceof Error ? dbErr.message : 'Unable to save record locally.';
      }

      setResult({
        leadId,
        webhook: webhookResult,
        booking: bookingResult,
        followupQueue: followupQueueResult,
        followupStop: followupStopResult,
        firestoreSaved,
        firestoreError,
      });
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Unable to submit your request right now. Please try again.',
      );
    } finally {
      setSubmitting(false);
      setSubmitStepLabel('');
    }
  }

  function resetForm() {
    setResult(null);
    setSubmitError('');
    setConflictMessage('');
    setAvailability(null);
    setAvailabilityError('');
    setFullName('');
    setEmail('');
    setPhone('');
    setPreferredDate('');
    setMessage('');
    setFollowupConsent(false);
    setSharedLeadId('');
    setAssistantBooking(null);
    setErrors({});
  }

  function handleSyncFromAssistant(data: AssistantSyncPayload) {
    if (data.leadId) setSharedLeadId(data.leadId);
    if (data.fullName) setFullName(data.fullName);
    if (data.email) setEmail(data.email);
    if (data.phone) setPhone(data.phone);
    if (data.service) {
      const matched = publicSettings.services.find(
        (s) => s.name.toLowerCase() === data.service?.toLowerCase(),
      );
      if (matched) {
        setSelectedService(matched.name);
        clearAvailability();
      }
    }
    if (data.preferredDate) {
      setPreferredDate(data.preferredDate);
      clearAvailability();
    }
    if (data.preferredTime) {
      setPreferredTime(data.preferredTime);
      clearAvailability();
    }
    if (data.timezone && TIMEZONE_OPTIONS.includes(data.timezone)) {
      setTimezone(data.timezone);
      clearAvailability();
    }
    if (typeof data.followupConsent === 'boolean') {
      setFollowupConsent(data.followupConsent);
    }
    if (data.optedOut) {
      setFollowupConsent(false);
    }
    if (data.bookingConfirmed && data.calendarEventId) {
      setAssistantBooking({
        confirmed: true,
        calendarEventId: data.calendarEventId,
        calendarEventUrl: data.calendarEventUrl || '',
      });
    }
  }

  const scrollToForm = () => {
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const isBookingConfirmed = Boolean(
    (result?.booking?.bookingConfirmed && result.booking.calendarEventId) ||
      (assistantBooking?.confirmed && assistantBooking.calendarEventId),
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {publicSettings.businessName}
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#services" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              Services
            </a>
            <a href="#hours" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              Hours
            </a>
            <a href="#faqs" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              FAQs
            </a>
            <button
              type="button"
              onClick={onNavigateDashboard}
              className="hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Staff Dashboard
            </button>
          </nav>

          <button
            type="button"
            onClick={scrollToForm}
            className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Book Appointment
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-10 space-y-14">
        {/* Intro Split */}
        <section className="max-w-3xl space-y-4">
          <p className="text-xs font-medium text-blue-700">Appointment Booking</p>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
            Schedule a conversation with our team
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
            {publicSettings.description}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 pt-1">
            <span>{publicSettings.locations.join(' / ')}</span>
            <span aria-hidden="true">·</span>
            <span>Timezone: {publicSettings.defaultTimezone}</span>
            <span aria-hidden="true">·</span>
            <span>Live Google Calendar availability check</span>
          </div>
        </section>

        {/* Booking Form + Side Info */}
        <div ref={formRef} id="services" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 md:p-8">
            {!result && assistantBooking?.confirmed && assistantBooking.calendarEventId ? (
              <div className="space-y-6">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-semibold text-slate-900">
                      Appointment confirmed and added to Google Calendar.
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Your booking was confirmed through {publicSettings.assistantName}. Duplicate
                      submissions are disabled for this confirmed appointment.
                    </p>
                  </div>
                </div>
                <div className="border-t border-slate-200 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Reference ID</p>
                    <p className="font-mono-data text-slate-900 mt-0.5">{sharedLeadId || '—'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Appointment Status</p>
                    <p className="mt-0.5 font-medium text-emerald-700">Confirmed</p>
                  </div>
                  <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                    <div className="text-xs">
                      <p className="text-emerald-800 font-medium">Google Calendar Event ID</p>
                      <p className="font-mono-data text-emerald-900 mt-0.5">
                        {assistantBooking.calendarEventId}
                      </p>
                    </div>
                    {assistantBooking.calendarEventUrl ? (
                      <a
                        href={assistantBooking.calendarEventUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:underline"
                      >
                        Open Calendar Event
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Book Another Appointment
                  </button>
                  <button
                    type="button"
                    onClick={onNavigateDashboard}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Go to Staff Dashboard
                  </button>
                </div>
              </div>
            ) : result ? (
              <div className="space-y-6">
                <div className="flex items-start gap-3">
                  {isBookingConfirmed ? (
                    <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                  ) : result.webhook.ok ? (
                    <CheckCircle2 className="w-6 h-6 text-blue-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-semibold text-slate-900">
                      {isBookingConfirmed
                        ? 'Appointment confirmed and added to Google Calendar.'
                        : 'Your appointment request has been received.'}
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {isBookingConfirmed
                        ? result.booking?.message
                        : 'Our team will confirm the available time shortly. This submission is an appointment request until confirmed by Google Calendar.'}
                    </p>
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Reference ID</p>
                    <p className="font-mono-data text-slate-900 mt-0.5">{result.leadId}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Appointment Status</p>
                    <p
                      className={`mt-0.5 font-medium ${
                        isBookingConfirmed ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {isBookingConfirmed ? 'Confirmed' : 'Requested (Pending confirmation)'}
                    </p>
                  </div>
                  {isBookingConfirmed && result.booking?.calendarEventId ? (
                    <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                      <div className="text-xs">
                        <p className="text-emerald-800 font-medium">Google Calendar Event ID</p>
                        <p className="font-mono-data text-emerald-900 mt-0.5">
                          {result.booking.calendarEventId}
                        </p>
                      </div>
                      {result.booking.calendarEventUrl ? (
                        <a
                          href={result.booking.calendarEventUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:underline"
                        >
                          Open Calendar Event
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                  <div>
                    <p className="text-xs text-slate-500">CRM Sync (HubSpot via n8n)</p>
                    <p
                      className={`mt-0.5 font-medium ${
                        result.webhook.crmSaved ? 'text-emerald-700' : 'text-slate-700'
                      }`}
                    >
                      {result.webhook.crmSaved ? 'Saved to HubSpot' : 'Not confirmed by webhook'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Acknowledgement Email</p>
                    <p
                      className={`mt-0.5 font-medium ${
                        result.webhook.acknowledgementEmailSent
                          ? 'text-emerald-700'
                          : 'text-slate-700'
                      }`}
                    >
                      {result.webhook.acknowledgementEmailSent
                        ? 'Sent via n8n / Gmail'
                        : 'Not confirmed by webhook'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Follow-up Sequence</p>
                    <p className="text-slate-800 mt-0.5 font-medium">
                      {isBookingConfirmed
                        ? result.followupStop?.stopped
                          ? 'Stopped automatically (booked)'
                          : 'Booking confirmed (no follow-ups)'
                        : !followupConsent
                          ? 'Not queued (no consent given)'
                          : result.followupQueue?.queued
                            ? 'Queued via n8n'
                            : 'Not confirmed by follow-up webhook'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Database Record</p>
                    <p className="text-slate-800 mt-0.5">
                      {result.firestoreSaved ? 'Saved to Firestore' : 'Pending'}
                    </p>
                  </div>
                </div>

                {result.webhook.errorDetails ? (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                    Lead intake response note: {result.webhook.errorDetails}
                  </div>
                ) : null}

                {result.firestoreError ? (
                  <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                    Note saving record: {result.firestoreError}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Submit Another Request
                  </button>
                  <button
                    type="button"
                    onClick={onNavigateDashboard}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Go to Staff Dashboard
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSubmitFlow(false);
                }}
                className="space-y-7"
                noValidate
              >
                {/* Step 1: Select Service */}
                <div className="space-y-3">
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-base font-semibold text-slate-900">1. Choose a service</h2>
                    {errors.service ? (
                      <span className="text-xs text-red-600">{errors.service}</span>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {publicSettings.services.map((srv) => {
                      const active = selectedService === srv.name;
                      return (
                        <button
                          key={srv.id}
                          type="button"
                          onClick={() => {
                            setSelectedService(srv.name);
                            clearAvailability();
                          }}
                          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                            active
                              ? 'border-blue-600 bg-blue-50/40'
                              : 'border-slate-200 hover:border-slate-300 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900">{srv.name}</span>
                            <ChevronRight
                              className={`w-4 h-4 shrink-0 ${
                                active ? 'text-blue-600' : 'text-slate-300'
                              }`}
                            />
                          </div>
                          <p className="text-xs text-slate-500 mt-1">
                            {srv.duration} · {srv.priceLabel}
                          </p>
                          <p className="text-xs text-slate-600 mt-2 leading-relaxed line-clamp-2">
                            {srv.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 2: Personal Information */}
                <div className="space-y-4 pt-5 border-t border-slate-200">
                  <h2 className="text-base font-semibold text-slate-900">2. Your contact details</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="bk-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                        Full name *
                      </label>
                      <input
                        id="bk-name"
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Jane Doe"
                        maxLength={120}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                      {errors.fullName ? (
                        <p className="text-xs text-red-600 mt-1">{errors.fullName}</p>
                      ) : null}
                    </div>

                    <div>
                      <label htmlFor="bk-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                        Email address *
                      </label>
                      <input
                        id="bk-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="jane@example.com"
                        maxLength={200}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                      {errors.email ? (
                        <p className="text-xs text-red-600 mt-1">{errors.email}</p>
                      ) : null}
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor="bk-phone" className="block text-xs font-medium text-slate-700 mb-1.5">
                        Phone number *
                      </label>
                      <input
                        id="bk-phone"
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+1 555 123 4567"
                        maxLength={40}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                      {errors.phone ? (
                        <p className="text-xs text-red-600 mt-1">{errors.phone}</p>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Step 3: Preferred Date & Time + Live Availability Check */}
                <div className="space-y-4 pt-5 border-t border-slate-200">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <h2 className="text-base font-semibold text-slate-900">
                      3. Choose date &amp; check availability
                    </h2>
                    <button
                      type="button"
                      disabled={checkingAvailability || !preferredDate}
                      onClick={() => void handleCheckAvailability()}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {checkingAvailability ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      Check Availability
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="bk-date" className="block text-xs font-medium text-slate-700 mb-1.5">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" /> Preferred date *
                        </span>
                      </label>
                      <input
                        id="bk-date"
                        type="date"
                        min={getTodayIso()}
                        value={preferredDate}
                        onChange={(e) => {
                          setPreferredDate(e.target.value);
                          clearAvailability();
                        }}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                      {errors.preferredDate ? (
                        <p className="text-xs text-red-600 mt-1">{errors.preferredDate}</p>
                      ) : null}
                    </div>

                    <div>
                      <label htmlFor="bk-time" className="block text-xs font-medium text-slate-700 mb-1.5">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" /> Preferred time *
                        </span>
                      </label>
                      <select
                        id="bk-time"
                        value={preferredTime}
                        onChange={(e) => {
                          setPreferredTime(e.target.value);
                          clearAvailability();
                        }}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      >
                        {PREFERRED_TIME_SLOTS.map((slot) => (
                          <option key={slot} value={slot}>
                            {slot}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="bk-tz" className="block text-xs font-medium text-slate-700 mb-1.5">
                        Timezone
                      </label>
                      <select
                        id="bk-tz"
                        value={timezone}
                        onChange={(e) => {
                          setTimezone(e.target.value);
                          clearAvailability();
                        }}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      >
                        {TIMEZONE_OPTIONS.map((tz) => (
                          <option key={tz} value={tz}>
                            {tz}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {availability ? (
                    <div
                      className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
                        availability.available
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-red-50 border-red-200 text-red-900'
                      }`}
                    >
                      {availability.available ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <p className="font-semibold">
                          {availability.available ? 'Time Available (Not Yet Confirmed)' : 'Time Unavailable'}
                        </p>
                        <p className="mt-0.5">{availability.message}</p>
                      </div>
                    </div>
                  ) : null}

                  {availabilityError ? (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                      {availabilityError} You can still submit an appointment request below.
                    </div>
                  ) : null}

                  {conflictMessage ? (
                    <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
                      <div>
                        <p className="font-semibold">Slot no longer available</p>
                        <p className="mt-0.5">{conflictMessage}</p>
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Step 4: Notes & Consent */}
                <div className="space-y-4 pt-5 border-t border-slate-200">
                  <div>
                    <label htmlFor="bk-msg" className="block text-base font-semibold text-slate-900 mb-2">
                      4. Additional notes
                    </label>
                    <textarea
                      id="bk-msg"
                      rows={3}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Share anything helpful about your goals or questions prior to the session…"
                      maxLength={2500}
                      className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 resize-y"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={followupConsent}
                      onChange={(e) => setFollowupConsent(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      I give explicit consent to receive helpful follow-up emails about this inquiry
                      if my appointment is not yet confirmed. Follow-ups stop automatically once booked
                      or if I opt out.
                    </span>
                  </label>
                </div>

                {submitError ? (
                  <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{submitError}</span>
                  </div>
                ) : null}

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pt-2">
                  <p className="text-xs text-slate-500 max-w-md leading-relaxed">
                    {submitting && submitStepLabel
                      ? submitStepLabel
                      : 'Check availability to book directly on Google Calendar, or submit an inquiry request.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-slate-300 text-slate-800 text-sm font-medium rounded-lg hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                      Submit Request
                    </button>
                    <button
                      type="button"
                      disabled={submitting || !availability?.available}
                      onClick={() => void handleSubmitFlow(true)}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                      Book Available Time
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>

          {/* Right Reference Column */}
          <aside className="lg:col-span-4 space-y-6">
            <div id="hours" className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-sm font-semibold text-slate-900">Business Hours</h3>
              <dl className="space-y-2 text-xs">
                {publicSettings.businessHours.map((h) => (
                  <div key={h.day} className="flex items-center justify-between py-1 border-b border-slate-100 last:border-0">
                    <dt className="text-slate-600">{h.day}</dt>
                    <dd className="font-mono-data text-slate-900">
                      {h.closed ? 'Closed' : `${h.open} – ${h.close}`}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">Booking &amp; Cancellation Policy</h3>
              <p className="text-xs text-slate-600 leading-relaxed">{publicSettings.bookingPolicy}</p>
              <p className="text-xs text-slate-600 leading-relaxed pt-2 border-t border-slate-100">
                {publicSettings.cancellationPolicy}
              </p>
            </div>
          </aside>
        </div>

        {/* FAQs */}
        <section id="faqs" className="space-y-4 max-w-4xl">
          <h2 className="text-xl font-semibold text-slate-900">Frequently Asked Questions</h2>
          <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl">
            {publicSettings.faqs.map((faq) => (
              <div key={faq.id} className="p-6 space-y-1.5">
                <h3 className="text-sm font-semibold text-slate-900">{faq.question}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{faq.answer}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <PublicAiAssistant
        publicSettings={publicSettings}
        leadId={sharedLeadId || result?.leadId || ''}
        customerName={fullName}
        customerEmail={email}
        customerPhone={phone}
        selectedService={selectedService}
        preferredDate={preferredDate}
        preferredTime={preferredTime}
        timezone={timezone}
        followupConsent={followupConsent}
        bookingConfirmed={isBookingConfirmed}
        calendarEventId={
          result?.booking?.calendarEventId || assistantBooking?.calendarEventId || ''
        }
        calendarEventUrl={
          result?.booking?.calendarEventUrl || assistantBooking?.calendarEventUrl || ''
        }
        onSyncFromAssistant={handleSyncFromAssistant}
        onSelectBookingIntent={scrollToForm}
      />
    </div>
  );
}
