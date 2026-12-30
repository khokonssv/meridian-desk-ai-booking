import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  Calendar,
  Clock,
  ArrowLeft,
  Check,
  ExternalLink,
  Search,
  Stethoscope,
} from 'lucide-react';
import { PREFERRED_TIME_SLOTS, TIMEZONE_OPTIONS } from '../data/defaultConfig';
import {
  bookAppointmentViaN8n,
  checkAppointmentAvailability,
  queueFollowupViaN8n,
  stopFollowupViaN8n,
  submitLeadToN8n,
} from '../lib/api';
import { listPublicDoctorSlots, persistPublicIntakeBatch } from '../lib/dataService';
import {
  checkDoctorLocalAvailability,
  computeDoctorTimeSlots,
  getDoctorCategories,
  getServiceCategory,
  type DoctorLocalAvailabilityResult,
} from '../lib/doctorAvailability';
import {
  buildSlotIsoRange,
  generateId,
  getTodayIso,
  isValidEmail,
  parseDurationMinutes,
} from '../lib/formatters';
import { getDoctorInitials } from '../lib/imageUtils';
import type {
  AppointmentBookResponse,
  AvailabilityResponse,
  DoctorRecord,
  DoctorSlotRecord,
  FollowupQueueResponse,
  FollowupStopResponse,
  N8nLeadIntakeResponse,
  PublicSettings,
  WebhookMode,
} from '../types';
import { PublicAiAssistant, type AssistantSyncPayload } from '../components/PublicAiAssistant';
import { ClinicLayout } from '../components/clinic/ClinicLayout';
import { FaqAccordion } from '../components/clinic/ClinicPrimitives';
import { ClinicDatePicker } from '../components/ui/ClinicDatePicker';
import { ClinicSelect } from '../components/ui/ClinicSelect';
import {
  DENTAL_SERVICE_CATALOG,
  type DentalServiceTemplate,
  type PublicRoute,
} from '../data/clinicContent';

const SERVICE_CATEGORIES: Array<DentalServiceTemplate['category']> = [
  'Preventive & General',
  'Cosmetic',
  'Restorative',
  'Specialty & Urgent',
];

const OTHER_CATEGORY_LABEL = 'Other Services';

interface Props {
  publicSettings: PublicSettings;
  doctors?: DoctorRecord[];
  n8nMode: WebhookMode;
  onNavigateDashboard: () => void;
  onNavigate?: (route: PublicRoute, hash?: string) => void;
}

export function PublicBookingPage({
  publicSettings,
  doctors = [],
  n8nMode,
  onNavigateDashboard,
  onNavigate,
}: Props) {
  const formRef = useRef<HTMLDivElement>(null);
  const availReqIdRef = useRef(0);
  const availAbortRef = useRef<AbortController | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [selectedService, setSelectedService] = useState<string>('');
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

  const [selectedDoctorId, setSelectedDoctorId] = useState('');
  const [doctorSlots, setDoctorSlots] = useState<DoctorSlotRecord[]>([]);
  const [loadingDoctorSlots, setLoadingDoctorSlots] = useState(false);
  const [doctorLocalStatus, setDoctorLocalStatus] =
    useState<DoctorLocalAvailabilityResult | null>(null);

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
    doctorName: string;
    webhook: N8nLeadIntakeResponse;
    booking: AppointmentBookResponse | null;
    followupQueue: FollowupQueueResponse | null;
    followupStop: FollowupStopResponse | null;
    firestoreSaved: boolean;
    firestoreError?: string;
  } | null>(null);

  const serviceOptions = useMemo(() => {
    const configuredByName = new Map(
      publicSettings.services.map((s) => [s.name.toLowerCase(), s]),
    );
    const catalogItems = DENTAL_SERVICE_CATALOG.map((item) => {
      const configured = configuredByName.get(item.title.toLowerCase());
      return {
        id: configured?.id || item.slug,
        name: configured?.name || item.title,
        category: item.category as string,
        description: configured?.description || item.shortDescription,
        duration: configured?.duration || '60 min',
        priceLabel: configured?.priceLabel || '',
      };
    });
    const catalogNames = new Set(catalogItems.map((i) => i.name.toLowerCase()));
    const customItems = publicSettings.services
      .filter((s) => !catalogNames.has(s.name.toLowerCase()))
      .map((s) => ({
        id: s.id,
        name: s.name,
        category: OTHER_CATEGORY_LABEL,
        description: s.description,
        duration: s.duration || '60 min',
        priceLabel: s.priceLabel || '',
      }));
    return [...catalogItems, ...customItems];
  }, [publicSettings.services]);

  const availableCategories = useMemo(() => {
    const hasOther = serviceOptions.some((s) => s.category === OTHER_CATEGORY_LABEL);
    return hasOther ? [...SERVICE_CATEGORIES, OTHER_CATEGORY_LABEL] : [...SERVICE_CATEGORIES];
  }, [serviceOptions]);

  const filteredServices = useMemo(() => {
    if (!selectedCategory) return [];
    if (selectedCategory === 'All') return serviceOptions;
    return serviceOptions.filter((s) => s.category === selectedCategory);
  }, [serviceOptions, selectedCategory]);

  const activeServiceOption = useMemo(() => {
    if (!selectedService) return null;
    return (
      serviceOptions.find((s) => s.name.toLowerCase() === selectedService.toLowerCase()) || null
    );
  }, [serviceOptions, selectedService]);

  const activeServiceObj = publicSettings.services.find((s) => s.name === selectedService);
  const serviceDurationMinutes = parseDurationMinutes(
    activeServiceObj?.duration || activeServiceOption?.duration || '60 min',
  );
  const selectedDoctor = useMemo(
    () => doctors.find((d) => d.doctorId === selectedDoctorId) || null,
    [doctors, selectedDoctorId],
  );
  const durationMinutes = selectedDoctor?.slotDurationMinutes || serviceDurationMinutes;

  const activeDoctorCategory = useMemo(() => {
    if (!selectedCategory) return '';
    if (selectedCategory !== 'All' && selectedCategory !== OTHER_CATEGORY_LABEL) {
      return selectedCategory;
    }
    if (activeServiceOption?.category && activeServiceOption.category !== OTHER_CATEGORY_LABEL) {
      return activeServiceOption.category;
    }
    return '';
  }, [selectedCategory, activeServiceOption]);

  const matchingDoctors = useMemo(() => {
    if (doctors.length === 0 || !selectedCategory || !selectedService) return [];
    const targetServiceLower = selectedService.trim().toLowerCase();

    if (activeDoctorCategory) {
      return doctors.filter((d) => {
        const docCategories = getDoctorCategories(d);
        const inCategory = docCategories.some((c) => c === activeDoctorCategory);
        if (!inCategory) return false;

        const docServices = (d.services || []).map((s) => s.trim()).filter(Boolean);
        const docServicesInCategory = docServices.filter(
          (s) => getServiceCategory(s) === activeDoctorCategory,
        );
        if (docServicesInCategory.length > 0) {
          return docServicesInCategory.some((s) => s.toLowerCase() === targetServiceLower);
        }
        return true;
      });
    }

    if (selectedCategory === OTHER_CATEGORY_LABEL) {
      return doctors.filter((d) =>
        (d.services || []).some((s) => s.trim().toLowerCase() === targetServiceLower),
      );
    }

    return doctors;
  }, [doctors, activeDoctorCategory, selectedCategory, selectedService]);

  // Clear selected doctor if changing category/service excludes them
  useEffect(() => {
    if (selectedDoctorId && !matchingDoctors.some((d) => d.doctorId === selectedDoctorId)) {
      setSelectedDoctorId('');
      setDoctorSlots([]);
      availReqIdRef.current += 1;
      availAbortRef.current?.abort();
      availAbortRef.current = null;
      setCheckingAvailability(false);
      setAvailability(null);
      setDoctorLocalStatus(null);
      setAvailabilityError('');
      setConflictMessage('');
    }
  }, [matchingDoctors, selectedDoctorId]);

  const doctorDaySlots = useMemo(() => {
    if (!selectedDoctor || !preferredDate) return [];
    return computeDoctorTimeSlots(
      selectedDoctor,
      preferredDate,
      timezone,
      doctorSlots,
      durationMinutes,
    );
  }, [selectedDoctor, preferredDate, timezone, doctorSlots, durationMinutes]);

  // Fetch non-PII occupied slots for the selected doctor whenever doctor changes
  useEffect(() => {
    let active = true;
    if (!selectedDoctorId) {
      setDoctorSlots([]);
      return;
    }
    setLoadingDoctorSlots(true);
    void listPublicDoctorSlots(selectedDoctorId)
      .then((rows) => {
        if (active) setDoctorSlots(rows);
      })
      .finally(() => {
        if (active) setLoadingDoctorSlots(false);
      });
    return () => {
      active = false;
    };
  }, [selectedDoctorId]);

  useEffect(() => {
    return () => {
      availAbortRef.current?.abort();
      availAbortRef.current = null;
    };
  }, []);

  function clearAvailability() {
    availReqIdRef.current += 1;
    availAbortRef.current?.abort();
    availAbortRef.current = null;
    setCheckingAvailability(false);
    setAvailability(null);
    setDoctorLocalStatus(null);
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
    if (!selectedCategory) {
      nextErrors.service = 'Please select a dental care category.';
    } else if (!selectedService) {
      nextErrors.service = 'Please select a treatment.';
    }
    if (doctors.length > 0) {
      if (!selectedCategory) {
        nextErrors.doctor = 'Select a dental care category first to see available dentists.';
      } else if (matchingDoctors.length === 0) {
        nextErrors.doctor = activeDoctorCategory
          ? `No dentists are currently available for ${selectedService} (${activeDoctorCategory}). Please choose another treatment or category.`
          : 'No dentists are currently available for this treatment.';
      } else if (!selectedDoctorId) {
        nextErrors.doctor = 'Please choose your dentist.';
      }
    }
    if (!preferredDate) nextErrors.preferredDate = 'Choose a preferred date.';
    if (!preferredTime) nextErrors.preferredTime = 'Choose a preferred time.';
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  const runAvailabilityCheck = useCallback(
    async (options?: { requireDateError?: boolean }) => {
      if (!preferredDate || !preferredTime) {
        if (options?.requireDateError) {
          setErrors((prev) => ({
            ...prev,
            preferredDate: !preferredDate ? 'Choose a date first.' : '',
          }));
        }
        return;
      }

      if (doctors.length > 0 && !selectedDoctor) {
        if (options?.requireDateError) {
          setErrors((prev) => ({
            ...prev,
            doctor: 'Please choose your dentist before checking availability.',
          }));
        }
        return;
      }

      const reqId = ++availReqIdRef.current;
      availAbortRef.current?.abort();
      availAbortRef.current = null;
      setAvailability(null);
      setAvailabilityError('');
      setConflictMessage('');

      // 1. Automatic doctor schedule & slot occupancy check (zero PII)
      if (selectedDoctor) {
        const localCheck = checkDoctorLocalAvailability({
          doctor: selectedDoctor,
          date: preferredDate,
          time: preferredTime,
          timezone,
          durationMinutes,
          slots: doctorSlots,
        });
        setDoctorLocalStatus(localCheck);
        if (!localCheck.available) {
          setCheckingAvailability(false);
          return;
        }
      } else {
        setDoctorLocalStatus(null);
      }

      const range = buildSlotIsoRange(preferredDate, preferredTime, timezone, durationMinutes);
      if (!range) {
        setCheckingAvailability(false);
        setAvailabilityError('Invalid date or time selection.');
        return;
      }

      // 2. Automatic live Google Calendar availability check via n8n
      const controller = new AbortController();
      availAbortRef.current = controller;
      setCheckingAvailability(true);
      try {
        const res = await checkAppointmentAvailability(
          {
            startAt: range.startAt,
            endAt: range.endAt,
            timezone,
            customerName: fullName.trim() || 'Guest',
            service: selectedService,
            doctorId: selectedDoctor?.doctorId || '',
            doctorName: selectedDoctor?.name || '',
          },
          { signal: controller.signal },
        );
        if (controller.signal.aborted || reqId !== availReqIdRef.current) return;
        setAvailability(res);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.name === 'AbortError') ||
          reqId !== availReqIdRef.current
        ) {
          return;
        }
        setAvailabilityError(
          err instanceof Error ? err.message : 'Unable to check live availability right now.',
        );
      } finally {
        if (reqId === availReqIdRef.current) {
          availAbortRef.current = null;
          setCheckingAvailability(false);
        }
      }
    },
    [
      preferredDate,
      preferredTime,
      selectedDoctor,
      timezone,
      durationMinutes,
      doctorSlots,
      fullName,
      selectedService,
    ],
  );

  // Automatically check doctor availability whenever doctor, date, time, service, or slots update
  useEffect(() => {
    if (!preferredDate || !preferredTime || loadingDoctorSlots) return;
    if (doctors.length > 0 && !selectedDoctor) return;
    const timer = window.setTimeout(() => {
      void runAvailabilityCheck();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    preferredDate,
    preferredTime,
    selectedDoctor,
    selectedService,
    timezone,
    doctorSlots,
    loadingDoctorSlots,
    doctors.length,
    runAvailabilityCheck,
  ]);

  async function handleCheckAvailability() {
    await runAvailabilityCheck({ requireDateError: true });
  }

  async function handleSubmitFlow(attemptDirectBook: boolean) {
    if (submitting || !validate()) return;

    const range = buildSlotIsoRange(preferredDate, preferredTime, timezone, durationMinutes);
    if (!range) {
      setSubmitError('Unable to compute appointment time range.');
      return;
    }

    if (doctors.length > 0 && !selectedDoctor) {
      setSubmitError('Please select a dentist before submitting or booking.');
      return;
    }

    if (attemptDirectBook && doctorLocalStatus && !doctorLocalStatus.available) {
      setSubmitError(doctorLocalStatus.message);
      return;
    }

    if (
      attemptDirectBook &&
      (!availability?.ok || availability.status === 'error' || !availability.available)
    ) {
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
    const cleanCategory = (
      selectedCategory && selectedCategory !== 'All'
        ? selectedCategory
        : activeServiceOption?.category || ''
    ).trim();
    const cleanService = selectedService.trim();
    const cleanMessage = message.trim() || `Interested in ${cleanService}.`;
    const assignedDoctorId = selectedDoctor?.doctorId?.trim() || '';
    const assignedDoctorName = selectedDoctor?.name?.trim() || '';

    try {
      // 1. Submit Lead Intake to n8n
      const webhookResult = await submitLeadToN8n({
        leadId,
        source: 'website',
        fullName: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        category: cleanCategory,
        service: cleanService,
        message: cleanMessage,
        preferredDate,
        preferredTime,
        timezone,
        doctorId: assignedDoctorId,
        doctorName: assignedDoctorName,
        appointmentStatus: 'requested',
        bookingConfirmed: false,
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
          doctorId: assignedDoctorId,
          doctorName: assignedDoctorName,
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
          calendarId: bookingResult?.calendarId || '',
          calendarEventId: bookingResult?.calendarEventId || '',
          calendarEventUrl: bookingResult?.calendarEventUrl || '',
          needsCalendarReview: !(bookingResult?.doctorId || assignedDoctorId),
          bookingConfirmed: isConfirmed,
          doctorId: bookingResult?.doctorId || assignedDoctorId,
          doctorName: bookingResult?.doctorName || assignedDoctorName,
          webhookResult,
        });
        firestoreSaved = true;
      } catch (dbErr) {
        firestoreError = dbErr instanceof Error ? dbErr.message : 'Unable to save record locally.';
      }

      setResult({
        leadId,
        doctorName: assignedDoctorName,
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
    setDoctorLocalStatus(null);
    setAvailabilityError('');
    setSelectedCategory('');
    setSelectedService('');
    setSelectedDoctorId('');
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
      const matched = serviceOptions.find(
        (s) => s.name.toLowerCase() === data.service?.toLowerCase(),
      );
      if (matched) {
        setSelectedCategory(matched.category);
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

  const handleClinicNavigate = (route: PublicRoute, hash?: string) => {
    if (route === '/admin') {
      onNavigateDashboard();
      return;
    }
    if (onNavigate) {
      onNavigate(route, hash);
      return;
    }
    if (route === '/book-appointment') {
      scrollToForm();
    }
  };

  return (
    <ClinicLayout
      currentRoute="/book-appointment"
      publicSettings={publicSettings}
      onNavigate={handleClinicNavigate}
    >
      <div className="max-w-6xl mx-auto px-5 sm:px-6 py-10 sm:py-14 space-y-14">
        {/* Intro */}
        <section className="max-w-3xl space-y-4">
          <div className="flex items-center gap-3">
            <span className="w-8 h-px bg-[#C4A46B]" aria-hidden="true" />
            <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
              Appointment Booking
            </p>
          </div>
          <h1 className="font-editorial text-4xl sm:text-5xl text-[#103B3E] leading-[1.1] tracking-[-0.015em] [text-wrap:balance]">
            Schedule a consultation with our team
          </h1>
          <p className="text-base text-[#596B70] leading-relaxed max-w-2xl">
            {publicSettings.description}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#596B70] pt-1">
            <span>{publicSettings.locations.join(' / ')}</span>
            <span aria-hidden="true">·</span>
            <span>Timezone: {publicSettings.defaultTimezone}</span>
            <span aria-hidden="true">·</span>
            <span>Live Google Calendar availability check</span>
          </div>
        </section>

        {/* Booking Form + Side Info */}
        <div ref={formRef} id="services" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 bg-white border border-[#E4E9E5] rounded-2xl p-6 md:p-8 font-sans">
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
                    <CheckCircle2 className="w-6 h-6 text-[#164E52] shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-semibold text-slate-900">
                      {isBookingConfirmed
                        ? 'Appointment confirmed and added to Google Calendar.'
                        : result.webhook.ok
                          ? 'Your appointment request has been received.'
                          : 'We could not confirm receipt of your request.'}
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {isBookingConfirmed
                        ? result.booking?.message
                        : result.webhook.ok
                          ? 'Our team will confirm the available time shortly. This submission is an appointment request until confirmed by Google Calendar.'
                          : 'Our intake workflow returned an error. Please review the response note below or contact our clinic directly before assuming your request was received.'}
                    </p>
                    {isBookingConfirmed && result.booking?.emailSent === false ? (
                      <div className="mt-2 p-2.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900">
                        Your appointment IS confirmed on Google Calendar, but the confirmation email
                        could not be sent ({result.booking.emailError || 'email delivery error'}).
                        Please save your reference ID and do not rebook this slot.
                      </div>
                    ) : null}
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
                  {result.doctorName ? (
                    <div className="sm:col-span-2">
                      <p className="text-xs text-slate-500">Assigned Doctor</p>
                      <p className="text-slate-900 mt-0.5 font-medium">
                        {result.doctorName} — patient details transferred to Doctor Dashboard
                      </p>
                    </div>
                  ) : null}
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
                {/* Step 01: Select Dental Care Category & Treatment */}
                <div className="space-y-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="space-y-0.5">
                      <h2 className="text-base font-semibold text-[#103B3E]">
                        <span className="text-[#C4A46B] font-medium mr-1.5 tabular-nums">01.</span>
                        Choose your dental care
                      </h2>
                    </div>
                    {errors.service ? (
                      <span className="text-xs font-medium text-red-600">{errors.service}</span>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="bk-category"
                        className="block text-xs font-medium text-[#3D4F54] mb-1.5"
                      >
                        Dental care category *
                      </label>
                      <ClinicSelect
                        id="bk-category"
                        value={selectedCategory}
                        placeholder="Select a care category…"
                        options={availableCategories.map((cat) => {
                          const count = serviceOptions.filter((s) => s.category === cat).length;
                          return {
                            value: cat,
                            label: cat,
                            badge: count > 0 ? `${count}` : undefined,
                          };
                        })}
                        onChange={(nextCategory) => {
                          setSelectedCategory(nextCategory);
                          if (!nextCategory) {
                            setSelectedService('');
                            setSelectedDoctorId('');
                          } else {
                            const matching = serviceOptions.filter(
                              (s) => s.category === nextCategory,
                            );
                            if (
                              matching.length > 0 &&
                              !matching.some((s) => s.name === selectedService)
                            ) {
                              setSelectedService(matching[0].name);
                            }
                          }
                          setErrors((prev) => ({ ...prev, service: '', doctor: '' }));
                          clearAvailability();
                        }}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="bk-service"
                        className="block text-xs font-medium text-[#3D4F54] mb-1.5"
                      >
                        Treatment / service *
                      </label>
                      <ClinicSelect
                        id="bk-service"
                        disabled={!selectedCategory}
                        value={selectedService}
                        placeholder={
                          !selectedCategory ? 'Select a category first…' : 'Choose a treatment…'
                        }
                        options={filteredServices.map((srv) => ({
                          value: srv.name,
                          label: srv.name,
                          badge: srv.duration || undefined,
                        }))}
                        onChange={(nextService) => {
                          setSelectedService(nextService);
                          setErrors((prev) => ({ ...prev, service: '', doctor: '' }));
                          clearAvailability();
                        }}
                      />
                    </div>
                  </div>

                  {selectedService && activeServiceOption ? (
                    <div className="p-4 rounded-xl border border-[#E4E9E5] bg-[#FAF9F5] flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                          <span className="font-semibold text-[#103B3E]">
                            {activeServiceOption.name}
                          </span>
                          <span className="text-xs text-[#596B70]">
                            · {activeServiceOption.category}
                          </span>
                        </div>
                        <p className="text-xs text-[#596B70] leading-relaxed">
                          {activeServiceOption.description}
                        </p>
                      </div>
                      <span className="text-xs font-medium text-[#164E52] whitespace-nowrap shrink-0 tabular-nums">
                        {activeServiceOption.duration}
                        {activeServiceOption.priceLabel ? ` · ${activeServiceOption.priceLabel}` : ''}
                      </span>
                    </div>
                  ) : null}
                </div>

                {/* Step 02: Dentist Selection (connected to Doctor Dashboard & auto availability check) */}
                {doctors.length > 0 ? (
                  <div className="space-y-4 pt-6 border-t border-[#E4E9E5]">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-base font-semibold text-[#103B3E] inline-flex items-center gap-2">
                        <span className="text-[#C4A46B] font-medium tabular-nums">02.</span>
                        Choose your dentist *
                      </h2>
                      {errors.doctor ? (
                        <span className="text-xs font-medium text-red-600">{errors.doctor}</span>
                      ) : null}
                    </div>
                    {!selectedCategory ? (
                      <div className="px-4 py-5 rounded-xl border border-dashed border-[#CBD7D0] bg-[#FAF9F5] flex items-center gap-3 text-sm text-[#596B70]">
                        <Stethoscope className="w-4 h-4 text-[#164E52] shrink-0" />
                        <span>
                          Select a dental care category above to view available dentists for your visit.
                        </span>
                      </div>
                    ) : matchingDoctors.length === 0 ? (
                      <div className="px-4 py-5 rounded-xl border border-[#E4E9E5] bg-[#FAF9F5] text-sm text-[#596B70]">
                        {activeDoctorCategory
                          ? `No dentists are currently available for ${selectedService} under ${activeDoctorCategory}. Please choose another treatment or category.`
                          : `No dentists are currently available for ${selectedService}. Please choose another treatment or contact our clinic.`}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {matchingDoctors.map((doc) => {
                          const active = selectedDoctorId === doc.doctorId;
                          return (
                            <button
                              key={doc.doctorId}
                              type="button"
                              onClick={() => {
                                setSelectedDoctorId(doc.doctorId);
                                setErrors((prev) => ({ ...prev, doctor: '' }));
                                clearAvailability();
                              }}
                              className={`text-left p-4 rounded-xl border transition-all duration-150 cursor-pointer ${
                                active
                                  ? 'border-[#164E52] bg-[#DCEAE3]/35 ring-1 ring-[#164E52]/20'
                                  : 'border-[#E4E9E5] hover:border-[#B9C8C0] bg-white hover:bg-[#FAF9F5]/60'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2.5">
                                <div className="flex items-center gap-3 min-w-0">
                                  {doc.photoUrl ? (
                                    <img
                                      src={doc.photoUrl}
                                      alt={doc.name}
                                      className="w-12 h-12 rounded-full object-cover border border-[#E4E9E5] shrink-0"
                                    />
                                  ) : (
                                    <div className="w-12 h-12 rounded-full bg-[#DCEAE3]/70 border border-[#E4E9E5] text-[#103B3E] text-xs font-semibold flex items-center justify-center shrink-0">
                                      {getDoctorInitials(doc.name)}
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-[#103B3E] truncate">
                                      {doc.name}
                                      {doc.title ? `, ${doc.title}` : ''}
                                    </p>
                                    <p className="text-xs text-[#596B70] mt-0.5 truncate">
                                      {doc.specialty}
                                    </p>
                                    {getDoctorCategories(doc).length > 0 ? (
                                      <p className="text-[11px] text-[#164E52] font-medium mt-1 truncate">
                                        {getDoctorCategories(doc).join(' · ')}
                                      </p>
                                    ) : null}
                                  </div>
                                </div>
                                <span
                                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                                    active
                                      ? 'bg-[#164E52] text-white'
                                      : 'border border-[#DDE4DF] text-transparent'
                                  }`}
                                  aria-hidden="true"
                                >
                                  <Check className="w-3 h-3" />
                                </span>
                              </div>
                              <p className="text-[11px] text-[#596B70] mt-3 pt-2.5 border-t border-[#E4E9E5]/80 tabular-nums">
                                {doc.slotDurationMinutes} min consultation
                                {doc.consultationFeeNote ? ` · ${doc.consultationFeeNote}` : ''}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : null}

                {/* Step 03: Personal Information */}
                <div className="space-y-4 pt-6 border-t border-[#E4E9E5]">
                  <h2 className="text-base font-semibold text-[#103B3E]">
                    <span className="text-[#C4A46B] font-medium mr-1.5 tabular-nums">
                      {doctors.length > 0 ? '03.' : '02.'}
                    </span>
                    Your contact details
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="bk-name" className="block text-xs font-medium text-[#3D4F54] mb-1.5">
                        Full name *
                      </label>
                      <input
                        id="bk-name"
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Jane Doe"
                        maxLength={120}
                        className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4DF] rounded-xl text-[#103B3E] placeholder:text-[#98A6AA] transition-colors hover:border-[#B9C8C0] focus:outline-none focus:ring-2 focus:ring-[#164E52]/15 focus:border-[#164E52]"
                      />
                      {errors.fullName ? (
                        <p className="text-xs text-red-600 mt-1">{errors.fullName}</p>
                      ) : null}
                    </div>

                    <div>
                      <label htmlFor="bk-email" className="block text-xs font-medium text-[#3D4F54] mb-1.5">
                        Email address *
                      </label>
                      <input
                        id="bk-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="jane@example.com"
                        maxLength={200}
                        className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4DF] rounded-xl text-[#103B3E] placeholder:text-[#98A6AA] transition-colors hover:border-[#B9C8C0] focus:outline-none focus:ring-2 focus:ring-[#164E52]/15 focus:border-[#164E52]"
                      />
                      {errors.email ? (
                        <p className="text-xs text-red-600 mt-1">{errors.email}</p>
                      ) : null}
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor="bk-phone" className="block text-xs font-medium text-[#3D4F54] mb-1.5">
                        Phone number *
                      </label>
                      <input
                        id="bk-phone"
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+1 555 123 4567"
                        maxLength={40}
                        className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4DF] rounded-xl text-[#103B3E] placeholder:text-[#98A6AA] transition-colors hover:border-[#B9C8C0] focus:outline-none focus:ring-2 focus:ring-[#164E52]/15 focus:border-[#164E52]"
                      />
                      {errors.phone ? (
                        <p className="text-xs text-red-600 mt-1">{errors.phone}</p>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Step 04: Preferred Date & Time + Live Availability Check */}
                <div className="space-y-4 pt-6 border-t border-[#E4E9E5]">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <h2 className="text-base font-semibold text-[#103B3E]">
                      <span className="text-[#C4A46B] font-medium mr-1.5 tabular-nums">
                        {doctors.length > 0 ? '04.' : '03.'}
                      </span>
                      Choose date &amp; check availability
                    </h2>
                    <button
                      type="button"
                      disabled={
                        checkingAvailability ||
                        !preferredDate ||
                        (doctors.length > 0 && !selectedDoctor)
                      }
                      onClick={() => void handleCheckAvailability()}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#CBD7D0] text-[#103B3E] rounded-lg bg-white hover:bg-[#FAF9F5] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    >
                      {checkingAvailability ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#164E52]" />
                      ) : (
                        <Search className="w-3.5 h-3.5 text-[#164E52]" />
                      )}
                      Check Availability
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="bk-date" className="block text-xs font-medium text-[#3D4F54] mb-1.5">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-[#596B70]" /> Preferred date *
                        </span>
                      </label>
                      <ClinicDatePicker
                        id="bk-date"
                        min={getTodayIso()}
                        value={preferredDate}
                        placeholder="Select a date"
                        hasError={Boolean(errors.preferredDate)}
                        closedDays={selectedDoctor?.workingHours
                          .filter((h) => h.closed)
                          .map((h) => h.day)}
                        onChange={(nextIso) => {
                          setPreferredDate(nextIso);
                          clearAvailability();
                        }}
                      />
                      {errors.preferredDate ? (
                        <p className="text-xs text-red-600 mt-1">{errors.preferredDate}</p>
                      ) : null}
                    </div>

                    <div>
                      <label htmlFor="bk-time" className="block text-xs font-medium text-[#3D4F54] mb-1.5">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-[#596B70]" /> Preferred time *
                        </span>
                      </label>
                      <ClinicSelect
                        id="bk-time"
                        value={preferredTime}
                        tabular
                        options={PREFERRED_TIME_SLOTS.map((slot) => ({
                          value: slot,
                          label: slot,
                        }))}
                        onChange={(nextTime) => {
                          setPreferredTime(nextTime);
                          clearAvailability();
                        }}
                      />
                    </div>

                    <div>
                      <label htmlFor="bk-tz" className="block text-xs font-medium text-[#3D4F54] mb-1.5">
                        Timezone
                      </label>
                      <ClinicSelect
                        id="bk-tz"
                        value={timezone}
                        searchable
                        searchPlaceholder="Search timezone…"
                        align="right"
                        options={TIMEZONE_OPTIONS.map((tz) => ({
                          value: tz,
                          label: tz,
                        }))}
                        onChange={(nextTz) => {
                          setTimezone(nextTz);
                          clearAvailability();
                        }}
                      />
                    </div>
                  </div>

                  {/* Automatic doctor open-slots strip */}
                  {selectedDoctor && preferredDate ? (
                    <div className="p-3.5 rounded-xl border border-[#E4E9E5] bg-[#FAF9F5] space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#103B3E]">
                          {selectedDoctor.name}&apos;s schedule on {preferredDate}
                        </span>
                        {loadingDoctorSlots ? (
                          <span className="inline-flex items-center gap-1 text-[#596B70]">
                            <Loader2 className="w-3 h-3 animate-spin" /> Loading slots…
                          </span>
                        ) : (
                          <span className="text-[#596B70] tabular-nums">
                            {doctorDaySlots.filter((s) => s.available).length} open
                          </span>
                        )}
                      </div>
                      {doctorDaySlots.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {doctorDaySlots.map((slot) => {
                            const isPicked = preferredTime === slot.label;
                            return (
                              <button
                                key={slot.label}
                                type="button"
                                disabled={!slot.available}
                                onClick={() => {
                                  setPreferredTime(slot.label);
                                  clearAvailability();
                                }}
                                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors tabular-nums ${
                                  !slot.available
                                    ? 'bg-white/60 border-[#E4E9E5] text-[#A2B0B3] line-through cursor-not-allowed'
                                    : isPicked
                                      ? 'bg-[#164E52] border-[#164E52] text-white cursor-pointer'
                                      : 'bg-white border-[#DDE4DF] text-[#103B3E] hover:border-[#164E52] cursor-pointer'
                                }`}
                              >
                                {slot.label}
                              </button>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Automatic Doctor Schedule Status */}
                  {(() => {
                    if (checkingAvailability) {
                      return (
                        <div className="p-3.5 rounded-xl border border-[#E4E9E5] bg-[#FAF9F5] text-xs text-[#3D4F54] flex items-center gap-2.5">
                          <Loader2 className="w-4 h-4 animate-spin text-[#164E52] shrink-0" />
                          <span>
                            Checking {selectedDoctor ? `${selectedDoctor.name}'s` : 'clinic'} availability automatically…
                          </span>
                        </div>
                      );
                    }

                    if (doctorLocalStatus && !doctorLocalStatus.available) {
                      return (
                        <div className="p-3.5 rounded-xl border bg-red-50/80 border-red-200 text-red-900 text-xs flex items-start gap-2.5">
                          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold">Dentist Unavailable at Selected Time</p>
                            <p className="mt-0.5">{doctorLocalStatus.message}</p>
                          </div>
                        </div>
                      );
                    }

                    const checkFailed = availability
                      ? !availability.ok || availability.status === 'error'
                      : false;
                    const isAvailable = Boolean(availability && !checkFailed && availability.available);

                    if (availability && isAvailable) {
                      return (
                        <div className="p-3.5 rounded-xl border text-xs flex items-start gap-2.5 bg-[#DCEAE3]/45 border-[#B7D2C5] text-[#103B3E]">
                          <CheckCircle2 className="w-4 h-4 text-[#164E52] shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold">
                              {selectedDoctor ? `${selectedDoctor.name} Available` : 'Time Available'} (Not Yet Confirmed)
                            </p>
                            <p className="mt-0.5">{availability.message}</p>
                          </div>
                        </div>
                      );
                    }

                    if (availability && !checkFailed && !availability.available) {
                      return (
                        <div className="p-3.5 rounded-xl border text-xs flex items-start gap-2.5 bg-red-50/80 border-red-200 text-red-900">
                          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold">Time Unavailable</p>
                            <p className="mt-0.5">{availability.message}</p>
                          </div>
                        </div>
                      );
                    }

                    const failureMessage = availabilityError
                      ? availabilityError
                      : checkFailed
                        ? availability?.message ||
                          "We couldn't verify this appointment time right now. Please try again."
                        : '';

                    if (failureMessage) {
                      const hasFallbackNote = /submit an appointment request/i.test(failureMessage);
                      return (
                        <div className="p-3.5 rounded-xl border bg-amber-50/80 border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <div className="flex-1 min-w-0">
                            <p className="font-semibold">Could Not Verify Live Availability</p>
                            <p className="mt-0.5">
                              {failureMessage}
                              {hasFallbackNote
                                ? ''
                                : ' You can still submit an appointment request below.'}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={checkingAvailability}
                            onClick={() => void handleCheckAvailability()}
                            className="shrink-0 px-2.5 py-1 rounded-lg border border-amber-300 bg-white text-amber-900 font-medium hover:bg-amber-100/70 disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            Retry check
                          </button>
                        </div>
                      );
                    }

                    return null;
                  })()}

                  {conflictMessage ? (
                    <div className="p-3.5 bg-red-50/80 border border-red-200 rounded-xl text-xs text-red-900 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
                      <div>
                        <p className="font-semibold">Slot no longer available</p>
                        <p className="mt-0.5">{conflictMessage}</p>
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Step 05: Notes & Consent */}
                <div className="space-y-4 pt-6 border-t border-[#E4E9E5]">
                  <div>
                    <label htmlFor="bk-msg" className="block text-base font-semibold text-[#103B3E] mb-2">
                      <span className="text-[#C4A46B] font-medium mr-1.5 tabular-nums">
                        {doctors.length > 0 ? '05.' : '04.'}
                      </span>
                      Additional notes
                    </label>
                    <textarea
                      id="bk-msg"
                      rows={3}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Share anything helpful about your dental goals, sensitivity, or questions before your visit…"
                      maxLength={2500}
                      className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4DF] rounded-xl text-[#103B3E] placeholder:text-[#98A6AA] transition-colors hover:border-[#B9C8C0] focus:outline-none focus:ring-2 focus:ring-[#164E52]/15 focus:border-[#164E52] resize-y"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-[#596B70] cursor-pointer leading-relaxed">
                    <input
                      type="checkbox"
                      checked={followupConsent}
                      onChange={(e) => setFollowupConsent(e.target.checked)}
                      className="mt-0.5 accent-[#164E52] rounded"
                    />
                    <span>
                      I give explicit consent to receive helpful follow-up emails about this inquiry
                      if my appointment is not yet confirmed. Follow-ups stop automatically once booked
                      or if I opt out.
                    </span>
                  </label>
                </div>

                {submitError ? (
                  <div className="p-3.5 bg-red-50/80 border border-red-200 rounded-xl text-sm text-red-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{submitError}</span>
                  </div>
                ) : null}

                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pt-5 border-t border-[#E4E9E5]">
                  <p className="text-xs text-[#596B70] max-w-xs leading-relaxed">
                    {submitting && submitStepLabel
                      ? submitStepLabel
                      : 'Select an open time to confirm directly on Google Calendar, or send a request.'}
                  </p>
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-[#CBD7D0] text-[#103B3E] text-sm font-medium rounded-xl bg-white hover:bg-[#FAF9F5] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    >
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                      Submit Request
                    </button>
                    <button
                      type="button"
                      disabled={
                        submitting ||
                        checkingAvailability ||
                        !availability?.ok ||
                        availability.status === 'error' ||
                        !availability.available ||
                        Boolean(doctorLocalStatus && !doctorLocalStatus.available)
                      }
                      onClick={() => void handleSubmitFlow(true)}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#164E52] text-white text-sm font-medium rounded-xl hover:bg-[#103B3E] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
            <div id="hours" className="bg-white border border-[#E4E9E5] rounded-2xl p-6 space-y-4">
              <h3 className="font-editorial text-xl text-[#103B3E]">Clinic Hours</h3>
              <dl className="space-y-2 text-xs">
                {publicSettings.businessHours.map((h) => (
                  <div
                    key={h.day}
                    className="flex items-center justify-between py-1.5 border-b border-[#E4E9E5] last:border-0"
                  >
                    <dt className="text-[#596B70]">{h.day}</dt>
                    <dd className="font-mono-data text-[#103B3E]">
                      {h.closed ? 'Closed' : `${h.open} – ${h.close}`}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="bg-[#DCEAE3]/45 border border-[#E4E9E5] rounded-2xl p-6 space-y-3">
              <h3 className="font-editorial text-xl text-[#103B3E]">
                Booking &amp; Cancellation Policy
              </h3>
              <p className="text-xs text-[#596B70] leading-relaxed">
                {publicSettings.bookingPolicy}
              </p>
              <p className="text-xs text-[#596B70] leading-relaxed pt-2 border-t border-[#164E52]/12">
                {publicSettings.cancellationPolicy}
              </p>
            </div>
          </aside>
        </div>

        {/* FAQs */}
        <section id="faqs" className="space-y-6 max-w-4xl pt-4">
          <h2 className="font-editorial text-3xl text-[#103B3E]">
            Frequently Asked Questions
          </h2>
          <FaqAccordion faqs={publicSettings.faqs} />
        </section>
      </div>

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
    </ClinicLayout>
  );
}
