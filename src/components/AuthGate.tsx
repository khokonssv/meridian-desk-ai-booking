import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MailCheck,
  RefreshCw,
  Stethoscope,
  Users,
} from 'lucide-react';
import { FIREBASE_AUTH_DOMAIN } from '../lib/firebase';

interface Props {
  signingIn: boolean;
  error: string;
  notice?: string;
  unverifiedEmail?: string | null;
  allowSignUp?: boolean;
  portalLabel?: string;
  portalTitle?: string;
  portalSubtitle?: string;
  switchPortalLabel?: string;
  onSwitchPortal?: () => void;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp?: (name: string, email: string, password: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  onResendVerification?: () => Promise<void>;
  onCheckVerified?: () => Promise<void>;
  onSignOut?: () => Promise<void>;
  onClearMessages?: () => void;
  onOpenBookingPage: () => void;
  onOpenHome?: () => void;
}

type Mode = 'signin' | 'signup' | 'reset';

export function AuthGate({
  signingIn,
  error,
  notice,
  unverifiedEmail,
  allowSignUp = false,
  portalLabel = 'Staff Portal',
  portalTitle,
  portalSubtitle,
  switchPortalLabel,
  onSwitchPortal,
  onSignIn,
  onSignUp,
  onResetPassword,
  onResendVerification,
  onCheckVerified,
  onSignOut,
  onClearMessages,
  onOpenBookingPage,
  onOpenHome,
}: Props) {
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState('');

  const switchMode = (next: Mode) => {
    setMode(next);
    setLocalError('');
    setPassword('');
    onClearMessages?.();
  };

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError('');
    onClearMessages?.();

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      setLocalError('Please enter a valid email address.');
      return;
    }

    if (mode === 'reset') {
      await onResetPassword(cleanEmail);
      return;
    }

    if (mode === 'signup') {
      if (!allowSignUp || !onSignUp) {
        setLocalError('Account creation is managed by the clinic administrator.');
        return;
      }
      if (name.trim().length < 2) {
        setLocalError('Please enter your full name.');
        return;
      }
      if (password.length < 6) {
        setLocalError('Password must be at least 6 characters.');
        return;
      }
      await onSignUp(name.trim(), cleanEmail, password);
      return;
    }

    if (!password) {
      setLocalError('Please enter your password.');
      return;
    }
    await onSignIn(cleanEmail, password);
  }

  const displayError = localError || error;

  return (
    <div className="min-h-screen bg-[#FAF9F5] flex flex-col justify-between">
      <header className="bg-white border-b border-[#E4E9E5] px-6 h-16 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={onOpenHome}
          className="font-editorial text-xl tracking-tight text-[#103B3E] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Meridian Desk
        </button>
        <button
          type="button"
          onClick={onOpenBookingPage}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#164E52] hover:text-[#103B3E] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Book Appointment
          <ArrowRight className="w-4 h-4" />
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-5 py-12">
        <div className="max-w-md w-full bg-white border border-[#E4E9E5] rounded-2xl p-7 sm:p-8 space-y-6">
          {unverifiedEmail ? (
            <>
              <div className="space-y-2.5">
                <div className="w-11 h-11 rounded-xl bg-[#DCEAE3] text-[#164E52] flex items-center justify-center">
                  <MailCheck className="w-5 h-5" />
                </div>
                <p className="text-xs font-medium tracking-[0.06em] text-[#164E52]">
                  Verify Your Email
                </p>
                <h1 className="font-editorial text-3xl text-[#103B3E] leading-tight">
                  Confirm your email address
                </h1>
                <p className="text-sm text-[#596B70] leading-relaxed">
                  Your account (<span className="font-medium text-[#103B3E]">{unverifiedEmail}</span>) needs a verified email address before accessing{' '}
                  {portalLabel === 'Doctor Portal' ? 'your Doctor Portal records' : 'staff dashboard records'}.
                  Click the verification link in your inbox, then continue below.
                </p>
                <div className="rounded-lg border border-[#E4E9E5] bg-[#FAF9F5] px-3 py-2.5 text-[11px] text-[#596B70] leading-relaxed space-y-1">
                  <p className="font-medium text-[#103B3E]">Didn&apos;t receive the email?</p>
                  <p>
                    Check your <span className="font-medium text-[#103B3E]">Spam, Junk, or Promotions</span> folder
                    {FIREBASE_AUTH_DOMAIN ? (
                      <>
                        {' '}for an email from{' '}
                        <span className="font-mono-data text-[#103B3E]">
                          noreply@{FIREBASE_AUTH_DOMAIN}
                        </span>
                      </>
                    ) : null}
                    . Wait at least 1 minute before clicking Resend so the request isn&apos;t rate-limited.
                  </p>
                </div>
              </div>

              {displayError ? (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{displayError}</span>
                </div>
              ) : null}

              {notice ? (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                  <span>{notice}</span>
                </div>
              ) : null}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void onCheckVerified?.()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#164E52] text-white text-sm font-medium rounded-lg hover:bg-[#103B3E] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {signingIn ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>I’ve Verified My Email</span>
                </button>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void onResendVerification?.()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-[#E4E9E5] text-[#103B3E] text-sm font-medium rounded-lg hover:bg-[#FAF9F5] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  Resend Verification Email
                </button>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void onSignOut?.()}
                  className="w-full py-2 text-xs font-medium text-[#596B70] hover:text-[#103B3E] cursor-pointer"
                >
                  Sign out and use a different account
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      portalLabel === 'Doctor Portal'
                        ? 'bg-[#164E52] text-white'
                        : 'bg-[#DCEAE3] text-[#164E52]'
                    }`}
                  >
                    {portalLabel === 'Doctor Portal' ? (
                      <Stethoscope className="w-5 h-5" />
                    ) : (
                      <Users className="w-5 h-5" />
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-semibold tracking-[0.06em] text-[#164E52] uppercase">
                      {portalLabel}
                    </p>
                    <p className="text-[11px] text-[#596B70]">
                      {portalLabel === 'Doctor Portal'
                        ? 'Private clinician access'
                        : 'Clinic admin & staff workspace'}
                    </p>
                  </div>
                </div>
                <h1 className="font-editorial text-3xl text-[#103B3E] leading-tight">
                  {mode === 'signin'
                    ? portalTitle || 'Sign in to the dashboard'
                    : mode === 'signup'
                      ? 'Create an account'
                      : 'Reset your password'}
                </h1>
                <p className="text-sm text-[#596B70] leading-relaxed">
                  {mode === 'signin'
                    ? portalSubtitle ||
                      'Enter your email and password to manage leads, appointments, AI conversations, and automations.'
                    : mode === 'signup'
                      ? 'Register with your email address. We will send a verification link before granting access.'
                      : 'Enter your account email and we will send you a password reset link.'}
                </p>
              </div>

              {mode !== 'reset' && allowSignUp && onSignUp ? (
                <div className="grid grid-cols-2 p-1 bg-[#FAF9F5] border border-[#E4E9E5] rounded-lg">
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      mode === 'signin'
                        ? 'bg-white text-[#103B3E] shadow-xs border border-[#E4E9E5]'
                        : 'text-[#596B70] hover:text-[#103B3E]'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      mode === 'signup'
                        ? 'bg-white text-[#103B3E] shadow-xs border border-[#E4E9E5]'
                        : 'text-[#596B70] hover:text-[#103B3E]'
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              ) : null}

              {displayError ? (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{displayError}</span>
                </div>
              ) : null}

              {notice ? (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                  <span>{notice}</span>
                </div>
              ) : null}

              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
                {mode === 'signup' ? (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-name"
                      className="block text-xs font-medium text-[#103B3E]"
                    >
                      Full name
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your full name"
                      maxLength={120}
                      className="w-full px-3.5 py-2.5 text-sm text-[#103B3E] bg-white border border-[#E4E9E5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                    />
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-email"
                    className="block text-xs font-medium text-[#103B3E]"
                  >
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    maxLength={200}
                    className="w-full px-3.5 py-2.5 text-sm text-[#103B3E] bg-white border border-[#E4E9E5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                  />
                </div>

                {mode !== 'reset' ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="auth-password"
                        className="block text-xs font-medium text-[#103B3E]"
                      >
                        Password
                      </label>
                      {mode === 'signin' ? (
                        <button
                          type="button"
                          onClick={() => switchMode('reset')}
                          className="text-xs text-[#164E52] hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      ) : null}
                    </div>
                    <div className="relative">
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={
                          mode === 'signin' ? 'current-password' : 'new-password'
                        }
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={
                          mode === 'signup' ? 'At least 6 characters' : 'Enter your password'
                        }
                        className="w-full pl-3.5 pr-10 py-2.5 text-sm text-[#103B3E] bg-white border border-[#E4E9E5] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#164E52]/20 focus:border-[#164E52]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#596B70] hover:text-[#103B3E] cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={signingIn}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#164E52] text-white text-sm font-medium rounded-lg hover:bg-[#103B3E] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {signingIn ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {mode === 'signin'
                        ? 'Signing in…'
                        : mode === 'signup'
                          ? 'Creating account…'
                          : 'Sending link…'}
                    </>
                  ) : mode === 'signin' ? (
                    'Sign In'
                  ) : mode === 'signup' ? (
                    'Create Account'
                  ) : (
                    'Send Reset Link'
                  )}
                </button>

                {mode === 'reset' ? (
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="w-full py-1.5 text-xs font-medium text-[#596B70] hover:text-[#103B3E] cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                ) : null}
              </form>
              {!allowSignUp && mode === 'signin' ? (
                <p className="text-[11px] text-[#596B70] text-center leading-relaxed bg-[#FAF9F5] border border-[#E4E9E5] rounded-lg px-3 py-2">
                  Accounts are created by the clinic administrator. Self-registration is disabled to protect patient privacy.
                </p>
              ) : null}
            </>
          )}

          <div className="pt-4 border-t border-[#E4E9E5] flex flex-wrap items-center justify-between gap-2 text-xs text-[#596B70]">
            {switchPortalLabel && onSwitchPortal ? (
              <button
                type="button"
                onClick={onSwitchPortal}
                className="text-[#164E52] font-medium hover:underline cursor-pointer"
              >
                {switchPortalLabel}
              </button>
            ) : (
              <span>Looking for the public clinic?</span>
            )}
            <button
              type="button"
              onClick={onOpenHome || onOpenBookingPage}
              className="text-[#164E52] font-medium hover:underline cursor-pointer"
            >
              Return to website
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
