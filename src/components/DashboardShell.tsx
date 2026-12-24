import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Cpu,
  CreditCard,
  Download,
  FileCheck,
  FileSpreadsheet,
  GraduationCap,
  HelpCircle,
  History,
  Home,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Plug,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Sun,
  Moon,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { University, UserRole } from '../types';
import { sanitizeSafeImageSrc } from '../utils/xssProtection';
import { AutoQuizLogo, UniversityLogoBadge } from './BrandAssets';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export interface ShellNotificationItem {
  id: string;
  title: string;
  message: string;
  relatedTab: string;
  read: boolean;
  createdAt: string;
}

export interface ShellSearchItem {
  id: string;
  title: string;
  subtitle: string;
  targetTab: string;
}

export const PORTAL_NAVS: Record<UserRole, NavItem[]> = {
  super_admin: [
    { id: 'overview', label: 'Overview & Analytics', icon: LayoutDashboard },
    { id: 'applications', label: 'University Applications', icon: FileCheck },
    { id: 'universities', label: 'Universities', icon: Building2 },
    { id: 'subscriptions', label: 'Subscriptions & Billing', icon: CreditCard },
    { id: 'users', label: 'Platform Users', icon: Users },
    { id: 'admins', label: 'Authorized Admins', icon: Shield },
    { id: 'ai_management', label: 'AI & Gemini Management', icon: Cpu },
    { id: 'analytics', label: 'Usage & Analytics', icon: BarChart3 },
    { id: 'integrations', label: 'Integrations & APIs', icon: Plug },
    { id: 'support', label: 'Support & Issues', icon: LifeBuoy },
    { id: 'audit', label: 'Audit Logs', icon: ScrollText },
    { id: 'health', label: 'System Health', icon: Activity },
    { id: 'security_scan', label: 'Security Analysis', icon: ShieldCheck },
    { id: 'settings', label: 'Platform Settings', icon: Settings },
  ],
  university_admin: [
    { id: 'overview', label: 'Overview & Analytics', icon: LayoutDashboard },
    { id: 'departments', label: 'Departments', icon: Building2 },
    { id: 'programs', label: 'Programs', icon: GraduationCap },
    { id: 'courses', label: 'Courses', icon: BookOpen },
    { id: 'teachers', label: 'Faculty & Teachers', icon: Users },
    { id: 'students', label: 'Students & Roster', icon: Users },
    { id: 'intakes', label: 'Intakes & Registrations', icon: UserCheck },
    { id: 'assessments', label: 'Assessments', icon: FileSpreadsheet },
    { id: 'reports', label: 'Academic Reports', icon: BarChart3 },
    { id: 'ai_quotas', label: 'AI Usage & Quotas', icon: Cpu },
    { id: 'subscription', label: 'Subscription & Plan', icon: CreditCard },
    { id: 'admins', label: 'Admins (Max 5) & Brand', icon: Shield },
    { id: 'audit_logs', label: 'Administrative Logs', icon: ScrollText },
    { id: 'settings', label: 'Settings', icon: Settings },
  ],
  teacher: [
    { id: 'overview', label: 'Overview & Analytics', icon: LayoutDashboard },
    { id: 'courses', label: 'My Courses', icon: GraduationCap },
    { id: 'modules', label: 'Module Management', icon: Layers },
    { id: 'materials', label: 'Lecture Materials', icon: BookOpen },
    { id: 'generator', label: 'AI Assessment Generation', icon: Sparkles },
    { id: 'bank', label: 'Question Bank', icon: FileSpreadsheet },
    { id: 'assessments', label: 'Assessments', icon: FileCheck },
    { id: 'submissions', label: 'Submissions & Grading', icon: ClipboardCheck },
    { id: 'reports', label: 'Results & Reports', icon: BarChart3 },
    { id: 'history', label: 'Generation History', icon: History },
    { id: 'exports', label: 'Exports & Integrations', icon: Download },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'profile', label: 'Profile & Settings', icon: User },
  ],
  student: [
    { id: 'overview', label: 'Overview & Analytics', icon: LayoutDashboard },
    { id: 'study_hub', label: 'Course & Module Learning', icon: GraduationCap },
    { id: 'assessments', label: 'Assessments & Quizzes', icon: FileCheck },
    { id: 'attempts', label: 'Attempt Status', icon: ClipboardCheck },
    { id: 'results', label: 'Final Results', icon: BarChart3 },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'profile', label: 'Profile & Settings', icon: User },
  ],
};

const ROLE_META: Record<UserRole, { label: string; activeBg: string; accentText: string }> = {
  super_admin: { label: 'Super Admin', activeBg: 'bg-[#4F46E5]', accentText: 'text-[#4F46E5]' },
  university_admin: { label: 'University Admin', activeBg: 'bg-amber-600', accentText: 'text-amber-700' },
  teacher: { label: 'Teacher / Faculty', activeBg: 'bg-[#4F46E5]', accentText: 'text-[#4F46E5]' },
  student: { label: 'Student', activeBg: 'bg-emerald-600', accentText: 'text-emerald-700' },
};

const ROLE_PORTAL_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin Portal',
  university_admin: 'University Admin Portal',
  teacher: 'Teacher / Faculty Studio',
  student: 'Student Study Hub',
};

interface DashboardShellProps {
  role: UserRole;
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  onSwitchRole: (role: UserRole) => void;
  universities: University[];
  selectedUniversityId: string;
  onSelectUniversity: (uniId: string) => void;
  userEmail?: string | null;
  userName?: string | null;
  userAvatarUrl?: string | null;
  onLogOut: () => void;
  onBackToLanding: () => void;
  hideChrome?: boolean;
  notifications?: ShellNotificationItem[];
  onToggleNotificationRead?: (id: string) => void;
  searchItems?: ShellSearchItem[];
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  children: React.ReactNode;
}

export function DashboardShell({
  role,
  activeTab,
  onSelectTab,
  universities,
  selectedUniversityId,
  onSelectUniversity,
  userEmail,
  userName,
  userAvatarUrl,
  onLogOut,
  onBackToLanding,
  hideChrome = false,
  notifications = [],
  onToggleNotificationRead,
  searchItems = [],
  isDarkMode = false,
  onToggleDarkMode,
  children,
}: DashboardShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setHelpOpen(false);
        setBellOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const navItems = PORTAL_NAVS[role];
  const activeNav = navItems.find((n) => n.id === activeTab) || navItems[0];
  const currentUni = universities.find((u) => u.id === selectedUniversityId) || universities[0];
  const roleMeta = ROLE_META[role];
  const unreadCount = notifications.filter((n) => !n.read).length;
  const displayUserName = (userName || (userEmail ? userEmail.split('@')[0] : '') || roleMeta.label).trim();
  const userInitials = displayUserName
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'U';
  const safeAvatarUrl = sanitizeSafeImageSrc(userAvatarUrl);

  const SidebarInner = ({ isMobile = false }: { isMobile?: boolean }) => {
    const isRail = !isMobile && collapsed;
    return (
      <div className="flex flex-col h-full bg-[#0F172A] text-slate-100">
        {/* Top Logo + Tenant University Logo Below */}
        <div className={`px-4 pt-4 pb-3 border-b border-slate-800 space-y-3`}>
          <div className="flex items-center justify-between gap-2">
            <AutoQuizLogo variant="dark" isDarkTheme={isDarkMode} compact={isRail} />
            {!isMobile && (
              <button
                onClick={() => setCollapsed((c) => !c)}
                className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label={isRail ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                {isRail ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              </button>
            )}
          </div>

          {/* Specific University Logo below AutoQuiz Pro logo for tenant roles */}
          {role !== 'super_admin' && currentUni && (
            <UniversityLogoBadge name={currentUni.name} logoText={currentUni.logoText} logoUrl={currentUni.logoUrl} compact={isRail} />
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activeNav.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onSelectTab(item.id);
                  if (isMobile) setMobileOpen(false);
                }}
                title={isRail ? item.label : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? `${roleMeta.activeBg} text-white`
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                } ${isRail ? 'justify-center px-2' : ''}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!isRail && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Bottom Role Indicator & Landing Link */}
        <div className="p-3 border-t border-slate-800 space-y-2">
          {!isRail && (
            <div>
              <div className="block text-[11px] font-medium text-slate-400 mb-1">Portal Perspective</div>
              <div className="w-full h-9 px-2.5 flex items-center gap-2 text-xs font-medium bg-slate-800/80 border border-slate-700 text-slate-100 rounded-lg select-none">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{ROLE_PORTAL_LABELS[role]}</span>
              </div>
            </div>
          )}

          <button
            onClick={() => setHelpOpen(true)}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer ${
              isRail ? 'justify-center px-2' : ''
            }`}
          >
            <HelpCircle className="w-4 h-4 shrink-0" />
            {!isRail && <span>Help &amp; FAQ</span>}
          </button>

          <button
            onClick={onBackToLanding}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer ${
              isRail ? 'justify-center px-2' : ''
            }`}
          >
            <Home className="w-4 h-4 shrink-0" />
            {!isRail && <span>Public Landing</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className={`min-h-screen flex ${isDarkMode ? 'dark bg-slate-950 text-slate-100' : 'bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100'}`}>
      {/* Desktop Sidebar */}
      {!hideChrome && (
        <aside
          className={`hidden lg:block shrink-0 border-r border-slate-800 transition-[width] duration-150 ${
            collapsed ? 'w-[72px]' : 'w-[260px]'
          }`}
        >
          <div className="sticky top-0 h-screen">
            <SidebarInner />
          </div>
        </aside>
      )}

      {/* Mobile Drawer */}
      {!hideChrome && mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[260px] h-full shadow-xl relative">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute top-3 right-3 p-1.5 text-slate-300 hover:text-white z-10"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
            <SidebarInner isMobile />
          </div>
          <div className="flex-1 bg-slate-950/50" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky 64px Top Header */}
        {!hideChrome && (
        <header className="sticky top-0 z-30 h-16 bg-white dark:bg-slate-900 border-b border-[#E2E8F0] dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 text-[#0F172A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className={`font-bold whitespace-nowrap ${roleMeta.accentText} dark:brightness-125`}>{roleMeta.label}</span>
              <span className="text-slate-300 dark:text-slate-600">/</span>
              <span className="font-semibold text-[#0F172A] dark:text-slate-100 truncate">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {onToggleDarkMode && (
              <button
                onClick={onToggleDarkMode}
                aria-label="Toggle dark mode"
                title={isDarkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[#0F172A] dark:text-slate-100 cursor-pointer transition-colors"
              >
                {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700 dark:text-slate-300" />}
              </button>
            )}

            {searchItems.length > 0 && (
              <button
                onClick={() => {
                  setSearchOpen(true);
                  setSearchQuery('');
                }}
                aria-label="Search accessible workspace records"
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#64748B] dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 hover:text-[#0F172A] dark:hover:text-white rounded-lg cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Search</span>
              </button>
            )}

            {notifications.length > 0 && (
              <div className="relative">
                <button
                  onClick={() => setBellOpen((b) => !b)}
                  aria-label="Notifications"
                  className="relative h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[#0F172A] dark:text-slate-100 cursor-pointer"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                      {unreadCount}
                    </span>
                  )}
                </button>
                {bellOpen && (
                  <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl shadow-xl z-50 overflow-hidden">
                    <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between text-xs">
                      <span className="font-bold text-[#0F172A] dark:text-slate-100">Notifications ({unreadCount} unread)</span>
                      <button
                        onClick={() => {
                          setBellOpen(false);
                          onSelectTab('notifications');
                        }}
                        className="font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        View All
                      </button>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-slate-800 text-xs">
                      {notifications.slice(0, 5).map((n) => (
                        <div key={n.id} className={`p-3 space-y-1 ${!n.read ? 'bg-indigo-50/40 dark:bg-indigo-950/40' : ''}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#0F172A] dark:text-slate-100">{n.title}</span>
                            {onToggleNotificationRead && (
                              <button
                                onClick={() => onToggleNotificationRead(n.id)}
                                className="text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
                              >
                                {n.read ? 'Unread' : 'Mark Read'}
                              </button>
                            )}
                          </div>
                          <p className="text-[11px] text-[#64748B] dark:text-slate-400">{n.message}</p>
                          <button
                            onClick={() => {
                              setBellOpen(false);
                              onSelectTab(n.relatedTab);
                            }}
                            className="text-[11px] font-semibold text-[#0F172A] dark:text-slate-200 hover:underline cursor-pointer"
                          >
                            Open Linked View
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {role !== 'super_admin' && (
              <select
                value={selectedUniversityId}
                onChange={(e) => onSelectUniversity(e.target.value)}
                aria-label="Active tenant university"
                className="hidden sm:block h-9 px-3 text-xs font-semibold bg-white dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100 max-w-[220px]"
              >
                {universities.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-3 pl-1">
              <div className="flex flex-col items-center justify-center leading-tight min-w-0 max-w-[120px]">
                {safeAvatarUrl ? (
                  <img
                    src={safeAvatarUrl}
                    alt={displayUserName}
                    className="w-8 h-8 rounded-full object-cover border border-[#E2E8F0] dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0 ${roleMeta.activeBg}`}
                    title={displayUserName}
                  >
                    {userInitials}
                  </div>
                )}
                <span
                  className="mt-0.5 text-[10px] font-semibold text-[#0F172A] dark:text-slate-100 truncate max-w-[116px] text-center"
                  title={userEmail ? `${displayUserName} (${userEmail})` : displayUserName}
                >
                  {displayUserName}
                </span>
              </div>
              <button
                onClick={onLogOut}
                aria-label="Log Out"
                title="Log out so you or another user can sign in with credentials"
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-white border border-red-600 bg-red-600 hover:bg-red-700 hover:border-red-700 dark:bg-red-600 dark:hover:bg-red-500 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Log Out</span>
              </button>
            </div>
          </div>
        </header>
        )}

        {/* Centered 1440px Canvas */}
        <main className={`flex-1 w-full mx-auto ${hideChrome ? 'max-w-[1200px] p-0' : 'max-w-[1440px] p-4 lg:p-6'}`}>{children}</main>
      </div>

      {/* Role-Scoped Search Modal */}
      {searchOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setSearchOpen(false);
          }}
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-start justify-center pt-20 p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl w-full max-w-lg overflow-hidden shadow-2xl">
            <div className="p-3 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center gap-2">
              <Search className="w-4 h-4 text-[#64748B] dark:text-slate-400" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search authorized courses, modules, shared materials, or assessments..."
                className="flex-1 text-xs bg-transparent text-[#0F172A] dark:text-slate-100 focus:outline-none"
              />
              <button onClick={() => setSearchOpen(false)} className="text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-slate-800 text-xs">
              {searchItems
                .filter((item) => {
                  const q = searchQuery.toLowerCase();
                  return (
                    !q ||
                    (item.title || '').toLowerCase().includes(q) ||
                    (item.subtitle || '').toLowerCase().includes(q)
                  );
                })
                .slice(0, 12)
                .map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setSearchOpen(false);
                      onSelectTab(item.targetTab);
                    }}
                    className="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100">{item.title}</div>
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">{item.subtitle}</div>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Help & FAQ Modal */}
      {helpOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setHelpOpen(false);
          }}
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 max-w-lg w-full space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-slate-800 pb-3">
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">AutoQuiz Pro — Help &amp; FAQ</h3>
              <button onClick={() => setHelpOpen(false)} className="text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-[#64748B] dark:text-slate-400 leading-relaxed">
              <div>
                <div className="font-semibold text-[#0F172A] dark:text-slate-100">Course &amp; Module Learning vs. Official Assessments</div>
                <p>
                  Course &amp; Module Learning provides shared lecture materials, AI notes, flashcards, AI Tutor, and unlimited non-repeating practice quizzes (75% unlocks the next module). Official Assessments are timed, graded, single-attempt exams tracked separately.
                </p>
              </div>
              <div>
                <div className="font-semibold text-[#0F172A] dark:text-slate-100">Official Assessment Monitoring</div>
                <p>
                  Browser focus controls request full screen and record window-blur or tab-switch warnings up to 3 warnings. Self-Practice never uses focus mode or violation logs.
                </p>
              </div>
              <div>
                <div className="font-semibold text-[#0F172A] dark:text-slate-100">Support Contact</div>
                <p>
                  Institutional &amp; platform support: <span className="font-mono text-[#0F172A] dark:text-slate-100">autoquizproaigenerator2026@gmail.com</span>
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
