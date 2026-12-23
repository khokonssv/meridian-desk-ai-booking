import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  LayoutDashboard,
  Users,
  CalendarCheck,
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
import { fetchIntegrationStatus } from './lib/api';
import {
  ensureUserProfile,
  listAppointments,
  listAutomationLogs,
  listConversations,
  listFollowups,
  listLeads,
  listTeamMembers,
  loadBusinessSettings,
  loadPublicSettings,
} from './lib/dataService';
import {
  auth,
  clearCachedAccessToken,
  signInWithGoogleWorkspace,
} from './lib/firebase';
import { generateId } from './lib/formatters';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExportFeaturesDocButton } from './components/ExportFeaturesDocButton';
import { ToastContainer, type ToastItem } from './components/Toast';
import { PublicBookingPage } from './pages/PublicBookingPage';
import { DashboardView } from './components/views/DashboardView';
import { LeadsView } from './components/views/LeadsView';
import { AppointmentsView } from './components/views/AppointmentsView';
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
  FollowupRecord,
  IntegrationStatus,
  LeadRecord,
  NavSection,
  PublicSettings,
  UserProfile,
} from './types';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'leads', label: 'Leads', icon: Users },
  { id: 'appointments', label: 'Appointments', icon: CalendarCheck },
  { id: 'conversations', label: 'AI Conversations', icon: MessageSquare },
  { id: 'followups', label: 'Follow-ups', icon: Repeat },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'automation-logs', label: 'Automation Logs', icon: Activity },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function isBookingPath(pathname: string): boolean {
  return pathname === '/book-appointment' || pathname.startsWith('/book-appointment/');
}

function AppShell() {
  const [route, setRoute] = useState<'booking' | 'dashboard'>(() =>
    isBookingPath(window.location.pathname) ? 'booking' : 'dashboard',
  );
  const [section, setSection] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  const [publicSettings, setPublicSettings] = useState<PublicSettings>(DEFAULT_PUBLIC_SETTINGS);
  const [businessSettings, setBusinessSettings] = useState<BusinessSettings>(DEFAULT_BUSINESS_SETTINGS);
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus | null>(null);

  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [followups, setFollowups] = useState<FollowupRecord[]>([]);
  const [logs, setLogs] = useState<AutomationLogRecord[]>([]);
  const [teamMembers, setTeamMembers] = useState<UserProfile[]>([]);

  const [dataLoading, setDataLoading] = useState(false);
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

  const navigateRoute = useCallback((target: 'booking' | 'dashboard') => {
    const nextPath = target === 'booking' ? '/book-appointment' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(target);
    window.scrollTo({ top: 0 });
  }, []);

  // Listen to browser back/forward
  useEffect(() => {
    const onPopState = () => {
      setRoute(isBookingPath(window.location.pathname) ? 'booking' : 'dashboard');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Public settings & server integration status (non-PII, safe before sign-in)
  useEffect(() => {
    void loadPublicSettings().then(setPublicSettings);
    void fetchIntegrationStatus().then(setIntegrationStatus).catch(() => {});
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        clearCachedAccessToken();
        setUserProfile(null);
      }
    });
    return unsub;
  }, []);

  const refreshAllData = useCallback(async () => {
    if (!auth.currentUser) return;
    setDataLoading(true);
    try {
      const profile = await ensureUserProfile(auth.currentUser);
      setUserProfile(profile);

      const [pub, biz, status, leadRows, apptRows, convRows, flwRows, logRows] =
        await Promise.all([
          loadPublicSettings(),
          loadBusinessSettings().catch(() => DEFAULT_BUSINESS_SETTINGS),
          fetchIntegrationStatus().catch(() => null),
          listLeads().catch(() => []),
          listAppointments().catch(() => []),
          listConversations().catch(() => []),
          listFollowups().catch(() => []),
          listAutomationLogs().catch(() => []),
        ]);

      setPublicSettings(pub);
      setBusinessSettings(biz);
      if (status) setIntegrationStatus(status);
      setLeads(leadRows);
      setAppointments(apptRows);
      setConversations(convRows);
      setFollowups(flwRows);
      setLogs(logRows);

      if (profile.role === 'admin') {
        const members = await listTeamMembers().catch(() => [profile]);
        setTeamMembers(members);
      } else {
        setTeamMembers([profile]);
      }
    } catch (err) {
      pushToast(
        'error',
        'Unable to load workspace data',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setDataLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (authReady && firebaseUser && route === 'dashboard') {
      void refreshAllData();
    }
  }, [authReady, firebaseUser, route, refreshAllData]);

  async function handleSignIn() {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithGoogleWorkspace();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    clearCachedAccessToken();
    await signOut(auth);
    setLeads([]);
    setAppointments([]);
    setConversations([]);
    setFollowups([]);
    setLogs([]);
    setTeamMembers([]);
  }

  // Public Booking Page (no auth required)
  if (route === 'booking') {
    return (
      <>
        <PublicBookingPage
          publicSettings={publicSettings}
          n8nMode={businessSettings.n8nMode}
          onNavigateDashboard={() => navigateRoute('dashboard')}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Auth loading
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Loading Meridian Desk…
      </div>
    );
  }

  // Sign-in gate for admin dashboard
  if (!firebaseUser) {
    return (
      <>
        <AuthGate
          signingIn={signingIn}
          error={authError}
          onSignIn={() => void handleSignIn()}
          onOpenBookingPage={() => navigateRoute('booking')}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === section) || NAV_ITEMS[0];
  const userRole = userProfile?.role || 'staff';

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
        {NAV_ITEMS.map((item) => {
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
                <span className="whitespace-nowrap truncate">{item.label}</span>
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
              onClick={() => navigateRoute('booking')}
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
              followups={followups}
              logs={logs}
              loading={dataLoading && leads.length === 0}
              onNavigate={setSection}
              onOpenBookingPage={() => navigateRoute('booking')}
              onAddLeadClick={() => {
                setSection('leads');
                setShowAddLeadSignal((n) => n + 1);
              }}
            />
          ) : null}

          {section === 'leads' ? (
            <LeadsView
              leads={leads}
              appointments={appointments}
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
              userRole={userRole}
              calendarConnected={Boolean(integrationStatus?.calendarBookConfigured)}
              onRefresh={refreshAllData}
              onToast={pushToast}
            />
          ) : null}

          {section === 'conversations' ? (
            <ConversationsView
              conversations={conversations}
              publicSettings={publicSettings}
              geminiConfigured={Boolean(integrationStatus?.geminiConfigured)}
              n8nAiChatConfigured={Boolean(integrationStatus?.n8nAiChatWebhookConfigured)}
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
              integrationStatus={integrationStatus}
            />
          ) : null}

          {section === 'automation-logs' ? (
            <AutomationLogsView
              logs={logs}
              integrationStatus={integrationStatus}
              n8nMode={businessSettings.n8nMode}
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
