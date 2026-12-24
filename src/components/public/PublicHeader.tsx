import React, { useState } from 'react';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { AutoQuizLogo } from '../BrandAssets';
import { PrimaryButton, SecondaryButton } from './PublicUI';

interface PublicHeaderProps {
  currentRoute: string;
  onNavigate: (route: string) => void;
  onSignInClick: () => void;
  userEmail?: string | null;
  onOpenWorkspace?: () => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
}

export function PublicHeader({
  currentRoute,
  onNavigate,
  onSignInClick,
  userEmail,
  onOpenWorkspace,
  isDarkMode = false,
  onToggleDarkMode,
}: PublicHeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems = [
    { id: 'home', label: 'Home', path: '/' },
    { id: 'about', label: 'About Us', path: '/about' },
    { id: 'services', label: 'Services', path: '/services' },
    { id: 'pricing', label: 'Pricing', path: '/pricing' },
    { id: 'contact', label: 'Contact Us', path: '/contact' },
  ];

  return (
    <header className="sticky top-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-[#E2E8F0] dark:border-slate-800">
      <div className="max-w-[1440px] mx-auto h-full px-6 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="whitespace-nowrap shrink-0 text-left cursor-pointer"
        >
          <AutoQuizLogo variant={isDarkMode ? 'dark' : 'light'} isDarkTheme={isDarkMode} />
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#64748B] dark:text-slate-400">
          {navItems.map((item) => {
            const active = currentRoute === item.id || (currentRoute === 'home' && item.id === 'home');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'text-[#4F46E5] dark:text-indigo-400 font-semibold' : 'hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="hidden md:flex items-center gap-2.5 shrink-0">
          {onToggleDarkMode && (
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label="Toggle dark mode"
              title={isDarkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[#0F172A] dark:text-slate-100 cursor-pointer transition-colors"
            >
              {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700 dark:text-slate-300" />}
            </button>
          )}
          {userEmail && onOpenWorkspace ? (
            <PrimaryButton onClick={onOpenWorkspace}>Open Workspace</PrimaryButton>
          ) : (
            <>
              <SecondaryButton onClick={onSignInClick}>Sign In</SecondaryButton>
              <PrimaryButton onClick={() => onNavigate('apply')}>Apply for Registration</PrimaryButton>
            </>
          )}
        </div>

        <div className="md:hidden flex items-center gap-2">
          {onToggleDarkMode && (
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label="Toggle dark mode"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-slate-100 cursor-pointer"
            >
              {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700 dark:text-slate-300" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-2 text-[#0F172A] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            aria-label="Toggle mobile menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="md:hidden absolute top-16 left-0 right-0 bg-white dark:bg-slate-900 border-b border-[#E2E8F0] dark:border-slate-800 shadow-lg p-6 space-y-4">
          <nav className="flex flex-col space-y-3 text-sm font-medium text-[#64748B] dark:text-slate-400">
            {navItems.map((item) => {
              const active = currentRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onNavigate(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`text-left py-2 px-3 rounded-lg transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 text-[#4F46E5] dark:text-indigo-300 font-semibold'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-col gap-2">
            {userEmail && onOpenWorkspace ? (
              <PrimaryButton fullWidth onClick={() => { onOpenWorkspace(); setMobileMenuOpen(false); }}>
                Open Workspace
              </PrimaryButton>
            ) : (
              <>
                <SecondaryButton fullWidth onClick={() => { onSignInClick(); setMobileMenuOpen(false); }}>
                  Sign In
                </SecondaryButton>
                <PrimaryButton fullWidth onClick={() => { onNavigate('apply'); setMobileMenuOpen(false); }}>
                  Apply for Registration
                </PrimaryButton>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
