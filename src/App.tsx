import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  LayoutDashboard,
  Stethoscope,
  Users,
  CalendarCheck,
  CalendarClock,
  MessageSquare,
  Repeat,
  Calendar,
  Activity,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  ExternalLink,
  RefreshCw,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { DEFAULT_BUSINESS_SETTINGS, DEFAULT_PUBLIC_SETTINGS } from './data/defaultConfig';
import { fetchAdminTimeProposals, fetchIntegrationStatus } from './lib/api';
import {
  ensureUserProfile,
  getDoctorById,
  getDoctorByLinkedUid,
  getExistingUserProfile,
  listActiveDoctors,
  listAppointments,
  listAutomationLogs,
  listConversations,
  listDoctorAppointments,
  listDoctorLeads,
  listDoctorMessages,
  listDoctorMessagesForDoctor,
  listDoctors,
  listDoctorSlots,
  listDoctorSlotsByDoctor,
  listFollowups,
  listLeads,
  listTeamMembers,
  loadBusinessSettings,
  loadPublicSettings,
  subscribeAppointments,
  subscribeConversations,
  subscribeDoctorAppointments,
  subscribeDoctorMessages,
  subscribeDoctorMessagesForDoctor,
  subscribeDoctorSlots,
} from './lib/dataService';
import { syncEscalationRecipientsToServer } from './lib/api';
import { normalizeEscalationEmails } from './lib/escalationRecipients';
import {
  auth,
  clearCachedAccessToken,
  doctorAuth,
  mapAuthError,
  reloadUserAndToken,
  resendVerificationEmail,
  sendPasswordReset,
  setActivePortalScope,
  signInWithEmail,
  signUpWithEmail,
} from './lib/firebase';
import { generateId } from './lib/formatters';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExportFeaturesDocButton } from './components/ExportFeaturesDocButton';
import { ToastContainer, type ToastItem } from './components/Toast';
import { PublicAiAssistant } from './components/PublicAiAssistant';
import { PublicBookingPage } from './pages/PublicBookingPage';
import { HomePage } from './pages/clinic/HomePage';
import { AboutPage } from './pages/clinic/AboutPage';
import { ServicesPage } from './pages/clinic/ServicesPage';
import { ServiceDetailPage } from './pages/clinic/ServiceDetailPage';
import { DoctorsPage } from './pages/clinic/DoctorsPage';
import { DentistProfilePage } from './pages/clinic/DentistProfilePage';
import { NewPatientsPage } from './pages/clinic/NewPatientsPage';
import { PatientResourcesPage } from './pages/clinic/PatientResourcesPage';
import { ContactPage } from './pages/clinic/ContactPage';
import { DentalEmergencyPage } from './pages/clinic/DentalEmergencyPage';
import { LegalPage } from './pages/clinic/LegalPage';
import { ClinicLayout } from './components/clinic/ClinicLayout';
import { getClinicDisplayName, type PublicRoute } from './data/clinicContent';
import { DashboardView } from './components/views/DashboardView';
import { DoctorDashboardView } from './components/views/DoctorDashboardView';
import { DoctorPortalView } from './components/views/DoctorPortalView';
import { LeadsView } from './components/views/LeadsView';
import { AppointmentsView } from './components/views/AppointmentsView';
import { TimeProposalsView } from './components/views/TimeProposalsView';
import { ConversationsView } from './components/views/ConversationsView';
import { FollowupsView } from './components/views/FollowupsView';
import { CalendarView } from './components/views/CalendarView';
import { AutomationLogsView } from './components/views/AutomationLogsView';
import { SettingsView } from './components/views/SettingsView';
import type {
  AppointmentRecord,
  AutomationLogRecord,
  BusinessSettings,
  ConversationRecord,
  DoctorMessageRecord,
  DoctorRecord,
  DoctorSlotRecord,
  FollowupRecord,
  IntegrationStatus,
  LeadRecord,
  NavSection,
  PublicSettings,
  UserProfile,
} from './types';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'doctors', label: 'Doctor Dashboard', icon: Stethoscope },
  { id: 'leads', label: 'Leads', icon: Users },
  { id: 'appointments', label: 'Appointments', icon: CalendarCheck },
  { id: 'time-proposals', label: 'Time Proposals', icon: CalendarClock },
  { id: 'conversations', label: 'AI Conversations', icon: MessageSquare },
  { id: 'followups', label: 'Follow-ups', icon: Repeat },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'automation-logs', label: 'Automation Logs', icon: Activity },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function resolveRoute(pathname: string): PublicRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/book-appointment' || clean.startsWith('/book-appointment/')) {
    return '/book-appointment';
  }
  if (clean === '/doctor' || clean.startsWith('/doctor/')) {
    return '/doctor';
  }
  if (clean === '/admin' || clean.startsWith('/admin/')) {
    return '/admin';
  }
  if (clean === '/about') return '/about';
  if (clean === '/services') return '/services';
  if (clean.startsWith('/services/')) {
    return clean as PublicRoute;
  }
  if (clean === '/dentists' || clean === '/doctors') return '/dentists';
  if (clean.startsWith('/dentists/')) {
    return clean as PublicRoute;
  }
  if (clean === '/new-patients') return '/new-patients';
  if (clean === '/patient-resources') return '/patient-resources';
  if (clean === '/contact') return '/contact';
  if (clean === '/dental-emergency') return '/dental-emergency';
  if (clean === '/privacy') return '/privacy';
  if (clean === '/terms') return '/terms';
  return '/';
}

function AppShell() {
  const [route, setRoute] = useState<PublicRoute>(() =>
    resolveRoute(window.location.pathname),
  );
  const [section, setSection] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Staff Portal (/admin) isolated Auth session
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');

  // Doctor Portal (/doctor) isolated Auth session
  const [doctorAuthReady, setDoctorAuthReady] = useState(false);
  const [doctorUser, setDoctorUser] = useState<User | null>(null);
  const [doctorEmailVerified, setDoctorEmailVerified] = useState(false);
  const [doctorUserProfile, setDoctorUserProfile] = useState<UserProfile | null>(null);
  const [doctorSigningIn, setDoctorSigningIn] = useState(false);
  const [doctorAuthError, setDoctorAuthError] = useState('');
  const [doctorAuthNotice, setDoctorAuthNotice] = useState('');
  const [doctorDataLoading, setDoctorDataLoading] = useState(false);
  const [doctorProfileError, setDoctorProfileError] = useState('');

  // Synchronously keep Firestore scoped to the active portal
  const isDoctorRoute = route === '/doctor';
  setActivePortalScope(isDoctorRoute ? 'doctor' : 'staff');

  const [publicSettings, setPublicSettings] = useState<PublicSettings>(DEFAULT_PUBLIC_SETTINGS);
  const [businessSettings, setBusinessSettings] = useState<BusinessSettings>(DEFAULT_BUSINESS_SETTINGS);
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus | null>(null);

  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [activeDoctors, setActiveDoctors] = useState<DoctorRecord[]>([]);
  const [doctors, setDoctors] = useState<DoctorRecord[]>([]);
  const [myDoctorProfile, setMyDoctorProfile] = useState<DoctorRecord | null>(null);
  const [doctorSlots, setDoctorSlots] = useState<DoctorSlotRecord[]>([]);
  const [doctorMessages, setDoctorMessages] = useState<DoctorMessageRecord[]>([]);
  const [docPortalLeads, setDocPortalLeads] = useState<LeadRecord[]>([]);
  const [docPortalAppts, setDocPortalAppts] = useState<AppointmentRecord[]>([]);
  const [docPortalSlots, setDocPortalSlots] = useState<DoctorSlotRecord[]>([]);
  const [docPortalMessages, setDocPortalMessages] = useState<DoctorMessageRecord[]>([]);
  const [selectedDoctorFocusId, setSelectedDoctorFocusId] = useState<string>('all');
  const [doctorDashboardTab, setDoctorDashboardTab] = useState<
    'appointments' | 'leads' | 'messages' | 'schedules'
  >('appointments');
  const [pendingProposalCount, setPendingProposalCount] = useState(0);
  const seenProposalIdsRef = useRef<Set<string> | null>(null);
  const [openDoctorMessagesSignal, setOpenDoctorMessagesSignal] = useState(0);
  const seenDoctorMsgIdsRef = useRef<Set<string> | null>(null);
  const seenDoctorApptIdsRef = useRef<Set<string> | null>(null);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [followups, setFollowups] = useState<FollowupRecord[]>([]);
  const [logs, setLogs] = useState<AutomationLogRecord[]>([]);
  const [teamMembers, setTeamMembers] = useState<UserProfile[]>([]);

  const [dataLoading, setDataLoading] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [showAddLeadSignal, setShowAddLeadSignal] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback(
    (type: 'success' | 'error' | 'info', title: string, description?: string) => {
      const id = generateId('toast');
      setToasts((prev) => [...prev.slice(-3), { id, type, title, description }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
    },
    [],
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const navigateRoute = useCallback((target: PublicRoute, hash?: string) => {
    const nextUrl = hash ? `${target}#${hash}` : target;
    if (window.location.pathname !== target || (hash && window.location.hash !== `#${hash}`)) {
      window.history.pushState({}, '', nextUrl);
    }
    setRoute(target);
    if (hash) {
      window.setTimeout(() => {
        const el = document.getElementById(hash);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 60);
    } else {
      window.scrollTo({ top: 0 });
    }
  }, []);

  // Listen to browser back/forward
  useEffect(() => {
    const onPopState = () => {
      setRoute(resolveRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Public settings, active doctors & server integration status (non-PII, safe before sign-in)
  useEffect(() => {
    void loadPublicSettings().then(setPublicSettings);
    void listActiveDoctors().then(setActiveDoctors).catch(() => {});
    void fetchIntegrationStatus().then(setIntegrationStatus).catch(() => {});
  }, []);

  // Keep admin Time Proposals badge and new-proposal alerts live while viewing other dashboard tabs.
  useEffect(() => {
    if (!firebaseUser || userProfile?.role !== 'admin' || route !== '/admin' || section === 'time-proposals') {
      return;
    }
    let cancelled = false;
    const pollProposalsBadge = async () => {
      try {
        if (document.hidden) return;
        const idToken = await firebaseUser.getIdToken();
        const res = await fetchAdminTimeProposals(idToken);
        if (cancelled || !res.ok) return;
        const list = Array.isArray(res.proposals) ? res.proposals : [];
        const activeCount = list.filter(
          (p) => p.status === 'pending' || p.status === 'needs_review',
        ).length;
        setPendingProposalCount(activeCount);
        const currentIds = new Set(list.map((p) => p.id));
        if (seenProposalIdsRef.current !== null) {
          const added = list.filter((p) => !seenProposalIdsRef.current!.has(p.id));
          if (added.length > 0) {
            pushToast(
              'info',
              'New appointment time proposal received.',
              added.length === 1
                ? `${added[0].customerName || 'A patient'} proposed a new time.`
                : `${added.length} new appointment time proposals received.`,
            );
          }
        }
        seenProposalIdsRef.current = currentIds;
      } catch {
        // Silent background badge sync failure; TimeProposalsView surfaces full error states.
      }
    };
    void pollProposalsBadge();
    const timer = window.setInterval(() => void pollProposalsBadge(), 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [firebaseUser, userProfile?.role, route, section, pushToast]);

  useEffect(() => {
    if (route === '/book-appointment') {
      void listActiveDoctors().then(setActiveDoctors).catch(() => {});
    }
  }, [route]);

  // Staff Portal Auth listener (default Firebase App)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setEmailVerified(Boolean(user?.emailVerified));
      setAuthReady(true);
      if (!user) {
        clearCachedAccessToken();
        setUserProfile(null);
      }
    });
    return unsub;
  }, []);

  // Doctor Portal Auth listener (isolated 'doctor-portal' Firebase App)
  useEffect(() => {
    const unsub = onAuthStateChanged(doctorAuth, (user) => {
      setDoctorUser(user);
      setDoctorEmailVerified(Boolean(user?.emailVerified));
      setDoctorAuthReady(true);
      if (!user) {
        setDoctorUserProfile(null);
        setMyDoctorProfile(null);
        setDocPortalLeads([]);
        setDocPortalAppts([]);
        setDocPortalSlots([]);
        setDocPortalMessages([]);
      }
    });
    return unsub;
  }, []);

  const refreshAllData = useCallback(async () => {
    if (!auth.currentUser) return;
    setActivePortalScope('staff');
    setDataLoading(true);
    setProfileError('');
    try {
      const profile = await ensureUserProfile(auth.currentUser);
      setUserProfile(profile);

      // Keep doctor accounts blocked from clinic-wide queries on /admin
      if (profile.role === 'doctor') {
        setLeads([]);
        setAppointments([]);
        setConversations([]);
        setFollowups([]);
        setLogs([]);
        setDoctors([]);
        setDoctorSlots([]);
        setDoctorMessages([]);
        setTeamMembers([profile]);
        return;
      }

      const [pub, biz, status, leadRows, apptRows, convRows, flwRows, logRows, docRows, slotRows, msgRows] =
        await Promise.all([
          loadPublicSettings(),
          loadBusinessSettings().catch(() => DEFAULT_BUSINESS_SETTINGS),
          fetchIntegrationStatus().catch(() => null),
          listLeads().catch(() => []),
          listAppointments().catch(() => []),
          listConversations().catch(() => []),
          listFollowups().catch(() => []),
          listAutomationLogs().catch(() => []),
          listDoctors().catch(() => []),
          listDoctorSlots().catch(() => []),
          listDoctorMessages().catch(() => []),
        ]);

      setPublicSettings(pub);
      setBusinessSettings(biz);
      if (status) setIntegrationStatus(status);
      setLeads(leadRows);
      setAppointments(apptRows);
      setConversations(convRows);
      setFollowups(flwRows);
      setLogs(logRows);
      setDoctors(docRows);
      setActiveDoctors(docRows.filter((d) => d.active));
      setDoctorSlots(slotRows);
      setDoctorMessages(msgRows);

      if (profile.role === 'admin') {
        const members = await listTeamMembers().catch(() => [profile]);
        setTeamMembers(members);
        // Seed backend escalation recipients cache for public customer chat handoffs
        const { emails } = normalizeEscalationEmails(biz);
        if (auth.currentUser && emails.length > 0) {
          void auth.currentUser
            .getIdToken()
            .then((token) =>
              syncEscalationRecipientsToServer(
                { escalationEmail: emails[0] || '', escalationEmails: emails },
                token,
              ),
            )
            .catch(() => {});
        }
      } else {
        setTeamMembers([profile]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load workspace data.';
      if (msg.includes('No clinic profile is assigned')) {
        setProfileError(msg);
      } else {
        pushToast('error', 'Unable to load workspace data', msg);
      }
    } finally {
      setDataLoading(false);
    }
  }, [pushToast]);

  const refreshCalendarAppointments = useCallback(async () => {
    if (!auth.currentUser) {
      throw new Error('Administrator session is not active.');
    }
    setActivePortalScope('staff');
    const [apptRows, leadRows, slotRows] = await Promise.all([
      listAppointments(),
      listLeads(),
      listDoctorSlots(),
    ]);
    setAppointments(apptRows);
    setLeads(leadRows);
    setDoctorSlots(slotRows);
  }, []);

  const refreshDoctorPortalData = useCallback(async () => {
    if (!doctorAuth.currentUser) return;
    setActivePortalScope('doctor');
    setDoctorDataLoading(true);
    setDoctorProfileError('');
    try {
      // Read-only lookup first so unverified non-doctors never auto-create staff profiles on /doctor
      const existingProfile = await getExistingUserProfile(doctorAuth.currentUser.uid).catch(
        () => null,
      );
      if (!existingProfile) {
        setDoctorUserProfile(null);
        setMyDoctorProfile(null);
        setDocPortalLeads([]);
        setDocPortalAppts([]);
        setDocPortalSlots([]);
        setDocPortalMessages([]);
        return;
      }

      setDoctorUserProfile(existingProfile);

      // Strict portal isolation: only load assigned doctor records for role === 'doctor'
      if (existingProfile.role !== 'doctor') {
        setMyDoctorProfile(null);
        setDocPortalLeads([]);
        setDocPortalAppts([]);
        setDocPortalSlots([]);
        setDocPortalMessages([]);
        return;
      }

      const pub = await loadPublicSettings();
      setPublicSettings(pub);

      let ownDoc: DoctorRecord | null = null;
      if (existingProfile.doctorId) {
        ownDoc = await getDoctorById(existingProfile.doctorId).catch(() => null);
      }
      if (!ownDoc) {
        ownDoc = await getDoctorByLinkedUid(doctorAuth.currentUser.uid).catch(() => null);
      }
      setMyDoctorProfile(ownDoc);

      if (ownDoc) {
        const [docLeads, docAppts, docSlots, docMsgs] = await Promise.all([
          listDoctorLeads(ownDoc.doctorId).catch(() => []),
          listDoctorAppointments(ownDoc.doctorId).catch(() => []),
          listDoctorSlotsByDoctor(ownDoc.doctorId).catch(() => []),
          listDoctorMessagesForDoctor(ownDoc.doctorId).catch(() => []),
        ]);
        setDocPortalLeads(docLeads);
        setDocPortalAppts(docAppts);
        setDocPortalSlots(docSlots);
        setDocPortalMessages(docMsgs);
      } else {
        setDocPortalLeads([]);
        setDocPortalAppts([]);
        setDocPortalSlots([]);
        setDocPortalMessages([]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load Doctor Portal data.';
      setDoctorProfileError(msg);
    } finally {
      setDoctorDataLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authReady && firebaseUser && emailVerified && route === '/admin') {
      void refreshAllData();
    }
  }, [authReady, firebaseUser, emailVerified, route, refreshAllData]);

  useEffect(() => {
    if (doctorAuthReady && doctorUser && route === '/doctor') {
      void refreshDoctorPortalData();
    }
  }, [doctorAuthReady, doctorUser, route, refreshDoctorPortalData]);

  // Real-time Doctor -> Staff messages listener (Staff Portal)
  const staffUserRole = userProfile?.role || '';
  const staffUserUid = firebaseUser?.uid || '';
  useEffect(() => {
    if (
      !authReady ||
      !staffUserUid ||
      !emailVerified ||
      route !== '/admin' ||
      !staffUserRole ||
      staffUserRole === 'doctor'
    ) {
      seenDoctorMsgIdsRef.current = null;
      return;
    }
    const unsub = subscribeDoctorMessages((rows) => {
      if (seenDoctorMsgIdsRef.current === null) {
        seenDoctorMsgIdsRef.current = new Set(rows.map((m) => m.messageId));
      } else {
        const seen = seenDoctorMsgIdsRef.current;
        const freshFromDoctor = rows.filter(
          (m) => m.senderRole === 'doctor' && m.status === 'Sent' && !seen.has(m.messageId),
        );
        for (const m of rows) {
          seen.add(m.messageId);
        }
        if (freshFromDoctor.length > 0) {
          const latest = freshFromDoctor[0];
          pushToast(
            'info',
            `New update from ${latest.doctorName}`,
            latest.subject,
          );
        }
      }
      setDoctorMessages(rows);
    });
    return unsub;
  }, [authReady, staffUserUid, emailVerified, route, staffUserRole, pushToast]);

  // Real-time Appointments listener (Staff Portal only — blocks doctor accounts)
  useEffect(() => {
    if (
      !authReady ||
      !staffUserUid ||
      !emailVerified ||
      route !== '/admin' ||
      (staffUserRole !== 'admin' && staffUserRole !== 'manager' && staffUserRole !== 'staff')
    ) {
      return;
    }
    const unsubAppts = subscribeAppointments(
      (rows) => {
        setAppointments(rows);
      },
      (err) => {
        console.warn('Appointments live sync error:', err.message);
      },
    );
    const unsubConvs = subscribeConversations(
      (rows) => {
        setConversations(rows);
      },
      (err) => {
        console.warn('Conversations live sync warning:', err instanceof Error ? err.message : String(err));
      },
    );
    return () => {
      unsubAppts();
      unsubConvs();
    };
  }, [authReady, staffUserUid, emailVerified, route, staffUserRole]);

  // Real-time Staff <-> Doctor messages listener (Doctor Portal)
  const doctorUserUid = doctorUser?.uid || '';
  const doctorUserRole = doctorUserProfile?.role || '';
  const activePortalDoctorId = myDoctorProfile?.doctorId || '';
  useEffect(() => {
    if (
      !doctorAuthReady ||
      !doctorUserUid ||
      route !== '/doctor' ||
      doctorUserRole !== 'doctor' ||
      !activePortalDoctorId
    ) {
      return;
    }
    const unsub = subscribeDoctorMessagesForDoctor(activePortalDoctorId, (rows) => {
      setDocPortalMessages(rows);
    });
    return unsub;
  }, [doctorAuthReady, doctorUserUid, route, doctorUserRole, activePortalDoctorId]);

  // Real-time Appointments & Slots listeners (Doctor Portal — strictly scoped to signed-in doctor)
  useEffect(() => {
    if (
      !doctorAuthReady ||
      !doctorUserUid ||
      route !== '/doctor' ||
      doctorUserRole !== 'doctor' ||
      !activePortalDoctorId
    ) {
      seenDoctorApptIdsRef.current = null;
      return;
    }

    const unsubAppts = subscribeDoctorAppointments(
      activePortalDoctorId,
      (rows) => {
        if (seenDoctorApptIdsRef.current === null) {
          seenDoctorApptIdsRef.current = new Set(rows.map((a) => a.appointmentId));
        } else {
          const seen = seenDoctorApptIdsRef.current;
          const newlyAdded = rows.filter((a) => !seen.has(a.appointmentId));
          for (const a of rows) seen.add(a.appointmentId);
          if (newlyAdded.length > 0) {
            const latest = newlyAdded[0];
            pushToast(
              'info',
              'New patient appointment',
              `${latest.fullName} · ${latest.preferredDate} ${latest.preferredTime}`.trim(),
            );
          }
        }
        setDocPortalAppts(rows);
      },
      (err) => {
        console.warn('Doctor appointments live sync error:', err.message);
      },
    );

    const unsubSlots = subscribeDoctorSlots(
      activePortalDoctorId,
      (rows) => {
        setDocPortalSlots(rows);
      },
      (err) => {
        console.warn('Doctor slots live sync error:', err.message);
      },
    );

    return () => {
      seenDoctorApptIdsRef.current = null;
      unsubAppts();
      unsubSlots();
    };
  }, [doctorAuthReady, doctorUserUid, route, doctorUserRole, activePortalDoctorId, pushToast]);

  // ---------- Staff Portal (/admin) Auth Handlers ----------
  async function handleEmailSignIn(email: string, password: string) {
    setSigningIn(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const user = await signInWithEmail(email, password, 'staff');
      setFirebaseUser(user);
      setEmailVerified(user.emailVerified);
    } catch (err) {
      setAuthError(mapAuthError(err));
    } finally {
      setSigningIn(false);
    }
  }

  async function handleEmailSignUp(name: string, email: string, password: string) {
    setSigningIn(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const user = await signUpWithEmail(name, email, password);
      setFirebaseUser(user);
      setEmailVerified(user.emailVerified);
      setAuthNotice('Verification email sent. Please check your inbox and Spam/Junk folder.');
    } catch (err) {
      setAuthError(mapAuthError(err));
    } finally {
      setSigningIn(false);
    }
  }

  async function handleResetPassword(email: string) {
    setSigningIn(true);
    setAuthError('');
    setAuthNotice('');
    try {
      await sendPasswordReset(email, 'staff');
      setAuthNotice(
        'If an account exists for that email address, a password reset link has been sent. Please check your inbox and Spam/Junk folder.',
      );
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/user-not-found') {
        setAuthNotice(
          'If an account exists for that email address, a password reset link has been sent. Please check your inbox and Spam/Junk folder.',
        );
      } else {
        setAuthError(mapAuthError(err));
      }
    } finally {
      setSigningIn(false);
    }
  }

  async function handleResendVerification() {
    if (!firebaseUser) return;
    setSigningIn(true);
    setAuthError('');
    setAuthNotice('');
    try {
      await resendVerificationEmail(firebaseUser);
      setAuthNotice(
        'Verification email requested. Check your inbox and Spam/Junk folder (wait 1–2 minutes before trying again).',
      );
    } catch (err) {
      setAuthError(mapAuthError(err));
    } finally {
      setSigningIn(false);
    }
  }

  async function handleCheckVerified() {
    if (!firebaseUser) return;
    setSigningIn(true);
    setAuthError('');
    setAuthNotice('');
    try {
      const verified = await reloadUserAndToken(firebaseUser);
      setEmailVerified(verified);
      if (!verified) {
        setAuthError(
          'Your email is not verified yet. Please click the link sent to your inbox and try again.',
        );
      }
    } catch (err) {
      setAuthError(mapAuthError(err));
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    clearCachedAccessToken();
    await signOut(auth);
    setEmailVerified(false);
    setUserProfile(null);
    setProfileError('');
    setAuthError('');
    setAuthNotice('');
    setLeads([]);
    setAppointments([]);
    setDoctors([]);
    setDoctorSlots([]);
    setDoctorMessages([]);
    setConversations([]);
    setFollowups([]);
    setLogs([]);
    setTeamMembers([]);
  }

  // ---------- Doctor Portal (/doctor) Isolated Auth Handlers ----------
  async function handleDoctorSignIn(email: string, password: string) {
    setDoctorSigningIn(true);
    setDoctorAuthError('');
    setDoctorAuthNotice('');
    try {
      const user = await signInWithEmail(email, password, 'doctor');
      setDoctorUser(user);
      setDoctorEmailVerified(user.emailVerified);
    } catch (err) {
      setDoctorAuthError(mapAuthError(err));
    } finally {
      setDoctorSigningIn(false);
    }
  }

  async function handleDoctorResetPassword(email: string) {
    setDoctorSigningIn(true);
    setDoctorAuthError('');
    setDoctorAuthNotice('');
    try {
      await sendPasswordReset(email, 'doctor');
      setDoctorAuthNotice(
        'If an account exists for that email address, a password reset link has been sent. Please check your inbox and Spam/Junk folder.',
      );
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/user-not-found') {
        setDoctorAuthNotice(
          'If an account exists for that email address, a password reset link has been sent. Please check your inbox and Spam/Junk folder.',
        );
      } else {
        setDoctorAuthError(mapAuthError(err));
      }
    } finally {
      setDoctorSigningIn(false);
    }
  }

  async function handleDoctorResendVerification() {
    if (!doctorUser) return;
    setDoctorSigningIn(true);
    setDoctorAuthError('');
    setDoctorAuthNotice('');
    try {
      await resendVerificationEmail(doctorUser);
      setDoctorAuthNotice(
        'Verification email requested. Check your inbox and Spam/Junk folder (wait 1–2 minutes before trying again).',
      );
    } catch (err) {
      setDoctorAuthError(mapAuthError(err));
    } finally {
      setDoctorSigningIn(false);
    }
  }

  async function handleDoctorCheckVerified() {
    if (!doctorUser) return;
    setDoctorSigningIn(true);
    setDoctorAuthError('');
    setDoctorAuthNotice('');
    try {
      const verified = await reloadUserAndToken(doctorUser);
      setDoctorEmailVerified(verified);
      if (!verified) {
        setDoctorAuthError(
          'Your email is not verified yet. Please click the link sent to your inbox and try again.',
        );
      }
    } catch (err) {
      setDoctorAuthError(mapAuthError(err));
    } finally {
      setDoctorSigningIn(false);
    }
  }

  async function handleDoctorSignOut() {
    await signOut(doctorAuth);
    setDoctorEmailVerified(false);
    setDoctorUserProfile(null);
    setMyDoctorProfile(null);
    setDoctorProfileError('');
    setDoctorAuthError('');
    setDoctorAuthNotice('');
    setDocPortalLeads([]);
    setDocPortalAppts([]);
    setDocPortalSlots([]);
    setDocPortalMessages([]);
    seenDoctorApptIdsRef.current = null;
  }

  // Public Booking Page (no auth required)
  if (route === '/book-appointment') {
    return (
      <>
        <PublicBookingPage
          publicSettings={publicSettings}
          doctors={activeDoctors}
          n8nMode={businessSettings.n8nMode}
          onNavigateDashboard={() => navigateRoute('/admin')}
          onNavigate={navigateRoute}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Public Dental Clinic Website Pages (no auth required)
  if (route !== '/admin' && route !== '/doctor') {
    const clinicName = getClinicDisplayName(publicSettings.businessName);
    const serviceSlug = route.startsWith('/services/')
      ? route.slice('/services/'.length)
      : '';
    const dentistId = route.startsWith('/dentists/')
      ? route.slice('/dentists/'.length)
      : '';

    return (
      <>
        <ClinicLayout
          currentRoute={route}
          publicSettings={publicSettings}
          onNavigate={navigateRoute}
        >
          {route === '/' ? (
            <HomePage publicSettings={publicSettings} onNavigate={navigateRoute} />
          ) : null}
          {route === '/about' ? <AboutPage onNavigate={navigateRoute} /> : null}
          {route === '/services' ? (
            <ServicesPage publicSettings={publicSettings} onNavigate={navigateRoute} />
          ) : null}
          {serviceSlug ? (
            <ServiceDetailPage slug={serviceSlug} onNavigate={navigateRoute} />
          ) : null}
          {route === '/dentists' ? <DoctorsPage onNavigate={navigateRoute} /> : null}
          {dentistId ? (
            <DentistProfilePage id={dentistId} onNavigate={navigateRoute} />
          ) : null}
          {route === '/new-patients' ? (
            <NewPatientsPage onNavigate={navigateRoute} />
          ) : null}
          {route === '/patient-resources' ? (
            <PatientResourcesPage onNavigate={navigateRoute} />
          ) : null}
          {route === '/contact' ? (
            <ContactPage publicSettings={publicSettings} onNavigate={navigateRoute} />
          ) : null}
          {route === '/dental-emergency' ? (
            <DentalEmergencyPage onNavigate={navigateRoute} />
          ) : null}
          {route === '/privacy' ? (
            <LegalPage type="privacy" clinicName={clinicName} onNavigate={navigateRoute} />
          ) : null}
          {route === '/terms' ? (
            <LegalPage type="terms" clinicName={clinicName} onNavigate={navigateRoute} />
          ) : null}
        </ClinicLayout>
        <PublicAiAssistant
          publicSettings={publicSettings}
          leadId=""
          customerName=""
          customerEmail=""
          customerPhone=""
          selectedService={publicSettings.services?.[0]?.name || ''}
          preferredDate=""
          preferredTime=""
          timezone={publicSettings.defaultTimezone || 'America/New_York'}
          followupConsent={false}
          bookingConfirmed={false}
          calendarEventId=""
          calendarEventUrl=""
          onSyncFromAssistant={() => {}}
          onSelectBookingIntent={() => navigateRoute('/book-appointment')}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // ---------- Isolated Doctor Portal (/doctor) ----------
  if (route === '/doctor') {
    if (!doctorAuthReady) {
      return (
        <div className="min-h-screen bg-[#FAF9F5] flex items-center justify-center text-sm text-[#596B70]">
          Loading Doctor Portal…
        </div>
      );
    }

    if (!doctorUser) {
      return (
        <>
          <AuthGate
            signingIn={doctorSigningIn}
            error={doctorAuthError}
            notice={doctorAuthNotice}
            unverifiedEmail={null}
            allowSignUp={false}
            portalLabel="Doctor Portal"
            portalTitle="Sign in to Doctor Portal"
            portalSubtitle="Use the doctor email and password created by the clinic administrator to view your assigned patients and exchange updates with staff."
            switchPortalLabel="Staff Portal Login"
            onSwitchPortal={() => navigateRoute('/admin')}
            onSignIn={handleDoctorSignIn}
            onResetPassword={handleDoctorResetPassword}
            onResendVerification={handleDoctorResendVerification}
            onCheckVerified={handleDoctorCheckVerified}
            onSignOut={handleDoctorSignOut}
            onClearMessages={() => {
              setDoctorAuthError('');
              setDoctorAuthNotice('');
            }}
            onOpenBookingPage={() => navigateRoute('/book-appointment')}
            onOpenHome={() => navigateRoute('/')}
          />
          <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }

    if (doctorDataLoading && !doctorUserProfile) {
      return (
        <div className="min-h-screen bg-[#FAF9F5] flex items-center justify-center text-sm text-[#596B70]">
          Loading Doctor Portal…
        </div>
      );
    }

    // If a non-doctor account signed in on /doctor without verifying email, keep the verification gate
    if (!doctorUserProfile && !doctorEmailVerified) {
      return (
        <>
          <AuthGate
            signingIn={doctorSigningIn}
            error={doctorAuthError}
            notice={doctorAuthNotice}
            unverifiedEmail={doctorUser.email}
            allowSignUp={false}
            portalLabel="Doctor Portal"
            portalTitle="Sign in to Doctor Portal"
            portalSubtitle="Use the doctor email and password created by the clinic administrator to view your assigned patients and exchange updates with staff."
            switchPortalLabel="Staff Portal Login"
            onSwitchPortal={() => navigateRoute('/admin')}
            onSignIn={handleDoctorSignIn}
            onResetPassword={handleDoctorResetPassword}
            onResendVerification={handleDoctorResendVerification}
            onCheckVerified={handleDoctorCheckVerified}
            onSignOut={handleDoctorSignOut}
            onClearMessages={() => {
              setDoctorAuthError('');
              setDoctorAuthNotice('');
            }}
            onOpenBookingPage={() => navigateRoute('/book-appointment')}
            onOpenHome={() => navigateRoute('/')}
          />
          <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }

    if (doctorProfileError) {
      return (
        <div className="min-h-screen bg-[#FAF9F5] flex items-center justify-center px-5">
          <div className="max-w-md w-full bg-white border border-[#E4E9E5] rounded-2xl p-8 text-center space-y-4">
            <h1 className="font-editorial text-2xl text-[#103B3E]">Access Not Provisioned</h1>
            <p className="text-sm text-[#596B70] leading-relaxed">{doctorProfileError}</p>
            <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
              <button
                type="button"
                onClick={() => void handleDoctorSignOut()}
                className="px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] cursor-pointer"
              >
                Sign Out
              </button>
              <button
                type="button"
                onClick={() => navigateRoute('/admin')}
                className="px-4 py-2 text-xs font-medium border border-[#DDE4DF] text-[#103B3E] rounded-xl hover:bg-[#FAF9F5] cursor-pointer"
              >
                Staff Portal Login
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (!doctorUserProfile) {
      return (
        <div className="min-h-screen bg-[#FAF9F5] flex items-center justify-center px-5">
          <div className="max-w-md w-full bg-white border border-[#E4E9E5] rounded-2xl p-8 text-center space-y-4">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#DCEAE3]/70 text-[#164E52] flex items-center justify-center">
              <Stethoscope className="w-6 h-6" />
            </div>
            <h1 className="font-editorial text-2xl text-[#103B3E]">Doctor Account Not Linked</h1>
            <p className="text-sm text-[#596B70] leading-relaxed">
              This account is not linked to a Doctor profile yet. Ask the clinic administrator to create or assign your doctor account inside the Staff Portal.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => void handleDoctorSignOut()}
                className="px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] cursor-pointer"
              >
                Sign Out
              </button>
              <button
                type="button"
                onClick={() => navigateRoute('/admin')}
                className="px-4 py-2 text-xs font-medium border border-[#DDE4DF] text-[#103B3E] rounded-xl hover:bg-[#FAF9F5] cursor-pointer"
              >
                Staff Portal Login
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (doctorUserProfile.role !== 'doctor') {
      return (
        <>
          <div className="min-h-screen bg-[#FAF9F5] flex items-center justify-center px-5">
            <div className="max-w-md w-full bg-white border border-[#E4E9E5] rounded-2xl p-8 text-center space-y-4">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-[#DCEAE3]/70 text-[#164E52] flex items-center justify-center">
                <Users className="w-6 h-6" />
              </div>
              <h1 className="font-editorial text-2xl text-[#103B3E]">Staff Account Detected</h1>
              <p className="text-sm text-[#596B70] leading-relaxed">
                This login belongs to a staff/admin account. Please sign out of the Doctor Portal and sign in with a doctor account, or open the separate Staff Portal.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => navigateRoute('/admin')}
                  className="px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] cursor-pointer"
                >
                  Open Staff Portal
                </button>
                <button
                  type="button"
                  onClick={() => void handleDoctorSignOut()}
                  className="px-4 py-2 text-xs font-medium border border-[#DDE4DF] text-[#103B3E] rounded-xl hover:bg-[#FAF9F5] cursor-pointer"
                >
                  Sign Out of Doctor Login
                </button>
              </div>
            </div>
          </div>
          <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }

    if (!myDoctorProfile) {
      return (
        <>
          <div className="min-h-screen bg-[#FAF9F5] flex items-center justify-center px-5">
            <div className="max-w-md w-full bg-white border border-[#E4E9E5] rounded-2xl p-8 text-center space-y-4">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-[#DCEAE3]/70 text-[#164E52] flex items-center justify-center">
                <Stethoscope className="w-6 h-6" />
              </div>
              <h1 className="font-editorial text-2xl text-[#103B3E]">Doctor Profile Not Linked</h1>
              <p className="text-sm text-[#596B70] leading-relaxed">
                Your doctor account does not have an assigned doctor profile yet. Please ask the clinic administrator to link your profile inside the Staff Portal.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => void handleDoctorSignOut()}
                  className="px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] cursor-pointer"
                >
                  Sign Out
                </button>
                <button
                  type="button"
                  onClick={() => navigateRoute('/admin')}
                  className="px-4 py-2 text-xs font-medium border border-[#DDE4DF] text-[#103B3E] rounded-xl hover:bg-[#FAF9F5] cursor-pointer"
                >
                  Staff Portal Login
                </button>
              </div>
            </div>
          </div>
          <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }

    return (
      <>
        <DoctorPortalView
          doctor={myDoctorProfile}
          userProfile={doctorUserProfile}
          leads={docPortalLeads}
          appointments={docPortalAppts}
          doctorSlots={docPortalSlots}
          messages={docPortalMessages}
          publicSettings={publicSettings}
          loading={doctorDataLoading}
          canReturnToAdmin={false}
          onReturnToAdmin={() => navigateRoute('/admin')}
          onOpenBookingPage={() => navigateRoute('/book-appointment')}
          onRefresh={refreshDoctorPortalData}
          onSignOut={handleDoctorSignOut}
          onToast={pushToast}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // ---------- Isolated Staff / Admin Portal (/admin) ----------
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FAF9F5] flex items-center justify-center text-sm text-[#596B70]">
        Loading Meridian Desk…
      </div>
    );
  }

  // Staff Portal sign-in or email verification gate (keeps previous login/signup flow)
  if (!firebaseUser || !emailVerified) {
    return (
      <>
        <AuthGate
          signingIn={signingIn}
          error={authError}
          notice={authNotice}
          unverifiedEmail={firebaseUser && !emailVerified ? firebaseUser.email : null}
          allowSignUp
          portalLabel="Staff Portal"
          portalTitle="Sign in to the dashboard"
          portalSubtitle="Enter your email and password to manage leads, appointments, AI conversations, and automations."
          switchPortalLabel="Doctor Portal Login"
          onSwitchPortal={() => navigateRoute('/doctor')}
          onSignIn={handleEmailSignIn}
          onSignUp={handleEmailSignUp}
          onResetPassword={handleResetPassword}
          onResendVerification={handleResendVerification}
          onCheckVerified={handleCheckVerified}
          onSignOut={handleSignOut}
          onClearMessages={() => {
            setAuthError('');
            setAuthNotice('');
          }}
          onOpenBookingPage={() => navigateRoute('/book-appointment')}
          onOpenHome={() => navigateRoute('/')}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Wait for role profile resolution before showing admin workspace
  if (profileError) {
    return (
      <div className="min-h-screen bg-[#FAF9F5] flex items-center justify-center px-5">
        <div className="max-w-md w-full bg-white border border-[#E4E9E5] rounded-2xl p-8 text-center space-y-4">
          <h1 className="font-editorial text-2xl text-[#103B3E]">Access Not Provisioned</h1>
          <p className="text-sm text-[#596B70] leading-relaxed">{profileError}</p>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] cursor-pointer"
            >
              Sign Out
            </button>
            <button
              type="button"
              onClick={() => navigateRoute('/')}
              className="px-4 py-2 text-xs font-medium border border-[#DDE4DF] text-[#103B3E] rounded-xl hover:bg-[#FAF9F5] cursor-pointer"
            >
              Return to website
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!userProfile) {
    return (
      <div className="min-h-screen bg-[#FAF9F5] flex items-center justify-center text-sm text-[#596B70]">
        Loading your clinic workspace…
      </div>
    );
  }

  const userRole = userProfile.role;

  // Strict portal separation: Doctor accounts signing in at /admin are guided to /doctor
  if (userRole === 'doctor') {
    return (
      <>
        <div className="min-h-screen bg-[#FAF9F5] flex items-center justify-center px-5">
          <div className="max-w-md w-full bg-white border border-[#E4E9E5] rounded-2xl p-8 text-center space-y-4">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#DCEAE3]/70 text-[#164E52] flex items-center justify-center">
              <Stethoscope className="w-6 h-6" />
            </div>
            <h1 className="font-editorial text-2xl text-[#103B3E]">Use the Doctor Portal</h1>
            <p className="text-sm text-[#596B70] leading-relaxed">
              This login belongs to a doctor account. The Staff Portal and Doctor Portal have separate logins—open the Doctor Portal to view your assigned patients and exchange updates with staff.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => navigateRoute('/doctor')}
                className="px-4 py-2 text-xs font-medium bg-[#164E52] text-white rounded-xl hover:bg-[#103B3E] cursor-pointer"
              >
                Open Doctor Portal Login
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="px-4 py-2 text-xs font-medium border border-[#DDE4DF] text-[#103B3E] rounded-xl hover:bg-[#FAF9F5] cursor-pointer"
              >
                Sign Out of Staff Login
              </button>
            </div>
          </div>
        </div>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === section) || NAV_ITEMS[0];
  const unreadDoctorMessageCount = doctorMessages.filter(
    (m) => m.senderRole === 'doctor' && m.status === 'Sent',
  ).length;

  function openDoctorMessagesInbox() {
    setSelectedDoctorFocusId('all');
    setDoctorDashboardTab('messages');
    setSection('doctors');
    setOpenDoctorMessagesSignal((n) => n + 1);
    setMobileMenuOpen(false);
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-900 text-slate-200">
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800">
        {!sidebarCollapsed ? (
          <span className="text-base font-bold tracking-tight text-white whitespace-nowrap truncate">
            Meridian Desk
          </span>
        ) : (
          <span className="text-base font-bold text-white mx-auto">M</span>
        )}
        <button
          type="button"
          onClick={() => setSidebarCollapsed((v) => !v)}
          className="hidden lg:inline-flex p-1.5 text-slate-400 hover:text-white rounded-md cursor-pointer"
          aria-label="Toggle sidebar"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="w-4 h-4" />
          ) : (
            <PanelLeftClose className="w-4 h-4" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-400 hover:text-white cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto py-4 px-2.5 space-y-1">
        {NAV_ITEMS.filter((item) => item.id !== 'time-proposals' || userRole === 'admin').map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              } ${sidebarCollapsed ? 'justify-center px-2' : ''}`}
              title={sidebarCollapsed ? item.label : undefined}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed ? (
                <span className="flex-1 flex items-center justify-between gap-2 min-w-0">
                  <span className="whitespace-nowrap truncate">{item.label}</span>
                  {item.id === 'doctors' && unreadDoctorMessageCount > 0 ? (
                    <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-amber-400 text-slate-950 rounded-md tabular-nums shrink-0">
                      {unreadDoctorMessageCount}
                    </span>
                  ) : null}
                  {item.id === 'time-proposals' && pendingProposalCount > 0 ? (
                    <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-amber-400 text-slate-950 rounded-md tabular-nums shrink-0">
                      {pendingProposalCount}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-800 space-y-2">
        {!sidebarCollapsed ? (
          <div className="px-2 py-1">
            <p className="text-xs font-medium text-white truncate">
              {userProfile?.name || firebaseUser.displayName || 'Team Member'}
            </p>
            <p className="text-[11px] text-slate-400 truncate capitalize">
              {userRole} · {firebaseUser.email}
            </p>
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => void handleSignOut()}
          className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white rounded-lg cursor-pointer ${
            sidebarCollapsed ? 'justify-center px-2' : ''
          }`}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!sidebarCollapsed ? <span>Sign Out</span> : null}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-16' : 'w-60'
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      ) : null}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
              {currentNav.label}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {unreadDoctorMessageCount > 0 ? (
              <button
                type="button"
                onClick={openDoctorMessagesInbox}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-50 text-amber-900 border border-amber-300 rounded-lg hover:bg-amber-100 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5 text-amber-700" />
                Doctor Updates ({unreadDoctorMessageCount})
              </button>
            ) : null}
            <ExportFeaturesDocButton onToast={pushToast} />
            <button
              type="button"
              onClick={() => void refreshAllData()}
              disabled={dataLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => navigateRoute('/book-appointment')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Booking Page
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {section === 'dashboard' ? (
            <DashboardView
              leads={leads}
              appointments={appointments}
              doctors={doctors}
              followups={followups}
              logs={logs}
              loading={dataLoading && leads.length === 0}
              onNavigate={setSection}
              onSelectDoctor={(doctorId) => {
                setSelectedDoctorFocusId(doctorId);
                setSection('doctors');
              }}
              onOpenBookingPage={() => navigateRoute('/book-appointment')}
              onAddLeadClick={() => {
                setSection('leads');
                setShowAddLeadSignal((n) => n + 1);
              }}
            />
          ) : null}

          {section === 'doctors' ? (
            <DoctorDashboardView
              key={selectedDoctorFocusId}
              doctors={doctors}
              doctorSlots={doctorSlots}
              doctorMessages={doctorMessages}
              leads={leads}
              appointments={appointments}
              publicSettings={publicSettings}
              teamMembers={teamMembers}
              currentUserUid={firebaseUser.uid}
              currentUserName={userProfile.name || firebaseUser.displayName || 'Clinic Staff'}
              userRole={userRole}
              initialDoctorId={selectedDoctorFocusId}
              initialTab={doctorDashboardTab}
              openMessagesSignal={openDoctorMessagesSignal}
              onOpenDoctorPortal={() => navigateRoute('/doctor')}
              onRefresh={refreshAllData}
              onToast={pushToast}
            />
          ) : null}

          {section === 'leads' ? (
            <LeadsView
              leads={leads}
              appointments={appointments}
              doctors={doctors}
              publicSettings={publicSettings}
              n8nMode={businessSettings.n8nMode}
              userRole={userRole}
              showAddModalSignal={showAddLeadSignal}
              onRefresh={refreshAllData}
              onToast={pushToast}
            />
          ) : null}

          {section === 'appointments' ? (
            <AppointmentsView
              appointments={appointments}
              doctors={doctors}
              userRole={userRole}
              calendarConnected={Boolean(integrationStatus?.calendarBookConfigured)}
              onRefresh={refreshAllData}
              onToast={pushToast}
            />
          ) : null}

          {section === 'time-proposals' ? (
            <TimeProposalsView
              userRole={userRole}
              onPendingCountChange={setPendingProposalCount}
              onCalendarRefresh={refreshCalendarAppointments}
              onToast={pushToast}
            />
          ) : null}

          {section === 'conversations' ? (
            <ConversationsView
              conversations={conversations}
              publicSettings={publicSettings}
              geminiConfigured={Boolean(integrationStatus?.geminiConfigured)}
              n8nAiChatConfigured={Boolean(integrationStatus?.n8nAiChatWebhookConfigured)}
              currentStaffUser={
                userProfile
                  ? {
                      uid: userProfile.uid,
                      name: userProfile.name,
                      email: userProfile.email,
                    }
                  : null
              }
              onRefresh={refreshAllData}
              onToast={pushToast}
            />
          ) : null}

          {section === 'followups' ? (
            <FollowupsView
              leads={leads}
              followups={followups}
              integrationStatus={integrationStatus}
              onRefresh={refreshAllData}
              onToast={pushToast}
            />
          ) : null}

          {section === 'calendar' ? (
            <CalendarView
              appointments={appointments}
              doctors={doctors}
              integrationStatus={integrationStatus}
            />
          ) : null}

          {section === 'automation-logs' ? (
            <AutomationLogsView
              logs={logs}
              integrationStatus={integrationStatus}
              n8nMode={businessSettings.n8nMode}
              userRole={userRole}
              onRefresh={refreshAllData}
              onToast={pushToast}
            />
          ) : null}

          {section === 'settings' ? (
            <SettingsView
              publicSettings={publicSettings}
              businessSettings={businessSettings}
              integrationStatus={integrationStatus}
              teamMembers={teamMembers}
              userRole={userRole}
              onRefresh={refreshAllData}
              onToast={pushToast}
            />
          ) : null}
        </main>
      </div>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
