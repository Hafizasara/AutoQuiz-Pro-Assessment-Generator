import React from 'react';
import { ArrowLeft, Home, LogOut, Moon, ShieldAlert, Sun } from 'lucide-react';
import type { UserRole } from '../types';
import { AutoQuizLogo } from './BrandAssets';

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin Portal',
  university_admin: 'University Admin Portal',
  teacher: 'Teacher / Faculty Studio',
  student: 'Student Study Hub',
};

interface Forbidden403PageProps {
  attemptedTarget?: string;
  reason?: string;
  currentRole?: UserRole | null;
  currentUserEmail?: string | null;
  canReturnToDashboard?: boolean;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  onReturnToDashboard?: () => void;
  onGoHome: () => void;
  onSignOutAndSwitch?: () => void;
}

export function Forbidden403Page({
  attemptedTarget,
  reason,
  currentRole,
  currentUserEmail,
  canReturnToDashboard = false,
  isDarkMode = false,
  onToggleDarkMode,
  onReturnToDashboard,
  onGoHome,
  onSignOutAndSwitch,
}: Forbidden403PageProps) {
  return (
    <div
      className={`min-h-screen flex flex-col justify-between transition-colors ${
        isDarkMode
          ? 'dark bg-slate-950 text-slate-100'
          : 'bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100'
      }`}
    >
      {/* Top Bar */}
      <header className="h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-[#E2E8F0] dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto h-full px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={onGoHome}
            className="whitespace-nowrap shrink-0 text-left cursor-pointer"
          >
            <AutoQuizLogo variant={isDarkMode ? 'dark' : 'light'} isDarkTheme={isDarkMode} />
          </button>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-xs font-mono tabular-nums text-[#64748B] dark:text-slate-400">
              HTTP 403 · Access Control
            </span>
            {onToggleDarkMode && (
              <button
                type="button"
                onClick={onToggleDarkMode}
                aria-label="Toggle dark mode"
                title={isDarkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[#0F172A] dark:text-slate-100 cursor-pointer transition-colors"
              >
                {isDarkMode ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                )}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main 403 Content */}
      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 sm:p-10 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900/60 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-mono tabular-nums font-semibold text-red-600 dark:text-red-400">
                403 Forbidden · Unauthorized Access
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-slate-100 [text-wrap:balance]">
                Access to This Dashboard or URL Is Restricted
              </h1>
            </div>
          </div>

          <p className="text-sm text-[#475569] dark:text-slate-300 leading-relaxed">
            {reason ||
              "You do not have permission to view another user's dashboard or access this route directly. AutoQuiz Pro strictly isolates portals, institutional tenants, and user sessions."}
          </p>

          <div className="border-t border-b border-[#E2E8F0] dark:border-slate-800 py-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#64748B] dark:text-slate-400 shrink-0">Status Code</span>
              <span className="font-mono tabular-nums font-semibold text-red-600 dark:text-red-400">
                403 FORBIDDEN
              </span>
            </div>
            {attemptedTarget && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#64748B] dark:text-slate-400 shrink-0">Requested Target</span>
                <span className="font-mono text-[#0F172A] dark:text-slate-100 truncate max-w-[320px]">
                  {attemptedTarget}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#64748B] dark:text-slate-400 shrink-0">Active Session</span>
              <span className="font-medium text-[#0F172A] dark:text-slate-100 truncate max-w-[320px]">
                {currentUserEmail
                  ? `${currentUserEmail}${currentRole ? ` · ${ROLE_LABELS[currentRole]}` : ''}`
                  : currentRole
                  ? `Active Session · ${ROLE_LABELS[currentRole]}`
                  : 'Guest (Not Signed In)'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {canReturnToDashboard && onReturnToDashboard && (
              <button
                type="button"
                onClick={onReturnToDashboard}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Return to My Dashboard</span>
              </button>
            )}

            <button
              type="button"
              onClick={onGoHome}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                canReturnToDashboard
                  ? 'text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                  : 'text-white bg-[#4F46E5] hover:bg-[#3730A3]'
              }`}
            >
              <Home className="w-3.5 h-3.5" />
              <span>Back to Public Home</span>
            </button>

            {onSignOutAndSwitch && (
              <button
                type="button"
                onClick={onSignOutAndSwitch}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#475569] dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out &amp; Switch Account</span>
              </button>
            )}
          </div>
        </div>
      </main>

      <footer className="py-5 px-6 border-t border-[#E2E8F0] dark:border-slate-800 text-center text-xs text-[#64748B] dark:text-slate-400">
        AutoQuiz Pro · Role-Based Access &amp; Tenant Isolation Guard
      </footer>
    </div>
  );
}
