import React, { useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { PLAN_CATALOG, type PlanId, type PlatformSettings, type University, type UserRole } from '../types';
import { PublicLayout } from './public/PublicLayout';
import { HomePage } from './public/pages/HomePage';
import { AboutPage } from './public/pages/AboutPage';
import { ServicesPage } from './public/pages/ServicesPage';
import { PricingPage } from './public/pages/PricingPage';
import { ContactPage } from './public/pages/ContactPage';
import { ApplyPage } from './public/pages/ApplyPage';
import { PrimaryButton } from './public/PublicUI';
import { getDeviceClientInfo } from '../utils/deviceFingerprint';
import { useBackdropDismiss, useEscapeDismiss } from '../utils/modalDismiss';

interface LandingPageProps {
  universities: University[];
  platformSettings?: PlatformSettings;
  userEmail?: string | null;
  activeRole?: UserRole | null;
  currentRoute?: string;
  onRouteChange?: (route: string) => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  onSignInGoogle: () => Promise<{
    ok: boolean;
    code?: string;
    role?: string | null;
    email?: string | null;
    error?: string;
  } | void>;
  onGoogleSetPassword?: (
    newPassword: string,
    expectedEmail?: string
  ) => Promise<{ ok: boolean; error?: string } | void>;
  onEnterWorkspace: (role: UserRole, uniId?: string) => void;
  onAuthenticatedSession?: (
    session: {
      uid: string;
      email: string;
      displayName: string;
      role: UserRole;
      universityId: string;
    },
    meta?: {
      sessionToken?: string | null;
      newDeviceDetected?: boolean;
      confirmationEmailSent?: boolean;
      alertReason?: 'new_device' | 'post_signout' | null;
      emailDispatch?: {
        sender: string;
        recipient: string;
        subject: string;
        status: 'sent' | 'queued' | 'failed';
        detail: string;
        createdAt: string;
      } | null;
    }
  ) => void;
  onSubmitApplicantIntake: (payload: {
    fullName: string;
    email: string;
    roleRequested: 'student' | 'teacher';
    universityId: string;
    departmentName: string;
    academicCode: string;
    statement: string;
  }) => Promise<{ id: string; status: string }>;
  onSubmitUniversityApplication: (payload: {
    universityName: string;
    officialEmail: string;
    website: string;
    location: string;
    contactName: string;
    proposedDomain: string;
    evidenceSummary: string;
    requestedPlan: PlanId;
  }) => Promise<{ id: string; status: string }>;
}

export function LandingPage({
  universities,
  platformSettings,
  userEmail,
  activeRole,
  currentRoute: controlledRoute,
  onRouteChange,
  isDarkMode = false,
  onToggleDarkMode,
  onSignInGoogle,
  onGoogleSetPassword,
  onEnterWorkspace,
  onAuthenticatedSession,
  onSubmitApplicantIntake,
  onSubmitUniversityApplication,
}: LandingPageProps) {
  const [internalRoute, setInternalRoute] = useState<string>('home');
  const currentRoute = controlledRoute ?? internalRoute;
  const navigateRoute = (nextRoute: string) => {
    setInternalRoute(nextRoute);
    onRouteChange?.(nextRoute);
  };

  const [authModalOpen, setAuthModalOpen] = useState(false);
  useEscapeDismiss(authModalOpen, () => setAuthModalOpen(false));
  const authBackdrop = useBackdropDismiss(() => setAuthModalOpen(false));
  const [authTab, setAuthTab] = useState<'login' | 'invitation' | 'student_activate'>('login');
  const [resetMode, setResetMode] = useState<'none' | 'request' | 'verify'>('none');
  const [needsPasswordResetHint, setNeedsPasswordResetHint] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [resetForm, setResetForm] = useState({ email: '', newPassword: '', confirmationCode: '' });
  const [invitationForm, setInvitationForm] = useState({ email: '', code: '', displayName: '', newPassword: '' });
  const [studentActForm, setStudentActForm] = useState({ email: '', token: '', newPassword: '' });

  const openAuthModal = () => {
    setAuthError(null);
    setAuthSuccess(null);
    setResetMode('none');
    setNeedsPasswordResetHint(false);
    setAuthModalOpen(true);
  };

  const openPasswordResetFlow = (prefillEmail?: string) => {
    const emailCandidate = (prefillEmail ?? loginForm.email).trim().toLowerCase();
    setAuthTab('login');
    setResetForm({ email: emailCandidate, newPassword: '', confirmationCode: '' });
    setResetMode('request');
    setNeedsPasswordResetHint(false);
    setAuthError(null);
    setAuthSuccess(null);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);
    setNeedsPasswordResetHint(false);
    setAuthBusy(true);
    try {
      if (authTab === 'login' && resetMode === 'request') {
        const cleanEmail = resetForm.email.trim().toLowerCase();
        const res = await fetch('/api/auth/forgot-password/request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            newPassword: resetForm.newPassword,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setAuthError(data.error || 'Could not send password verification code.');
          return;
        }
        setResetForm((prev) => ({ ...prev, email: cleanEmail, confirmationCode: '' }));
        setResetMode('verify');
        setAuthSuccess(
          `Verification code sent to ${cleanEmail}. Check your Inbox (and Spam/Promotions folder) or use "Verify with Google & Set Password" below.`
        );
        return;
      }

      if (authTab === 'login' && resetMode === 'verify') {
        const cleanEmail = resetForm.email.trim().toLowerCase();
        const res = await fetch('/api/auth/forgot-password/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            confirmationCode: resetForm.confirmationCode.trim(),
            device: getDeviceClientInfo(),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setAuthError(data.error || 'Could not verify code.');
          return;
        }
        if (data.user) {
          setAuthSuccess(`Password updated for ${data.user.displayName} (${data.user.role}). Entering workspace...`);
          onAuthenticatedSession?.(data.user, {
            sessionToken: typeof data.sessionToken === 'string' ? data.sessionToken : null,
            newDeviceDetected: Boolean(data.newDeviceDetected),
            confirmationEmailSent: Boolean(data.confirmationEmailSent),
            alertReason:
              data.alertReason === 'post_signout'
                ? 'post_signout'
                : data.alertReason === 'new_device'
                  ? 'new_device'
                  : null,
            emailDispatch: data.emailDispatch || null,
          });
          setResetMode('none');
          setAuthModalOpen(false);
        }
        return;
      }

      let endpoint = '/api/auth/login';
      let payload: Record<string, unknown> = { ...loginForm, device: getDeviceClientInfo() };
      if (authTab === 'invitation') {
        endpoint = '/api/auth/invitations/verify';
        payload = {
          email: invitationForm.email.trim().toLowerCase(),
          code: invitationForm.code.trim().toUpperCase(),
          displayName: invitationForm.displayName.trim(),
          newPassword: invitationForm.newPassword,
          device: getDeviceClientInfo(),
        };
      } else if (authTab === 'student_activate') {
        endpoint = '/api/auth/student-activation/complete';
        payload = {
          email: studentActForm.email.trim().toLowerCase(),
          token: studentActForm.token.trim().toUpperCase(),
          newPassword: studentActForm.newPassword,
          device: getDeviceClientInfo(),
        };
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      let data = await res.json().catch(() => ({}));
      if (!res.ok && authTab === 'login' && resetMode === 'none') {
        try {
          const { signInWithEmailSupabase } = await import('../supabase');
          const sbRes = await signInWithEmailSupabase(loginForm.email.trim().toLowerCase(), loginForm.password);
          if (sbRes.ok && sbRes.accessToken) {
            const exRes = await fetch('/api/auth/google-session', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${sbRes.accessToken}`,
              },
              body: JSON.stringify({
                displayName: sbRes.user?.displayName || undefined,
                device: getDeviceClientInfo(),
              }),
            });
            const exData = await exRes.json().catch(() => ({}));
            if (exRes.ok && exData?.ok && exData?.user) {
              data = exData;
              onAuthenticatedSession?.(data.user, {
                sessionToken: typeof data.sessionToken === 'string' ? data.sessionToken : null,
                newDeviceDetected: Boolean(data.newDeviceDetected),
                confirmationEmailSent: Boolean(data.confirmationEmailSent),
                alertReason:
                  data.alertReason === 'post_signout'
                    ? 'post_signout'
                    : data.alertReason === 'new_device'
                      ? 'new_device'
                      : null,
                emailDispatch: data.emailDispatch || null,
              });
              setAuthModalOpen(false);
              return;
            }
          }
        } catch {
          // Fall through to showing the server's error message
        }
      }
      if (!res.ok) {
        if (authTab === 'login' && data.code === 'password_reset_required') {
          setNeedsPasswordResetHint(true);
        }
        setAuthError(data.error || 'Authentication failed.');
        return;
      }
      if (data.user) {
        setAuthSuccess(`Authenticated as ${data.user.displayName} (${data.user.role}). Entering workspace...`);
        onAuthenticatedSession?.(data.user, {
          sessionToken: typeof data.sessionToken === 'string' ? data.sessionToken : null,
          newDeviceDetected: Boolean(data.newDeviceDetected),
          confirmationEmailSent: Boolean(data.confirmationEmailSent),
          alertReason: data.alertReason === 'post_signout' ? 'post_signout' : data.alertReason === 'new_device' ? 'new_device' : null,
          emailDispatch: data.emailDispatch || null,
        });
        setAuthModalOpen(false);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to reach authentication server.');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <PublicLayout
      currentRoute={currentRoute}
      onNavigate={navigateRoute}
      onSignInClick={openAuthModal}
      userEmail={userEmail}
      onOpenWorkspace={userEmail && activeRole ? () => onEnterWorkspace(activeRole) : undefined}
      isDarkMode={isDarkMode}
      onToggleDarkMode={onToggleDarkMode}
    >
      {currentRoute === 'home' && (
        <HomePage
          universities={universities}
          activeRole={userEmail && activeRole ? activeRole : null}
          onNavigate={navigateRoute}
          onSignInClick={openAuthModal}
          onEnterWorkspace={userEmail && activeRole ? onEnterWorkspace : undefined}
        />
      )}
      {currentRoute === 'about' && <AboutPage onNavigate={navigateRoute} />}
      {currentRoute === 'services' && <ServicesPage onNavigate={navigateRoute} />}
      {currentRoute === 'pricing' && <PricingPage onNavigate={navigateRoute} />}
      {currentRoute === 'contact' && <ContactPage />}
      {currentRoute === 'apply' && (
        <ApplyPage
          universities={universities}
          platformSettings={platformSettings}
          onSubmitApplicantIntake={onSubmitApplicantIntake}
          onSubmitUniversityApplication={onSubmitUniversityApplication}
        />
      )}

      {authModalOpen && (
        <div
          {...authBackdrop}
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Controlled Account Access</span>
                </div>
                <h3 className="text-lg font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">Sign In or Activate Account</h3>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white rounded-md cursor-pointer"
                aria-label="Close authentication modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-800 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setResetMode('none');
                  setNeedsPasswordResetHint(false);
                  setAuthError(null);
                  setAuthSuccess(null);
                }}
                className={`py-1.5 px-2 rounded-md cursor-pointer transition-colors ${
                  authTab === 'login' ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 shadow-xs' : 'text-[#64748B] dark:text-slate-400'
                }`}
              >
                Email Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('invitation');
                  setResetMode('none');
                  setNeedsPasswordResetHint(false);
                  setAuthError(null);
                  setAuthSuccess(null);
                }}
                className={`py-1.5 px-2 rounded-md cursor-pointer transition-colors ${
                  authTab === 'invitation' ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 shadow-xs' : 'text-[#64748B] dark:text-slate-400'
                }`}
              >
                Invitation Code
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('student_activate');
                  setResetMode('none');
                  setNeedsPasswordResetHint(false);
                  setAuthError(null);
                  setAuthSuccess(null);
                }}
                className={`py-1.5 px-2 rounded-md cursor-pointer transition-colors ${
                  authTab === 'student_activate' ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 shadow-xs' : 'text-[#64748B] dark:text-slate-400'
                }`}
              >
                Student Token
              </button>
            </div>

            {authError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-400 space-y-2">
                <p>{authError}</p>
                {needsPasswordResetHint && authTab === 'login' && resetMode === 'none' && (
                  <button
                    type="button"
                    onClick={() => openPasswordResetFlow(loginForm.email)}
                    className="inline-flex items-center px-2.5 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-red-300 dark:border-red-700 text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Set / Reset Password via Email Code
                  </button>
                )}
              </div>
            )}
            {authSuccess && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-800 dark:text-emerald-300">
                {authSuccess}
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {authTab === 'login' && resetMode === 'none' && (
                <>
                  <div>
                    <label htmlFor="auth-login-email" className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                      Institutional Email
                    </label>
                    <input
                      id="auth-login-email"
                      type="email"
                      required
                      value={loginForm.email}
                      onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
                      placeholder="user@university.edu.pk"
                      className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="auth-login-password" className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => openPasswordResetFlow(loginForm.email)}
                        className="text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        Set / Reset Password?
                      </button>
                    </div>
                    <input
                      id="auth-login-password"
                      type="password"
                      required
                      value={loginForm.password}
                      onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                      placeholder="Enter your password"
                      className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                    />
                  </div>
                </>
              )}

              {authTab === 'login' && resetMode === 'request' && (
                <>
                  <div className="text-[11px] text-[#475569] dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-700 rounded-lg px-3 py-2">
                    Enter your activated account email and your desired password. Verify with either a 6-digit email code or directly via Google.
                  </div>
                  <div>
                    <label htmlFor="auth-reset-email" className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                      Activated Account Email
                    </label>
                    <input
                      id="auth-reset-email"
                      type="email"
                      required
                      value={resetForm.email}
                      onChange={(e) => setResetForm({ ...resetForm, email: e.target.value })}
                      placeholder="user@university.edu.pk"
                      className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="auth-reset-password" className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                        New Password (min 8 chars)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setResetMode('none');
                          setAuthError(null);
                          setAuthSuccess(null);
                        }}
                        className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                      >
                        Back to Sign In
                      </button>
                    </div>
                    <input
                      id="auth-reset-password"
                      type="password"
                      required
                      minLength={8}
                      value={resetForm.newPassword}
                      onChange={(e) => setResetForm({ ...resetForm, newPassword: e.target.value })}
                      placeholder="Minimum 8 chars with letters & numbers"
                      className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                    />
                  </div>
                </>
              )}

              {authTab === 'login' && resetMode === 'verify' && (
                <>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="auth-reset-code" className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                        6-Digit Email Verification Code
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setResetMode('request');
                          setAuthError(null);
                        }}
                        className="text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        Change Email / Resend
                      </button>
                    </div>
                    <input
                      id="auth-reset-code"
                      required
                      inputMode="numeric"
                      maxLength={6}
                      value={resetForm.confirmationCode}
                      onChange={(e) => setResetForm({ ...resetForm, confirmationCode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                      placeholder="123456"
                      className="w-full h-9 px-3 text-xs font-mono tracking-widest border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                    />
                  </div>
                </>
              )}

              {authTab === 'invitation' && (
                <>
                  <div>
                    <label htmlFor="auth-inv-email" className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Approved Institutional Email</label>
                    <input
                      id="auth-inv-email"
                      type="email"
                      required
                      value={invitationForm.email}
                      onChange={(e) => setInvitationForm({ ...invitationForm, email: e.target.value })}
                      placeholder="user@university.edu.pk"
                      className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="auth-inv-code" className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">One-Time Invitation Code</label>
                      <input
                        id="auth-inv-code"
                        required
                        value={invitationForm.code}
                        onChange={(e) => setInvitationForm({ ...invitationForm, code: e.target.value.toUpperCase() })}
                        placeholder="XXXX-XXXX"
                        className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label htmlFor="auth-inv-name" className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Full Name (Optional)</label>
                      <input
                        id="auth-inv-name"
                        value={invitationForm.displayName}
                        onChange={(e) => setInvitationForm({ ...invitationForm, displayName: e.target.value })}
                        placeholder="e.g. Dr. Jane Smith"
                        className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="auth-inv-password" className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Set Password (min 8 chars)</label>
                    <input
                      id="auth-inv-password"
                      type="password"
                      required
                      minLength={8}
                      value={invitationForm.newPassword}
                      onChange={(e) => setInvitationForm({ ...invitationForm, newPassword: e.target.value })}
                      placeholder="Minimum 8 characters with letters & numbers"
                      className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                    />
                  </div>
                </>
              )}

              {authTab === 'student_activate' && (
                <>
                  <div>
                    <label htmlFor="auth-st-email" className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Approved Student Email</label>
                    <input
                      id="auth-st-email"
                      type="email"
                      required
                      value={studentActForm.email}
                      onChange={(e) => setStudentActForm({ ...studentActForm, email: e.target.value })}
                      placeholder="student@university.edu.pk"
                      className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-st-token" className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Activation Token</label>
                    <input
                      id="auth-st-token"
                      required
                      value={studentActForm.token}
                      onChange={(e) => setStudentActForm({ ...studentActForm, token: e.target.value.toUpperCase() })}
                      placeholder="ACT-XXXX-XXXX"
                      className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-st-password" className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Set Password (min 8 chars)</label>
                    <input
                      id="auth-st-password"
                      type="password"
                      required
                      minLength={8}
                      value={studentActForm.newPassword}
                      onChange={(e) => setStudentActForm({ ...studentActForm, newPassword: e.target.value })}
                      placeholder="Minimum 8 characters"
                      className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                    />
                  </div>
                </>
              )}

              <PrimaryButton fullWidth disabled={authBusy} type="submit">
                {authBusy
                  ? 'Verifying Credentials...'
                  : authTab === 'login' && resetMode === 'request'
                  ? 'Send 6-Digit Verification Code'
                  : authTab === 'login' && resetMode === 'verify'
                  ? 'Verify Code & Sign In'
                  : authTab === 'login'
                  ? 'Sign In to Assigned Portal'
                  : authTab === 'invitation'
                  ? 'Redeem Invitation Code & Activate Account'
                  : 'Verify Token & Activate Student Account'}
              </PrimaryButton>
              {authTab === 'login' && resetMode !== 'none' && onGoogleSetPassword && (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={async () => {
                    setAuthError(null);
                    setAuthSuccess(null);
                    const pw = resetForm.newPassword;
                    if (pw.length < 8 || pw.length > 128 || !/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) {
                      setAuthError('Enter a New Password (8-128 characters with at least one letter and one number) first.');
                      return;
                    }
                    setAuthBusy(true);
                    try {
                      const result = await onGoogleSetPassword(pw, resetForm.email.trim().toLowerCase());
                      if (result && result.ok === false) {
                        setAuthError(result.error || 'Google verification failed.');
                        return;
                      }
                      setResetMode('none');
                      setAuthModalOpen(false);
                    } finally {
                      setAuthBusy(false);
                    }
                  }}
                  className="w-full py-2 px-3 text-xs font-semibold text-[#4F46E5] dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/70 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  Verify with Google &amp; Set Password
                </button>
              )}
            </form>

            <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 space-y-3">
              <button
                type="button"
                disabled={authBusy}
                onClick={async () => {
                  setAuthError(null);
                  setAuthSuccess(null);
                  setNeedsPasswordResetHint(false);
                  setAuthBusy(true);
                  try {
                    const result = await onSignInGoogle();
                    if (result && result.ok === false) {
                      if (result.code === 'activation_required') {
                        if (result.role === 'student') {
                          setAuthTab('student_activate');
                          if (result.email) {
                            setStudentActForm((prev) => ({ ...prev, email: result.email! }));
                          }
                        } else {
                          setAuthTab('invitation');
                          if (result.email) {
                            setInvitationForm((prev) => ({ ...prev, email: result.email! }));
                          }
                        }
                      }
                      setAuthError(
                        result.error ||
                          'This Google account must be activated with an Invitation Code or Student Token first.'
                      );
                      setAuthModalOpen(true);
                      return;
                    }
                    setAuthModalOpen(false);
                  } finally {
                    setAuthBusy(false);
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-2.5 py-2.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer shadow-xs"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
                <span>Sign in with Google</span>
              </button>
              <div className="flex items-center justify-between text-[11px] text-[#64748B] dark:text-slate-400">
                <span>Supabase Auth (Email + Google)</span>
                <span className="font-mono">AutoQuiz Pro SSO</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </PublicLayout>
  );
}
