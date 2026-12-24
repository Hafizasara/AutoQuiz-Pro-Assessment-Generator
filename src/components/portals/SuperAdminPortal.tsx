import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Database,
  Download,
  Eye,
  FileText,
  GraduationCap,
  KeyRound,
  Lock,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  User,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import {
  buildAdminInviteNoticeBanner,
  isAdminPendingActivation,
} from '../../utils/adminInviteStatus';
import { useBackdropDismiss, useEscapeDismiss } from '../../utils/modalDismiss';
import {
  PLAN_CATALOG,
  resolveUniversityPlan,
  type AiPolicyConfig,
  type AiUsageLog,
  type Assessment,
  type AuditLog,
  type BackgroundJob,
  type BillingTransaction,
  type Course,
  type CustomPlanConfig,
  type EmailDeliveryLog,
  type IntegrationStatus,
  type LectureMaterial,
  type PlanId,
  type PlatformSettings,
  type QuestionItem,
  type QuizAttempt,
  type StripeCheckoutResult,
  type StripeConfigStatus,
  type StripeVerifySessionResult,
  type SupportTicket,
  type University,
  type UniversityApplication,
  type UniversityApplicationStatus,
  type UserProfile,
} from '../../types';
import { sanitizeSafePdfSrc, sanitizeSafeUrl } from '../../utils/xssProtection';
import { formatUtcToLocal } from '../../utils/localTime';
import { AreaTrendChart, BarChartCard } from '../Charts';
import { SuperAdminOpsModules } from './SuperAdminOpsModules';

export interface InitialAdminModalData {
  appId?: string;
  universityId: string;
  universityName: string;
  universityCode: string;
  planId: PlanId;
  contactName: string;
  officialEmail: string;
}

interface SuperAdminPortalProps {
  activeTab: string;
  onSelectTab: (tab: string) => void;
  universities: University[];
  applications: UniversityApplication[];
  users: UserProfile[];
  courses: Course[];
  materials: LectureMaterial[];
  questions: QuestionItem[];
  assessments: Assessment[];
  attempts: QuizAttempt[];
  billing: BillingTransaction[];
  auditLogs: AuditLog[];
  aiLogs: AiUsageLog[];
  aiPolicy: AiPolicyConfig;
  onUpdateAiPolicy: (policy: AiPolicyConfig) => void;
  tickets: SupportTicket[];
  onUpdateTicket: (ticketId: string, patch: Partial<SupportTicket>, replyText?: string) => void;
  integrations: IntegrationStatus[];
  emailLogs: EmailDeliveryLog[];
  onSendTestEmail: (recipient: string, subject: string, body: string) => Promise<void>;
  onTestIntegration: (
    integrationId: string
  ) => Promise<{ ok: boolean; message: string; status?: IntegrationStatus['status'] }>;
  jobs: BackgroundJob[];
  onRetryJob: (jobId: string) => void;
  platformSettings: PlatformSettings;
  onSavePlatformSettings: (next: PlatformSettings) => void;
  onApproveUniversityApp: (
    appId: string,
    planId: PlanId,
    initialAdminName?: string,
    initialAdminEmail?: string
  ) => Promise<{ ok: boolean; duplicate?: boolean; message?: string; university?: University }> | void;
  onCreateInitialAdmin?: (
    universityId: string,
    adminName: string,
    adminEmail: string,
    tempPassword?: string,
    permissions?: string[],
    isInitialAdmin?: boolean
  ) => Promise<{
    ok: boolean;
    initialPassword?: string;
    oneTimeToken?: string;
    tokenMask?: string;
    emailStatus?: string;
    emailDetail?: string;
    message?: string;
  }> | void;
  onResendAdminInvitation?: (admin: {
    uid: string;
    email: string;
    displayName: string;
    universityId: string;
  }) => Promise<{
    ok: boolean;
    oneTimeToken?: string;
    tokenMask?: string;
    expiresAt?: string;
    emailStatus?: string;
    emailDetail?: string;
    message?: string;
  }>;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info', title?: string) => void;
  currentUserEmail?: string;
  onRecordEmailLog?: (entry: EmailDeliveryLog) => void;
  onUpdateApplicationStatus: (appId: string, status: UniversityApplicationStatus, reviewNotes: string) => void;
  onRegisterUniversity: (payload: {
    name: string;
    code: string;
    officialEmail: string;
    website: string;
    location: string;
    planId: PlanId;
    adminName: string;
    adminEmail: string;
  }) => void;
  onUpdateUniversityInfo?: (
    uniId: string,
    payload: {
      name: string;
      code: string;
      logoText: string;
      officialEmail: string;
      website: string;
      location: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  onToggleUniversitySuspend: (uniId: string, reason: string) => void;
  onChangeUniversityPlan: (
    uniId: string,
    planId: PlanId,
    actionLabel: string,
    customPlanConfig?: CustomPlanConfig
  ) => void;
  stripeConfig?: StripeConfigStatus;
  onCreateStripeCheckout?: (
    uniId: string,
    planId: PlanId,
    currency: string,
    customAmount?: number
  ) => Promise<StripeCheckoutResult>;
  onVerifyStripeSession?: (sessionId: string) => Promise<StripeVerifySessionResult>;
  onToggleUserStatus: (uid: string) => void;
  onSeedFirestore?: () => Promise<void>;
  firestoreSyncing?: boolean;
  onSignOut?: () => void;
  isSignedIn: boolean;
}

export function SuperAdminPortal({
  activeTab,
  onSelectTab,
  universities,
  applications,
  users,
  courses,
  materials,
  questions,
  assessments,
  attempts,
  billing,
  auditLogs,
  aiLogs,
  aiPolicy,
  onUpdateAiPolicy,
  tickets,
  onUpdateTicket,
  integrations,
  emailLogs,
  onSendTestEmail,
  onTestIntegration,
  jobs,
  onRetryJob,
  platformSettings,
  onSavePlatformSettings,
  onApproveUniversityApp,
  onCreateInitialAdmin,
  onResendAdminInvitation,
  onShowToast,
  currentUserEmail,
  onRecordEmailLog,
  onUpdateApplicationStatus,
  onRegisterUniversity,
  onUpdateUniversityInfo,
  onToggleUniversitySuspend,
  onChangeUniversityPlan,
  stripeConfig,
  onCreateStripeCheckout,
  onVerifyStripeSession,
  onToggleUserStatus,
  onSeedFirestore,
  firestoreSyncing,
  onSignOut,
  isSignedIn,
}: SuperAdminPortalProps) {
  // Search & Filter states
  const [appSearch, setAppSearch] = useState('');
  const [appStatusFilter, setAppStatusFilter] = useState<string>('ALL');
  const [selectedApp, setSelectedApp] = useState<UniversityApplication | null>(applications[0] || null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [approvePlan, setApprovePlan] = useState<PlanId>('plan_study_hub');

  // Dedicated Initial Admin Provisioning Modal state
  const [initialAdminModal, setInitialAdminModal] = useState<InitialAdminModalData | null>(null);
  const [initialAdminForm, setInitialAdminForm] = useState({
    name: '',
    email: '',
    tempPassword: '',
    permAcademic: true,
    permApprovals: true,
    permDelegation: true,
  });
  const [copiedPass, setCopiedPass] = useState(false);
  const [isSubmittingAdmin, setIsSubmittingAdmin] = useState(false);
  const [approvingAppId, setApprovingAppId] = useState<string | null>(null);

  const [uniSearch, setUniSearch] = useState('');
  const [uniStatusFilter, setUniStatusFilter] = useState<string>('ALL');
  const [previewUniModal, setPreviewUniModal] = useState<University | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<University | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [showNewUniModal, setShowNewUniModal] = useState(false);
  const [newUni, setNewUni] = useState({
    name: '',
    code: '',
    officialEmail: '',
    website: '',
    location: '',
    planId: 'plan_all_inclusive' as PlanId,
    adminName: '',
    adminEmail: '',
  });
  const [editUniTarget, setEditUniTarget] = useState<University | null>(null);
  const [editUniForm, setEditUniForm] = useState({
    name: '',
    code: '',
    logoText: '',
    officialEmail: '',
    website: '',
    location: '',
  });
  const [syncEditLogoWithCode, setSyncEditLogoWithCode] = useState(true);
  const [editUniBusy, setEditUniBusy] = useState(false);
  const [editUniError, setEditUniError] = useState<string | null>(null);

  const openEditUniversityModal = (u: University) => {
    const isImageLogo =
      typeof u.logoText === 'string' &&
      (u.logoText.startsWith('data:image') || u.logoText.startsWith('http'));
    const normalizedCode = (u.code || '').trim().toUpperCase();
    const normalizedLogo = isImageLogo ? normalizedCode : (u.logoText || u.code || '').trim().toUpperCase();
    setEditUniTarget(u);
    setEditUniForm({
      name: u.name || '',
      code: normalizedCode,
      logoText: normalizedLogo,
      officialEmail: u.officialEmail || '',
      website: u.website || '',
      location: u.location || '',
    });
    setSyncEditLogoWithCode(normalizedLogo === normalizedCode);
    setEditUniError(null);
  };

  const [checkoutUniId, setCheckoutUniId] = useState(universities[0]?.id || '');
  const [checkoutPlanId, setCheckoutPlanId] = useState<PlanId>('plan_all_inclusive');
  const [checkoutCurrency, setCheckoutCurrency] = useState('USD');
  const [customCheckoutAmount, setCustomCheckoutAmount] = useState(999);
  const [checkoutMessage, setCheckoutMessage] = useState<string | null>(null);
  const [stripeBusy, setStripeBusy] = useState(false);
  const [stripeCheckoutUrl, setStripeCheckoutUrl] = useState<string | null>(null);
  const [stripeInvoiceNum, setStripeInvoiceNum] = useState<string | null>(null);
  const [stripeSessionId, setStripeSessionId] = useState<string | null>(null);
  const [stripeVerifying, setStripeVerifying] = useState(false);

  useEffect(() => {
    if (!stripeSessionId || !onVerifyStripeSession) return;
    let active = true;
    const runCheck = async () => {
      if (!active) return;
      const res = await onVerifyStripeSession(stripeSessionId);
      if (active && res.paid) {
        setStripeCheckoutUrl(null);
        setStripeSessionId(null);
        setCheckoutMessage(
          `Payment verified (${res.invoiceNumber || stripeInvoiceNum || 'paid'}). Tenant subscription is active.`
        );
      }
    };
    const onFocus = () => {
      void runCheck();
    };
    window.addEventListener('focus', onFocus);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runCheck();
      }
    }, 4500);
    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
      window.clearInterval(interval);
    };
  }, [stripeSessionId, onVerifyStripeSession, stripeInvoiceNum]);
  const [customModalUni, setCustomModalUni] = useState<University | null>(null);
  const [customConfigForm, setCustomConfigForm] = useState<CustomPlanConfig>({
    priceAmount: 999,
    cadenceLabel: 'per year',
    maxTeachers: 500,
    maxStudents: 15000,
    dailyAiRunsLimit: 10000,
    includesStudyHub: true,
    includesTeacherAISuite: true,
  });

  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [userUniFilter, setUserUniFilter] = useState('ALL');
  const [userSignInOrder, setUserSignInOrder] = useState<'latest' | 'earliest'>('latest');
  const [detailUser, setDetailUser] = useState<UserProfile | null>(null);

  useEscapeDismiss(Boolean(detailUser), () => setDetailUser(null));
  const initialAdminBackdrop = useBackdropDismiss(() => setInitialAdminModal(null));
  const previewUniBackdrop = useBackdropDismiss(() => setPreviewUniModal(null));
  const suspendTargetBackdrop = useBackdropDismiss(() => setSuspendTarget(null));
  const newUniBackdrop = useBackdropDismiss(() => setShowNewUniModal(false));
  const editUniBackdrop = useBackdropDismiss(() => setEditUniTarget(null));
  const customModalUniBackdrop = useBackdropDismiss(() => setCustomModalUni(null));
  const addAdminBackdrop = useBackdropDismiss(() => setShowAddAdminModal(false));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInitialAdminModal(null);
        setPreviewUniModal(null);
        setSuspendTarget(null);
        setShowNewUniModal(false);
        setEditUniTarget(null);
        setCustomModalUni(null);
        setShowAddAdminModal(false);
        setDetailUser(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Authorized Admins tab: Add University Admin Modal state
  const [showAddAdminModal, setShowAddAdminModal] = useState(false);
  const [addAdminForm, setAddAdminForm] = useState({
    universityId: universities[0]?.id || '',
    displayName: '',
    email: '',
    isInitial: false,
    permAcademic: true,
    permApprovals: true,
    permDelegation: true,
  });
  const [addAdminBusy, setAddAdminBusy] = useState(false);
  const [resendingAdminUid, setResendingAdminUid] = useState<string | null>(null);
  const [lastProvisionedAdminNotice, setLastProvisionedAdminNotice] = useState<{
    name: string;
    email: string;
    universityName: string;
    initialPassword: string;
    emailStatus: string;
    emailDetail?: string;
  } | null>(null);

  const activeUnis = universities.filter((u) => u.status === 'active').length;
  const pendingApps = applications.filter((a) => a.status === 'Pending' || a.status === 'Under Review').length;
  const totalTeachers = universities.reduce((acc, u) => acc + (u.teacherCount || 0), 0);
  const totalStudents = universities.reduce((acc, u) => acc + (u.studentCount || 0), 0);
  const totalAiToday = universities.reduce((acc, u) => acc + u.aiRequestsToday, 0);

  const filteredApps = applications.filter((a) => {
    const matchesSearch =
      a.universityName.toLowerCase().includes(appSearch.toLowerCase()) ||
      a.id.toLowerCase().includes(appSearch.toLowerCase());
    const matchesStatus = appStatusFilter === 'ALL' || a.status === appStatusFilter;
    return matchesSearch && matchesStatus;
  });

  const filteredUnis = universities.filter((u) => {
    const matchesSearch =
      u.name.toLowerCase().includes(uniSearch.toLowerCase()) ||
      u.code.toLowerCase().includes(uniSearch.toLowerCase());
    const matchesStatus = uniStatusFilter === 'ALL' || u.status === uniStatusFilter;
    return matchesSearch && matchesStatus;
  });

  const parseSignInEpoch = (raw?: string): number => {
    if (!raw) return 0;
    const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
    const ms = Date.parse(normalized);
    return Number.isNaN(ms) ? 0 : ms;
  };

  const filteredUsers = users
    .filter((u) => {
      const matchesSearch =
        u.displayName.toLowerCase().includes(userSearch.toLowerCase()) ||
        u.email.toLowerCase().includes(userSearch.toLowerCase()) ||
        u.uid.toLowerCase().includes(userSearch.toLowerCase());
      const matchesRole = userRoleFilter === 'ALL' || u.role === userRoleFilter;
      const matchesUni = userUniFilter === 'ALL' || u.universityId === userUniFilter;
      return matchesSearch && matchesRole && matchesUni;
    })
    .sort((a, b) => {
      const aTime = parseSignInEpoch(a.lastLogin);
      const bTime = parseSignInEpoch(b.lastLogin);
      if (aTime === 0 && bTime === 0) {
        return parseSignInEpoch(b.createdAt) - parseSignInEpoch(a.createdAt);
      }
      if (aTime === 0) return 1;
      if (bTime === 0) return -1;
      return userSignInOrder === 'latest' ? bTime - aTime : aTime - bTime;
    });

  const expiringUnis = universities.filter(
    (u) => u.subscriptionStatus === 'expiring_soon' || u.subscriptionStatus === 'expired'
  );

  const triggerToast = (
    msg: string,
    type: 'success' | 'warning' | 'error' | 'info' = 'info',
    title?: string
  ) => {
    if (onShowToast) {
      onShowToast(msg, type, title);
    }
  };

  const generateTempPassword = (code: string) => {
    const cleanCode = (code || 'UNI').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase();
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#&*';
    const bytes = new Uint32Array(8);
    window.crypto.getRandomValues(bytes);
    let suffix = '';
    for (let i = 0; i < 8; i++) {
      suffix += chars[bytes[i] % chars.length];
    }
    return `Aq${cleanCode}!${suffix}`;
  };

  const openInitialAdminModalForApp = (app: UniversityApplication, existingUni?: University) => {
    const code =
      existingUni?.code ||
      app.universityName
        .split(/\s+/)
        .map((w) => w[0])
        .join('')
        .slice(0, 5)
        .toUpperCase();
    const defaultPass = generateTempPassword(code);

    setInitialAdminForm({
      name: app.contactName || '',
      email: app.officialEmail || '',
      tempPassword: defaultPass,
      permAcademic: true,
      permApprovals: true,
      permDelegation: true,
    });

    setInitialAdminModal({
      appId: app.id,
      universityId: existingUni?.id || `uni_${code.toLowerCase()}`,
      universityName: existingUni?.name || app.universityName,
      universityCode: code,
      planId: existingUni?.subscriptionTier || app.requestedPlan,
      contactName: app.contactName || '',
      officialEmail: app.officialEmail || '',
    });
  };

  const handleApproveClick = async (app: UniversityApplication) => {
    if (approvingAppId === app.id) return;

    // Check if application is already approved or matching university already exists
    const matchingUni = universities.find(
      (u) =>
        u.name.trim().toLowerCase() === app.universityName.trim().toLowerCase() ||
        u.officialEmail.trim().toLowerCase() === app.officialEmail.trim().toLowerCase() ||
        (app.proposedDomain && u.website.toLowerCase().includes(app.proposedDomain.toLowerCase()))
    );

    if (app.status === 'Approved' || matchingUni) {
      triggerToast(
        `Duplicate Approval Blocked: "${app.universityName}" is already approved and registered on AutoQuiz Pro (${matchingUni?.code || 'Active'}). Multiple approvals are prevented.`,
        'warning',
        'Duplicate Approval Blocked'
      );
      return;
    }

    setApprovingAppId(app.id);
    try {
      const res = await onApproveUniversityApp(app.id, approvePlan);
      const approvedUni =
        res && typeof res === 'object' && 'university' in res && res.university
          ? res.university
          : universities.find((u) => u.name.trim().toLowerCase() === app.universityName.trim().toLowerCase());

      triggerToast(
        `"${app.universityName}" has been successfully approved!`,
        'success',
        'Institution Approved'
      );

      openInitialAdminModalForApp(app, approvedUni);
    } catch {
      triggerToast('Failed to approve institution. Please try again.', 'error', 'Error');
    } finally {
      setApprovingAppId(null);
    }
  };

  const handleCreateInitialAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!initialAdminModal) return;
    if (!initialAdminForm.name.trim() || !initialAdminForm.email.includes('@')) {
      triggerToast('Please provide a valid administrator name and official email address.', 'error', 'Validation Error');
      return;
    }

    setIsSubmittingAdmin(true);
    try {
      const perms: string[] = [];
      if (initialAdminForm.permAcademic) perms.push('academic_structure');
      if (initialAdminForm.permApprovals) perms.push('user_approvals');
      if (initialAdminForm.permDelegation) perms.push('admin_delegation');

      if (onCreateInitialAdmin) {
        const res = await onCreateInitialAdmin(
          initialAdminModal.universityId,
          initialAdminForm.name.trim(),
          initialAdminForm.email.trim(),
          initialAdminForm.tempPassword,
          perms,
          true
        );
        if (res && res.ok === false) {
          setIsSubmittingAdmin(false);
          return;
        }
        if (res && (res.oneTimeToken || res.initialPassword || res.tokenMask)) {
          setLastProvisionedAdminNotice({
            name: initialAdminForm.name.trim(),
            email: initialAdminForm.email.trim(),
            universityName: initialAdminModal.universityName,
            initialPassword: res.oneTimeToken || res.tokenMask || res.initialPassword || 'Pending Dispatch',
            emailStatus: res.emailStatus || 'queued',
            emailDetail: res.emailDetail,
          });
        }
      }

      setInitialAdminModal(null);
    } catch {
      triggerToast('Failed to create initial administrator.', 'error');
    } finally {
      setIsSubmittingAdmin(false);
    }
  };

  const renderInitialAdminModal = () => {
    if (!initialAdminModal) return null;

    return (
      <div
        {...initialAdminBackdrop}
        className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      >
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-6 sm:p-7 max-w-lg w-full space-y-5 shadow-2xl animate-in zoom-in-95 duration-200">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300">
                    Institution Approved ✓
                  </span>
                  <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Step 2 of Onboarding</span>
                </div>
                <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">
                  Create Initial University Administrator
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setInitialAdminModal(null)}
              className="text-slate-400 hover:text-[#0F172A] dark:hover:text-white p-1 rounded-lg cursor-pointer"
              title="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#0F172A] dark:text-slate-100">{initialAdminModal.universityName}</span>
              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 text-[#0F172A] dark:text-slate-100 font-semibold">
                {initialAdminModal.universityCode}
              </span>
            </div>
            <div className="text-[#64748B] dark:text-slate-400 flex items-center justify-between text-[11px]">
              <span>Plan: {PLAN_CATALOG[initialAdminModal.planId]?.name || 'Management + Study Hub'}</span>
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Seat 1 of 5 Delegated</span>
            </div>
          </div>

          <form onSubmit={handleCreateInitialAdminSubmit} className="space-y-4">
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                  Administrator Full Name *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="text"
                    value={initialAdminForm.name}
                    onChange={(e) => setInitialAdminForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Prof. Nadia Qureshi"
                    className="w-full h-9 pl-9 pr-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                  Official Administrator Email *
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="email"
                    value={initialAdminForm.email}
                    onChange={(e) => setInitialAdminForm((p) => ({ ...p, email: e.target.value }))}
                    placeholder="e.g. provost@gse.edu.pk"
                    className="w-full h-9 pl-9 pr-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-900 dark:text-indigo-200">
                  <KeyRound className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400 shrink-0" />
                  <span>One-Time Invitation Code Verification</span>
                </div>
                <p className="text-[11px] text-indigo-900/80 dark:text-indigo-200/80 leading-relaxed">
                  A globally unique, one-time 8-character Invitation Code will be securely generated and dispatched to the administrator's official email address. On first sign-in, the administrator will enter their email and invitation code on the <strong>Invitation Code</strong> tab to activate their portal and set their permanent password.
                </p>
              </div>

              <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                <span className="block text-[11px] font-semibold text-[#0F172A] dark:text-slate-100 mb-2">
                  Initial Administrative Permissions Granted:
                </span>
                <div className="space-y-1.5 text-xs text-[#0F172A] dark:text-slate-100">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={initialAdminForm.permAcademic}
                      onChange={(e) => setInitialAdminForm((p) => ({ ...p, permAcademic: e.target.checked }))}
                      className="rounded text-[#4F46E5] dark:text-indigo-400 focus:ring-[#4F46E5]"
                    />
                    <span>Manage Academic Structure (Departments, Programs, Courses)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={initialAdminForm.permApprovals}
                      onChange={(e) => setInitialAdminForm((p) => ({ ...p, permApprovals: e.target.checked }))}
                      className="rounded text-[#4F46E5] dark:text-indigo-400 focus:ring-[#4F46E5]"
                    />
                    <span>Review Faculty Approvals &amp; Student Intake Applications</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={initialAdminForm.permDelegation}
                      onChange={(e) => setInitialAdminForm((p) => ({ ...p, permDelegation: e.target.checked }))}
                      className="rounded text-[#4F46E5] dark:text-indigo-400 focus:ring-[#4F46E5]"
                    />
                    <span>Delegate Campus Administrator Roles (Up to 5 total admins)</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E2E8F0] dark:border-slate-800">
              <button
                type="button"
                onClick={() => setInitialAdminModal(null)}
                className="px-4 py-2 text-xs font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Skip / Provision Later
              </button>
              <button
                type="submit"
                disabled={isSubmittingAdmin}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer flex items-center gap-1.5 shadow-xs"
              >
                {isSubmittingAdmin ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Provisioning...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Create Initial Administrator</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  };

  // 1. OVERVIEW & ANALYTICS
  if (activeTab === 'overview') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Platform Overview &amp; Governance</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400 mt-0.5">
              Multi-tenant institutions, subscription revenue health, and Gemini AI operations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {isSignedIn && onSeedFirestore && (
              <button
                onClick={onSeedFirestore}
                disabled={firestoreSyncing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                <Database className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                <span>{firestoreSyncing ? 'Syncing Supabase...' : 'Sync Workspace to Supabase'}</span>
              </button>
            )}
            <button
              onClick={() => onSelectTab('applications')}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg transition-colors cursor-pointer"
            >
              Review Applications ({pendingApps})
            </button>
          </div>
        </div>

        {/* 4-column KPI Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Active Universities</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {activeUnis} / {universities.length}
            </div>
            <div className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">{pendingApps} onboarding applications pending</div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Institutional Members</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {(totalTeachers + totalStudents).toLocaleString()}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              {totalTeachers} Faculty · {totalStudents.toLocaleString()} Students
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Billing Volume (Recorded)</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {billing
                .filter((b) => b.status === 'paid')
                .reduce((sum, b) => sum + b.amount, 0)
                .toLocaleString()}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">USD across {billing.length} invoices</div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">AI Generations Today</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-2">
              {totalAiToday.toLocaleString()}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              Gemini Flash · {aiLogs.filter((l) => l.success).length}/{aiLogs.length} recent calls nominal
            </div>
          </div>
        </div>

        {/* 8/4 or 6/6 Bento Analytics */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6">
            <AreaTrendChart
              title="AI Assessment & Study Hub Activity"
              subtitle="6-day recorded AI requests across verified institutions"
              color="#4F46E5"
              points={Array.from({ length: 6 }, (_, offset) => {
                const d = new Date();
                d.setUTCHours(0, 0, 0, 0);
                d.setUTCDate(d.getUTCDate() - (5 - offset));
                const isoPrefix = d.toISOString().slice(0, 10);
                const loggedForDay = aiLogs.filter((l) => String(l.createdAt || '').startsWith(isoPrefix)).length;
                const isToday = offset === 5;
                const label = isToday
                  ? 'Today'
                  : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
                return {
                  label,
                  value: isToday ? Math.max(totalAiToday, loggedForDay) : loggedForDay,
                };
              })}
            />
          </div>
          <div className="lg:col-span-6">
            <BarChartCard
              title="AI Requests Today by University"
              subtitle="Hover bars for institution quota usage"
              color="#0F172A"
              emptyLabel="No verified universities recorded yet."
              data={universities.map((u) => ({
                label: u.code,
                value: u.aiRequestsToday,
                secondary: `Quota ${u.aiDailyQuota}`,
              }))}
            />
          </div>
        </div>

        {/* Subscription Summary & Recent Audit Activity */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Subscription Tier Mix</h3>
              <button
                onClick={() => onSelectTab('subscriptions')}
                className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Manage Billing
              </button>
            </div>
            <div className="space-y-3">
              {(Object.keys(PLAN_CATALOG) as PlanId[]).map((pid) => {
                const count = universities.filter((u) => u.subscriptionTier === pid).length;
                return (
                  <div
                    key={pid}
                    className="flex items-center justify-between py-2.5 border-b border-[#E2E8F0] dark:border-slate-800 last:border-b-0 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100">{PLAN_CATALOG[pid].name}</div>
                      <div className="text-[#64748B] dark:text-slate-400">
                        {PLAN_CATALOG[pid].isCustom
                          ? `Custom quote ($${PLAN_CATALOG[pid].priceAmount.toLocaleString()}+ base)`
                          : `$${PLAN_CATALOG[pid].priceAmount.toLocaleString()} ${PLAN_CATALOG[pid].cadenceLabel}`}
                      </div>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100">{count} tenant(s)</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100 mb-4">Recent Platform Audit Trail</h3>
            <div className="space-y-2.5">
              {auditLogs.slice(0, 5).map((log) => (
                <div
                  key={log.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2.5 border-b border-[#E2E8F0] dark:border-slate-800 last:border-b-0 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-[#4F46E5] dark:text-indigo-400">{log.action}</span>
                    <span className="text-[#64748B] dark:text-slate-400 mx-2">·</span>
                    <span className="text-[#0F172A] dark:text-slate-100">{log.details}</span>
                  </div>
                  <div className="font-mono text-[11px] text-[#64748B] dark:text-slate-400 shrink-0">{formatUtcToLocal(log.createdAt)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. UNIVERSITY APPLICATIONS
  if (activeTab === 'applications') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">University Applications</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Verify institutional charter documentation and onboard the initial University Admin.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={appSearch}
                onChange={(e) => setAppSearch(e.target.value)}
                placeholder="Search university or ID..."
                className="h-9 pl-9 pr-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
              />
            </div>
            <select
              value={appStatusFilter}
              onChange={(e) => setAppStatusFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Under Review">Under Review</option>
              <option value="Needs More Information">Needs More Information</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Application</th>
                    <th className="py-3 px-4 font-semibold">Contact &amp; Location</th>
                    <th className="py-3 px-4 font-semibold">Plan</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                  {filteredApps.map((app) => {
                    const matchingUni = universities.find(
                      (u) =>
                        u.name.trim().toLowerCase() === app.universityName.trim().toLowerCase() ||
                        u.officialEmail.trim().toLowerCase() === app.officialEmail.trim().toLowerCase() ||
                        (app.proposedDomain && u.website.toLowerCase().includes(app.proposedDomain.toLowerCase()))
                    );
                    const isAppApproved = app.status === 'Approved' || Boolean(matchingUni);

                    return (
                      <tr
                        key={app.id}
                        onClick={() => {
                          setSelectedApp(app);
                          setReviewNotes(app.reviewNotes || '');
                          setApprovePlan(app.requestedPlan);
                        }}
                        className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors ${
                          selectedApp?.id === app.id ? 'bg-indigo-50/50' : ''
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#0F172A] dark:text-slate-100">{app.universityName}</div>
                          <div className="font-mono text-[11px] text-[#64748B] dark:text-slate-400">{app.id} · {app.createdAt}</div>
                        </td>
                        <td className="py-3 px-4 text-[#64748B] dark:text-slate-400">
                          <div className="text-[#0F172A] dark:text-slate-100">{app.contactName}</div>
                          <div>{app.officialEmail}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-[#0F172A] dark:text-slate-100">
                          {PLAN_CATALOG[app.requestedPlan]?.priceAmount?.toLocaleString() || app.requestedPlan}
                        </td>
                        <td className="py-3 px-4 font-semibold">
                          {isAppApproved ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Approved</span>
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                app.status === 'Rejected'
                                  ? 'bg-red-50 dark:bg-red-950/45 text-red-700 dark:text-red-400 border-red-200 dark:border-red-800/70'
                                  : app.status === 'Needs More Information'
                                  ? 'bg-amber-50 dark:bg-amber-950/45 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800/70'
                                  : 'bg-indigo-50 dark:bg-indigo-950/50 text-[#4F46E5] dark:text-indigo-400 border-indigo-200 dark:border-indigo-800/70'
                              }`}
                            >
                              {app.status}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredApps.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-[#64748B] dark:text-slate-400">
                        No applications match the active filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            {selectedApp ? (
              <div className="space-y-4">
                <div>
                  <div className="text-xs font-mono text-[#64748B] dark:text-slate-400">{selectedApp.id} · {selectedApp.status}</div>
                  <h3 className="text-lg font-bold text-[#0F172A] dark:text-slate-100 mt-1">{selectedApp.universityName}</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
                    {selectedApp.location} · {selectedApp.website}
                  </p>
                </div>

                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-xs space-y-1.5">
                  <div className="font-semibold text-[#0F172A] dark:text-slate-100">Evidence &amp; Domain Verification</div>
                  <p className="text-[#64748B] dark:text-slate-400 leading-relaxed">{selectedApp.evidenceSummary}</p>
                </div>

                {(() => {
                  const safeCharterPdf = sanitizeSafePdfSrc(selectedApp.charterPdfUrl);
                  if (!safeCharterPdf) return null;
                  return (
                    <div className="space-y-2 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                      <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                        <span>Charter PDF ({selectedApp.charterPdfName || 'charter.pdf'})</span>
                        <a
                          href={safeCharterPdf}
                          download={selectedApp.charterPdfName || 'charter.pdf'}
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 rounded-md hover:bg-indigo-100"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download PDF</span>
                        </a>
                      </div>
                      <iframe
                        src={safeCharterPdf}
                        className="w-full h-72 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-slate-900"
                        title="Charter PDF Preview"
                      />
                    </div>
                  );
                })()}

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Internal Review Notes</label>
                  <textarea
                    rows={2}
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    className="w-full p-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateApplicationStatus(selectedApp.id, 'Under Review', reviewNotes);
                      triggerToast(`Application for "${selectedApp.universityName}" marked as Under Review.`, 'info', 'Status Updated');
                    }}
                    className="px-3 py-1.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Mark Under Review
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateApplicationStatus(selectedApp.id, 'Needs More Information', reviewNotes);
                      triggerToast(`Evidence requested for "${selectedApp.universityName}".`, 'warning', 'Evidence Requested');
                    }}
                    className="px-3 py-1.5 text-xs font-semibold border border-amber-300 text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/45 rounded-lg cursor-pointer"
                  >
                    Request Evidence
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateApplicationStatus(selectedApp.id, 'Rejected', reviewNotes);
                      triggerToast(`Application for "${selectedApp.universityName}" has been rejected.`, 'error', 'Application Rejected');
                    }}
                    className="px-3 py-1.5 text-xs font-semibold border border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/45 rounded-lg cursor-pointer"
                  >
                    Reject
                  </button>
                </div>

                {/* Institution Approval & Admin Setup Card */}
                {(() => {
                  const matchingUni = universities.find(
                    (u) =>
                      u.name.trim().toLowerCase() === selectedApp.universityName.trim().toLowerCase() ||
                      u.officialEmail.trim().toLowerCase() === selectedApp.officialEmail.trim().toLowerCase() ||
                      (selectedApp.proposedDomain && u.website.toLowerCase().includes(selectedApp.proposedDomain.toLowerCase()))
                  );
                  const isAlreadyApproved = selectedApp.status === 'Approved' || Boolean(matchingUni);

                  if (isAlreadyApproved) {
                    return (
                      <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 space-y-3">
                        <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold text-xs">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>Institution Approved &amp; Registered</span>
                        </div>
                        <p className="text-xs text-emerald-950 leading-relaxed">
                          <strong>{matchingUni ? matchingUni.name : selectedApp.universityName}</strong> is registered on AutoQuiz Pro (Code: <span className="font-mono font-bold">{matchingUni?.code || 'GSE'}</span>, Tier: {PLAN_CATALOG[matchingUni?.subscriptionTier || selectedApp.requestedPlan]?.name || selectedApp.requestedPlan}).
                        </p>
                        <div className="text-[11px] text-emerald-900 dark:text-emerald-200 bg-white/80 p-2.5 rounded-lg border border-emerald-200/80 flex items-start gap-2">
                          <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>
                            <strong>Duplicate Approval Protected:</strong> This university is already part of the multi-tenant registry. Re-approving will not create duplicate institutional records.
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => openInitialAdminModalForApp(selectedApp, matchingUni)}
                            className="px-3 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer inline-flex items-center gap-1.5 shadow-xs"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Create / Manage Initial Admin</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectTab('universities')}
                            className="px-3 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                          >
                            View in Registered Universities
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className="pt-4 border-t border-[#E2E8F0] dark:border-slate-800 space-y-3.5">
                      <div>
                        <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100">Institution Onboarding Approval</div>
                        <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                          Approve this institution to establish its tenant environment and immediately open the screen to provision its primary University Administrator.
                        </p>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Assigned Subscription Plan</label>
                        <select
                          value={approvePlan}
                          onChange={(e) => setApprovePlan(e.target.value as PlanId)}
                          className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                        >
                          <option value="plan_management">$99 / mo — University Management</option>
                          <option value="plan_study_hub">$199 / sem — Management + Study Hub</option>
                          <option value="plan_all_inclusive">$499 / yr — All-Inclusive Suite</option>
                          <option value="plan_custom">Custom Enterprise — Tailored Seats &amp; AI</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        disabled={approvingAppId === selectedApp.id}
                        onClick={() => handleApproveClick(selectedApp)}
                        className="w-full py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-2 shadow-xs"
                      >
                        {approvingAppId === selectedApp.id ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Approving Institution...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Approve Institution &amp; Open Admin Setup</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="text-xs text-[#64748B] dark:text-slate-400 py-10 text-center">Select an application to inspect.</div>
            )}
          </div>
        </div>
        {renderInitialAdminModal()}
      </div>
    );
  }

  // 3. UNIVERSITIES
  if (activeTab === 'universities') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Registered Universities</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Inspect institution footprints, active admin seat limits, and suspension governance.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={uniSearch}
              onChange={(e) => setUniSearch(e.target.value)}
              placeholder="Search name or code..."
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
            <select
              value={uniStatusFilter}
              onChange={(e) => setUniStatusFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
            <button
              onClick={() => setShowNewUniModal(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Register University</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredUnis.map((u) => (
            <div key={u.id} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="min-w-[2.5rem] h-10 px-2 rounded-lg bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-amber-300 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                      {u.logoText}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-[#0F172A] dark:text-slate-100 leading-snug">{u.name}</h3>
                      <div className="text-xs text-[#64748B] dark:text-slate-400">
                        {u.code} · {u.location}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      u.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {u.status === 'active' ? 'Active' : 'Suspended'}
                  </span>
                </div>

                {u.suspensionReason && u.status === 'suspended' && (
                  <div className="mt-3 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-xs text-red-800 dark:text-red-300">
                    Reason: {u.suspensionReason}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 mt-4 pt-4 border-t border-[#E2E8F0] dark:border-slate-800 text-center">
                  <div>
                    <div className="font-mono font-bold text-sm tabular-nums text-[#0F172A] dark:text-slate-100">
                      {users.filter((usr) => usr.universityId === u.id && usr.role === 'university_admin' && usr.status === 'active').length}/5
                    </div>
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Admins</div>
                  </div>
                  <div>
                    <div className="font-mono font-bold text-sm tabular-nums text-[#0F172A] dark:text-slate-100">
                      {u.teacherCount || 0}
                    </div>
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Teachers</div>
                  </div>
                  <div>
                    <div className="font-mono font-bold text-sm tabular-nums text-[#0F172A] dark:text-slate-100">
                      {u.studentCount || 0}
                    </div>
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Students</div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-slate-800 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[#64748B] dark:text-slate-400">Plan</span>
                    <span className="font-semibold text-[#0F172A] dark:text-slate-100">{PLAN_CATALOG[u.subscriptionTier].name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#64748B] dark:text-slate-400">Expires</span>
                    <span className="font-mono tabular-nums text-[#0F172A] dark:text-slate-100">{u.endDate}</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {onUpdateUniversityInfo && (
                    <button
                      type="button"
                      onClick={() => openEditUniversityModal(u)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#0F172A] dark:text-slate-200 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit Info</span>
                    </button>
                  )}
                  <button
                    onClick={() => onSelectTab('subscriptions')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>Manage Plan</span>
                  </button>
                  {u.charterPdfUrl && (
                    <button
                      type="button"
                      onClick={() => setPreviewUniModal(u)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 rounded-lg shadow-2xs hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Charter PDF</span>
                    </button>
                  )}
                </div>
                {u.status === 'active' ? (
                  <button
                    onClick={() => {
                      setSuspendTarget(u);
                      setSuspendReason('');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 hover:bg-red-100 dark:hover:bg-red-900/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                  >
                    <UserX className="w-3.5 h-3.5" />
                    <span>Suspend</span>
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      onToggleUniversitySuspend(u.id, 'Reactivated by Super Admin');
                      triggerToast(`Institution "${u.name}" has been reactivated.`, 'success', 'Institution Reactivated');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Reactivate</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {previewUniModal && (() => {
          const safeUniPdf = sanitizeSafePdfSrc(previewUniModal.charterPdfUrl);
          if (!safeUniPdf) return null;
          return (
            <div
              {...previewUniBackdrop}
              className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 max-w-2xl w-full space-y-4 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">
                      Charter &amp; Verification Letter — {previewUniModal.name} ({previewUniModal.code})
                    </h3>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                      {previewUniModal.charterPdfName || 'charter.pdf'} ({previewUniModal.charterPdfSize ? (previewUniModal.charterPdfSize / (1024 * 1024)).toFixed(2) + ' MB' : ''})
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={safeUniPdf}
                      download={previewUniModal.charterPdfName || 'charter.pdf'}
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download PDF</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => setPreviewUniModal(null)}
                      className="p-1.5 text-[#64748B] hover:text-[#0F172A] dark:hover:text-white rounded-md cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <iframe
                  src={safeUniPdf}
                  className="w-full h-96 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-slate-900"
                  title="Approved University Charter PDF Preview"
                />
              </div>
            </div>
          );
        })()}

        {/* Suspend Reason Modal */}
        {suspendTarget && (
          <div
            {...suspendTargetBackdrop}
            className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 max-w-md w-full space-y-4">
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Suspend {suspendTarget.name}</h3>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Academic records are preserved during suspension. An audit reason is required.
              </p>
              <textarea
                rows={3}
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="Enter mandatory suspension reason..."
                className="w-full p-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSuspendTarget(null)}
                  className="px-3.5 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!suspendReason.trim()) return;
                    onToggleUniversitySuspend(suspendTarget.id, suspendReason.trim());
                    triggerToast(`Institution "${suspendTarget.name}" has been suspended.`, 'warning', 'Institution Suspended');
                    setSuspendTarget(null);
                  }}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                >
                  Confirm Suspension
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Register University Modal */}
        {showNewUniModal && (
          <div
            {...newUniBackdrop}
            className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                // Check duplicate before registering
                const duplicate = universities.find(
                  (u) =>
                    u.name.trim().toLowerCase() === newUni.name.trim().toLowerCase() ||
                    u.code.trim().toUpperCase() === newUni.code.trim().toUpperCase() ||
                    u.officialEmail.trim().toLowerCase() === newUni.officialEmail.trim().toLowerCase()
                );
                if (duplicate) {
                  triggerToast(
                    `Duplicate Registration Blocked: Institution with name "${newUni.name}" or code "${newUni.code}" already exists.`,
                    'warning',
                    'Duplicate Blocked'
                  );
                  return;
                }
                onRegisterUniversity(newUni);
                setShowNewUniModal(false);
                setNewUni({
                  name: '',
                  code: '',
                  officialEmail: '',
                  website: '',
                  location: '',
                  planId: 'plan_all_inclusive',
                  adminName: '',
                  adminEmail: '',
                });
              }}
              className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 max-w-lg w-full space-y-3"
            >
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Register New University &amp; Initial Admin</h3>
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  placeholder="University Name"
                  value={newUni.name}
                  onChange={(e) => setNewUni({ ...newUni, name: e.target.value })}
                  className="h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
                <input
                  required
                  placeholder="Short Code (e.g. UET)"
                  value={newUni.code}
                  onChange={(e) => setNewUni({ ...newUni, code: e.target.value.toUpperCase() })}
                  className="h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
                <input
                  required
                  type="email"
                  placeholder="Official Email"
                  value={newUni.officialEmail}
                  onChange={(e) => setNewUni({ ...newUni, officialEmail: e.target.value })}
                  className="h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
                <input
                  placeholder="Location"
                  value={newUni.location}
                  onChange={(e) => setNewUni({ ...newUni, location: e.target.value })}
                  className="h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
                <input
                  required
                  placeholder="Initial Admin Name"
                  value={newUni.adminName}
                  onChange={(e) => setNewUni({ ...newUni, adminName: e.target.value })}
                  className="h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
                <input
                  required
                  type="email"
                  placeholder="Initial Admin Email"
                  value={newUni.adminEmail}
                  onChange={(e) => setNewUni({ ...newUni, adminEmail: e.target.value })}
                  className="h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <select
                value={newUni.planId}
                onChange={(e) => setNewUni({ ...newUni, planId: e.target.value as PlanId })}
                className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="plan_management">$99 / mo — University Management</option>
                <option value="plan_study_hub">$199 / semester — Management + Study Hub</option>
                <option value="plan_all_inclusive">$499 / year — All-Inclusive Suite</option>
                <option value="plan_custom">Custom Enterprise — Tailored Seats &amp; AI</option>
              </select>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewUniModal(false)}
                  className="px-3.5 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] rounded-lg cursor-pointer"
                >
                  Create Tenant
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Edit University Basic Information Modal */}
        {editUniTarget && onUpdateUniversityInfo && (
          <div
            {...editUniBackdrop}
            className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setEditUniError(null);
                const cleanName = editUniForm.name.trim();
                const cleanCode = editUniForm.code.trim().toUpperCase();
                const cleanLogo = (editUniForm.logoText.trim() || cleanCode).toUpperCase();
                const cleanEmail = editUniForm.officialEmail.trim();
                const cleanWebsite = editUniForm.website.trim();
                const cleanLocation = editUniForm.location.trim();

                if (cleanName.length < 2 || cleanName.length > 160) {
                  setEditUniError('Registered name must be between 2 and 160 characters.');
                  return;
                }
                if (cleanCode.length < 2 || cleanCode.length > 16 || !/^[A-Z0-9-]+$/.test(cleanCode)) {
                  setEditUniError('Short name / code must be 2–16 characters (letters, numbers, or hyphens only).');
                  return;
                }
                if (cleanLogo.length < 1 || cleanLogo.length > 16) {
                  setEditUniError('Badge short text must be between 1 and 16 characters.');
                  return;
                }
                if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
                  setEditUniError('Please enter a valid official email address.');
                  return;
                }
                if (cleanWebsite) {
                  try {
                    const parsed = new URL(cleanWebsite);
                    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                      setEditUniError('Website URL must start with http:// or https://.');
                      return;
                    }
                  } catch {
                    setEditUniError('Please enter a valid website URL (including https://).');
                    return;
                  }
                }

                const duplicate = universities.find(
                  (u) =>
                    u.id !== editUniTarget.id &&
                    ((u.name || '').trim().toLowerCase() === cleanName.toLowerCase() ||
                      (u.code || '').trim().toUpperCase() === cleanCode ||
                      (u.officialEmail || '').trim().toLowerCase() === cleanEmail.toLowerCase())
                );
                if (duplicate) {
                  setEditUniError(
                    `Another institution ("${duplicate.name}", ${duplicate.code}) already uses this name, short code, or official email.`
                  );
                  return;
                }

                setEditUniBusy(true);
                try {
                  const res = await onUpdateUniversityInfo(editUniTarget.id, {
                    name: cleanName,
                    code: cleanCode,
                    logoText: cleanLogo,
                    officialEmail: cleanEmail,
                    website: cleanWebsite,
                    location: cleanLocation,
                  });
                  if (!res.ok) {
                    setEditUniError(res.error || 'Could not save university information.');
                    return;
                  }
                  setEditUniTarget(null);
                } finally {
                  setEditUniBusy(false);
                }
              }}
              className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 max-w-lg w-full space-y-4 shadow-xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">
                    Edit University Information
                  </h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                    Update registered name, short code, badge label, and contact details. Updates apply across all portals.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditUniTarget(null)}
                  aria-label="Close edit university modal"
                  className="p-1.5 text-[#64748B] hover:text-[#0F172A] dark:hover:text-white rounded-md cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {editUniError && (
                <div className="flex items-start gap-2 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{editUniError}</span>
                </div>
              )}

              <div className="flex items-center gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700/70">
                <div className="min-w-[2.75rem] h-10 px-2.5 rounded-lg bg-[#0F172A] dark:bg-slate-900 border border-slate-700 text-amber-300 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                  {(editUniForm.logoText || editUniForm.code || 'UNI').toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 truncate">
                    {editUniForm.name || 'University Name'}
                  </div>
                  <div className="text-xs text-[#64748B] dark:text-slate-400 truncate">
                    {(editUniForm.code || 'CODE').toUpperCase()} · {editUniForm.location || 'Location'}
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-slate-400 mb-1">
                    Registered Name *
                  </label>
                  <input
                    required
                    value={editUniForm.name}
                    onChange={(e) => setEditUniForm({ ...editUniForm, name: e.target.value })}
                    placeholder="e.g. Punjab Tianjin University of Technology"
                    className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-slate-400 mb-1">
                      Short Name / Code *
                    </label>
                    <input
                      required
                      maxLength={16}
                      value={editUniForm.code}
                      onChange={(e) => {
                        const nextCode = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
                        setEditUniForm((prev) => ({
                          ...prev,
                          code: nextCode,
                          logoText: syncEditLogoWithCode ? nextCode : prev.logoText,
                        }));
                      }}
                      placeholder="e.g. PTUT"
                      className="w-full h-9 px-3 text-xs font-mono uppercase bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-slate-400">
                        Badge Text
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const nextSync = !syncEditLogoWithCode;
                          setSyncEditLogoWithCode(nextSync);
                          if (nextSync) {
                            setEditUniForm((prev) => ({ ...prev, logoText: prev.code }));
                          }
                        }}
                        className="text-[10px] font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        {syncEditLogoWithCode ? 'Synced to code' : 'Sync with code'}
                      </button>
                    </div>
                    <input
                      maxLength={16}
                      value={editUniForm.logoText}
                      onChange={(e) => {
                        setSyncEditLogoWithCode(false);
                        setEditUniForm({ ...editUniForm, logoText: e.target.value.toUpperCase() });
                      }}
                      placeholder="e.g. PTUT"
                      className="w-full h-9 px-3 text-xs font-mono uppercase bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-slate-400 mb-1">
                      Official Email *
                    </label>
                    <input
                      required
                      type="email"
                      value={editUniForm.officialEmail}
                      onChange={(e) => setEditUniForm({ ...editUniForm, officialEmail: e.target.value })}
                      placeholder="registrar@university.edu"
                      className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-slate-400 mb-1">
                      Location
                    </label>
                    <input
                      value={editUniForm.location}
                      onChange={(e) => setEditUniForm({ ...editUniForm, location: e.target.value })}
                      placeholder="e.g. Lahore, Pakistan"
                      className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-slate-400 mb-1">
                    Website URL
                  </label>
                  <input
                    type="url"
                    value={editUniForm.website}
                    onChange={(e) => setEditUniForm({ ...editUniForm, website: e.target.value })}
                    placeholder="https://www.university.edu"
                    className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                <button
                  type="button"
                  disabled={editUniBusy}
                  onClick={() => setEditUniTarget(null)}
                  className="px-3.5 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-200 border border-[#E2E8F0] dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editUniBusy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{editUniBusy ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>
            </form>
          </div>
        )}
        {renderInitialAdminModal()}
      </div>
    );
  }

  // 4. SUBSCRIPTIONS & PLANS + REAL PAYMENT BILLING
  if (activeTab === 'subscriptions') {
    const paidTxs = billing.filter((tx) => tx.status === 'paid' || tx.status === 'succeeded');
    const pendingTxs = billing.filter((tx) => tx.status === 'pending');
    const totalCollected = paidTxs.reduce((sum, tx) => sum + tx.amount, 0);
    const activeSubs = universities.filter((u) => u.subscriptionStatus === 'active').length;
    const planCatalogList = Object.values(PLAN_CATALOG);

    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Subscriptions, Plans &amp; Billing</h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Create custom institutional plans, manage tenant entitlements, process Stripe checkouts, and monitor invoices.
          </p>
        </div>

        {/* Billing KPI Summary */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Total Revenue (Paid)</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100">
              ${totalCollected.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
              {paidTxs.length} paid invoice{paidTxs.length === 1 ? '' : 's'}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Active Subscriptions</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100">
              {activeSubs} / {universities.length}
            </div>
            <div className="mt-0.5 text-[11px] text-[#64748B] dark:text-slate-400">Tenant institutions</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Pending Invoices</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
              {pendingTxs.length}
            </div>
            <div className="mt-0.5 text-[11px] text-[#64748B] dark:text-slate-400">Awaiting settlement</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Available Plan Tiers</div>
            <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400">
              {planCatalogList.length}
            </div>
            <div className="mt-0.5 text-[11px] text-[#64748B] dark:text-slate-400">3 standard + Custom</div>
          </div>
        </div>

        {/* Plan Catalog Overview */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {planCatalogList.map((p) => (
            <div
              key={p.id}
              className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0F172A] dark:text-slate-100">{p.name}</span>
                  {p.isCustom && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70">
                      Custom
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-xl font-bold font-mono text-[#0F172A] dark:text-slate-100">
                    ${p.priceAmount.toLocaleString()}
                  </span>
                  <span className="text-[11px] text-[#64748B] dark:text-slate-400">{p.cadenceLabel}</span>
                </div>
                <div className="text-[11px] font-mono text-[#475569] dark:text-slate-300">
                  {p.maxTeachers}T · {p.maxStudents.toLocaleString()}S · {p.dailyAiRunsLimit.toLocaleString()} AI/day
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCheckoutPlanId(p.id);
                  if (p.id === 'plan_custom') {
                    setCustomCheckoutAmount(p.priceAmount);
                  }
                }}
                className="w-full py-1.5 text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800/70 rounded-lg cursor-pointer"
              >
                Use in Checkout
              </button>
            </div>
          ))}
        </div>

        {/* Create / Assign Custom Plan Builder */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Create / Configure Custom Plan</h3>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Build a tailored plan with custom pricing, seats, AI quotas, and module access for a university tenant.
              </p>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[#475569] dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700">
              plan_custom
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
            <div className="lg:col-span-2">
              <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">University Tenant</label>
              <select
                value={checkoutUniId}
                onChange={(e) => setCheckoutUniId(e.target.value)}
                className="w-full h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                {universities.length === 0 && <option value="">No universities yet</option>}
                {universities.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Price (USD)</label>
              <input
                type="number"
                min={1}
                max={500000}
                value={customConfigForm.priceAmount}
                onChange={(e) =>
                  setCustomConfigForm((p) => ({ ...p, priceAmount: Math.max(1, Number(e.target.value) || 1) }))
                }
                className="w-full h-9 px-2.5 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Cadence</label>
              <select
                value={customConfigForm.cadenceLabel}
                onChange={(e) => setCustomConfigForm((p) => ({ ...p, cadenceLabel: e.target.value }))}
                className="w-full h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="per month">per month</option>
                <option value="per semester">per semester</option>
                <option value="per year">per year</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Max Faculty</label>
              <input
                type="number"
                min={1}
                value={customConfigForm.maxTeachers}
                onChange={(e) =>
                  setCustomConfigForm((p) => ({ ...p, maxTeachers: Math.max(1, Number(e.target.value) || 1) }))
                }
                className="w-full h-9 px-2.5 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Max Students</label>
              <input
                type="number"
                min={1}
                value={customConfigForm.maxStudents}
                onChange={(e) =>
                  setCustomConfigForm((p) => ({ ...p, maxStudents: Math.max(1, Number(e.target.value) || 1) }))
                }
                className="w-full h-9 px-2.5 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              />
            </div>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Daily AI Runs</label>
                <input
                  type="number"
                  min={0}
                  value={customConfigForm.dailyAiRunsLimit}
                  onChange={(e) =>
                    setCustomConfigForm((p) => ({ ...p, dailyAiRunsLimit: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="w-36 h-9 px-2.5 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                />
              </div>
              <label className="inline-flex items-center gap-2 pt-5 cursor-pointer text-[#0F172A] dark:text-slate-100">
                <input
                  type="checkbox"
                  checked={customConfigForm.includesStudyHub}
                  onChange={(e) => setCustomConfigForm((p) => ({ ...p, includesStudyHub: e.target.checked }))}
                  className="rounded border-slate-300 text-[#4F46E5]"
                />
                <span>Include Study Hub</span>
              </label>
              <label className="inline-flex items-center gap-2 pt-5 cursor-pointer text-[#0F172A] dark:text-slate-100">
                <input
                  type="checkbox"
                  checked={customConfigForm.includesTeacherAISuite}
                  onChange={(e) => setCustomConfigForm((p) => ({ ...p, includesTeacherAISuite: e.target.checked }))}
                  className="rounded border-slate-300 text-[#4F46E5]"
                />
                <span>Include Teacher AI Suite</span>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!checkoutUniId}
                onClick={() => {
                  if (!checkoutUniId) return;
                  onChangeUniversityPlan(
                    checkoutUniId,
                    'plan_custom',
                    'CUSTOM_ENTERPRISE_CONFIGURED',
                    customConfigForm
                  );
                  setCheckoutPlanId('plan_custom');
                  setCustomCheckoutAmount(customConfigForm.priceAmount);
                  setCheckoutMessage(
                    `Custom Enterprise plan ($${customConfigForm.priceAmount.toLocaleString()} ${customConfigForm.cadenceLabel}) saved and assigned.`
                  );
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                Save &amp; Assign Plan
              </button>
              <button
                type="button"
                disabled={!checkoutUniId}
                onClick={() => {
                  setCheckoutPlanId('plan_custom');
                  setCustomCheckoutAmount(customConfigForm.priceAmount);
                  setCheckoutMessage(
                    `Loaded $${customConfigForm.priceAmount.toLocaleString()} custom amount into the Stripe Checkout panel below.`
                  );
                }}
                className="px-4 py-2 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800/70 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                Load into Billing
              </button>
            </div>
          </div>
        </div>

        {expiringUnis.length > 0 && (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 dark:text-amber-200">
              <span className="font-bold">30-Day / 7-Day Expiry Alert: </span>
              {expiringUnis.map((u) => `${u.name} (${u.endDate})`).join(', ')} requires renewal.
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Payment Checkout Terminal */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400" />
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Subscription Payment Checkout</h3>
              </div>
              <span
                className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                  stripeConfig?.stripeConfigured
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70'
                    : 'bg-amber-50 dark:bg-amber-950/45 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                }`}
              >
                {stripeConfig?.stripeConfigured
                  ? `Stripe ${stripeConfig.mode === 'live' ? 'Live' : 'Test Mode'}`
                  : 'Stripe Keys Needed'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-[11px] p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
              <div>
                <div className="text-[#64748B] dark:text-slate-400">Secret Key</div>
                <div className={`font-mono font-semibold ${stripeConfig?.stripeConfigured ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                  {stripeConfig?.stripeConfigured ? 'Configured' : 'Pending'}
                </div>
              </div>
              <div>
                <div className="text-[#64748B] dark:text-slate-400">Webhook</div>
                <div className={`font-mono font-semibold ${stripeConfig?.webhookConfigured ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                  {stripeConfig?.webhookConfigured ? 'Verified' : 'Pending'}
                </div>
              </div>
              <div>
                <div className="text-[#64748B] dark:text-slate-400">Publishable</div>
                <div className={`font-mono font-semibold ${stripeConfig?.publishableKeyConfigured ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#475569] dark:text-slate-300'}`}>
                  {stripeConfig?.publishableKeyConfigured ? 'Configured' : 'Optional'}
                </div>
              </div>
            </div>

            {checkoutMessage && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-xs text-[#0F172A] dark:text-slate-100">
                {checkoutMessage}
              </div>
            )}

            {stripeCheckoutUrl && (
              <div className="p-3.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                    Stripe Checkout Ready {stripeInvoiceNum ? `(${stripeInvoiceNum})` : ''}
                  </div>
                  <span className="text-[10px] font-mono text-[#475569] dark:text-slate-300">Opens in new tab</span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <a
                    href={sanitizeSafeUrl(stripeCheckoutUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex flex-1 items-center justify-center py-2 px-3 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg transition-colors"
                  >
                    Open Stripe Hosted Checkout ↗
                  </a>
                  {stripeSessionId && onVerifyStripeSession && (
                    <button
                      type="button"
                      disabled={stripeVerifying}
                      onClick={async () => {
                        setStripeVerifying(true);
                        try {
                          const v = await onVerifyStripeSession(stripeSessionId);
                          if (v.paid) {
                            setStripeCheckoutUrl(null);
                            setStripeSessionId(null);
                            setCheckoutMessage(
                              `Payment verified (${v.invoiceNumber || stripeInvoiceNum || 'paid'}). Tenant subscription is active.`
                            );
                          } else if (v.ok) {
                            setCheckoutMessage(
                              `Checkout session ${v.invoiceNumber || stripeInvoiceNum || ''} status: ${v.status || 'pending'}. Complete payment in the Stripe tab, then verify again.`
                            );
                          } else if (v.error) {
                            setCheckoutMessage(v.error);
                          }
                        } finally {
                          setStripeVerifying(false);
                        }
                      }}
                      className="inline-flex items-center justify-center py-2 px-3 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      {stripeVerifying ? 'Checking...' : 'Verify Payment'}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">University Tenant</label>
                <select
                  value={checkoutUniId}
                  onChange={(e) => setCheckoutUniId(e.target.value)}
                  className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  {universities.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Target Plan</label>
                <select
                  value={checkoutPlanId}
                  onChange={(e) => setCheckoutPlanId(e.target.value as PlanId)}
                  className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="plan_management">$99 / mo — University Management</option>
                  <option value="plan_study_hub">$199 / sem — Management + Student Study Hub</option>
                  <option value="plan_all_inclusive">$499 / yr — All-Inclusive Suite</option>
                  <option value="plan_custom">Custom Enterprise — Negotiated Quote</option>
                </select>
              </div>
              {checkoutPlanId === 'plan_custom' && (
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                    Custom Enterprise Invoice Amount ({checkoutCurrency || 'USD'})
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500000}
                    value={customCheckoutAmount}
                    onChange={(e) => setCustomCheckoutAmount(Math.max(1, Number(e.target.value) || 999))}
                    className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Currency (3-letter ISO)</label>
                <input
                  type="text"
                  maxLength={3}
                  value={checkoutCurrency}
                  onChange={(e) => setCheckoutCurrency(e.target.value.toUpperCase())}
                  placeholder="USD / EUR / GBP"
                  className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 uppercase"
                />
              </div>
            </div>

            {onCreateStripeCheckout && (
              <button
                type="button"
                disabled={stripeBusy || !checkoutUniId}
                onClick={async () => {
                  setStripeBusy(true);
                  setCheckoutMessage(null);
                  setStripeCheckoutUrl(null);
                  setStripeSessionId(null);
                  try {
                    const res = await onCreateStripeCheckout(
                      checkoutUniId,
                      checkoutPlanId,
                      checkoutCurrency || 'USD',
                      checkoutPlanId === 'plan_custom' ? customCheckoutAmount : undefined
                    );
                    if (res.ok && res.checkoutUrl) {
                      setStripeCheckoutUrl(res.checkoutUrl);
                      setStripeInvoiceNum(res.invoiceNumber || null);
                      setStripeSessionId(res.sessionId || null);
                      setCheckoutMessage(
                        `Stripe Checkout session created (${res.invoiceNumber || 'pending'}). Click "Open Stripe Hosted Checkout" above to pay in a new tab, then click Verify Payment.`
                      );
                    } else {
                      setCheckoutMessage(
                        res.error ||
                          'Stripe secret keys are not set in AI Studio Secrets yet. Configure STRIPE_SECRET_KEY & STRIPE_WEBHOOK_SECRET.'
                      );
                    }
                  } catch (err) {
                    setCheckoutMessage(err instanceof Error ? err.message : 'Stripe session initialization failed.');
                  } finally {
                    setStripeBusy(false);
                  }
                }}
                className="w-full py-2.5 px-3 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {stripeBusy
                  ? 'Starting Stripe...'
                  : `Stripe Checkout ($${(checkoutPlanId === 'plan_custom' ? customCheckoutAmount : PLAN_CATALOG[checkoutPlanId].priceAmount).toLocaleString()} ${checkoutCurrency || 'USD'})`}
              </button>
            )}
          </div>

          {/* Tenant Plan Table */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Tenant Entitlements &amp; Lifecycle</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Institution</th>
                    <th className="py-3 px-4 font-semibold">Active Plan</th>
                    <th className="py-3 px-4 font-semibold">Study Hub</th>
                    <th className="py-3 px-4 font-semibold">AI Exam Suite</th>
                    <th className="py-3 px-4 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                  {universities.map((u) => {
                    const plan = resolveUniversityPlan(u);
                    return (
                      <tr key={u.id}>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#0F172A] dark:text-slate-100">{u.name}</div>
                          <div className="text-[11px] font-mono text-[#64748B] dark:text-slate-400">
                            {u.subscriptionStatus} · Ends {u.endDate}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-medium text-[#0F172A] dark:text-slate-100">
                          <div>{plan.name}</div>
                          <div className="text-[10px] font-mono text-[#64748B] dark:text-slate-400">
                            {plan.maxTeachers}T / {plan.maxStudents.toLocaleString()}S / {plan.dailyAiRunsLimit.toLocaleString()} AI
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          {plan.includesStudyHub ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Enabled</span>
                          ) : (
                            <span className="text-slate-400">Locked</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {plan.includesTeacherAISuite ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Enabled</span>
                          ) : (
                            <span className="text-slate-400">Locked</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5">
                            <select
                              value={u.subscriptionTier}
                              onChange={(e) => {
                                const nextPid = e.target.value as PlanId;
                                if (nextPid === 'plan_custom') {
                                  const existing = u.customPlanConfig;
                                  setCustomConfigForm({
                                    priceAmount: existing?.priceAmount ?? 999,
                                    cadenceLabel: existing?.cadenceLabel ?? 'per year',
                                    maxTeachers: existing?.maxTeachers ?? 500,
                                    maxStudents: existing?.maxStudents ?? 15000,
                                    dailyAiRunsLimit: existing?.dailyAiRunsLimit ?? 10000,
                                    includesStudyHub: existing?.includesStudyHub ?? true,
                                    includesTeacherAISuite: existing?.includesTeacherAISuite ?? true,
                                  });
                                  setCustomModalUni(u);
                                } else {
                                  onChangeUniversityPlan(u.id, nextPid, 'PLAN_CHANGE_BY_SUPER_ADMIN');
                                }
                              }}
                              className="h-8 px-2 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-md bg-white dark:bg-slate-900"
                            >
                              <option value="plan_management">Plan 1 ($99)</option>
                              <option value="plan_study_hub">Plan 2 ($199)</option>
                              <option value="plan_all_inclusive">Plan 3 ($499)</option>
                              <option value="plan_custom">Custom Enterprise</option>
                            </select>
                            {u.subscriptionTier === 'plan_custom' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const existing = u.customPlanConfig;
                                  setCustomConfigForm({
                                    priceAmount: existing?.priceAmount ?? 999,
                                    cadenceLabel: existing?.cadenceLabel ?? 'per year',
                                    maxTeachers: existing?.maxTeachers ?? 500,
                                    maxStudents: existing?.maxStudents ?? 15000,
                                    dailyAiRunsLimit: existing?.dailyAiRunsLimit ?? 10000,
                                    includesStudyHub: existing?.includesStudyHub ?? true,
                                    includesTeacherAISuite: existing?.includesTeacherAISuite ?? true,
                                  });
                                  setCustomModalUni(u);
                                }}
                                className="px-2 py-1 text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 rounded hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer"
                              >
                                Limits
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Verified Stripe Gateway & Webhook Status */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Stripe Gateway &amp; Signed Webhook Verification</h3>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              All tenant upgrades are verified server-side via Stripe Checkout session retrieval and cryptographic <span className="font-mono">/api/billing/stripe/webhook</span> signature checks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span
              className={`px-2.5 py-1 rounded-md border ${
                stripeConfig?.stripeConfigured
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70'
                  : 'bg-amber-50 dark:bg-amber-950/45 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
              }`}
            >
              {stripeConfig?.stripeConfigured
                ? `Stripe ${stripeConfig.mode === 'live' ? 'Live' : 'Test Mode'}`
                : 'Stripe Key Pending'}
            </span>
            <span
              className={`px-2.5 py-1 rounded-md border ${
                stripeConfig?.webhookConfigured
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70'
                  : 'bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400 border-[#E2E8F0] dark:border-slate-700'
              }`}
            >
              {stripeConfig?.webhookConfigured ? 'Webhook Secret Active' : 'Webhook Secret Pending'}
            </span>
          </div>
        </div>

        {/* Invoices & Transaction History */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Transaction &amp; Invoice Ledger</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">Invoice</th>
                  <th className="py-3 px-4 font-semibold">University</th>
                  <th className="py-3 px-4 font-semibold">Plan</th>
                  <th className="py-3 px-4 font-semibold text-right">Amount</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Webhook / Note</th>
                  <th className="py-3 px-4 font-semibold">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {billing.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 px-4 text-center text-xs text-[#64748B] dark:text-slate-400">
                      No invoices recorded yet. Create a Stripe Checkout session above to generate your first billing record.
                    </td>
                  </tr>
                ) : (
                  billing.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-3 px-4 font-mono font-semibold text-[#0F172A] dark:text-slate-100">{tx.invoiceNumber}</td>
                      <td className="py-3 px-4 text-[#0F172A] dark:text-slate-100">{tx.universityName}</td>
                      <td className="py-3 px-4 text-[#64748B] dark:text-slate-400">{PLAN_CATALOG[tx.planId].name}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold text-[#0F172A] dark:text-slate-100">
                        {tx.amount.toLocaleString()} {tx.currency}
                      </td>
                      <td
                        className={`py-3 px-4 font-semibold ${
                          tx.status === 'paid' || tx.status === 'succeeded'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : tx.status === 'pending'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {tx.status}
                      </td>
                      <td className="py-3 px-4 text-[11px] font-mono text-[#64748B] dark:text-slate-400">
                        {tx.webhookEventId || tx.note || tx.paymentProvider}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#64748B] dark:text-slate-400">{tx.createdAt}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Custom Enterprise Plan Configurator Modal */}
        {customModalUni && (
          <div
            {...customModalUniBackdrop}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-md w-full overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Configure Custom Enterprise Plan</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">{customModalUni.name} ({customModalUni.code})</p>
                </div>
                <button
                  type="button"
                  onClick={() => setCustomModalUni(null)}
                  className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onChangeUniversityPlan(
                    customModalUni.id,
                    'plan_custom',
                    'CUSTOM_ENTERPRISE_CONFIGURED',
                    customConfigForm
                  );
                  setCustomModalUni(null);
                }}
                className="p-5 space-y-3 text-xs"
              >
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Contract Price (USD)</label>
                    <input
                      type="number"
                      min={1}
                      max={500000}
                      required
                      value={customConfigForm.priceAmount}
                      onChange={(e) =>
                        setCustomConfigForm((p) => ({ ...p, priceAmount: Math.max(1, Number(e.target.value) || 1) }))
                      }
                      className="w-full h-9 px-3 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Billing Cadence</label>
                    <select
                      value={customConfigForm.cadenceLabel}
                      onChange={(e) => setCustomConfigForm((p) => ({ ...p, cadenceLabel: e.target.value }))}
                      className="w-full h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                    >
                      <option value="per month">per month</option>
                      <option value="per semester">per semester</option>
                      <option value="per year">per year</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Max Faculty</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={customConfigForm.maxTeachers}
                      onChange={(e) =>
                        setCustomConfigForm((p) => ({ ...p, maxTeachers: Math.max(1, Number(e.target.value) || 1) }))
                      }
                      className="w-full h-9 px-2.5 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Max Students</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={customConfigForm.maxStudents}
                      onChange={(e) =>
                        setCustomConfigForm((p) => ({ ...p, maxStudents: Math.max(1, Number(e.target.value) || 1) }))
                      }
                      className="w-full h-9 px-2.5 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">AI Runs / Day</label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={customConfigForm.dailyAiRunsLimit}
                      onChange={(e) =>
                        setCustomConfigForm((p) => ({
                          ...p,
                          dailyAiRunsLimit: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full h-9 px-2.5 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                </div>
                <div className="space-y-1.5 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={customConfigForm.includesStudyHub}
                      onChange={(e) => setCustomConfigForm((p) => ({ ...p, includesStudyHub: e.target.checked }))}
                    />
                    <span>Enable Student Study Hub (Notes, Flashcards, Tutor)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={customConfigForm.includesTeacherAISuite}
                      onChange={(e) =>
                        setCustomConfigForm((p) => ({ ...p, includesTeacherAISuite: e.target.checked }))
                      }
                    />
                    <span>Enable Teacher AI Assessment &amp; Exam Suite</span>
                  </label>
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setCustomModalUni(null)}
                    className="px-3.5 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                  >
                    Apply Custom Plan
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 5. PLATFORM USERS
  if (activeTab === 'users') {
    const signedInUsers = users.filter((u) => Boolean(u.lastLogin));
    const adminUsers = users.filter((u) => u.role === 'super_admin' || u.role === 'university_admin');
    const teacherUsers = users.filter((u) => u.role === 'teacher');
    const studentUsers = users.filter((u) => u.role === 'student');
    const signedInAdmins = adminUsers.filter((u) => Boolean(u.lastLogin)).length;
    const signedInTeachers = teacherUsers.filter((u) => Boolean(u.lastLogin)).length;
    const signedInStudents = studentUsers.filter((u) => Boolean(u.lastLogin)).length;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Platform Users</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Ordered by AutoQuiz Pro sign-in timestamp with cross-institution access governance.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search name, email, ID..."
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
            <select
              value={userRoleFilter}
              onChange={(e) => setUserRoleFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Roles</option>
              <option value="super_admin">Super Admin</option>
              <option value="university_admin">University Admin</option>
              <option value="teacher">Teacher</option>
              <option value="student">Student</option>
            </select>
            <select
              value={userUniFilter}
              onChange={(e) => setUserUniFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Institutions</option>
              <option value="platform">Platform Owner</option>
              {universities.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setUserSignInOrder((o) => (o === 'latest' ? 'earliest' : 'latest'))}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-indigo-50/70 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg cursor-pointer"
              title="Toggle sign-in timestamp sort order"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>{userSignInOrder === 'latest' ? 'Newest Sign-In First' : 'Earliest Sign-In First'}</span>
            </button>
          </div>
        </div>

        {/* Summary Cards: Total Users, Total Admins, Total Teachers, Total Students Signed in AutoQuiz Pro */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide">
                Total Users
              </span>
              <span className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-[#4F46E5] dark:text-indigo-400 flex items-center justify-center">
                <Users className="w-4 h-4" />
              </span>
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {users.length}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              <span className="font-semibold text-[#4F46E5] dark:text-indigo-400">{signedInUsers.length}</span> signed in AutoQuiz Pro
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide">
                Total Admins
              </span>
              <span className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/45 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <ShieldCheck className="w-4 h-4" />
              </span>
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-2">
              {adminUsers.length}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              <span className="font-semibold text-amber-700 dark:text-amber-400">{signedInAdmins}</span> signed in · Owner &amp; Uni Admins
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide">
                Total Teachers
              </span>
              <span className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-[#4F46E5] dark:text-indigo-400 flex items-center justify-center">
                <GraduationCap className="w-4 h-4" />
              </span>
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-2">
              {teacherUsers.length}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              <span className="font-semibold text-[#4F46E5] dark:text-indigo-400">{signedInTeachers}</span> faculty signed in
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide">
                Total Students
              </span>
              <span className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <BookOpen className="w-4 h-4" />
              </span>
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-2">
              {studentUsers.length}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">{signedInStudents}</span> students signed in
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold w-12">#</th>
                  <th className="py-3 px-4 font-semibold">User</th>
                  <th className="py-3 px-4 font-semibold">Role</th>
                  <th className="py-3 px-4 font-semibold">Institution</th>
                  <th className="py-3 px-4 font-semibold">Signed In At</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 px-4 text-center text-xs text-[#64748B] dark:text-slate-400">
                      No platform users match the current search or filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((usr, index) => {
                    const uni = universities.find((u) => u.id === usr.universityId);
                    return (
                      <tr key={usr.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-[#4F46E5] dark:text-indigo-400">
                          #{index + 1}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="font-semibold text-[#0F172A] dark:text-slate-100">{usr.displayName}</div>
                              <div className="text-[11px] text-[#64748B] dark:text-slate-400">
                                {usr.email} · <span className="font-mono">{usr.uid}</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setDetailUser(usr)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs cursor-pointer shrink-0"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[#4F46E5] dark:text-indigo-400">{usr.role}</td>
                        <td className="py-3 px-4 text-[#0F172A] dark:text-slate-100">{uni ? uni.code : 'Platform'}</td>
                        <td className="py-3 px-4 font-mono text-[11px] text-[#475569] dark:text-slate-300 whitespace-nowrap">
                          {usr.lastLogin ? (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3 text-[#4F46E5] dark:text-indigo-400" />
                              <span>{formatUtcToLocal(usr.lastLogin)}</span>
                            </span>
                          ) : (
                            <span className="text-[#94A3B8] dark:text-slate-400">Not signed in yet</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`font-semibold ${
                              usr.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {usr.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {usr.role !== 'super_admin' ? (
                            <button
                              type="button"
                              onClick={() => {
                                onToggleUserStatus(usr.uid);
                                triggerToast(
                                  `User "${usr.displayName}" status updated to ${usr.status === 'active' ? 'suspended' : 'active'}.`,
                                  usr.status === 'active' ? 'warning' : 'success',
                                  'User Status Updated'
                                );
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg shadow-2xs cursor-pointer ${
                                usr.status === 'active'
                                  ? 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 hover:bg-red-100'
                                  : 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                              }`}
                            >
                              {usr.status === 'active' ? (
                                <>
                                  <UserX className="w-3.5 h-3.5" />
                                  <span>Suspend</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Reactivate</span>
                                </>
                              )}
                            </button>
                          ) : (
                            <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Protected Owner</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* User Details Modal */}
        {detailUser && (() => {
          const detailUni = universities.find((u) => u.id === detailUser.universityId);
          return (
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setDetailUser(null);
              }}
              className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-6 max-w-lg w-full space-y-4 shadow-2xl">
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-slate-800">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 text-[#4F46E5] dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <User className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">{detailUser.displayName}</h3>
                      <div className="text-xs text-[#64748B] dark:text-slate-400 font-mono">{detailUser.email}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailUser(null)}
                    className="text-slate-400 hover:text-[#0F172A] dark:hover:text-white p-1 rounded-lg cursor-pointer"
                    aria-label="Close user details"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">User ID</div>
                    <div className="font-mono font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5 break-all">{detailUser.uid}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Platform Role</div>
                    <div className="font-mono font-bold text-[#4F46E5] dark:text-indigo-400 mt-0.5">{detailUser.role}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Institution</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {detailUni ? `${detailUni.name} (${detailUni.code})` : 'Platform Owner'}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Account Status</div>
                    <div
                      className={`font-bold mt-0.5 ${
                        detailUser.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {detailUser.status}
                      {detailUser.activationStatus ? ` · Activation: ${detailUser.activationStatus}` : ''}
                    </div>
                  </div>
                  {detailUser.academicId && (
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Academic / Employee ID</div>
                      <div className="font-mono font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">{detailUser.academicId}</div>
                    </div>
                  )}
                  {detailUser.designation && (
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Designation</div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">{detailUser.designation}</div>
                    </div>
                  )}
                  {(detailUser.semester || detailUser.session) && (
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Semester / Session</div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">
                        {[detailUser.semester, detailUser.session].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                  )}
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Created / Last Login</div>
                    <div className="font-mono text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {formatUtcToLocal(detailUser.createdAt)} {detailUser.lastLogin ? `· ${formatUtcToLocal(detailUser.lastLogin)}` : ''}
                    </div>
                  </div>
                </div>

                {detailUser.permissions && detailUser.permissions.length > 0 && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-xs">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400 mb-1">Granted Permissions</div>
                    <div className="font-mono text-[#0F172A] dark:text-slate-100">{detailUser.permissions.join(', ')}</div>
                  </div>
                )}

                {detailUser.assignedCourseIds && detailUser.assignedCourseIds.length > 0 && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-xs">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400 mb-1">Assigned Courses</div>
                    <div className="font-mono text-[#0F172A] dark:text-slate-100">{detailUser.assignedCourseIds.join(', ')}</div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-slate-800">
                  {detailUser.role !== 'super_admin' && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleUserStatus(detailUser.uid);
                        const nextState = detailUser.status === 'active' ? 'suspended' : 'active';
                        setDetailUser({ ...detailUser, status: nextState });
                        triggerToast(
                          `User "${detailUser.displayName}" status updated to ${nextState}.`,
                          nextState === 'suspended' ? 'warning' : 'success',
                          'User Status Updated'
                        );
                      }}
                      className="px-3.5 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      {detailUser.status === 'active' ? 'Suspend Account' : 'Reactivate Account'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDetailUser(null)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    );
  }

  if (['ai_management', 'analytics', 'integrations', 'support', 'audit', 'health', 'security_scan', 'settings'].includes(activeTab)) {
    return (
      <SuperAdminOpsModules
        activeTab={activeTab}
        universities={universities}
        users={users}
        courses={courses}
        materials={materials}
        questions={questions}
        assessments={assessments}
        attempts={attempts}
        aiLogs={aiLogs}
        aiPolicy={aiPolicy}
        onUpdateAiPolicy={onUpdateAiPolicy}
        tickets={tickets}
        onUpdateTicket={onUpdateTicket}
        auditLogs={auditLogs}
        integrations={integrations}
        emailLogs={emailLogs}
        onSendTestEmail={onSendTestEmail}
        onTestIntegration={onTestIntegration}
        jobs={jobs}
        onRetryJob={onRetryJob}
        platformSettings={platformSettings}
        onSavePlatformSettings={onSavePlatformSettings}
        stripeConfig={stripeConfig}
        currentUserEmail={currentUserEmail}
        onRecordEmailLog={onRecordEmailLog}
        onShowToast={onShowToast}
        onSignOut={onSignOut}
      />
    );
  }

  // 6. AUTHORIZED ADMINS (Max 5 per university governance)
  const selectedModalUni = universities.find((u) => u.id === addAdminForm.universityId) || universities[0];
  const selectedModalAdminsCount = selectedModalUni
    ? users.filter(
        (usr) => usr.universityId === selectedModalUni.id && usr.role === 'university_admin' && usr.status === 'active'
      ).length
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Authorized Admins &amp; Seat Cap Governance</h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Super Admin provisions the initial University Admin (1 of 5) or additional delegated admins up to 5 active seats per university. Each new admin receives a unique one-time invitation code by email.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            const defaultUni =
              universities.find(
                (u) =>
                  users.filter((usr) => usr.universityId === u.id && usr.role === 'university_admin' && usr.status === 'active')
                    .length < 5
              ) || universities[0];
            const existingCount = defaultUni
              ? users.filter(
                  (usr) => usr.universityId === defaultUni.id && usr.role === 'university_admin' && usr.status === 'active'
                ).length
              : 0;
            setAddAdminForm({
              universityId: defaultUni?.id || '',
              displayName: '',
              email: '',
              isInitial: existingCount === 0,
              permAcademic: true,
              permApprovals: true,
              permDelegation: true,
            });
            setShowAddAdminModal(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          <span>Add University Admin</span>
        </button>
      </div>

      {lastProvisionedAdminNotice && (() => {
        const banner = buildAdminInviteNoticeBanner({
          name: lastProvisionedAdminNotice.name,
          email: lastProvisionedAdminNotice.email,
          universityName: lastProvisionedAdminNotice.universityName,
          emailStatus: lastProvisionedAdminNotice.emailStatus,
          emailDetail: lastProvisionedAdminNotice.emailDetail,
        });
        const toneClasses =
          banner.tone === 'success'
            ? {
                wrap: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-950 dark:text-emerald-100',
                head: 'text-emerald-800 dark:text-emerald-300',
                icon: 'text-emerald-600 dark:text-emerald-400',
                code: 'border-emerald-300 dark:border-emerald-700',
                btn: 'text-emerald-800 dark:text-emerald-300 hover:text-emerald-950 dark:hover:text-white',
              }
            : banner.tone === 'warning'
            ? {
                wrap: 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70 text-amber-950 dark:text-amber-100',
                head: 'text-amber-800 dark:text-amber-300',
                icon: 'text-amber-600 dark:text-amber-400',
                code: 'border-amber-300 dark:border-amber-700',
                btn: 'text-amber-800 dark:text-amber-300 hover:text-amber-950 dark:hover:text-white',
              }
            : {
                wrap: 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800/70 text-red-950 dark:text-red-100',
                head: 'text-red-800 dark:text-red-300',
                icon: 'text-red-600 dark:text-red-400',
                code: 'border-red-300 dark:border-red-700',
                btn: 'text-red-800 dark:text-red-300 hover:text-red-950 dark:hover:text-white',
              };
        return (
          <div className={`p-4 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${toneClasses.wrap}`}>
            <div className="space-y-1">
              <div className={`font-bold flex items-center gap-1.5 ${toneClasses.head}`}>
                {banner.tone === 'success' ? (
                  <CheckCircle2 className={`w-4 h-4 shrink-0 ${toneClasses.icon}`} />
                ) : (
                  <AlertTriangle className={`w-4 h-4 shrink-0 ${toneClasses.icon}`} />
                )}
                <span>{banner.heading}</span>
              </div>
              <p>
                {banner.bodyPrefix}{' '}
                <code className={`px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border font-mono font-bold ${toneClasses.code}`}>
                  {lastProvisionedAdminNotice.initialPassword}
                </code>{' '}
                {banner.bodySuffix}
              </p>
              {banner.detailLine && (
                <p className="text-[11px] opacity-85 font-mono">{banner.detailLine}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLastProvisionedAdminNotice(null)}
              className={`px-2 py-1 text-xs font-semibold cursor-pointer self-start sm:self-center shrink-0 ${toneClasses.btn}`}
            >
              Dismiss
            </button>
          </div>
        );
      })()}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {universities.map((u) => {
          const uniAdmins = users.filter((usr) => usr.universityId === u.id && usr.role === 'university_admin');
          const activeCount = uniAdmins.filter((a) => a.status === 'active').length;
          return (
            <div key={u.id} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#0F172A] dark:text-slate-100">{u.name}</h3>
                  <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400 shrink-0">{activeCount} / 5 seats</span>
                </div>
                <div className="mt-3 space-y-2">
                  {uniAdmins.map((admin) => {
                    const isSuspended = admin.status !== 'active';
                    const pendingActivation = !isSuspended && isAdminPendingActivation(admin);
                    const isBusyResend = resendingAdminUid === admin.uid;
                    return (
                      <div
                        key={admin.uid}
                        className="flex items-start justify-between gap-2 text-xs py-1.5 border-b border-[#E2E8F0] dark:border-slate-800 last:border-b-0"
                      >
                        <div className="min-w-0">
                          <div className={`font-semibold truncate ${isSuspended ? 'text-[#64748B] dark:text-slate-400 line-through' : 'text-[#0F172A] dark:text-slate-100'}`}>
                            {admin.displayName} {admin.isInitialUniversityAdmin ? '(Initial)' : ''}
                          </div>
                          <div className="text-[11px] text-[#64748B] dark:text-slate-400 truncate">{admin.email}</div>
                          {pendingActivation && admin.activationTokenMask && (
                            <div className="text-[10px] font-mono text-amber-700 dark:text-amber-400 mt-0.5">
                              Code: {admin.activationTokenMask}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span
                            className={
                              isSuspended
                                ? 'text-red-600 dark:text-red-400 font-semibold text-[11px]'
                                : pendingActivation
                                ? 'text-amber-700 dark:text-amber-400 font-semibold text-[11px]'
                                : 'text-emerald-700 dark:text-emerald-400 font-semibold text-[11px]'
                            }
                          >
                            {isSuspended ? 'Deactivated' : pendingActivation ? 'Pending activation' : 'active'}
                          </span>
                          <div className="flex items-center gap-1">
                            {pendingActivation && onResendAdminInvitation && (
                              <button
                                type="button"
                                disabled={isBusyResend}
                                onClick={async () => {
                                  setResendingAdminUid(admin.uid);
                                  try {
                                    const res = await onResendAdminInvitation({
                                      uid: admin.uid,
                                      email: admin.email,
                                      displayName: admin.displayName,
                                      universityId: admin.universityId,
                                    });
                                    if (res.ok) {
                                      setLastProvisionedAdminNotice({
                                        name: admin.displayName,
                                        email: admin.email,
                                        universityName: u.name,
                                        initialPassword: res.oneTimeToken || res.tokenMask || 'Pending Dispatch',
                                        emailStatus: res.emailStatus || 'queued',
                                        emailDetail: res.emailDetail,
                                      });
                                    }
                                  } finally {
                                    setResendingAdminUid(null);
                                  }
                                }}
                                aria-label={`Resend invitation code to ${admin.email}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-50 rounded cursor-pointer"
                              >
                                {isBusyResend ? (
                                  <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                                ) : (
                                  <Mail className="w-2.5 h-2.5" />
                                )}
                                <span>{isBusyResend ? 'Sending...' : 'Resend Code'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isSuspended && activeCount >= 5}
                              onClick={() => onToggleUserStatus(admin.uid)}
                              aria-label={`${isSuspended ? 'Reactivate' : 'Deactivate'} admin ${admin.email}`}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded border disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                                isSuspended
                                  ? 'text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100'
                                  : 'text-red-700 dark:text-red-400 border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/45 hover:bg-red-100'
                              }`}
                            >
                              {isSuspended ? <UserCheck className="w-2.5 h-2.5" /> : <UserX className="w-2.5 h-2.5" />}
                              <span>{isSuspended ? 'Reactivate' : 'Deactivate'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {uniAdmins.length === 0 && (
                    <div className="text-xs text-[#64748B] dark:text-slate-400 py-2">No University Admins assigned yet.</div>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={activeCount >= 5}
                onClick={() => {
                  setAddAdminForm({
                    universityId: u.id,
                    displayName: '',
                    email: '',
                    isInitial: activeCount === 0,
                    permAcademic: true,
                    permApprovals: true,
                    permDelegation: true,
                  });
                  setShowAddAdminModal(true);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{activeCount >= 5 ? 'Seat Cap Reached (5/5)' : `Add Admin (${5 - activeCount} left)`}</span>
              </button>
            </div>
          );
        })}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
        <div className="flex items-center gap-2 mb-3">
          <ShieldAlert className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400" />
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Platform &amp; Institutional Admin Directory</h3>
        </div>
        <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-xs">
          {users
            .filter((u) => u.role === 'super_admin' || u.role === 'university_admin')
            .map((adm) => {
              const isSuspended = adm.status !== 'active';
              const pendingActivation = !isSuspended && isAdminPendingActivation(adm);
              const isBusyResend = resendingAdminUid === adm.uid;
              const admUni = universities.find((u) => u.id === adm.universityId);
              const uniActiveCount = users.filter(
                (usr) => usr.universityId === adm.universityId && usr.role === 'university_admin' && usr.status === 'active'
              ).length;
              return (
                <div key={adm.uid} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className={`font-semibold ${isSuspended ? 'text-[#64748B] dark:text-slate-400' : 'text-[#0F172A] dark:text-slate-100'}`}>
                      {adm.displayName} · <span className="font-mono text-[#4F46E5] dark:text-indigo-400">{adm.role}</span>
                    </div>
                    <div className="text-[#64748B] dark:text-slate-400">
                      {adm.email} · Scope: {adm.universityId} · Permissions: {(adm.permissions || []).join(', ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 flex-wrap justify-end">
                    {isSuspended ? (
                      <>
                        <UserX className="w-4 h-4 text-red-600 dark:text-red-400" />
                        <span className="font-semibold text-red-600 dark:text-red-400">Deactivated</span>
                      </>
                    ) : pendingActivation ? (
                      <>
                        <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        <span className="font-semibold text-amber-700 dark:text-amber-400">Pending activation</span>
                        {onResendAdminInvitation && (
                          <button
                            type="button"
                            disabled={isBusyResend}
                            onClick={async () => {
                              setResendingAdminUid(adm.uid);
                              try {
                                const res = await onResendAdminInvitation({
                                  uid: adm.uid,
                                  email: adm.email,
                                  displayName: adm.displayName,
                                  universityId: adm.universityId,
                                });
                                if (res.ok) {
                                  setLastProvisionedAdminNotice({
                                    name: adm.displayName,
                                    email: adm.email,
                                    universityName: admUni?.name || adm.universityId,
                                    initialPassword: res.oneTimeToken || res.tokenMask || 'Pending Dispatch',
                                    emailStatus: res.emailStatus || 'queued',
                                    emailDetail: res.emailDetail,
                                  });
                                }
                              } finally {
                                setResendingAdminUid(null);
                              }
                            }}
                            aria-label={`Resend activation email to ${adm.email}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-50 rounded-md cursor-pointer"
                          >
                            {isBusyResend ? (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            ) : (
                              <Mail className="w-3 h-3" />
                            )}
                            <span>{isBusyResend ? 'Sending...' : 'Resend Code'}</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">{adm.status}</span>
                      </>
                    )}
                    {adm.role === 'university_admin' && (
                      <button
                        type="button"
                        disabled={isSuspended && uniActiveCount >= 5}
                        onClick={() => onToggleUserStatus(adm.uid)}
                        aria-label={`${isSuspended ? 'Reactivate' : 'Deactivate'} directory admin ${adm.email}`}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                          isSuspended
                            ? 'text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100'
                            : 'text-red-700 dark:text-red-400 border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/45 hover:bg-red-100'
                        }`}
                      >
                        {isSuspended ? <UserCheck className="w-3 h-3" /> : <UserX className="w-3 h-3" />}
                        <span>{isSuspended ? 'Reactivate' : 'Deactivate'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      </div>

      {/* Add University Admin Modal */}
      {showAddAdminModal && (
        <div
          {...addAdminBackdrop}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-6 max-w-lg w-full space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 text-[#4F46E5] dark:text-indigo-400 flex items-center justify-center">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Add University Administrator</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Generates a unique 8-character invitation code and sends an activation email automatically.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddAdminModal(false)}
                className="text-slate-400 hover:text-[#0F172A] dark:hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (selectedModalAdminsCount >= 5) {
                  triggerToast('This university already has 5/5 active administrators.', 'warning', 'Seat Limit Reached');
                  return;
                }
                if (!addAdminForm.displayName.trim() || !addAdminForm.email.includes('@')) {
                  triggerToast('Enter a valid administrator full name and email.', 'error', 'Validation Error');
                  return;
                }
                setAddAdminBusy(true);
                try {
                  const perms: string[] = [];
                  if (addAdminForm.permAcademic) perms.push('academic_structure');
                  if (addAdminForm.permApprovals) perms.push('user_approvals');
                  if (addAdminForm.permDelegation) perms.push('admin_delegation');

                  if (onCreateInitialAdmin) {
                    const res = await onCreateInitialAdmin(
                      addAdminForm.universityId,
                      addAdminForm.displayName.trim(),
                      addAdminForm.email.trim(),
                      undefined,
                      perms,
                      addAdminForm.isInitial
                    );
                    if (res && res.ok === false) {
                      setAddAdminBusy(false);
                      return;
                    }
                    if (res && (res.oneTimeToken || res.initialPassword || res.tokenMask)) {
                      setLastProvisionedAdminNotice({
                        name: addAdminForm.displayName.trim(),
                        email: addAdminForm.email.trim(),
                        universityName: selectedModalUni?.name || addAdminForm.universityId,
                        initialPassword: res.oneTimeToken || res.tokenMask || res.initialPassword || 'Pending Dispatch',
                        emailStatus: res.emailStatus || 'queued',
                        emailDetail: res.emailDetail,
                      });
                    }
                  }
                  setShowAddAdminModal(false);
                } finally {
                  setAddAdminBusy(false);
                }
              }}
              className="space-y-3.5 text-xs"
            >
              <div>
                <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">University Tenant *</label>
                <select
                  value={addAdminForm.universityId}
                  onChange={(e) => {
                    const uniId = e.target.value;
                    const activeCount = users.filter(
                      (usr) => usr.universityId === uniId && usr.role === 'university_admin' && usr.status === 'active'
                    ).length;
                    setAddAdminForm((p) => ({
                      ...p,
                      universityId: uniId,
                      isInitial: activeCount === 0,
                    }));
                  }}
                  className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  {universities.map((u) => {
                    const cnt = users.filter(
                      (usr) => usr.universityId === u.id && usr.role === 'university_admin' && usr.status === 'active'
                    ).length;
                    return (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.code}) — {cnt}/5 seats used
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Administrator Full Name *</label>
                <input
                  required
                  type="text"
                  value={addAdminForm.displayName}
                  onChange={(e) => setAddAdminForm((p) => ({ ...p, displayName: e.target.value }))}
                  placeholder="e.g. Dr. Ayesha Mahmood"
                  className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Administrator Email *</label>
                <input
                  required
                  type="email"
                  value={addAdminForm.email}
                  onChange={(e) => setAddAdminForm((p) => ({ ...p, email: e.target.value }))}
                  placeholder="admin@university.edu.pk"
                  className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={addAdminForm.isInitial}
                  onChange={(e) => setAddAdminForm((p) => ({ ...p, isInitial: e.target.checked }))}
                />
                <span className="font-medium text-[#0F172A] dark:text-slate-100">Designate as Initial University Admin</span>
              </label>

              <div className="p-3 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 text-[11px] text-indigo-950 dark:text-indigo-100">
                An activation email will automatically be sent to this administrator containing a globally unique 8-character Invitation Code to activate their University Admin portal on the Invitation Code tab and set their permanent password.
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddAdminModal(false)}
                  className="px-4 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addAdminBusy || selectedModalAdminsCount >= 5}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {addAdminBusy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                  <span>{addAdminBusy ? 'Provisioning & Emailing...' : 'Create Admin & Send Email'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
