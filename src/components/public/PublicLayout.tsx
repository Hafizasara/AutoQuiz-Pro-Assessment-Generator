import React from 'react';
import { PublicHeader } from './PublicHeader';
import { PublicFooter } from './PublicFooter';

interface PublicLayoutProps {
  currentRoute: string;
  onNavigate: (route: string) => void;
  onSignInClick: () => void;
  userEmail?: string | null;
  onOpenWorkspace?: () => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  children: React.ReactNode;
}

export function PublicLayout({
  currentRoute,
  onNavigate,
  onSignInClick,
  userEmail,
  onOpenWorkspace,
  isDarkMode = false,
  onToggleDarkMode,
  children,
}: PublicLayoutProps) {
  return (
    <div
      className={`min-h-screen flex flex-col justify-between transition-colors ${
        isDarkMode ? 'dark bg-slate-950 text-slate-100' : 'bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100'
      }`}
    >
      <div>
        <PublicHeader
          currentRoute={currentRoute}
          onNavigate={onNavigate}
          onSignInClick={onSignInClick}
          userEmail={userEmail}
          onOpenWorkspace={onOpenWorkspace}
          isDarkMode={isDarkMode}
          onToggleDarkMode={onToggleDarkMode}
        />
        <main>{children}</main>
      </div>
      <PublicFooter onNavigate={onNavigate} onSignInClick={onSignInClick} isDarkMode={isDarkMode} />
    </div>
  );
}
