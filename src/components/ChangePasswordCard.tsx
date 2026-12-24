import React, { useRef, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import type { EmailDeliveryLog, UserRole } from '../types';
import { getAuthHeaders } from '../utils/authHeader';

interface ChangePasswordCardProps {
  userEmail: string;
  displayName: string;
  role: UserRole;
  universityId: string;
  accentButtonClass?: string;
  onRecordEmailLog?: (entry: EmailDeliveryLog) => void;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info', title?: string) => void;
}

export function ChangePasswordCard({
  userEmail,
  displayName,
  role,
  universityId,
  accentButtonClass = 'bg-[#4F46E5] hover:bg-[#3730A3]',
  onRecordEmailLog,
  onShowToast,
}: ChangePasswordCardProps) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [step, setStep] = useState<'form' | 'verify'>('form');
  const [confirmationCode, setConfirmationCode] = useState('');
  const [previewCodeHint, setPreviewCodeHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleRequestConfirmation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyRef.current || busy) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!userEmail || !userEmail.includes('@')) {
      setErrorMsg('A valid account email is required to confirm password changes.');
      return;
    }
    if (newPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters long.');
      return;
    }
    if (!/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setErrorMsg('New password must contain at least one letter and one number.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('New password and confirmation password do not match.');
      return;
    }

    busyRef.current = true;
    setBusy(true);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      if (!headers.Authorization) {
        setErrorMsg('Please sign in with your account credentials before changing your password.');
        return;
      }
      const res = await fetch('/api/auth/request-password-change', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: userEmail,
          newPassword,
          displayName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not initiate password change.');
        onShowToast?.(data.error || 'Could not initiate password change.', 'error', 'Password Update Blocked');
        return;
      }

      const dispatchStatus =
        data.emailDispatch?.status === 'sent'
          ? 'sent'
          : data.emailDispatch?.status === 'failed'
          ? 'failed'
          : 'queued';
      if (data.emailDispatch && onRecordEmailLog) {
        onRecordEmailLog({
          id: `em_pw_${Date.now()}`,
          sender: data.emailDispatch.sender || 'AutoQuiz Pro <autoquizproaigenerator2026@gmail.com>',
          recipient: data.emailDispatch.recipient || userEmail,
          subject: data.emailDispatch.subject || 'Confirm Your AutoQuiz Pro Password Change',
          status: dispatchStatus,
          detail: data.emailDispatch.detail || 'Password change confirmation email dispatched.',
          createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        });
      }

      setPreviewCodeHint(data.previewVerificationCode || null);
      setStep('verify');
      onShowToast?.(
        dispatchStatus === 'sent'
          ? `Confirmation email sent immediately to ${userEmail}. Enter the 6-digit code to finalize.`
          : dispatchStatus === 'failed'
          ? `Could not send confirmation email to ${userEmail}: ${data.emailDispatch?.detail || 'SMTP error'}`
          : `Confirmation code prepared for ${userEmail}. Configure SMTP secrets in AI Studio Secrets for immediate inbox delivery.`,
        dispatchStatus === 'sent' ? 'success' : dispatchStatus === 'failed' ? 'error' : 'warning',
        dispatchStatus === 'sent' ? 'Check Your Email' : 'Email Delivery Notice'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error requesting email confirmation.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleConfirmCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyRef.current || busy) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!confirmationCode.trim()) {
      setErrorMsg('Enter the 6-digit confirmation code sent to your email.');
      return;
    }

    busyRef.current = true;
    setBusy(true);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      if (!headers.Authorization) {
        setErrorMsg('Please sign in with your account credentials before confirming a password change.');
        return;
      }
      const res = await fetch('/api/auth/confirm-password-change', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: userEmail,
          confirmationCode: confirmationCode.trim(),
          role,
          universityId,
          displayName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Confirmation code verification failed.');
        onShowToast?.(data.error || 'Confirmation code verification failed.', 'error', 'Verification Failed');
        return;
      }

      if (data.emailDispatch && onRecordEmailLog) {
        const confirmStatus =
          data.emailDispatch.status === 'sent'
            ? 'sent'
            : data.emailDispatch.status === 'failed'
            ? 'failed'
            : 'queued';
        onRecordEmailLog({
          id: `em_pw_ok_${Date.now()}`,
          sender: data.emailDispatch.sender || 'AutoQuiz Pro <autoquizproaigenerator2026@gmail.com>',
          recipient: data.emailDispatch.recipient || userEmail,
          subject: data.emailDispatch.subject || 'Your AutoQuiz Pro Password Has Been Updated',
          status: confirmStatus,
          detail: data.emailDispatch.detail || 'Password change confirmation notice.',
          createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        });
      }

      setStep('form');
      setNewPassword('');
      setConfirmPassword('');
      setConfirmationCode('');
      setPreviewCodeHint(null);
      setSuccessMsg(`Password updated for ${userEmail} after email confirmation.`);
      onShowToast?.(
        `Your password for ${userEmail} has been confirmed via email and updated.`,
        'success',
        'Password Updated'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error confirming password change.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-[#0F172A] dark:text-slate-100 flex items-center justify-center shrink-0">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Change Password</h3>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              Email confirmation is required before your new password becomes active. Passwords must be 8+ characters with letters and numbers.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 px-2.5 py-1 rounded-md shrink-0">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Email Verified Flow</span>
        </span>
      </div>

      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 text-[#64748B] dark:text-slate-400">
          <Mail className="w-3.5 h-3.5" />
          <span>Confirmation Email Destination</span>
        </span>
        <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">{userEmail}</span>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-xs text-red-800 dark:text-red-300">{errorMsg}</div>
      )}

      {successMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {step === 'form' ? (
        <form onSubmit={handleRequestConfirmation} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">New Password</label>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showNew ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 8 chars (letters + numbers)"
                  className="w-full h-9 pl-8 pr-9 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => setShowNew((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                  aria-label="Toggle new password visibility"
                >
                  {showNew ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Confirm New Password</label>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showConfirm ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full h-9 pl-8 pr-9 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                  aria-label="Toggle confirm password visibility"
                >
                  {showConfirm ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50 ${accentButtonClass}`}
          >
            {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
            <span>{busy ? 'Sending Confirmation Email...' : 'Send Password Change Confirmation Email'}</span>
          </button>
        </form>
      ) : (
        <form onSubmit={handleConfirmCode} className="space-y-3 text-xs">
          <div className="p-3.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 text-indigo-950 dark:text-indigo-100 space-y-1.5">
            <div className="font-semibold">
              Confirmation email sent to <span className="font-mono">{userEmail}</span>
            </div>
            <p className="text-[11px] text-indigo-900 dark:text-indigo-200 leading-relaxed">
              Check your email inbox for the 6-digit verification code and enter it below within 15 minutes to confirm your password change.
            </p>
            {previewCodeHint && (
              <div className="mt-1.5 p-2 rounded bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 text-[11px] font-mono text-[#0F172A] dark:text-slate-100">
                Verification Code Dispatch Notice (configure SMTP credentials in Secrets for direct inbox delivery): Code{' '}
                <strong className="text-[#4F46E5] dark:text-indigo-400">{previewCodeHint}</strong>
              </div>
            )}
          </div>

          <div>
            <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">6-Digit Email Confirmation Code</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={confirmationCode}
              onChange={(e) => setConfirmationCode(e.target.value)}
              placeholder="Enter 6-digit code from email"
              className="w-full sm:w-64 h-9 px-3 text-sm font-mono tracking-widest border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50 ${accentButtonClass}`}
            >
              {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>{busy ? 'Confirming...' : 'Confirm Email & Update Password'}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleRequestConfirmation}
              className="px-3.5 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Resend Email Code
            </button>
            <button
              type="button"
              onClick={() => {
                setStep('form');
                setConfirmationCode('');
                setPreviewCodeHint(null);
                setErrorMsg(null);
              }}
              className="px-3.5 py-2 text-xs font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
