import React from 'react';
import { AutoQuizLogo, AstcPartnerLogo, PtutPartnerLogo } from '../BrandAssets';

interface PublicFooterProps {
  onNavigate: (route: string) => void;
  onSignInClick: () => void;
  isDarkMode?: boolean;
}

export function PublicFooter({ onNavigate, onSignInClick, isDarkMode = false }: PublicFooterProps) {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="bg-white dark:bg-slate-900 border-t border-[#E2E8F0] dark:border-slate-800 mt-16 text-[#0F172A] dark:text-slate-100">
      <div className="max-w-[1440px] mx-auto px-6 py-12 space-y-12">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-10 border-b border-[#E2E8F0] dark:border-slate-800">
          <div>
            <p className="text-xs font-semibold text-[#64748B] dark:text-slate-400">Academic Development &amp; Founding Institutional Partners</p>
            <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100 mt-1">
              Built in collaboration with academic engineering leadership
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <AstcPartnerLogo />
            <PtutPartnerLogo />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8">
          <div className="lg:col-span-2 space-y-4">
            <AutoQuizLogo variant={isDarkMode ? 'dark' : 'light'} isDarkTheme={isDarkMode} />
            <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed max-w-sm">
              AutoQuiz Pro is an integrated university management, AI assessment, and student learning platform providing verified tenant isolation and automated academic governance.
            </p>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F172A] dark:text-slate-100">Quick Links</h4>
            <ul className="space-y-2 text-xs sm:text-sm text-[#64748B] dark:text-slate-400">
              <li>
                <button onClick={() => onNavigate('home')} className="hover:text-[#4F46E5] dark:hover:text-indigo-400 transition-colors cursor-pointer">
                  Home
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('about')} className="hover:text-[#4F46E5] dark:hover:text-indigo-400 transition-colors cursor-pointer">
                  About Us
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('services')} className="hover:text-[#4F46E5] dark:hover:text-indigo-400 transition-colors cursor-pointer">
                  Services
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('pricing')} className="hover:text-[#4F46E5] dark:hover:text-indigo-400 transition-colors cursor-pointer">
                  Pricing
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('contact')} className="hover:text-[#4F46E5] dark:hover:text-indigo-400 transition-colors cursor-pointer">
                  Contact Us
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('apply')} className="hover:text-[#4F46E5] dark:hover:text-indigo-400 transition-colors cursor-pointer">
                  Apply for Registration
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F172A] dark:text-slate-100">Platform</h4>
            <ul className="space-y-2 text-xs sm:text-sm text-[#64748B] dark:text-slate-400">
              <li><span className="hover:text-[#0F172A] dark:hover:text-slate-200">University Management</span></li>
              <li><span className="hover:text-[#0F172A] dark:hover:text-slate-200">Teacher AI Assessment</span></li>
              <li><span className="hover:text-[#0F172A] dark:hover:text-slate-200">Student Study Hub</span></li>
              <li><span className="hover:text-[#0F172A] dark:hover:text-slate-200">Multi-Tenant Isolation</span></li>
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F172A] dark:text-slate-100">Account</h4>
            <ul className="space-y-2 text-xs sm:text-sm text-[#64748B] dark:text-slate-400">
              <li>
                <button onClick={onSignInClick} className="hover:text-[#4F46E5] dark:hover:text-indigo-400 transition-colors cursor-pointer">
                  Sign In
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('apply')} className="hover:text-[#4F46E5] dark:hover:text-indigo-400 transition-colors cursor-pointer">
                  Apply for Registration
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-8 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#64748B] dark:text-slate-400">
          <p>© {currentYear} AutoQuiz Pro. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-5">
            <span>Multi-Tenant Institutional SaaS</span>
            <span aria-hidden="true">·</span>
            <span>Gemini Flash Powered</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
