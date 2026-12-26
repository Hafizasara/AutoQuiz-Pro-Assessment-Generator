import React, { Component, useEffect, useRef, useState } from 'react';
import {
  getCurrentSupabaseAccessToken,
  onSupabaseAuthChange,
  signInWithGoogleSupabase,
  signOutSupabase,
  type SupabaseAuthUser,
} from './supabase';
import {
  clearTabSessionUi,
  getAuthHeaders,
  getSavedTabSessionUi,
  getServerSessionToken,
  saveTabSessionUi,
  setServerSessionToken,
} from './utils/authHeader';
import {
  evaluateUrlAccessForLocation,
  isPortalPathname,
  resolveRestoredPortalTab,
} from './utils/sessionRestore';
import { checkEmailAvailableForRole } from './utils/emailRoleGuard';
import { findUserProfileByEmail, hasUserEmailMatch } from './utils/studentWorkspaceState';
import {
  clearAllAutoQuizLocalStorage,
  FRESH_START_MIGRATION_KEY,
} from './utils/freshStartReset';
import { evaluateQuestionAnswer } from './utils/rubricGrader';
import {
  PLAN_CATALOG,
  resolveUniversityPlan,
  resolveUserDailyAiLimit,
  type AiPolicyConfig,
  type AiUsageLog,
  type ApplicantIntake,
  type Assessment,
  type AuditLog,
  type BackgroundJob,
  type BillingTransaction,
  type BloomLevel,
  type Course,
  type CourseModule,
  type CustomPlanConfig,
  type Department,
  type DifficultyLevel,
  type EmailDeliveryLog,
  type ExportRecord,
  type IntegrationStatus,
  type LectureMaterial,
  type PlanId,
  type PlatformSettings,
  type ProctoringEvent,
  type Program,
  type QuestionItem,
  type QuestionType,
  type QuizAttempt,
  type ReassessmentAuthorization,
  type StripeCheckoutResult,
  type StripeConfigStatus,
  type StripeVerifySessionResult,
  type StudentNotification,
  type StudentPreferences,
  type SupportTicket,
  type TeacherInvitation,
  type TeacherNotification,
  type TeacherPreferences,
  type University,
  type UniversityApplication,
  type UniversityApplicationStatus,
  type UserProfile,
  type UserRole,
} from './types';
import {
  SEED_AI_POLICY,
  SEED_AI_USAGE,
  SEED_APPLICANT_INTAKES,
  SEED_ASSESSMENTS,
  SEED_ATTEMPTS,
  SEED_AUDIT_LOGS,
  SEED_BILLING,
  SEED_COURSES,
  SEED_DEPARTMENTS,
  SEED_EMAIL_LOGS,
  SEED_EXPORTS,
  SEED_INTEGRATIONS,
  SEED_JOBS,
  SEED_MATERIALS,
  SEED_MODULES,
  SEED_PLATFORM_SETTINGS,
  SEED_PROCTORING_EVENTS,
  SEED_PROGRAMS,
  SEED_QUESTIONS,
  SEED_STUDENT_NOTIFICATIONS,
  SEED_STUDENT_PREFERENCES,
  SEED_SUPPORT_TICKETS,
  SEED_TEACHER_INVITATIONS,
  SEED_TEACHER_NOTIFICATIONS,
  SEED_TEACHER_PREFERENCES,
  SEED_UNIVERSITIES,
  SEED_UNIVERSITY_APPLICATIONS,
  SEED_USERS,
} from './data/seedData';
import { LandingPage } from './components/LandingPage';
import {
  DashboardShell,
  PORTAL_NAVS,
  type ShellNotificationItem,
  type ShellSearchItem,
} from './components/DashboardShell';
import { SuperAdminPortal } from './components/portals/SuperAdminPortal';
import { UniversityAdminPortal } from './components/portals/UniversityAdminPortal';
import { TeacherPortal } from './components/portals/TeacherPortal';
import { StudentPortal } from './components/portals/StudentPortal';
import { ToastContainer, type ToastItem } from './components/ToastContainer';
import { Forbidden403Page } from './components/Forbidden403Page';
import { getDeviceClientInfo } from './utils/deviceFingerprint';
import { buildAdminInviteToastContent } from './utils/adminInviteStatus';
import {
  countActiveUniversityAdmins,
  evaluateAdminStatusToggle,
  MAX_UNIVERSITY_ADMINS,
} from './utils/adminSeats';
import { formatUtcToLocal } from './utils/localTime';
import {
  PERSISTED_ARRAY_STORAGE_KEYS,
  PERSISTED_OBJECT_STORAGE_KEYS,
  findRemovedIds,
  loadPersistedArray,
  loadPersistedObject,
  mergeById,
  savePersistedJson,
} from './utils/workspacePersistence';
import {
  dedupeStrings,
  reconcileCourseStudentCounts,
  syncCourseAssignmentToUsers,
  syncUserCourseAssignments,
} from './utils/courseAssignmentSync';
import {
  propagateCourseCodeEdit,
  propagateDepartmentNameEdit,
  propagateUniversityNameEdit,
  propagateUserProfileEdit,
} from './utils/entitySync';

const ROLE_DISPLAY_NAMES: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  university_admin: 'University Admin',
  teacher: 'Teacher / Faculty',
  student: 'Student',
};

const VALID_PORTAL_ROLES: UserRole[] = ['super_admin', 'university_admin', 'teacher', 'student'];

function evaluateUrlAccess(lockedRole: UserRole | null) {
  return evaluateUrlAccessForLocation(lockedRole, window.location);
}

class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex items-center justify-center p-6">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 max-w-md w-full space-y-3">
            <h2 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Application Notice</h2>
            <p className="text-xs text-[#64748B] dark:text-slate-400 break-words">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] rounded-lg cursor-pointer"
            >
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ensureCleanLaunchStorage() {
  try {
    if (!localStorage.getItem(FRESH_START_MIGRATION_KEY)) {
      clearAllAutoQuizLocalStorage();
      localStorage.setItem(FRESH_START_MIGRATION_KEY, '1');
    }
  } catch {
    // ignore storage errors
  }
}

const EMPTY_UNIVERSITY: University = {
  id: '',
  name: 'No Institution Provisioned',
  code: 'N/A',
  officialEmail: '',
  website: '',
  location: '',
  logoText: 'AQ',
  status: 'pending',
  subscriptionTier: 'plan_management',
  subscriptionStatus: 'active',
  startDate: '',
  endDate: '',
  activeAdminCount: 0,
  aiDailyQuota: 0,
  aiRequestsToday: 0,
  departmentCount: 0,
  programCount: 0,
  courseCount: 0,
  teacherCount: 0,
  studentCount: 0,
  createdAt: '',
};

const EMPTY_TEACHER_PROFILE: UserProfile = {
  uid: '',
  email: '',
  displayName: 'No Faculty Assigned',
  role: 'teacher',
  universityId: '',
  status: 'active',
  assignedCourseIds: [],
  createdAt: '',
};

const EMPTY_STUDENT_PROFILE: UserProfile = {
  uid: '',
  email: '',
  displayName: 'No Student Profile',
  role: 'student',
  universityId: '',
  status: 'active',
  assignedCourseIds: [],
  createdAt: '',
};

export default function App() {
  useState(() => {
    ensureCleanLaunchStorage();
    return true;
  });
  const [firebaseUser, setFirebaseUser] = useState<SupabaseAuthUser | null>(null);
  const googleExchangeInFlightRef = useRef(false);
  const [authReady, setAuthReady] = useState(false);
  const [sessionRestoring, setSessionRestoring] = useState<boolean>(() =>
    Boolean(isPortalPathname(window.location.pathname) || getServerSessionToken())
  );
  const [needsSuperAdminInitialPassword, setNeedsSuperAdminInitialPassword] = useState(false);
  const [superAdminNewPw, setSuperAdminNewPw] = useState('');
  const [superAdminConfirmPw, setSuperAdminConfirmPw] = useState('');
  const [superAdminPwBusy, setSuperAdminPwBusy] = useState(false);
  const [superAdminPwError, setSuperAdminPwError] = useState<string | null>(null);

  const initialUrlAccess = evaluateUrlAccess(null);
  const initialPortalPendingRestore =
    !initialUrlAccess.allowed && isPortalPathname(window.location.pathname);

  const [viewMode, setViewMode] = useState<'landing' | 'workspace'>('landing');
  const [landingRoute, setLandingRoute] = useState<string>(
    initialUrlAccess.allowed && initialUrlAccess.mode === 'landing' ? initialUrlAccess.publicRoute : 'home'
  );
  const [activeRole, setActiveRole] = useState<UserRole>('super_admin');
  const [sessionLockedRole, setSessionLockedRole] = useState<UserRole | null>(null);
  const [sessionLockedUniId, setSessionLockedUniId] = useState<string | null>(null);
  const [forbiddenState, setForbiddenState] = useState<{ attemptedTarget: string; reason: string } | null>(
    initialUrlAccess.allowed || initialPortalPendingRestore
      ? null
      : { attemptedTarget: initialUrlAccess.attemptedTarget, reason: initialUrlAccess.reason }
  );
  const sessionLockedRoleRef = useRef<UserRole | null>(sessionLockedRole);
  const forbiddenRef = useRef(forbiddenState);
  sessionLockedRoleRef.current = sessionLockedRole;
  forbiddenRef.current = forbiddenState;

  const [activeTab, setActiveTab] = useState<string>('overview');
  const [selectedUniId, setSelectedUniId] = useState<string>('');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('autoquiz_dark_theme') === 'true';
    } catch {
      return false;
    }
  });

  const toggleDarkMode = () => {
    setIsDarkMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('autoquiz_dark_theme', String(next));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
  }, [isDarkMode]);

  useEffect(() => {
    const handleLocationCheck = () => {
      const check = evaluateUrlAccess(sessionLockedRoleRef.current);
      if (!check.allowed) {
        setForbiddenState({
          attemptedTarget: check.attemptedTarget,
          reason: check.reason,
        });
        return;
      }
      setForbiddenState(null);
      if (check.mode === 'landing') {
        setOfficialFocusActive(false);
        setViewMode('landing');
        setLandingRoute(check.publicRoute);
        if (!sessionLockedRoleRef.current && isPortalPathname(window.location.pathname)) {
          window.history.replaceState({}, '', '/');
        }
      } else {
        setOfficialFocusActive(false);
        setActiveRole(check.role);
        setViewMode('workspace');
      }
    };
    window.addEventListener('popstate', handleLocationCheck);
    window.addEventListener('hashchange', handleLocationCheck);
    return () => {
      window.removeEventListener('popstate', handleLocationCheck);
      window.removeEventListener('hashchange', handleLocationCheck);
    };
  }, []);

  // App-wide toast notification system
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showToast = (
    message: string,
    type: 'success' | 'warning' | 'error' | 'info' = 'info',
    title?: string
  ) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, title, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  // Helper to deduplicate universities by name, ID, and email
  function deduplicateUniversities(list: University[]): University[] {
    const seenNames = new Set<string>();
    const seenIds = new Set<string>();
    const seenEmails = new Set<string>();
    const result: University[] = [];
    for (const u of list) {
      const normName = (u.name || '').trim().toLowerCase();
      const normEmail = (u.officialEmail || '').trim().toLowerCase();
      if (!seenIds.has(u.id) && !seenNames.has(normName) && (!normEmail || !seenEmails.has(normEmail))) {
        seenIds.add(u.id);
        seenNames.add(normName);
        if (normEmail) seenEmails.add(normEmail);
        result.push(u);
      }
    }
    return result;
  }

  // Platform & Multi-Tenant State
  const [universities, setUniversities] = useState<University[]>(() => {
    try {
      const saved = localStorage.getItem('autoquiz_universities');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return deduplicateUniversities(parsed);
        }
      }
    } catch {
      // fallback
    }
    return deduplicateUniversities(SEED_UNIVERSITIES);
  });

  const [uniApplications, setUniApplications] = useState<UniversityApplication[]>(() => {
    try {
      const saved = localStorage.getItem('autoquiz_applications');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // fallback
    }
    return SEED_UNIVERSITY_APPLICATIONS;
  });

  const [applicantIntakes, setApplicantIntakes] = useState<ApplicantIntake[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.applicantIntakes, SEED_APPLICANT_INTAKES)
  );
  const [users, setUsers] = useState<UserProfile[]>(() => {
    const loaded = loadPersistedArray<UserProfile>(PERSISTED_ARRAY_STORAGE_KEYS.users, SEED_USERS);
    return loaded.length > 0 ? loaded : SEED_USERS;
  });
  const [departments, setDepartments] = useState<Department[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.departments, SEED_DEPARTMENTS)
  );
  const [programs, setPrograms] = useState<Program[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.programs, SEED_PROGRAMS)
  );
  const [courses, setCourses] = useState<Course[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.courses, SEED_COURSES)
  );
  const [teacherInvitations, setTeacherInvitations] = useState<TeacherInvitation[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.teacherInvitations, SEED_TEACHER_INVITATIONS)
  );
  const [modules, setModules] = useState<CourseModule[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.modules, SEED_MODULES)
  );
  const [materials, setMaterials] = useState<LectureMaterial[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.materials, SEED_MATERIALS)
  );
  const [questions, setQuestions] = useState<QuestionItem[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.questions, SEED_QUESTIONS)
  );
  const [assessments, setAssessments] = useState<Assessment[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.assessments, SEED_ASSESSMENTS)
  );
  const [attempts, setAttempts] = useState<QuizAttempt[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.attempts, SEED_ATTEMPTS)
  );
  const [billing, setBilling] = useState<BillingTransaction[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.billing, SEED_BILLING)
  );
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.auditLogs, SEED_AUDIT_LOGS)
  );
  const [aiLogs, setAiLogs] = useState<AiUsageLog[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.aiLogs, SEED_AI_USAGE)
  );
  const [aiPolicy, setAiPolicy] = useState<AiPolicyConfig>(() =>
    loadPersistedObject(PERSISTED_OBJECT_STORAGE_KEYS.aiPolicy, SEED_AI_POLICY)
  );
  const [tickets, setTickets] = useState<SupportTicket[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.tickets, SEED_SUPPORT_TICKETS)
  );
  const [integrations, setIntegrations] = useState<IntegrationStatus[]>(() => {
    const loaded = loadPersistedArray<IntegrationStatus>(PERSISTED_ARRAY_STORAGE_KEYS.integrations, SEED_INTEGRATIONS);
    return loaded.length > 0 ? loaded : SEED_INTEGRATIONS;
  });
  const [emailLogs, setEmailLogs] = useState<EmailDeliveryLog[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.emailLogs, SEED_EMAIL_LOGS)
  );
  const [jobs, setJobs] = useState<BackgroundJob[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.jobs, SEED_JOBS)
  );
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(() =>
    loadPersistedObject(PERSISTED_OBJECT_STORAGE_KEYS.platformSettings, SEED_PLATFORM_SETTINGS)
  );
  const [exportHistory, setExportHistory] = useState<ExportRecord[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.exportHistory, SEED_EXPORTS)
  );
  const [teacherNotifications, setTeacherNotifications] = useState<TeacherNotification[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.teacherNotifications, SEED_TEACHER_NOTIFICATIONS)
  );
  const [teacherPreferences, setTeacherPreferences] = useState<TeacherPreferences>(() =>
    loadPersistedObject(PERSISTED_OBJECT_STORAGE_KEYS.teacherPreferences, SEED_TEACHER_PREFERENCES)
  );
  const [proctoringEvents, setProctoringEvents] = useState<ProctoringEvent[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.proctoringEvents, SEED_PROCTORING_EVENTS)
  );
  const [studentNotifications, setStudentNotifications] = useState<StudentNotification[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.studentNotifications, SEED_STUDENT_NOTIFICATIONS)
  );
  const [studentPreferences, setStudentPreferences] = useState<StudentPreferences>(() =>
    loadPersistedObject(PERSISTED_OBJECT_STORAGE_KEYS.studentPreferences, SEED_STUDENT_PREFERENCES)
  );
  const [reassessmentAuthorizations, setReassessmentAuthorizations] = useState<ReassessmentAuthorization[]>(() =>
    loadPersistedArray(PERSISTED_ARRAY_STORAGE_KEYS.reassessmentAuthorizations, [])
  );
  const [authenticatedSessionEmail, setAuthenticatedSessionEmail] = useState<string | null>(null);
  const [studentPdfDownloads, setStudentPdfDownloads] = useState<number>(0);
  const [officialFocusActive, setOfficialFocusActive] = useState<boolean>(false);
  const [firestoreSyncing, setFirestoreSyncing] = useState(false);
  const [stripeConfig, setStripeConfig] = useState<StripeConfigStatus>({
    stripeConfigured: false,
    webhookConfigured: false,
    publishableKeyConfigured: false,
    mode: 'unconfigured',
  });
  const [workspaceHydratedVersion, setWorkspaceHydratedVersion] = useState(0);
  const wsHydratedKeyRef = useRef<string | null>(null);
  const wsLastSyncedRef = useRef<{
    arrays: Record<string, { json: string; items: Record<string, any>[] }>;
    aiPolicy: string;
    platformSettings: string;
    teacherPreferences: string;
    studentPreferences: string;
  } | null>(null);
  const wsSyncTimerRef = useRef<number | null>(null);
  const wsLatestStateRef = useRef<Record<string, any>>({});

  useEffect(() => {
    wsLatestStateRef.current = {
      universities,
      uniApplications,
      applicantIntakes,
      users,
      departments,
      programs,
      courses,
      teacherInvitations,
      modules,
      materials,
      questions,
      assessments,
      attempts,
      billing,
      auditLogs,
      aiLogs,
      tickets,
      integrations,
      emailLogs,
      jobs,
      exportHistory,
      teacherNotifications,
      proctoringEvents,
      studentNotifications,
      reassessmentAuthorizations,
      aiPolicy,
      platformSettings,
      teacherPreferences,
      studentPreferences,
    };
  }, [
    universities,
    uniApplications,
    applicantIntakes,
    users,
    departments,
    programs,
    courses,
    teacherInvitations,
    modules,
    materials,
    questions,
    assessments,
    attempts,
    billing,
    auditLogs,
    aiLogs,
    tickets,
    integrations,
    emailLogs,
    jobs,
    exportHistory,
    teacherNotifications,
    proctoringEvents,
    studentNotifications,
    reassessmentAuthorizations,
    aiPolicy,
    platformSettings,
    teacherPreferences,
    studentPreferences,
  ]);

  // Persist every collection locally so refreshes and logouts never drop user-created data
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.universities, universities); }, [universities]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.uniApplications, uniApplications); }, [uniApplications]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.applicantIntakes, applicantIntakes); }, [applicantIntakes]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.users, users); }, [users]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.departments, departments); }, [departments]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.programs, programs); }, [programs]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.courses, courses); }, [courses]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.teacherInvitations, teacherInvitations); }, [teacherInvitations]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.modules, modules); }, [modules]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.materials, materials); }, [materials]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.questions, questions); }, [questions]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.assessments, assessments); }, [assessments]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.attempts, attempts); }, [attempts]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.billing, billing); }, [billing]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.auditLogs, auditLogs); }, [auditLogs]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.aiLogs, aiLogs); }, [aiLogs]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.tickets, tickets); }, [tickets]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.integrations, integrations); }, [integrations]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.emailLogs, emailLogs); }, [emailLogs]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.jobs, jobs); }, [jobs]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.exportHistory, exportHistory); }, [exportHistory]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.teacherNotifications, teacherNotifications); }, [teacherNotifications]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.proctoringEvents, proctoringEvents); }, [proctoringEvents]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.studentNotifications, studentNotifications); }, [studentNotifications]);
  useEffect(() => { savePersistedJson(PERSISTED_ARRAY_STORAGE_KEYS.reassessmentAuthorizations, reassessmentAuthorizations); }, [reassessmentAuthorizations]);
  useEffect(() => { savePersistedJson(PERSISTED_OBJECT_STORAGE_KEYS.aiPolicy, aiPolicy); }, [aiPolicy]);
  useEffect(() => { savePersistedJson(PERSISTED_OBJECT_STORAGE_KEYS.platformSettings, platformSettings); }, [platformSettings]);
  useEffect(() => { savePersistedJson(PERSISTED_OBJECT_STORAGE_KEYS.teacherPreferences, teacherPreferences); }, [teacherPreferences]);
  useEffect(() => { savePersistedJson(PERSISTED_OBJECT_STORAGE_KEYS.studentPreferences, studentPreferences); }, [studentPreferences]);

  const flushWorkspaceSync = async (forceFull = false, options?: { keepalive?: boolean }) => {
    if (!wsHydratedKeyRef.current) return;
    if (wsSyncTimerRef.current) {
      window.clearTimeout(wsSyncTimerRef.current);
      wsSyncTimerRef.current = null;
    }
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    if (!headers.Authorization) return;

    const current = wsLatestStateRef.current;
    const prevSnap = wsLastSyncedRef.current;
    const arrayKeys = Object.keys(PERSISTED_ARRAY_STORAGE_KEYS);
    const collectionsToSend: Record<string, Record<string, any>[]> = {};
    const deletedIds: Record<string, string[]> = {};
    let hasChanges = false;

    const nextArraysSnap: Record<string, { json: string; items: Record<string, any>[] }> = {};
    for (const key of arrayKeys) {
      const items = (Array.isArray(current[key]) ? current[key] : []) as Record<string, any>[];
      const json = JSON.stringify(items);
      nextArraysSnap[key] = { json, items };
      const prevEntry = prevSnap?.arrays[key];
      if (forceFull || !prevEntry || prevEntry.json !== json) {
        collectionsToSend[key] = items;
        hasChanges = true;
        if (prevEntry && prevEntry.items.length > 0) {
          const idKey = key === 'users' ? 'uid' : 'id';
          const removed = findRemovedIds(prevEntry.items, items, idKey);
          if (removed.length > 0) {
            deletedIds[key] = removed;
          }
        }
      }
    }

    const payload: Record<string, any> = { collections: collectionsToSend };
    if (Object.keys(deletedIds).length > 0) {
      payload.deletedIds = deletedIds;
    }
    const aiPolicyJson = JSON.stringify(current.aiPolicy);
    if (forceFull || !prevSnap || prevSnap.aiPolicy !== aiPolicyJson) {
      payload.aiPolicy = current.aiPolicy;
      hasChanges = true;
    }
    const settingsJson = JSON.stringify(current.platformSettings);
    if (forceFull || !prevSnap || prevSnap.platformSettings !== settingsJson) {
      payload.platformSettings = current.platformSettings;
      hasChanges = true;
    }
    const teacherPrefJson = JSON.stringify(current.teacherPreferences);
    if (forceFull || !prevSnap || prevSnap.teacherPreferences !== teacherPrefJson) {
      payload.teacherPreferences = current.teacherPreferences;
      hasChanges = true;
    }
    const studentPrefJson = JSON.stringify(current.studentPreferences);
    if (forceFull || !prevSnap || prevSnap.studentPreferences !== studentPrefJson) {
      payload.studentPreferences = current.studentPreferences;
      hasChanges = true;
    }

    if (!hasChanges) return;

    try {
      const res = await fetch('/api/workspace/sync', {
        method: 'POST',
        headers,
        credentials: 'include',
        keepalive: Boolean(options?.keepalive),
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        wsLastSyncedRef.current = {
          arrays: nextArraysSnap,
          aiPolicy: aiPolicyJson,
          platformSettings: settingsJson,
          teacherPreferences: teacherPrefJson,
          studentPreferences: studentPrefJson,
        };
      }
    } catch {
      // LocalStorage copy remains intact; retry on next edit or logout flush
    }
  };

  // Hydrate server-persisted workspace state whenever a user session becomes active
  useEffect(() => {
    const email = authenticatedSessionEmail || firebaseUser?.email || '';
    const role = sessionLockedRole;
    if (!email || !role || viewMode !== 'workspace') return;
    const sessionKey = `${email.toLowerCase()}:${role}:${sessionLockedUniId || 'platform'}`;
    if (wsHydratedKeyRef.current === sessionKey) return;

    let cancelled = false;
    const hydrate = async () => {
      try {
        const headers = await getAuthHeaders();
        if (!headers.Authorization || cancelled) return;
        const res = await fetch('/api/workspace/state', { method: 'GET', headers });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled || !data?.collections) return;

        const cols = data.collections as Record<string, any[]>;
        const cur = wsLatestStateRef.current;

        const mergedUnis = Array.isArray(cols.universities)
          ? deduplicateUniversities(mergeById(cur.universities || [], cols.universities, 'id') as University[])
          : (cur.universities as University[]);
        const mergedApps = Array.isArray(cols.uniApplications) ? mergeById(cur.uniApplications || [], cols.uniApplications, 'id') : cur.uniApplications;
        const mergedIntakes = Array.isArray(cols.applicantIntakes) ? mergeById(cur.applicantIntakes || [], cols.applicantIntakes, 'id') : cur.applicantIntakes;
        const mergedUsers = Array.isArray(cols.users) ? mergeById(cur.users || [], cols.users, 'uid') : cur.users;
        const mergedDepts = Array.isArray(cols.departments) ? mergeById(cur.departments || [], cols.departments, 'id') : cur.departments;
        const mergedProgs = Array.isArray(cols.programs) ? mergeById(cur.programs || [], cols.programs, 'id') : cur.programs;
        const mergedCourses = Array.isArray(cols.courses) ? mergeById(cur.courses || [], cols.courses, 'id') : cur.courses;
        const mergedInvs = Array.isArray(cols.teacherInvitations) ? mergeById(cur.teacherInvitations || [], cols.teacherInvitations, 'id') : cur.teacherInvitations;
        const mergedMods = Array.isArray(cols.modules) ? mergeById(cur.modules || [], cols.modules, 'id') : cur.modules;
        const mergedMats = Array.isArray(cols.materials) ? mergeById(cur.materials || [], cols.materials, 'id') : cur.materials;
        const mergedQs = Array.isArray(cols.questions) ? mergeById(cur.questions || [], cols.questions, 'id') : cur.questions;
        const mergedAsmts = Array.isArray(cols.assessments) ? mergeById(cur.assessments || [], cols.assessments, 'id') : cur.assessments;
        const mergedAtts = Array.isArray(cols.attempts) ? mergeById(cur.attempts || [], cols.attempts, 'id') : cur.attempts;
        const mergedBilling = Array.isArray(cols.billing) ? mergeById(cur.billing || [], cols.billing, 'id') : cur.billing;
        const mergedAudit = Array.isArray(cols.auditLogs) ? mergeById(cur.auditLogs || [], cols.auditLogs, 'id') : cur.auditLogs;
        const mergedAiLogs = Array.isArray(cols.aiLogs) ? mergeById(cur.aiLogs || [], cols.aiLogs, 'id') : cur.aiLogs;
        const mergedTickets = Array.isArray(cols.tickets) ? mergeById(cur.tickets || [], cols.tickets, 'id') : cur.tickets;
        const mergedIntegs = Array.isArray(cols.integrations) && cols.integrations.length > 0
          ? mergeById(cur.integrations || [], cols.integrations, 'id')
          : cur.integrations;
        const mergedEmails = Array.isArray(cols.emailLogs) ? mergeById(cur.emailLogs || [], cols.emailLogs, 'id') : cur.emailLogs;
        const mergedJobs = Array.isArray(cols.jobs) ? mergeById(cur.jobs || [], cols.jobs, 'id') : cur.jobs;
        const mergedExports = Array.isArray(cols.exportHistory) ? mergeById(cur.exportHistory || [], cols.exportHistory, 'id') : cur.exportHistory;
        const mergedTNotifs = Array.isArray(cols.teacherNotifications) ? mergeById(cur.teacherNotifications || [], cols.teacherNotifications, 'id') : cur.teacherNotifications;
        const mergedProc = Array.isArray(cols.proctoringEvents) ? mergeById(cur.proctoringEvents || [], cols.proctoringEvents, 'id') : cur.proctoringEvents;
        const mergedSNotifs = Array.isArray(cols.studentNotifications) ? mergeById(cur.studentNotifications || [], cols.studentNotifications, 'id') : cur.studentNotifications;
        const mergedReassess = Array.isArray(cols.reassessmentAuthorizations) ? mergeById(cur.reassessmentAuthorizations || [], cols.reassessmentAuthorizations, 'id') : cur.reassessmentAuthorizations;

        setUniversities(mergedUnis);
        setUniApplications(mergedApps);
        setApplicantIntakes(mergedIntakes);
        setUsers(mergedUsers);
        setDepartments(mergedDepts);
        setPrograms(mergedProgs);
        setCourses(mergedCourses);
        setTeacherInvitations(mergedInvs);
        setModules(mergedMods);
        setMaterials(mergedMats);
        setQuestions(mergedQs);
        setAssessments(mergedAsmts);
        setAttempts(mergedAtts);
        setBilling(mergedBilling);
        setAuditLogs(mergedAudit);
        setAiLogs(mergedAiLogs);
        setTickets(mergedTickets);
        setIntegrations(mergedIntegs);
        setEmailLogs(mergedEmails);
        setJobs(mergedJobs);
        setExportHistory(mergedExports);
        setTeacherNotifications(mergedTNotifs);
        setProctoringEvents(mergedProc);
        setStudentNotifications(mergedSNotifs);
        setReassessmentAuthorizations(mergedReassess);

        const nextAiPolicy = data.aiPolicy ? { ...cur.aiPolicy, ...data.aiPolicy } : cur.aiPolicy;
        const nextSettings = data.platformSettings ? { ...cur.platformSettings, ...data.platformSettings } : cur.platformSettings;
        const nextTPrefs = data.teacherPreferences ? { ...cur.teacherPreferences, ...data.teacherPreferences } : cur.teacherPreferences;
        const nextSPrefs = data.studentPreferences ? { ...cur.studentPreferences, ...data.studentPreferences } : cur.studentPreferences;

        if (data.aiPolicy) setAiPolicy(nextAiPolicy);
        if (data.platformSettings) setPlatformSettings(nextSettings);
        if (data.teacherPreferences) setTeacherPreferences(nextTPrefs);
        if (data.studentPreferences) setStudentPreferences(nextSPrefs);

        // Baseline snapshot reflects only server state so any local-only records get synced up immediately
        const baselineArrays: Record<string, { json: string; items: Record<string, any>[] }> = {};
        for (const key of Object.keys(PERSISTED_ARRAY_STORAGE_KEYS)) {
          const srvItems = Array.isArray(cols[key]) ? cols[key] : [];
          baselineArrays[key] = { json: JSON.stringify(srvItems), items: srvItems };
        }
        wsLastSyncedRef.current = {
          arrays: baselineArrays,
          aiPolicy: JSON.stringify(data.aiPolicy || {}),
          platformSettings: JSON.stringify(data.platformSettings || {}),
          teacherPreferences: JSON.stringify(data.teacherPreferences || {}),
          studentPreferences: JSON.stringify(data.studentPreferences || {}),
        };
        wsHydratedKeyRef.current = sessionKey;
        setWorkspaceHydratedVersion((v) => v + 1);
      } catch {
        // Non-blocking: localStorage keeps everything available in this browser
      }
    };
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [authenticatedSessionEmail, firebaseUser, sessionLockedRole, sessionLockedUniId, viewMode]);

  // Debounced auto-sync of user mutations to the server store
  useEffect(() => {
    if (!wsHydratedKeyRef.current) return;
    if (wsSyncTimerRef.current) {
      window.clearTimeout(wsSyncTimerRef.current);
    }
    wsSyncTimerRef.current = window.setTimeout(() => {
      void flushWorkspaceSync();
    }, 500);
    return () => {
      if (wsSyncTimerRef.current) {
        window.clearTimeout(wsSyncTimerRef.current);
        wsSyncTimerRef.current = null;
      }
    };
  }, [
    workspaceHydratedVersion,
    universities,
    uniApplications,
    applicantIntakes,
    users,
    departments,
    programs,
    courses,
    teacherInvitations,
    modules,
    materials,
    questions,
    assessments,
    attempts,
    billing,
    auditLogs,
    aiLogs,
    tickets,
    integrations,
    emailLogs,
    jobs,
    exportHistory,
    teacherNotifications,
    proctoringEvents,
    studentNotifications,
    reassessmentAuthorizations,
    aiPolicy,
    platformSettings,
    teacherPreferences,
    studentPreferences,
  ]);

  // Flush unsynced edits immediately if the user reloads or closes the tab
  useEffect(() => {
    const flushNow = () => {
      if (wsHydratedKeyRef.current) {
        void flushWorkspaceSync(false, { keepalive: true });
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushNow();
      }
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Persist tab and selected university in tab-scoped sessionStorage across reloads
  useEffect(() => {
    if (!sessionLockedRole || viewMode !== 'workspace') return;
    saveTabSessionUi({
      activeTab,
      selectedUniId: sessionLockedRole === 'super_admin' ? selectedUniId : sessionLockedUniId || selectedUniId,
    });
  }, [activeTab, selectedUniId, sessionLockedRole, sessionLockedUniId, viewMode]);

  // Hydrate active verified institutions on public launch so directories and application forms are populated
  useEffect(() => {
    let cancelled = false;
    fetch('/api/public/universities')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.universities) || data.universities.length === 0) return;
        setUniversities((prev) => {
          const existingIds = new Set(prev.map((u) => u.id));
          const additions = (data.universities as University[]).filter((u) => u && u.id && !existingIds.has(u.id));
          return additions.length > 0 ? deduplicateUniversities([...prev, ...additions]) : prev;
        });
      })
      .catch(() => {
        // Non-blocking fallback
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeSessionEmail = authenticatedSessionEmail || firebaseUser?.email || null;

  const appendAuditLog = (
    universityId: string,
    actorRole: string,
    action: string,
    target: string,
    details: string,
    result: 'success' | 'denied' | 'failed' = 'success'
  ) => {
    setAuditLogs((prev) => [
      {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        universityId,
        actorEmail: firebaseUser?.email || activeSessionEmail || '',
        actorRole,
        action,
        target,
        details,
        result,
        createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      },
      ...prev,
    ]);
  };

  // Boot Supabase auth listener (Google OAuth PKCE callback + email session) & server session restore
  useEffect(() => {
    let cancelled = false;

    const exchangeSupabaseSessionIfNeeded = async (user: SupabaseAuthUser) => {
      if (getServerSessionToken() || googleExchangeInFlightRef.current || cancelled) return;
      const accessToken = await getCurrentSupabaseAccessToken();
      if (!accessToken || cancelled) return;
      googleExchangeInFlightRef.current = true;
      try {
        const res = await fetch('/api/auth/google-session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            displayName: user.displayName || undefined,
            device: getDeviceClientInfo(),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !data?.ok || !data?.user) {
          setServerSessionToken(null);
          setAuthenticatedSessionEmail(null);
          setSessionLockedRole(null);
          setSessionLockedUniId(null);
          await signOutSupabase();
          const errorMessage =
            typeof data?.error === 'string'
              ? data.error
              : 'No activated account was found for this email. Redeem an Invitation Code or Student Token first.';
          showToast(errorMessage, 'warning', 'Activation Required');
          return;
        }
        handleAuthenticatedSession(data.user, {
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
      } finally {
        googleExchangeInFlightRef.current = false;
      }
    };

    const unsub = onSupabaseAuthChange((user) => {
      if (cancelled) return;
      setFirebaseUser(user);
      if (user?.email) {
        const nowStamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
        setUsers((prev) =>
          prev.map((u) =>
            (u.email || '').toLowerCase() === user.email!.toLowerCase()
              ? { ...u, lastLogin: nowStamp }
              : u
          )
        );
        void exchangeSupabaseSessionIfNeeded(user);
      }
      setAuthReady(true);
    });

    const restoreSessionOnBoot = async () => {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 12000);
      try {
        if (cancelled) return;

        const headers = await getAuthHeaders();
        const res = await fetch('/api/auth/session', {
          method: 'GET',
          headers,
          credentials: 'include',
          signal: controller.signal,
        });
        if (cancelled) return;

        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data?.ok && data?.authenticated && data?.user) {
            const restored = data.user as {
              uid: string;
              email: string;
              displayName: string;
              role: UserRole;
              universityId: string;
            };
            if (typeof data.sessionToken === 'string') {
              setServerSessionToken(data.sessionToken);
            }
            const savedUi = getSavedTabSessionUi();
            setAuthenticatedSessionEmail(restored.email);
            setSessionLockedRole(restored.role);
            setSessionLockedUniId(restored.role === 'super_admin' ? null : restored.universityId);
            setActiveRole(restored.role);

            const restoredUniId =
              restored.role === 'super_admin'
                ? savedUi.selectedUniId || restored.universityId
                : restored.universityId || savedUi.selectedUniId;
            if (restoredUniId && restoredUniId !== 'platform') {
              setSelectedUniId(restoredUniId);
            }

            const allowedTabs = PORTAL_NAVS[restored.role].map((nav) => nav.id);
            setActiveTab(resolveRestoredPortalTab(savedUi.activeTab, allowedTabs));

            if (restored.role === 'super_admin' && data.sessionToken) {
              fetch('/api/auth/super-admin/password-status', {
                headers: { Authorization: `Bearer ${data.sessionToken}` },
              })
                .then((r) => (r.ok ? r.json() : null))
                .then((statusData) => {
                  if (!cancelled && statusData) {
                    setNeedsSuperAdminInitialPassword(Boolean(statusData.needsInitialPassword));
                  }
                })
                .catch(() => {});
            }

            const urlCheck = evaluateUrlAccess(restored.role);
            if (!urlCheck.allowed) {
              setForbiddenState({
                attemptedTarget: urlCheck.attemptedTarget,
                reason: urlCheck.reason,
              });
            } else if (urlCheck.mode === 'workspace') {
              setForbiddenState(null);
              setViewMode('workspace');
              setActiveRole(urlCheck.role);
            } else {
              setForbiddenState(null);
              setViewMode('landing');
              setLandingRoute(urlCheck.publicRoute);
            }
            return;
          }
        }

        // No valid server session — clear stale client session token and enforce URL gate
        setServerSessionToken(null);
        clearTabSessionUi();
        const guestUrlCheck = evaluateUrlAccess(null);
        if (!guestUrlCheck.allowed) {
          setForbiddenState({
            attemptedTarget: guestUrlCheck.attemptedTarget,
            reason: guestUrlCheck.reason,
          });
        } else {
          setForbiddenState(null);
          setViewMode('landing');
          setLandingRoute(guestUrlCheck.mode === 'landing' ? guestUrlCheck.publicRoute : 'home');
          if (isPortalPathname(window.location.pathname)) {
            window.history.replaceState({}, '', '/');
          }
        }
      } catch {
        // Offline/transient failure: redirect unauthenticated portal routes back to landing cleanly
        const fallbackCheck = evaluateUrlAccess(sessionLockedRoleRef.current);
        if (!fallbackCheck.allowed) {
          setForbiddenState({
            attemptedTarget: fallbackCheck.attemptedTarget,
            reason: fallbackCheck.reason,
          });
        } else if (!sessionLockedRoleRef.current && fallbackCheck.mode === 'landing') {
          setViewMode('landing');
          setLandingRoute(fallbackCheck.publicRoute);
          if (isPortalPathname(window.location.pathname)) {
            window.history.replaceState({}, '', '/');
          }
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (!cancelled) {
          setSessionRestoring(false);
          setAuthReady(true);
        }
      }
    };

    void restoreSessionOnBoot();
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  // Load persisted public intakes from server only when authenticated as Super Admin or University Admin
  useEffect(() => {
    if (sessionLockedRole !== 'super_admin' && sessionLockedRole !== 'university_admin') {
      return;
    }
    let cancelled = false;
    void (async () => {
      const headers = await getAuthHeaders();
      if (!headers.Authorization || cancelled) return;
      try {
        const r = await fetch('/api/public/intake', { headers });
        if (!r.ok) return;
        const data = await r.json();
        if (cancelled || !Array.isArray(data.records)) return;
        const publicApps: UniversityApplication[] = [];
        const publicApplicants: ApplicantIntake[] = [];
        for (const rec of data.records) {
          if (rec.kind === 'university') {
            publicApps.push({
              id: rec.id,
              universityName: rec.universityName,
              officialEmail: rec.email,
              website: rec.website || '',
              location: rec.location || '',
              contactName: rec.contactName || '',
              proposedDomain: '',
              evidenceSummary: rec.statement || '',
              requestedPlan: (rec.requestedPlan as PlanId) || 'plan_study_hub',
              status: (rec.status as UniversityApplicationStatus) || 'Pending',
              reviewNotes: '',
              submittedByUid: 'public_intake',
              createdAt: rec.createdAt.slice(0, 10),
              charterPdfUrl: rec.charterPdfUrl,
              charterPdfName: rec.charterPdfName,
              charterPdfSize: rec.charterPdfSize,
            });
          } else {
            publicApplicants.push({
              id: rec.id,
              fullName: rec.fullName,
              email: rec.email,
              roleRequested: rec.roleRequested === 'teacher' ? 'teacher' : 'student',
              universityId: rec.universityId || '',
              departmentName: rec.departmentName || '',
              academicCode: rec.academicCode || '',
              statement: rec.statement || '',
              status: rec.status || 'pending',
              submittedByUid: 'public_intake',
              createdAt: rec.createdAt.slice(0, 10),
            });
          }
        }
        if (publicApps.length > 0) {
          setUniApplications((prev) => {
            const ids = new Set(prev.map((p) => p.id));
            return [...publicApps.filter((p) => !ids.has(p.id)), ...prev];
          });
        }
        if (publicApplicants.length > 0) {
          setApplicantIntakes((prev) => {
            const ids = new Set(prev.map((p) => p.id));
            return [...publicApplicants.filter((p) => !ids.has(p.id)), ...prev];
          });
        }
      } catch {
        // Ignore transient intake fetch failures
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionLockedRole, authenticatedSessionEmail, firebaseUser]);

  const verifyStripeCheckoutSession = async (
    sessionId: string,
    opts?: { navigateToSubscription?: boolean; silentPending?: boolean; fallbackUniId?: string }
  ): Promise<StripeVerifySessionResult> => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/billing/stripe/verify-session?sessionId=${encodeURIComponent(sessionId)}`, {
        headers,
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = typeof data?.error === 'string' ? data.error : 'Could not verify Stripe Checkout session.';
        if (!opts?.silentPending) {
          showToast(errMsg, 'error', 'Stripe Verification');
        }
        return { ok: false, error: errMsg };
      }

      const resolvedUniId = data.universityId || opts?.fallbackUniId || selectedUniId;
      const resolvedPlanId = (data.planId as PlanId) || 'plan_all_inclusive';
      setBilling((prev) => {
        const exists = prev.some(
          (tx) => tx.invoiceNumber === data.invoiceNumber || (data.sessionId && tx.stripeSessionId === data.sessionId)
        );
        const nextTx: BillingTransaction = {
          id: `tx_str_${Date.now()}`,
          universityId: resolvedUniId,
          universityName: data.universityName || resolvedUniId,
          planId: resolvedPlanId,
          amount: data.amount,
          currency: data.currency,
          status: data.paid ? 'succeeded' : 'pending',
          invoiceNumber: data.invoiceNumber,
          paymentProvider: data.paymentProvider || 'Stripe Checkout',
          stripeSessionId: data.sessionId,
          note: data.paid ? 'Verified via Stripe Checkout return' : 'Awaiting Stripe payment confirmation',
          createdAt: (data.processedAt || new Date().toISOString()).slice(0, 10),
        };
        return exists
          ? prev.map((tx) =>
              tx.invoiceNumber === data.invoiceNumber || tx.stripeSessionId === data.sessionId
                ? { ...tx, status: nextTx.status, note: nextTx.note }
                : tx
            )
          : [nextTx, ...prev];
      });

      if (data.paid) {
        handleChangeUniversityPlan(resolvedUniId, resolvedPlanId, 'STRIPE_CHECKOUT_SUCCEEDED');
        if (opts?.navigateToSubscription && sessionLockedRole !== 'super_admin') {
          setSelectedUniId(resolvedUniId);
          setSessionLockedRole('university_admin');
          setSessionLockedUniId(resolvedUniId);
          setForbiddenState(null);
          setViewMode('workspace');
          setActiveRole('university_admin');
          setActiveTab('subscription');
          window.history.replaceState({}, '', '/portal/university_admin');
        }
        showToast(
          `Stripe payment confirmed (${data.invoiceNumber}). Subscription is now active.`,
          'success',
          'Stripe Payment Verified'
        );
      } else if (!opts?.silentPending) {
        showToast(
          `Stripe session ${data.invoiceNumber} is currently "${data.status}".`,
          'info',
          'Stripe Checkout Status'
        );
      }

      return {
        ok: true,
        paid: Boolean(data.paid),
        status: data.status,
        invoiceNumber: data.invoiceNumber,
        universityId: resolvedUniId,
        planId: resolvedPlanId,
      };
    } catch {
      const errMsg = 'Unable to verify Stripe payment status.';
      if (!opts?.silentPending) {
        showToast(errMsg, 'error', 'Stripe Verification');
      }
      return { ok: false, error: errMsg };
    }
  };

  // Load Stripe capability metadata and verify any Stripe Checkout redirect return params
  useEffect(() => {
    fetch('/api/billing/stripe/config')
      .then((r) => r.json())
      .then((cfg: StripeConfigStatus) => {
        if (cfg && typeof cfg.stripeConfigured === 'boolean') {
          setStripeConfig(cfg);
          setIntegrations((prev) =>
            prev.map((item) =>
              item.id === 'int_payments'
                ? {
                    ...item,
                    status: cfg.stripeConfigured ? 'connected' : 'configured',
                    endpointOrAccount: cfg.stripeConfigured
                      ? `Stripe ${cfg.mode === 'live' ? 'Live' : 'Test'} Gateway (${
                          cfg.webhookConfigured ? 'Webhook Verified' : 'Webhook Pending'
                        })`
                      : 'Stripe Ready (Awaiting STRIPE_SECRET_KEY in Secrets)',
                  }
                : item
            )
          );
        }
      })
      .catch(() => {});

    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('stripe_session_id');
    const cancelled = params.get('stripe_cancelled');
    const returnUniId = params.get('uniId') || undefined;

    if (sessionId) {
      window.history.replaceState({}, '', window.location.pathname);
      void verifyStripeCheckoutSession(sessionId, {
        navigateToSubscription: true,
        fallbackUniId: returnUniId,
      });
    } else if (cancelled === '1') {
      window.history.replaceState({}, '', window.location.pathname);
      showToast('Stripe Checkout was cancelled. No charge was processed.', 'warning', 'Checkout Cancelled');
    }
  }, []);

  // Data is now hydrated directly from Supabase PostgreSQL via /api/workspace/state.
  const handleSeedFirestore = async () => {
    setFirestoreSyncing(true);
    try {
      await flushWorkspaceSync();
      appendAuditLog(
        'platform',
        'super_admin',
        'POSTGRES_SYNC',
        'universities',
        'Synchronized multi-tenant workspace state to Supabase PostgreSQL.'
      );
      showToast('Workspace synchronized to Supabase PostgreSQL.', 'success', 'Database Synced');
    } finally {
      setFirestoreSyncing(false);
    }
  };

  const triggerForbidden = (attemptedTarget: string, reason: string, actorRole?: string) => {
    setOfficialFocusActive(false);
    setForbiddenState({ attemptedTarget, reason });
    appendAuditLog(
      activeUniversity?.id || 'platform',
      actorRole || sessionLockedRole || 'guest',
      'ACCESS_FORBIDDEN_403',
      attemptedTarget,
      reason,
      'denied'
    );
  };

  const validateActionOnServer = async (
    action: string,
    payload: Record<string, unknown>,
    targetUniversityId?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const authHeaders = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const effectiveActorRole = sessionLockedRole || activeRole;
      const effectivePayload =
        effectiveActorRole === 'teacher' && payload.assignedCourseIds === undefined
          ? {
              ...payload,
              assignedCourseIds: activeTeacherProfile?.assignedCourseIds || [],
            }
          : payload;
      const res = await fetch('/api/actions/validate', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          action,
          actorRole: effectiveActorRole,
          actorUniversityId: sessionLockedUniId || activeUniversity?.id,
          targetUniversityId: targetUniversityId || activeUniversity?.id,
          payload: effectivePayload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || `Server rejected "${action}" validation.`;
        showToast(msg, 'error', res.status === 403 ? '403 Access Forbidden' : 'Server Validation Error');
        if (res.status === 403) {
          triggerForbidden(`/action/${action}`, msg, sessionLockedRole || activeRole);
        }
        return { ok: false, error: msg };
      }
      return { ok: true };
    } catch {
      const msg = 'Unable to reach server validation service. Action was blocked for safety.';
      showToast(msg, 'error', 'Validation Unavailable');
      return { ok: false, error: msg };
    }
  };

  const handleLandingRouteChange = (route: string) => {
    setForbiddenState(null);
    setLandingRoute(route);
    const targetPath = route === 'home' ? '/' : `/${route}`;
    if (window.location.pathname !== targetPath || window.location.search || window.location.hash) {
      window.history.pushState({}, '', targetPath);
    }
  };

  const handleEnterWorkspace = (role: UserRole, uniId?: string) => {
    if (!activeSessionEmail || !sessionLockedRole) {
      showToast('Please sign in first to open your dashboard.', 'warning', 'Sign In Required');
      return;
    }
    if (role !== sessionLockedRole) {
      triggerForbidden(
        `/portal/${role}`,
        `Access denied: your active ${ROLE_DISPLAY_NAMES[sessionLockedRole]} session cannot open another user's dashboard (${ROLE_DISPLAY_NAMES[role]}).`,
        sessionLockedRole
      );
      return;
    }

    const requestedUniId = uniId || selectedUniId || universities[0]?.id;
    if (role !== 'super_admin' && sessionLockedUniId && requestedUniId && requestedUniId !== sessionLockedUniId) {
      triggerForbidden(
        `/university/${requestedUniId}`,
        `Cross-institution access denied: your session is scoped exclusively to your assigned university.`,
        role
      );
      return;
    }

    setForbiddenState(null);
    setOfficialFocusActive(false);
    setSessionLockedRole(role);
    if (role !== 'super_admin' && requestedUniId) {
      setSessionLockedUniId(requestedUniId);
    }
    setActiveRole(role);
    setActiveTab(PORTAL_NAVS[role][0].id);
    if (uniId) setSelectedUniId(uniId);

    const targetUniId = requestedUniId;
    const nowStamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
    let loggedInUser: UserProfile | undefined;
    setUsers((prev) => {
      const matchedByEmail = findUserProfileByEmail(prev, activeSessionEmail, role);
      const targetUser =
        matchedByEmail ||
        prev.find((u) => u.role === role && (role === 'super_admin' || u.universityId === targetUniId)) ||
        prev.find((u) => u.role === role);
      loggedInUser = targetUser;
      if (!targetUser) return prev;
      return prev.map((u) => (u.uid === targetUser.uid ? { ...u, lastLogin: nowStamp } : u));
    });

    const checkEmail = activeSessionEmail || loggedInUser?.email || (role === 'super_admin' ? 'autoquizproaigenerator2026@gmail.com' : '');
    if (checkEmail) {
      void triggerDeviceLoginCheck(checkEmail, loggedInUser?.displayName || ROLE_DISPLAY_NAMES[role], role, targetUniId);
    }

    setViewMode('workspace');
    window.history.pushState({}, '', `/portal/${role}`);
  };

  const handleSwitchRole = (role: UserRole) => {
    if (role !== activeRole || (sessionLockedRole && role !== sessionLockedRole)) {
      triggerForbidden(
        `/portal/${role}`,
        `Access denied: switching from ${ROLE_DISPLAY_NAMES[activeRole]} to view another user's dashboard (${ROLE_DISPLAY_NAMES[role]}) is forbidden.`,
        activeRole
      );
      return;
    }
    setOfficialFocusActive(false);
    setActiveRole(role);
    setActiveTab(PORTAL_NAVS[role][0].id);
  };

  const handleSelectUniversityGuarded = (uniId: string) => {
    if (activeRole !== 'super_admin' && sessionLockedUniId && uniId !== sessionLockedUniId) {
      const targetUni = universities.find((u) => u.id === uniId);
      triggerForbidden(
        `/university/${uniId}`,
        `Cross-tenant access denied: "${targetUni?.name || uniId}" belongs to a different institution.`,
        activeRole
      );
      return;
    }
    setSelectedUniId(uniId);
  };

  const handleSignIn = async (): Promise<{
    ok: boolean;
    code?: string;
    role?: string | null;
    email?: string | null;
    error?: string;
  }> => {
    try {
      const oauthRes = await signInWithGoogleSupabase();
      if (!oauthRes.ok) {
        return { ok: false, error: oauthRes.error || 'Google sign-in could not be started.' };
      }
      // Supabase OAuth redirects to Google and back; onSupabaseAuthChange completes session exchange automatically.
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed. Please try again.';
      return { ok: false, error: msg };
    }
  };

  const handleGoogleSetPassword = async (
    newPassword: string,
    expectedEmail?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const accessToken = await getCurrentSupabaseAccessToken();
      if (!accessToken) {
        const oauthRes = await signInWithGoogleSupabase();
        if (!oauthRes.ok) {
          return { ok: false, error: oauthRes.error || 'Please sign in with Google first, then set your password.' };
        }
        return { ok: false, error: 'Redirecting to Google to verify your identity. Once signed in, click Set Password again.' };
      }

      const res = await fetch('/api/auth/google-set-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          newPassword,
          expectedEmail: expectedEmail?.trim().toLowerCase() || undefined,
          device: getDeviceClientInfo(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.user) {
        await signOutSupabase();
        return {
          ok: false,
          error: typeof data?.error === 'string' ? data.error : 'Could not update password via Google verification.',
        };
      }

      handleAuthenticatedSession(data.user, {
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
      showToast('Password updated via Google verification.', 'success', 'Password Set');
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google verification failed. Please try again.';
      return { ok: false, error: msg };
    }
  };

  const clearClientSessionState = async () => {
    try {
      await flushWorkspaceSync();
    } catch {
      // Keep localStorage copy safe even if network flush fails
    }
    wsHydratedKeyRef.current = null;
    wsLastSyncedRef.current = null;
    setServerSessionToken(null);
    clearTabSessionUi();
    setAuthenticatedSessionEmail(null);
    setSessionLockedRole(null);
    setSessionLockedUniId(null);
    setForbiddenState(null);
    setOfficialFocusActive(false);
    setViewMode('landing');
    setLandingRoute('home');
    window.history.replaceState({}, '', '/');
    await signOutSupabase();
  };

  // Top header Log Out: ends the current session so the same user or another user can log in with credentials
  // without forcing a post-Sign-Out confirmation email.
  const handleLogOut = async () => {
    try {
      await flushWorkspaceSync();
    } catch {
      // Non-blocking
    }
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    await clearClientSessionState();
    showToast(
      'You have logged out. Your saved data is preserved and ready when you sign in again.',
      'info',
      'Logged Out'
    );
  };

  // Settings Sign Out: tells the server to require a confirmation email (no invite code or access token)
  // the next time this account signs in.
  const handleFullSignOut = async () => {
    try {
      await flushWorkspaceSync();
    } catch {
      // Non-blocking
    }
    let confirmArmed = false;
    let errorDetail: string | null = null;
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      if (headers.Authorization) {
        const res = await fetch('/api/auth/sign-out', {
          method: 'POST',
          headers,
          credentials: 'include',
        });
        if (res.ok) {
          confirmArmed = true;
        } else {
          const data = await res.json().catch(() => null);
          errorDetail = typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`;
        }
      } else {
        errorDetail = 'Your active session token was missing or expired.';
      }
    } catch {
      errorDetail = 'Could not reach the server to schedule the next sign-in confirmation email.';
    }

    await clearClientSessionState();
    if (confirmArmed) {
      showToast(
        'Signed out. On your next sign-in, we will send a confirmation email to verify it is you.',
        'success',
        'Signed Out'
      );
    } else {
      showToast(
        `Signed out locally, but could not schedule the confirmation email (${errorDetail || 'session unavailable'}).`,
        'warning',
        'Signed Out'
      );
    }
  };

  const activeUniversity = universities.find((u) => u.id === selectedUniId) || universities[0] || EMPTY_UNIVERSITY;
  const activeDepartments = departments.filter((d) => d.universityId === activeUniversity.id);
  const activePrograms = programs.filter((p) => p.universityId === activeUniversity.id);
  const activeCourses = courses.filter((c) => c.universityId === activeUniversity.id);
  const activeModules = modules.filter((m) => m.universityId === activeUniversity.id);
  const activeMaterials = materials.filter((m) => m.universityId === activeUniversity.id);
  const activeQuestions = questions.filter((q) => q.universityId === activeUniversity.id);
  const activeAssessments = assessments.filter((a) => a.universityId === activeUniversity.id);
  const activeAttempts = attempts.filter((a) => a.universityId === activeUniversity.id);

  // Scoped Teacher Profile & Assigned Courses (Teacher manages only assigned courses)
  const activeTeacherProfile =
    findUserProfileByEmail(users, activeSessionEmail, 'teacher') ||
    users.find((u) => u.universityId === activeUniversity.id && u.role === 'teacher') ||
    users.find((u) => u.role === 'teacher') ||
    EMPTY_TEACHER_PROFILE;
  const matchedTeacherCourses = activeCourses.filter(
    (c) =>
      c.teacherUid === activeTeacherProfile.uid ||
      activeTeacherProfile.assignedCourseIds?.includes(c.id)
  );
  // Strictly restrict teachers to their assigned courses only (never fall back to all university courses)
  const teacherCourses = matchedTeacherCourses;
  const teacherAllowedDeptIdSet = new Set<string>([
    ...(activeTeacherProfile.departmentId ? [activeTeacherProfile.departmentId] : []),
    ...(activeTeacherProfile.allowedDepartmentIds || []),
    ...teacherCourses.map((c) => c.departmentId).filter(Boolean),
  ]);
  const teacherAllowedDepartments = activeDepartments.filter((d) => teacherAllowedDeptIdSet.has(d.id));
  const teacherCourseIdSet = new Set(teacherCourses.map((c) => c.id));
  const teacherModules = activeModules.filter((m) => teacherCourseIdSet.has(m.courseId));
  const teacherMaterials = activeMaterials.filter((m) => teacherCourseIdSet.has(m.courseId));
  const teacherQuestions = activeQuestions.filter((q) => teacherCourseIdSet.has(q.courseId));
  const teacherAssessments = activeAssessments.filter((a) => teacherCourseIdSet.has(a.courseId));
  const teacherAttempts = activeAttempts.filter((a) => teacherCourseIdSet.has(a.courseId));
  const teacherExports = exportHistory.filter((e) => e.universityId === activeUniversity.id);
  const teacherScopedNotifs = teacherNotifications.filter((n) => n.universityId === activeUniversity.id);

  // Scoped Student Profile, Enrolled Courses, and STRICT Shared Materials Only
  const activeStudentProfile =
    findUserProfileByEmail(users, activeSessionEmail, 'student') ||
    users.find((u) => u.universityId === activeUniversity.id && u.role === 'student') ||
    users.find((u) => u.role === 'student') ||
    EMPTY_STUDENT_PROFILE;
  const matchedStudentCourses = activeCourses.filter(
    (c) =>
      !activeStudentProfile.assignedCourseIds?.length ||
      activeStudentProfile.assignedCourseIds.includes(c.id)
  );
  const studentCourses = matchedStudentCourses.length > 0 ? matchedStudentCourses : activeCourses;
  const studentCourseIdSet = new Set(studentCourses.map((c) => c.id));
  const studentModules = activeModules.filter(
    (m) => studentCourseIdSet.has(m.courseId) && (m.status ?? 'published') === 'published'
  );
  const studentMaterials = activeMaterials.filter(
    (m) => (!m.courseId || studentCourseIdSet.has(m.courseId)) && m.visibility === 'shared'
  );
  const studentQuestions = activeQuestions.filter((q) => studentCourseIdSet.has(q.courseId));
  const studentAssessments = activeAssessments.filter(
    (a) => studentCourseIdSet.has(a.courseId) && a.status !== 'draft' && a.status !== 'archived'
  );
  const studentAttempts = activeAttempts.filter(
    (a) => studentCourseIdSet.has(a.courseId) && a.studentUid === activeStudentProfile.uid
  );
  const studentScopedNotifs = studentNotifications.filter((n) => n.universityId === activeUniversity.id);
  const studentScopedProctoring = proctoringEvents.filter(
    (e) => e.universityId === activeUniversity.id && e.studentUid === activeStudentProfile.uid
  );

  // Role-Scoped Notifications & Search Items for Shared DashboardShell
  const shellNotifications: ShellNotificationItem[] =
    activeRole === 'teacher'
      ? teacherScopedNotifs.map((n) => ({
          id: n.id,
          title: n.title,
          message: n.message,
          relatedTab: n.relatedTab,
          read: n.read,
          createdAt: n.createdAt,
        }))
      : activeRole === 'student'
      ? studentScopedNotifs.map((n) => ({
          id: n.id,
          title: n.title,
          message: n.message,
          relatedTab: n.relatedTab,
          read: n.read,
          createdAt: n.createdAt,
        }))
      : [];

  const handleToggleShellNotificationRead = (notId: string) => {
    if (activeRole === 'teacher') {
      setTeacherNotifications((prev) => prev.map((n) => (n.id === notId ? { ...n, read: !n.read } : n)));
    } else if (activeRole === 'student') {
      setStudentNotifications((prev) => prev.map((n) => (n.id === notId ? { ...n, read: !n.read } : n)));
    }
  };

  const shellSearchItems: ShellSearchItem[] =
    activeRole === 'student'
      ? [
          ...studentCourses.map((c) => ({
            id: `sr_c_${c.id}`,
            title: `${c.code} — ${c.title}`,
            subtitle: `Enrolled Course · ${c.teacherName}`,
            targetTab: 'study_hub',
          })),
          ...studentModules.map((m) => ({
            id: `sr_m_${m.id}`,
            title: `Module ${m.orderIndex}: ${m.title}`,
            subtitle: 'Course & Module Learning',
            targetTab: 'study_hub',
          })),
          ...studentMaterials.map((mat) => ({
            id: `sr_mat_${mat.id}`,
            title: mat.title,
            subtitle: `Shared Lecture Material · ${mat.fileType}`,
            targetTab: 'study_hub',
          })),
          ...studentAssessments.map((a) => ({
            id: `sr_a_${a.id}`,
            title: a.title,
            subtitle: `Official Assessment · Due ${a.dueDate}`,
            targetTab: 'assessments',
          })),
        ]
      : activeRole === 'teacher'
      ? [
          ...teacherCourses.map((c) => ({
            id: `sr_tc_${c.id}`,
            title: `${c.code} — ${c.title}`,
            subtitle: 'Assigned Course',
            targetTab: 'courses',
          })),
          ...teacherMaterials.map((m) => ({
            id: `sr_tm_${m.id}`,
            title: m.title,
            subtitle: `Lecture Material (${m.visibility})`,
            targetTab: 'materials',
          })),
          ...teacherAssessments.map((a) => ({
            id: `sr_ta_${a.id}`,
            title: a.title,
            subtitle: `Assessment · ${a.status}`,
            targetTab: 'assessments',
          })),
        ]
      : activeRole === 'university_admin'
      ? [
          ...activeDepartments.map((d) => ({
            id: `sr_d_${d.id}`,
            title: `${d.code} — ${d.name}`,
            subtitle: 'Department',
            targetTab: 'departments',
          })),
          ...activeCourses.map((c) => ({
            id: `sr_uc_${c.id}`,
            title: `${c.code} — ${c.title}`,
            subtitle: `Course · ${c.teacherName}`,
            targetTab: 'courses',
          })),
        ]
      : [
          ...universities.map((u) => ({
            id: `sr_u_${u.id}`,
            title: `${u.code} — ${u.name}`,
            subtitle: `University · ${u.status}`,
            targetTab: 'universities',
          })),
          ...uniApplications.map((app) => ({
            id: `sr_app_${app.id}`,
            title: app.universityName,
            subtitle: `Application · ${app.status}`,
            targetTab: 'applications',
          })),
        ];

  // Public Intake Handlers
  const handleSubmitApplicantIntake = async (payload: {
    fullName: string;
    email: string;
    roleRequested: 'student' | 'teacher';
    universityId: string;
    departmentName: string;
    academicCode: string;
    statement: string;
  }) => {
    const res = await fetch('/api/public/intake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'applicant', ...payload }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to submit application');

    const newIntake: ApplicantIntake = {
      id: data.record.id,
      fullName: payload.fullName,
      email: payload.email,
      roleRequested: payload.roleRequested,
      universityId: payload.universityId,
      departmentName: payload.departmentName,
      academicCode: payload.academicCode,
      statement: payload.statement,
      status: 'pending',
      submittedByUid: firebaseUser?.uid || 'public_intake',
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setApplicantIntakes((prev) => [newIntake, ...prev]);
    return { id: newIntake.id, status: newIntake.status };
  };

  const handleSubmitUniversityApplication = async (payload: {
    universityName: string;
    officialEmail: string;
    website: string;
    location: string;
    contactName: string;
    proposedDomain: string;
    evidenceSummary: string;
    requestedPlan: PlanId;
    charterPdfUrl?: string;
    charterPdfName?: string;
    charterPdfSize?: number;
  }) => {
    if (!platformSettings.openUniversityApplications) {
      throw new Error('Public university applications are temporarily closed by Platform Settings.');
    }
    const res = await fetch('/api/public/intake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'university',
        universityName: payload.universityName,
        email: payload.officialEmail,
        contactName: payload.contactName,
        website: payload.website,
        location: payload.location,
        requestedPlan: payload.requestedPlan,
        statement: payload.evidenceSummary,
        charterPdfUrl: payload.charterPdfUrl,
        charterPdfName: payload.charterPdfName,
        charterPdfSize: payload.charterPdfSize,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to submit university application');

    const newApp: UniversityApplication = {
      id: data.record.id,
      ...payload,
      status: 'Pending',
      reviewNotes: '',
      submittedByUid: firebaseUser?.uid || 'public_intake',
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setUniApplications((prev) => [newApp, ...prev]);
    return { id: newApp.id, status: newApp.status };
  };

  // Email Dispatch Helper (honest delivery reporting)
  const dispatchSystemEmail = async (recipient: string, subject: string, body: string) => {
    try {
      const authHeaders = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/admin/send-email', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ recipient, subject, body }),
      });
      const data = await res.json();
      const entry: EmailDeliveryLog = {
        id: `em_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        sender: data.sender || 'autoquizproaigenerator2026@gmail.com',
        recipient,
        subject,
        status: data.status === 'sent' ? 'sent' : res.ok ? 'queued' : 'failed',
        detail: data.detail || 'Dispatched to backend email queue.',
        createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      };
      setEmailLogs((prev) => [entry, ...prev]);
      return entry;
    } catch (err) {
      const entry: EmailDeliveryLog = {
        id: `em_${Date.now()}`,
        sender: 'autoquizproaigenerator2026@gmail.com',
        recipient,
        subject,
        status: 'failed',
        detail: err instanceof Error ? err.message : 'Email endpoint error',
        createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      };
      setEmailLogs((prev) => [entry, ...prev]);
      return entry;
    }
  };

  const recordEmailDispatchLog = (
    dispatch: {
      sender?: string;
      recipient?: string;
      subject?: string;
      status?: string;
      detail?: string;
      createdAt?: string;
    } | null | undefined,
    fallbackRecipient: string,
    fallbackSubject: string
  ): EmailDeliveryLog => {
    const normalizedStatus: EmailDeliveryLog['status'] =
      dispatch?.status === 'sent' ? 'sent' : dispatch?.status === 'failed' ? 'failed' : 'queued';
    const entry: EmailDeliveryLog = {
      id: `em_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      sender: dispatch?.sender || 'AutoQuiz Pro <autoquizproaigenerator2026@gmail.com>',
      recipient: dispatch?.recipient || fallbackRecipient,
      subject: dispatch?.subject || fallbackSubject,
      status: normalizedStatus,
      detail:
        dispatch?.detail ||
        (normalizedStatus === 'sent'
          ? 'Email delivered immediately.'
          : 'Live email credentials missing. Configure SMTP secrets in AI Studio Secrets for immediate inbox delivery.'),
      createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    setEmailLogs((prev) => [entry, ...prev]);
    return entry;
  };

  const getEmailToastType = (status: string | undefined): 'success' | 'warning' | 'error' =>
    status === 'sent' ? 'success' : status === 'failed' ? 'error' : 'warning';

  // Super Admin Handlers
  const handleApproveUniversityApp = async (
    appId: string,
    planId: PlanId,
    initialAdminName?: string,
    initialAdminEmail?: string
  ): Promise<{ ok: boolean; duplicate?: boolean; message?: string; university?: University }> => {
    const app = uniApplications.find((a) => a.id === appId);
    if (!app) {
      showToast('Application not found or already processed.', 'error', 'Error');
      return { ok: false, message: 'Application not found' };
    }

    // Check if application is already approved
    if (app.status === 'Approved') {
      const existing = universities.find(
        (u) =>
          (u.name || '').trim().toLowerCase() === (app.universityName || '').trim().toLowerCase() ||
          (u.officialEmail || '').trim().toLowerCase() === (app.officialEmail || '').trim().toLowerCase()
      );
      showToast(
        `Duplicate Approval Blocked: "${app.universityName}" is already approved on AutoQuiz Pro (${existing?.code || 'Active'}). Multiple approvals are prevented.`,
        'warning',
        'Duplicate Approval Blocked'
      );
      return { ok: false, duplicate: true, university: existing };
    }

    // Check if an institution with this name, official email, or domain already exists
    const existingUni = universities.find(
      (u) =>
        (u.name || '').trim().toLowerCase() === (app.universityName || '').trim().toLowerCase() ||
        (u.officialEmail || '').trim().toLowerCase() === (app.officialEmail || '').trim().toLowerCase() ||
        (app.proposedDomain && (u.website || '').toLowerCase().includes(app.proposedDomain.toLowerCase()))
    );

    if (existingUni) {
      // Mark application as approved to link it, but do NOT duplicate the university!
      setUniApplications((prev) =>
        prev.map((a) => (a.id === appId ? { ...a, status: 'Approved' } : a))
      );
      showToast(
        `Duplicate Prevented: "${app.universityName}" is already registered (${existingUni.code}). It will not be duplicated.`,
        'warning',
        'Duplicate Institution'
      );
      return { ok: false, duplicate: true, university: existingUni };
    }

    const code = app.universityName
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .slice(0, 5)
      .toUpperCase();
    const uniId = `uni_${code.toLowerCase()}_${Date.now().toString(36).slice(-4)}`;
    const today = new Date().toISOString().slice(0, 10);
    const nextYear = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
    const hasInitialAdmin = Boolean(initialAdminName?.trim() && initialAdminEmail?.includes('@'));

    const newUniversity: University = {
      id: uniId,
      name: app.universityName,
      code,
      officialEmail: app.officialEmail,
      website: app.website,
      location: app.location,
      logoText: code,
      status: 'active',
      subscriptionTier: planId,
      subscriptionStatus: 'active',
      startDate: today,
      endDate: nextYear,
      activeAdminCount: hasInitialAdmin ? 1 : 0,
      aiDailyQuota:
        planId === 'plan_management'
          ? 0
          : planId === 'plan_study_hub'
          ? 1200
          : planId === 'plan_custom'
          ? 10000
          : 2500,
      aiRequestsToday: 0,
      departmentCount: 0,
      programCount: 0,
      courseCount: 0,
      teacherCount: 0,
      studentCount: 0,
      createdAt: today,
      charterPdfUrl: app.charterPdfUrl,
      charterPdfName: app.charterPdfName,
      charterPdfSize: app.charterPdfSize,
    };

    setUniversities((prev) => deduplicateUniversities([newUniversity, ...prev]));
    setUniApplications((prev) => prev.map((a) => (a.id === appId ? { ...a, status: 'Approved' } : a)));
    syncTenantPlanToServer(uniId, planId, 'active');

    // Show explicit approval message
    showToast(
      `"${app.universityName}" has been successfully approved!`,
      'success',
      'Institution Approved'
    );

    appendAuditLog(
      uniId,
      'super_admin',
      'APPROVE_UNIVERSITY_ONBOARDING',
      app.officialEmail,
      `Approved ${app.universityName} on ${PLAN_CATALOG[planId].name}.`
    );

    if (hasInitialAdmin) {
      const adminRoleCheck = checkEmailAvailableForRole({
        email: initialAdminEmail!.trim(),
        targetRole: 'university_admin',
        users,
        teacherInvitations,
      });
      if (!adminRoleCheck.ok) {
        showToast(adminRoleCheck.message, 'warning', 'Admin Role Conflict');
      } else {
        const adminUid = `usr_ua_${Date.now().toString(36)}`;
        const provisionRes = await provisionUniversityAdminAccount({
          uid: adminUid,
          universityId: uniId,
          universityName: newUniversity.name,
          displayName: initialAdminName!.trim(),
          email: initialAdminEmail!.trim(),
        });
        if (provisionRes.oneTimeToken || provisionRes.tokenMask) {
          const initialAdmin: UserProfile = {
            uid: adminUid,
            email: initialAdminEmail!.trim(),
            displayName: initialAdminName!.trim(),
            role: 'university_admin',
            universityId: uniId,
            isInitialUniversityAdmin: true,
            status: 'active',
            activationStatus: 'pending',
            activationTokenMask: provisionRes.tokenMask,
            activationExpiresAt: provisionRes.expiresAt,
            permissions: ['academic_structure', 'user_approvals', 'admin_delegation'],
            createdAt: today,
          };
          setUsers((prev) => [initialAdmin, ...prev]);
          const toastContent = buildAdminInviteToastContent({
            displayName: initialAdminName!.trim(),
            email: initialAdminEmail!.trim(),
            emailStatus: provisionRes.emailStatus,
            emailDetail: provisionRes.emailDetail,
          });
          showToast(toastContent.message, toastContent.type, toastContent.title);
        } else {
          showToast(
            provisionRes.emailDetail || 'Could not provision initial administrator due to an account conflict.',
            'warning',
            'Admin Provisioning Notice'
          );
        }
      }
    }

    if (
      app.officialEmail &&
      (!hasInitialAdmin || (app.officialEmail || '').trim().toLowerCase() !== initialAdminEmail!.trim().toLowerCase())
    ) {
      void dispatchSystemEmail(
        app.officialEmail,
        `AutoQuiz Pro Institution Approved — ${newUniversity.code}`,
        [
          `Hello ${app.contactName || newUniversity.name},`,
          '',
          `Congratulations! ${newUniversity.name} (${newUniversity.code}) has been approved on AutoQuiz Pro under the ${PLAN_CATALOG[planId].name} plan.`,
          hasInitialAdmin
            ? `Your initial administrator (${initialAdminEmail}) has been sent a separate one-time invitation code to activate the University Admin Dashboard.`
            : 'Our team will issue your initial administrator invitation shortly.',
          '',
          'Regards,',
          'AutoQuiz Pro Platform Administration',
        ].join('\n')
      );
    }

    // Persisted automatically to Supabase PostgreSQL via workspace sync.

    return { ok: true, university: newUniversity };
  };

  const provisionUniversityAdminAccount = async (params: {
    uid: string;
    universityId: string;
    universityName: string;
    displayName: string;
    email: string;
    isInitialUniversityAdmin?: boolean;
  }): Promise<{
    oneTimeToken?: string;
    tokenMask?: string;
    expiresAt?: string;
    emailStatus: string;
    emailDetail?: string;
  }> => {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/auth/provision-admin', {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      });
      const data = await res.json();
      if (!res.ok) {
        return {
          emailStatus: 'failed',
          emailDetail: data.error || 'Server rejected administrator provisioning.',
        };
      }
      if (data.emailDispatch) {
        const emEntry: EmailDeliveryLog = {
          id: `em_adm_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          sender: data.emailDispatch.sender || 'autoquizproaigenerator2026@gmail.com',
          recipient: data.emailDispatch.recipient || params.email,
          subject:
            data.emailDispatch.subject || `Your AutoQuiz Pro University Admin Invitation Code — ${params.universityName}`,
          status:
            data.emailDispatch.status === 'sent'
              ? 'sent'
              : data.emailDispatch.status === 'failed'
              ? 'failed'
              : 'queued',
          detail: data.emailDispatch.detail || 'Admin invitation email with one-time invitation code dispatched.',
          createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        };
        setEmailLogs((prev) => [emEntry, ...prev]);
      }
      return {
        oneTimeToken: data.oneTimeToken || data.oneTimeCode,
        tokenMask: data.tokenMask || data.codeMask,
        expiresAt: data.expiresAt,
        emailStatus: data.emailDispatch?.status || 'queued',
        emailDetail: data.emailDispatch?.detail,
      };
    } catch {
      return { emailStatus: 'failed', emailDetail: 'Network error contacting email dispatch server.' };
    }
  };

  const handleResendAdminInvitation = async (admin: {
    uid: string;
    email: string;
    displayName: string;
    universityId: string;
  }): Promise<{
    ok: boolean;
    oneTimeToken?: string;
    tokenMask?: string;
    expiresAt?: string;
    emailStatus?: string;
    emailDetail?: string;
    message?: string;
  }> => {
    const targetUni = universities.find((u) => u.id === admin.universityId);
    const uniName = targetUni?.name || admin.universityId;
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/auth/provision-admin/resend', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          uid: admin.uid,
          email: admin.email,
          displayName: admin.displayName,
          universityId: admin.universityId,
          universityName: uniName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const errMsg = data.error || 'Failed to resend administrator invitation code.';
        showToast(errMsg, 'error', 'Resend Failed');
        return { ok: false, message: errMsg, emailStatus: 'failed', emailDetail: errMsg };
      }

      if (data.emailDispatch) {
        const emEntry: EmailDeliveryLog = {
          id: `em_adm_re_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          sender: data.emailDispatch.sender || 'autoquizproaigenerator2026@gmail.com',
          recipient: data.emailDispatch.recipient || admin.email,
          subject: data.emailDispatch.subject || `Your AutoQuiz Pro University Admin Invitation Code — ${uniName}`,
          status:
            data.emailDispatch.status === 'sent'
              ? 'sent'
              : data.emailDispatch.status === 'failed'
              ? 'failed'
              : 'queued',
          detail: data.emailDispatch.detail || 'Refreshed admin invitation code dispatched.',
          createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        };
        setEmailLogs((prev) => [emEntry, ...prev]);
      }

      setUsers((prev) =>
        prev.map((u) =>
          u.uid === admin.uid || (u.email || '').toLowerCase() === (admin.email || '').trim().toLowerCase()
            ? {
                ...u,
                activationStatus: 'pending',
                activationTokenMask: data.tokenMask || data.codeMask || u.activationTokenMask,
                activationExpiresAt: data.expiresAt || u.activationExpiresAt,
              }
            : u
        )
      );

      const emailStatus = data.emailDispatch?.status || 'queued';
      const emailDetail = data.emailDispatch?.detail as string | undefined;
      const toastContent = buildAdminInviteToastContent({
        displayName: admin.displayName,
        email: admin.email,
        emailStatus,
        emailDetail,
        isResend: true,
      });
      showToast(toastContent.message, toastContent.type, toastContent.title);

      appendAuditLog(
        admin.universityId,
        'super_admin',
        'RESEND_ADMIN_INVITATION',
        admin.email,
        `Rotated and resent University Admin invitation code for ${admin.displayName} (${admin.email}). Email status: ${emailStatus}.`
      );

      return {
        ok: true,
        oneTimeToken: data.oneTimeToken || data.oneTimeCode,
        tokenMask: data.tokenMask || data.codeMask,
        expiresAt: data.expiresAt,
        emailStatus,
        emailDetail,
      };
    } catch {
      const errMsg = 'Network error while resending administrator invitation code.';
      showToast(errMsg, 'error', 'Resend Failed');
      return { ok: false, message: errMsg, emailStatus: 'failed', emailDetail: errMsg };
    }
  };

  const handleCreateInitialAdmin = async (
    universityId: string,
    adminName: string,
    adminEmail: string,
    _tempPassword?: string,
    permissions: string[] = ['academic_structure', 'user_approvals', 'admin_delegation'],
    isInitialAdmin = true
  ): Promise<{
    ok: boolean;
    initialPassword?: string;
    oneTimeToken?: string;
    tokenMask?: string;
    emailStatus?: string;
    emailDetail?: string;
    message?: string;
  }> => {
    const targetUni = universities.find((u) => u.id === universityId);
    if (!targetUni) {
      showToast('University not found.', 'error', 'Error');
      return { ok: false, message: 'University not found' };
    }

    const activeAdminsForUni = users.filter(
      (u) => u.universityId === universityId && u.role === 'university_admin' && u.status === 'active'
    );
    if (activeAdminsForUni.length >= 5) {
      showToast(
        `Seat limit reached: "${targetUni.name}" already has 5/5 active University Admins.`,
        'warning',
        'Seat Cap Reached'
      );
      return { ok: false, message: '5-admin cap reached' };
    }

    const roleCheck = checkEmailAvailableForRole({
      email: adminEmail,
      targetRole: 'university_admin',
      users,
      teacherInvitations,
    });
    if (!roleCheck.ok) {
      showToast(roleCheck.message, 'warning', 'Email Already Assigned');
      return { ok: false, message: roleCheck.message };
    }

    const today = new Date().toISOString().slice(0, 10);
    const uid = `usr_ua_${Date.now().toString(36)}`;
    const provisionRes = await provisionUniversityAdminAccount({
      uid,
      universityId,
      universityName: targetUni.name,
      displayName: adminName.trim(),
      email: adminEmail.trim(),
      isInitialUniversityAdmin: isInitialAdmin,
    });

    if (!provisionRes.oneTimeToken && !provisionRes.tokenMask) {
      const errMsg =
        provisionRes.emailDetail ||
        'Failed to provision administrator invitation code on the server.';
      showToast(errMsg, 'error', 'Provisioning Failed');
      return { ok: false, message: errMsg };
    }

    const newAdmin: UserProfile = {
      uid,
      email: adminEmail.trim(),
      displayName: adminName.trim(),
      role: 'university_admin',
      universityId,
      isInitialUniversityAdmin: isInitialAdmin,
      status: 'active',
      activationStatus: 'pending',
      activationTokenMask: provisionRes.tokenMask,
      activationExpiresAt: provisionRes.expiresAt,
      permissions,
      createdAt: today,
    };

    // Persisted automatically to Supabase PostgreSQL via server provisioning & workspace sync.

    setUsers((prev) => [newAdmin, ...prev]);
    setUniversities((prev) =>
      prev.map((u) =>
        u.id === universityId ? { ...u, activeAdminCount: Math.min((u.activeAdminCount || 0) + 1, 5) } : u
      )
    );

    const toastContent = buildAdminInviteToastContent({
      displayName: adminName,
      email: adminEmail,
      emailStatus: provisionRes.emailStatus,
      emailDetail: provisionRes.emailDetail,
    });
    showToast(toastContent.message, toastContent.type, toastContent.title);

    appendAuditLog(
      universityId,
      'super_admin',
      isInitialAdmin ? 'PROVISION_INITIAL_ADMIN' : 'PROVISION_UNIVERSITY_ADMIN',
      adminEmail,
      `Provisioned ${isInitialAdmin ? 'Initial' : 'Delegated'} Admin ${adminName} (${adminEmail}) for ${targetUni.name}. Email status: ${provisionRes.emailStatus}.`
    );

    return {
      ok: true,
      initialPassword: provisionRes.oneTimeToken || provisionRes.tokenMask,
      oneTimeToken: provisionRes.oneTimeToken,
      tokenMask: provisionRes.tokenMask,
      emailStatus: provisionRes.emailStatus,
      emailDetail: provisionRes.emailDetail,
    };
  };

  const handleUpdateApplicationStatus = (
    appId: string,
    status: UniversityApplicationStatus,
    reviewNotes: string
  ) => {
    setUniApplications((prev) => prev.map((a) => (a.id === appId ? { ...a, status, reviewNotes } : a)));
    appendAuditLog('platform', 'super_admin', 'APPLICATION_STATUS_UPDATE', appId, `Marked application as ${status}.`);
    const targetApp = uniApplications.find((a) => a.id === appId);
    showToast(
      `Application for "${targetApp?.universityName || appId}" marked as ${status}.`,
      status === 'Rejected' ? 'error' : status === 'Needs More Information' ? 'warning' : 'info',
      'Application Status Updated'
    );
    void getAuthHeaders({ 'Content-Type': 'application/json' })
      .then((headers) => {
        if (!headers.Authorization) return;
        return fetch(`/api/public/intake/${appId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ status }),
        });
      })
      .catch(() => {});
  };

  const syncTenantPlanToServer = (
    universityId: string,
    planId: PlanId,
    subscriptionStatus: University['subscriptionStatus'],
    customLimits?: CustomPlanConfig
  ) => {
    void getAuthHeaders({ 'Content-Type': 'application/json' }).then((headers) =>
      fetch('/api/tenants/plan', {
        method: 'POST',
        headers,
        body: JSON.stringify({ universityId, planId, subscriptionStatus, customLimits }),
      })
    ).catch(() => {});
  };

  const handleRegisterUniversity = (payload: {
    name: string;
    code: string;
    officialEmail: string;
    website: string;
    location: string;
    planId: PlanId;
    adminName: string;
    adminEmail: string;
  }) => {
    // Check for duplicate name, code, or email
    const duplicate = universities.find(
      (u) =>
        (u.name || '').trim().toLowerCase() === payload.name.trim().toLowerCase() ||
        (u.code || '').trim().toUpperCase() === payload.code.trim().toUpperCase() ||
        (u.officialEmail || '').trim().toLowerCase() === payload.officialEmail.trim().toLowerCase()
    );

    if (duplicate) {
      showToast(
        `Duplicate Registration Prevented: Institution "${payload.name}" (${payload.code}) is already registered.`,
        'warning',
        'Duplicate Prevented'
      );
      return;
    }

    const uniId = `uni_${payload.code.toLowerCase()}_${Date.now().toString(36).slice(-4)}`;
    const today = new Date().toISOString().slice(0, 10);
    const endDate = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
    setUniversities((prev) =>
      deduplicateUniversities([
        {
          id: uniId,
          name: payload.name,
          code: payload.code,
          officialEmail: payload.officialEmail,
          website: payload.website,
          location: payload.location,
          logoText: payload.code,
          status: 'active',
          subscriptionTier: payload.planId,
          subscriptionStatus: 'active',
          startDate: today,
          endDate,
          activeAdminCount: 1,
          aiDailyQuota:
            payload.planId === 'plan_management'
              ? 0
              : payload.planId === 'plan_study_hub'
              ? 1200
              : payload.planId === 'plan_custom'
              ? 10000
              : 2500,
          aiRequestsToday: 0,
          createdAt: today,
        },
        ...prev,
      ])
    );
    const adminUid = `usr_ua_${Date.now().toString(36)}`;
    setUsers((prev) => [
      {
        uid: adminUid,
        email: payload.adminEmail,
        displayName: payload.adminName,
        role: 'university_admin',
        universityId: uniId,
        isInitialUniversityAdmin: true,
        status: 'active',
        activationStatus: 'pending',
        permissions: ['academic_structure', 'user_approvals', 'admin_delegation'],
        createdAt: today,
      },
      ...prev,
    ]);
    void validateActionOnServer(
      'register_university',
      payload as unknown as Record<string, unknown>,
      uniId
    ).then((v) => {
      if (!v.ok) {
        setUniversities((prev) => prev.filter((u) => u.id !== uniId));
        setUsers((prev) => prev.filter((u) => u.uid !== adminUid));
        return;
      }
      syncTenantPlanToServer(uniId, payload.planId, 'active');
      void provisionUniversityAdminAccount({
        uid: adminUid,
        universityId: uniId,
        universityName: payload.name,
        displayName: payload.adminName,
        email: payload.adminEmail,
      })
        .then((prov) => {
          if (prov.tokenMask) {
            setUsers((prev) =>
              prev.map((u) =>
                u.uid === adminUid
                  ? { ...u, activationTokenMask: prov.tokenMask, activationExpiresAt: prov.expiresAt }
                  : u
              )
            );
          }
          appendAuditLog(
            uniId,
            'super_admin',
            'REGISTER_UNIVERSITY',
            payload.code,
            `Registered ${payload.name} and provisioned Initial Admin ${payload.adminEmail}. Email status: ${prov.emailStatus}.`
          );
          if (!prov.oneTimeToken && !prov.tokenMask) {
            showToast(
              `Institution "${payload.name}" (${payload.code}) registered, but admin invitation provisioning failed: ${prov.emailDetail || 'Please retry from University Admins tab.'}`,
              'error',
              'Admin Provisioning Failed'
            );
            return;
          }
          const toastContent = buildAdminInviteToastContent({
            displayName: payload.adminName,
            email: payload.adminEmail,
            emailStatus: prov.emailStatus,
            emailDetail: prov.emailDetail,
          });
          showToast(
            `Institution "${payload.name}" (${payload.code}) registered. ${toastContent.message}`,
            toastContent.type,
            toastContent.title
          );
        })
        .catch(() => {
          showToast(
            `Institution "${payload.name}" (${payload.code}) registered, but sending the admin invitation email failed. Please click Resend Code in University Admins.`,
            'error',
            'Email Dispatch Failed'
          );
        });
    });
  };

  const handleUpdateUniversityInfo = async (
    uniId: string,
    payload: {
      name: string;
      code: string;
      logoText: string;
      officialEmail: string;
      website: string;
      location: string;
    }
  ): Promise<{ ok: boolean; error?: string }> => {
    const prevUni = universities.find((u) => u.id === uniId);
    if (!prevUni) {
      return { ok: false, error: 'University record not found.' };
    }

    const cleanPatch = {
      name: payload.name.trim(),
      code: payload.code.trim().toUpperCase(),
      logoText: (payload.logoText.trim() || payload.code.trim()).toUpperCase(),
      officialEmail: payload.officialEmail.trim(),
      website: payload.website.trim(),
      location: payload.location.trim(),
    };

    const duplicate = universities.find(
      (u) =>
        u.id !== uniId &&
        ((u.name || '').trim().toLowerCase() === cleanPatch.name.toLowerCase() ||
          (u.code || '').trim().toUpperCase() === cleanPatch.code ||
          (u.officialEmail || '').trim().toLowerCase() === cleanPatch.officialEmail.toLowerCase())
    );
    if (duplicate) {
      const msg = `Another registered institution ("${duplicate.name}", ${duplicate.code}) already uses this name, short code, or official email.`;
      showToast(msg, 'warning', 'Duplicate University Info');
      return { ok: false, error: msg };
    }

    setUniversities((prev) => prev.map((u) => (u.id === uniId ? { ...u, ...cleanPatch } : u)));
    const prevBillingSnap = billing;
    const prevTicketsSnap = tickets;
    const prevAiLogsSnap = aiLogs;
    const prevJobsSnap = jobs;
    const prevAppsSnap = uniApplications;
    if (prevUni.name !== cleanPatch.name) {
      const uniProp = propagateUniversityNameEdit({
        uniId,
        prevName: prevUni.name,
        nextName: cleanPatch.name,
        billing,
        tickets,
        aiLogs,
        jobs,
        uniApplications,
      });
      if (uniProp.changed) {
        setBilling(uniProp.billing);
        setTickets(uniProp.tickets);
        setAiLogs(uniProp.aiLogs);
        setJobs(uniProp.jobs);
        setUniApplications(uniProp.uniApplications);
      }
    }
    const validation = await validateActionOnServer('update_university_profile', cleanPatch, uniId);
    if (!validation.ok) {
      setUniversities((prev) => prev.map((u) => (u.id === uniId ? prevUni : u)));
      setBilling(prevBillingSnap);
      setTickets(prevTicketsSnap);
      setAiLogs(prevAiLogsSnap);
      setJobs(prevJobsSnap);
      setUniApplications(prevAppsSnap);
      return { ok: false, error: validation.error || 'Failed to update university information.' };
    }

    const changedFields: string[] = [];
    if (prevUni.name !== cleanPatch.name) changedFields.push(`name: "${prevUni.name}" → "${cleanPatch.name}"`);
    if (prevUni.code !== cleanPatch.code) changedFields.push(`code: "${prevUni.code}" → "${cleanPatch.code}"`);
    if (prevUni.logoText !== cleanPatch.logoText) changedFields.push(`badge: "${prevUni.logoText}" → "${cleanPatch.logoText}"`);
    if (prevUni.officialEmail !== cleanPatch.officialEmail) changedFields.push(`email: "${cleanPatch.officialEmail}"`);
    if ((prevUni.website || '') !== cleanPatch.website) changedFields.push(`website: "${cleanPatch.website || '—'}"`);
    if ((prevUni.location || '') !== cleanPatch.location) changedFields.push(`location: "${cleanPatch.location || '—'}"`);

    appendAuditLog(
      uniId,
      'super_admin',
      'UPDATE_UNIVERSITY_INFO',
      cleanPatch.code,
      changedFields.length > 0
        ? `Updated university basic info (${changedFields.join(', ')}).`
        : `Saved university basic info for ${cleanPatch.name} (${cleanPatch.code}).`
    );
    showToast(
      `Updated "${cleanPatch.name}" (${cleanPatch.code}). Changes are saved and synced across portals.`,
      'success',
      'University Updated'
    );
    return { ok: true };
  };

  const handleToggleUniversitySuspend = (uniId: string, reason: string) => {
    const target = universities.find((u) => u.id === uniId);
    const nextSuspended = target?.status === 'active';
    setUniversities((prev) =>
      prev.map((u) =>
        u.id === uniId
          ? {
              ...u,
              status: u.status === 'active' ? 'suspended' : 'active',
              suspensionReason: u.status === 'active' ? reason : undefined,
            }
          : u
      )
    );
    if (target) {
      syncTenantPlanToServer(uniId, target.subscriptionTier, nextSuspended ? 'suspended' : 'active');
    }
    appendAuditLog(uniId, 'super_admin', 'UNIVERSITY_STATUS_CHANGE', uniId, reason);
    showToast(
      `Institution "${target?.name || uniId}" has been ${nextSuspended ? 'suspended' : 'reactivated'}.`,
      nextSuspended ? 'warning' : 'success',
      nextSuspended ? 'Institution Suspended' : 'Institution Reactivated'
    );
  };

  const handleChangeUniversityPlan = (
    uniId: string,
    planId: PlanId,
    actionLabel: string,
    customPlanConfig?: CustomPlanConfig
  ) => {
    const target = universities.find((u) => u.id === uniId);
    const resolvedCustom: CustomPlanConfig | undefined =
      planId === 'plan_custom'
        ? customPlanConfig ||
          target?.customPlanConfig || {
            priceAmount: PLAN_CATALOG.plan_custom.priceAmount,
            cadenceLabel: PLAN_CATALOG.plan_custom.cadenceLabel,
            maxTeachers: PLAN_CATALOG.plan_custom.maxTeachers,
            maxStudents: PLAN_CATALOG.plan_custom.maxStudents,
            dailyAiRunsLimit: PLAN_CATALOG.plan_custom.dailyAiRunsLimit,
            includesStudyHub: true,
            includesTeacherAISuite: true,
          }
        : undefined;
    const nextAiQuota =
      planId === 'plan_custom'
        ? resolvedCustom?.dailyAiRunsLimit ?? PLAN_CATALOG.plan_custom.dailyAiRunsLimit
        : PLAN_CATALOG[planId].dailyAiRunsLimit;

    setUniversities((prev) =>
      prev.map((u) =>
        u.id === uniId
          ? {
              ...u,
              subscriptionTier: planId,
              subscriptionStatus: 'active',
              customPlanConfig: resolvedCustom,
              aiDailyQuota: nextAiQuota,
            }
          : u
      )
    );
    syncTenantPlanToServer(uniId, planId, 'active', resolvedCustom);
    appendAuditLog(
      uniId,
      'super_admin',
      actionLabel,
      uniId,
      planId === 'plan_custom' && resolvedCustom
        ? `Updated subscription to Custom Enterprise ($${resolvedCustom.priceAmount} · ${resolvedCustom.maxTeachers} faculty, ${resolvedCustom.maxStudents} students, ${resolvedCustom.dailyAiRunsLimit} AI runs/day).`
        : `Updated subscription to ${PLAN_CATALOG[planId].name}.`
    );
    showToast(
      `Subscription plan for "${target?.name || uniId}" updated to ${PLAN_CATALOG[planId].name}.`,
      'success',
      'Plan Updated'
    );
  };

  const handleRequestCustomPlan = (
    uniId: string,
    payload: { targetTeachers: number; targetStudents: number; targetDailyAiRuns: number; notes: string }
  ) => {
    const uni = universities.find((u) => u.id === uniId) || activeUniversity;
    const nowTs = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const ticket: SupportTicket = {
      id: `TKT-CUSTOM-${Date.now().toString(36).toUpperCase()}`,
      universityId: uni.id,
      universityName: uni.name,
      submitterName: activeSessionEmail || `${uni.code} Admin`,
      submitterEmail: activeSessionEmail || uni.officialEmail,
      subject: `Custom Enterprise Quote Request — ${uni.code}`,
      category: 'subscription',
      priority: 'high',
      status: 'open',
      assignee: 'Super Admin Billing',
      createdAt: nowTs.slice(0, 10),
      messages: [
        {
          id: `msg_${Date.now()}`,
          sender: activeSessionEmail || uni.officialEmail,
          role: 'University Admin',
          text: `Requested Custom Enterprise plan: ${payload.targetTeachers.toLocaleString()} faculty seats, ${payload.targetStudents.toLocaleString()} student seats, ${payload.targetDailyAiRuns.toLocaleString()} AI runs/day. Notes: ${payload.notes || 'None'}`,
          timestamp: nowTs,
        },
      ],
    };
    setTickets((prev) => [ticket, ...prev]);
    appendAuditLog(
      uni.id,
      'university_admin',
      'CUSTOM_PLAN_REQUESTED',
      ticket.id,
      `Requested Custom Enterprise quota (${payload.targetTeachers} teachers, ${payload.targetStudents} students, ${payload.targetDailyAiRuns} AI/day).`
    );
    showToast(
      `Custom Enterprise request ${ticket.id} sent to Super Admin. They can configure your tailored seats & pricing directly.`,
      'success',
      'Custom Quote Requested'
    );
  };

  const handleUpdateUniUserAiLimits = (
    uniId: string,
    payload: { studentDailyAiLimit: number; facultyDailyAiLimit: number }
  ) => {
    const cleanStudent = Math.max(0, Math.round(payload.studentDailyAiLimit));
    const cleanFaculty = Math.max(0, Math.round(payload.facultyDailyAiLimit));
    const target = universities.find((u) => u.id === uniId);
    setUniversities((prev) =>
      prev.map((u) =>
        u.id === uniId
          ? { ...u, studentDailyAiLimit: cleanStudent, facultyDailyAiLimit: cleanFaculty }
          : u
      )
    );
    void getAuthHeaders({ 'Content-Type': 'application/json' }).then((headers) =>
      fetch('/api/tenants/user-ai-limits', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          universityId: uniId,
          studentDailyAiLimit: cleanStudent,
          facultyDailyAiLimit: cleanFaculty,
        }),
      })
    ).catch(() => {});
    // Persisted server-side in Supabase PostgreSQL.
    appendAuditLog(
      uniId,
      'university_admin',
      'UPDATE_USER_AI_LIMITS',
      uniId,
      `Updated default daily AI credit limits for ${target?.code || uniId}: Student ${cleanStudent}/day, Faculty ${cleanFaculty}/day.`
    );
    showToast(
      `Default daily AI limits saved — Students: ${cleanStudent}/day, Faculty: ${cleanFaculty}/day.`,
      'success',
      'AI Credit Limits Updated'
    );
  };

  const handleSetUserDailyAiOverride = (uid: string, customLimit: number | null) => {
    const targetUser = users.find((u) => u.uid === uid);
    if (!targetUser) return;
    const normalized =
      customLimit === null || !Number.isFinite(customLimit)
        ? undefined
        : Math.max(0, Math.round(customLimit));
    const uni = universities.find((u) => u.id === targetUser.universityId) || activeUniversity;
    setUsers((prev) =>
      prev.map((u) => (u.uid === uid ? { ...u, dailyAiLimitOverride: normalized } : u))
    );
    void getAuthHeaders({ 'Content-Type': 'application/json' }).then((headers) =>
      fetch('/api/tenants/user-ai-limits', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          universityId: targetUser.universityId,
          userUid: uid,
          customLimit: normalized ?? null,
        }),
      })
    ).catch(() => {});
    const effective = resolveUserDailyAiLimit(
      { role: targetUser.role, dailyAiLimitOverride: normalized },
      uni
    );
    appendAuditLog(
      targetUser.universityId,
      'university_admin',
      'SET_USER_AI_LIMIT_OVERRIDE',
      uid,
      normalized === undefined
        ? `Reset ${targetUser.displayName}'s daily AI limit to role default (${effective}/day).`
        : `Set custom daily AI credit limit for ${targetUser.displayName} (${targetUser.role}) to ${normalized}/day.`
    );
    showToast(
      normalized === undefined
        ? `${targetUser.displayName} reset to default (${effective}/day).`
        : `${targetUser.displayName}'s daily AI limit set to ${normalized} runs/day.`,
      'success',
      'User AI Limit Saved'
    );
  };

  const handleCreateStripeCheckout = async (
    uniId: string,
    planId: PlanId,
    currency: string,
    customAmount?: number
  ): Promise<StripeCheckoutResult> => {
    const uni = universities.find((u) => u.id === uniId);
    const effectiveCustomAmount =
      planId === 'plan_custom' ? customAmount ?? uni?.customPlanConfig?.priceAmount : undefined;
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/billing/stripe/create-checkout-session', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        universityId: uniId,
        universityName: uni?.name || uniId,
        planId,
        currency: (currency || 'USD').trim().toUpperCase(),
        customerEmail: activeSessionEmail || uni?.officialEmail,
        ...(effectiveCustomAmount ? { customAmount: effectiveCustomAmount } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        configured: Boolean(data.configured ?? true),
        error: data.error || 'Failed to create Stripe Checkout session.',
      };
    }

    if (data.ok && data.checkoutUrl) {
      const pendingTx: BillingTransaction = {
        id: `tx_str_${Date.now()}`,
        universityId: uniId,
        universityName: uni?.name || uniId,
        planId,
        amount: data.amount,
        currency: data.currency,
        status: 'pending',
        invoiceNumber: data.invoiceNumber,
        paymentProvider: data.paymentProvider || 'Stripe Checkout',
        stripeSessionId: data.sessionId,
        note: 'Stripe Checkout session initiated; awaiting card completion',
        createdAt: (data.processedAt || new Date().toISOString()).slice(0, 10),
      };
      setBilling((prev) => [pendingTx, ...prev]);
      appendAuditLog(
        uniId,
        activeRole,
        'STRIPE_CHECKOUT_INITIATED',
        data.invoiceNumber,
        `Created Stripe Checkout session (${data.amount} ${data.currency}).`
      );
    }

    return {
      ok: Boolean(data.ok),
      configured: Boolean(data.configured),
      mode: data.mode,
      checkoutUrl: data.checkoutUrl,
      sessionId: data.sessionId,
      invoiceNumber: data.invoiceNumber,
      error: data.error,
    };
  };

  const applyUniversityAdminStatusChange = async (
    uid: string,
    actorRole: 'super_admin' | 'university_admin'
  ): Promise<{ ok: boolean; error?: string }> => {
    const target = users.find((u) => u.uid === uid);
    if (!target) {
      return { ok: false, error: 'Account not found.' };
    }

    if (target.role !== 'university_admin') {
      const nextStatus: UserProfile['status'] = target.status === 'active' ? 'suspended' : 'active';
      setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, status: nextStatus } : u)));
      appendAuditLog(
        target.universityId || 'platform',
        actorRole,
        'USER_STATUS_TOGGLE',
        target.email,
        `Changed account status to ${nextStatus}.`
      );
      showToast(
        `${target.displayName} is now ${nextStatus === 'active' ? 'active' : 'deactivated'}.`,
        nextStatus === 'active' ? 'success' : 'warning',
        nextStatus === 'active' ? 'Account Reactivated' : 'Account Deactivated'
      );
      return { ok: true };
    }

    const actorUser = findUserProfileByEmail(users, activeSessionEmail);
    const check = evaluateAdminStatusToggle({
      actorRole,
      actorEmail: activeSessionEmail || firebaseUser?.email,
      actorUniversityId: activeRole === 'university_admin' ? activeUniversity.id : undefined,
      actorIsInitial: Boolean(actorUser?.isInitialUniversityAdmin),
      target,
      users,
    });

    if (!check.allowed) {
      const msg = check.reason || 'Cannot change administrator status.';
      showToast(msg, 'warning', 'Action Blocked');
      return { ok: false, error: msg };
    }

    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      if (headers.Authorization) {
        const res = await fetch('/api/auth/admin/status', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            uid: target.uid,
            email: target.email,
            displayName: target.displayName,
            universityId: target.universityId,
            status: check.nextStatus,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          const errMsg = data.error || 'Server rejected administrator status change.';
          showToast(errMsg, 'error', 'Update Failed');
          return { ok: false, error: errMsg };
        }
      }
    } catch {
      const errMsg = 'Network error while updating administrator status.';
      showToast(errMsg, 'error', 'Update Failed');
      return { ok: false, error: errMsg };
    }

    const updatedUsers = users.map((u) =>
      u.uid === uid ? { ...u, status: check.nextStatus } : u
    );
    const nextActiveCount = countActiveUniversityAdmins(updatedUsers, target.universityId);

    setUsers(updatedUsers);
    setUniversities((prev) =>
      prev.map((u) =>
        u.id === target.universityId ? { ...u, activeAdminCount: nextActiveCount } : u
      )
    );

    // Persisted server-side in Supabase PostgreSQL.

    const remainingSeats = Math.max(0, MAX_UNIVERSITY_ADMINS - nextActiveCount);
    appendAuditLog(
      target.universityId,
      actorRole,
      check.nextStatus === 'suspended' ? 'DEACTIVATE_UNIVERSITY_ADMIN' : 'REACTIVATE_UNIVERSITY_ADMIN',
      target.email,
      `${check.nextStatus === 'suspended' ? 'Deactivated' : 'Reactivated'} University Admin ${target.displayName} (${nextActiveCount}/${MAX_UNIVERSITY_ADMINS} active seats used).`
    );
    showToast(
      check.nextStatus === 'suspended'
        ? `${target.displayName} deactivated. Admin seats now ${nextActiveCount}/${MAX_UNIVERSITY_ADMINS} used (${remainingSeats} left).`
        : `${target.displayName} reactivated. Admin seats now ${nextActiveCount}/${MAX_UNIVERSITY_ADMINS} used (${remainingSeats} left).`,
      check.nextStatus === 'suspended' ? 'warning' : 'success',
      check.nextStatus === 'suspended' ? 'Admin Deactivated — Seat Freed' : 'Admin Reactivated'
    );
    return { ok: true };
  };

  const handleToggleUserStatus = (uid: string) => {
    void applyUniversityAdminStatusChange(uid, 'super_admin');
  };

  const handleToggleUniversityAdminStatus = async (uid: string) => {
    return applyUniversityAdminStatusChange(uid, 'university_admin');
  };

  // University Admin Handlers
  const handleCreateAdditionalAdmin = async (
    displayName: string,
    email: string
  ): Promise<{ ok: boolean; oneTimeToken?: string; tokenMask?: string; emailStatus?: string; error?: string }> => {
    const currentAdmins = users.filter(
      (u) => u.universityId === activeUniversity.id && u.role === 'university_admin' && u.status === 'active'
    );
    if (currentAdmins.length >= 5) {
      appendAuditLog(
        activeUniversity.id,
        'university_admin',
        'DELEGATE_UNIVERSITY_ADMIN',
        email,
        'Blocked admin creation at 5-seat maximum.',
        'denied'
      );
      return {
        ok: false,
        error: 'Hard limit reached: maximum 5 active University Admins per university (1 initial + 4 delegated).',
      };
    }

    const adminEmailCheck = checkEmailAvailableForRole({
      email,
      targetRole: 'university_admin',
      users,
      teacherInvitations,
    });
    if (!adminEmailCheck.ok) {
      showToast(adminEmailCheck.message, 'warning', 'Email Already Assigned');
      return { ok: false, error: adminEmailCheck.message };
    }

    const newAdminId = `usr_ua_${Date.now().toString(36)}`;
    const prov = await provisionUniversityAdminAccount({
      uid: newAdminId,
      universityId: activeUniversity.id,
      universityName: activeUniversity.name,
      displayName,
      email,
    });

    if (!prov.oneTimeToken && !prov.tokenMask) {
      const errMsg =
        prov.emailDetail ||
        'Failed to provision delegated administrator invitation code on the server.';
      showToast(errMsg, 'error', 'Provisioning Failed');
      return { ok: false, error: errMsg };
    }

    // Persisted server-side in Supabase PostgreSQL.

    setUsers((prev) => [
      {
        uid: newAdminId,
        email,
        displayName,
        role: 'university_admin',
        universityId: activeUniversity.id,
        isInitialUniversityAdmin: false,
        status: 'active',
        activationStatus: 'pending',
        activationTokenMask: prov.tokenMask,
        activationExpiresAt: prov.expiresAt,
        permissions: ['academic_structure', 'user_approvals'],
        createdAt: new Date().toISOString().slice(0, 10),
      },
      ...prev,
    ]);
    setUniversities((prev) =>
      prev.map((u) =>
        u.id === activeUniversity.id ? { ...u, activeAdminCount: Math.min(u.activeAdminCount + 1, 5) } : u
      )
    );
    showToast(
      prov.emailStatus === 'sent'
        ? `Admin "${displayName}" provisioned and one-time invitation code emailed immediately to ${email}.`
        : `Admin "${displayName}" provisioned. Email status for ${email}: ${prov.emailStatus}.`,
      getEmailToastType(prov.emailStatus),
      prov.emailStatus === 'sent' ? 'Admin Invitation Code Emailed' : 'Admin Invitation Status'
    );
    appendAuditLog(
      activeUniversity.id,
      'university_admin',
      'DELEGATE_UNIVERSITY_ADMIN',
      email,
      `Provisioned delegated admin ${displayName} (${currentAdmins.length + 1}/5 seats) and dispatched one-time invitation code email.`
    );
    return { ok: true, oneTimeToken: prov.oneTimeToken, tokenMask: prov.tokenMask, emailStatus: prov.emailStatus };
  };

  const handleReviewIntake = async (
    intakeId: string,
    decision: 'approved' | 'rejected' | 'info_requested'
  ): Promise<{ ok: boolean; statusText: string }> => {
    const target = applicantIntakes.find((i) => i.id === intakeId);
    if (!target) {
      showToast('Application record not found.', 'error', 'Not Found');
      return { ok: false, statusText: 'Application record not found.' };
    }
    if (decision === 'approved' && target.status === 'approved') {
      const msg = `Application for ${target.fullName} has already been approved.`;
      showToast(msg, 'warning', 'Already Approved');
      return { ok: false, statusText: msg };
    }

    const uni = universities.find((u) => u.id === target.universityId) || activeUniversity;
    const uniPlan = resolveUniversityPlan(uni);

    if (decision === 'approved') {
      const intakeRoleCheck = checkEmailAvailableForRole({
        email: target.email,
        targetRole: target.roleRequested,
        users,
        teacherInvitations,
      });
      if (!intakeRoleCheck.ok) {
        showToast(intakeRoleCheck.message, 'warning', 'Role Conflict Blocked');
        return { ok: false, statusText: intakeRoleCheck.message };
      }
      if (target.roleRequested === 'teacher') {
        const activeTeachers = users.filter(
          (u) => u.universityId === uni.id && u.role === 'teacher' && u.status === 'active'
        ).length;
        const pendingInvites = teacherInvitations.filter(
          (inv) => inv.universityId === uni.id && inv.status === 'pending'
        ).length;
        if (activeTeachers + pendingInvites >= uniPlan.maxTeachers) {
          const msg = `Faculty seat limit reached (${activeTeachers + pendingInvites}/${uniPlan.maxTeachers} seats on ${uniPlan.name}). Upgrade subscription tier or add capacity packs in Billing before approving more faculty.`;
          showToast(msg, 'error', 'Faculty Seat Limit Reached');
          appendAuditLog(
            uni.id,
            'university_admin',
            'SEAT_CAP_BLOCKED',
            target.email,
            msg,
            'denied'
          );
          return { ok: false, statusText: msg };
        }
      } else {
        const activeStudents = users.filter(
          (u) => u.universityId === uni.id && u.role === 'student' && u.status === 'active'
        ).length;
        if (activeStudents >= uniPlan.maxStudents) {
          const msg = `Student seat limit reached (${activeStudents}/${uniPlan.maxStudents} seats on ${uniPlan.name}). Upgrade subscription tier or add capacity packs in Billing before approving more students.`;
          showToast(msg, 'error', 'Student Seat Limit Reached');
          appendAuditLog(
            uni.id,
            'university_admin',
            'SEAT_CAP_BLOCKED',
            target.email,
            msg,
            'denied'
          );
          return { ok: false, statusText: msg };
        }
      }
    }

    setApplicantIntakes((prev) => prev.map((i) => (i.id === intakeId ? { ...i, status: decision } : i)));

    const matchedDept = departments.find(
      (d) =>
        d.universityId === target.universityId &&
        ((d.name || '').toLowerCase() === (target.departmentName || '').toLowerCase() ||
          (d.code || '').toLowerCase() === (target.departmentName || '').toLowerCase())
    );
    const matchedDeptCourses = courses.filter(
      (c) => c.universityId === target.universityId && (!matchedDept || c.departmentId === matchedDept.id)
    );
    const defaultCourseIds = (matchedDeptCourses.length > 0 ? matchedDeptCourses : activeCourses)
      .slice(0, 1)
      .map((c) => c.id);

    let statusText = `Application for ${target.fullName} updated to ${decision.replace('_', ' ')}.`;

    if (decision === 'approved') {
      const uid = `usr_${Date.now().toString(36)}`;
      const matchedProg = programs.find(
        (p) => p.universityId === target.universityId && (!matchedDept || p.departmentId === matchedDept.id)
      );

      setUsers((prev) => {
        const exists = hasUserEmailMatch(prev, target.email);
        if (exists) return prev;
        return [
          {
            uid,
            email: target.email,
            displayName: target.fullName,
            role: target.roleRequested,
            universityId: target.universityId,
            departmentId: matchedDept?.id,
            programId: target.roleRequested === 'student' ? matchedProg?.id : undefined,
            academicId: target.academicCode,
            status: 'active',
            activationStatus: 'pending',
            assignedCourseIds: defaultCourseIds,
            createdAt: new Date().toISOString().slice(0, 10),
          },
          ...prev,
        ];
      });

      if (target.roleRequested === 'teacher') {
        const invId = `inv_${Date.now().toString(36)}`;
        try {
          const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
          const res = await fetch('/api/auth/invitations', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              id: invId,
              universityId: target.universityId,
              universityName: uni.name,
              universityCode: uni.code,
              email: target.email,
              displayName: target.fullName,
              expiryHours: 24,
            }),
          });
          const data = await res.json();
          if (res.ok) {
            const inv: TeacherInvitation = {
              id: data.id || invId,
              universityId: target.universityId,
              teacherName: target.fullName,
              email: target.email,
              facultyCode: target.academicCode,
              departmentId: matchedDept?.id || activeDepartments[0]?.id || '',
              designation: 'Faculty',
              assignedCourseIds: defaultCourseIds,
              codeMask: data.codeMask,
              codeHash: data.codeHashPrefix,
              expiryHours: 24,
              expiresAt: data.expiresAt,
              status: 'pending',
              resendCount: 0,
              createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
            };
            setTeacherInvitations((prev) => [inv, ...prev]);
            const em = recordEmailDispatchLog(
              data.emailDispatch,
              target.email,
              `AutoQuiz Pro Faculty Invitation — ${uni.code}`
            );
            statusText =
              em.status === 'sent'
                ? `Application approved! Invitation email sent immediately to teacher ${target.fullName} (${target.email}) with code ${data.oneTimeCode}.`
                : `Application approved! Invitation code ${data.oneTimeCode} issued for ${target.fullName} (${target.email}). Email status: ${em.status.toUpperCase()} (${em.detail}).`;
            showToast(
              statusText,
              getEmailToastType(em.status),
              em.status === 'sent' ? 'Teacher Approved & Invitation Sent' : 'Teacher Approved (Email Notice)'
            );
          } else {
            statusText = data.error || 'Approved teacher record, but failed to issue invitation code.';
            showToast(statusText, 'warning', 'Approval Notice');
          }
        } catch {
          statusText = 'Approved teacher record, but failed to issue invitation code.';
          showToast(statusText, 'warning', 'Approval Notice');
        }
      } else {
        try {
          const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
          const res = await fetch('/api/auth/student-activation', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              action: 'issue',
              uid,
              universityId: target.universityId,
              universityName: uni.name,
              universityCode: uni.code,
              email: target.email,
              displayName: target.fullName,
            }),
          });
          const data = await res.json();
          if (res.ok && data.tokenMask) {
            setUsers((prev) =>
              prev.map((u) =>
                u.uid === uid || (u.email || '').toLowerCase() === (target.email || '').toLowerCase()
                  ? { ...u, activationTokenMask: data.tokenMask, activationExpiresAt: data.expiresAt }
                  : u
              )
            );
            const em = recordEmailDispatchLog(
              data.emailDispatch,
              target.email,
              `AutoQuiz Pro Student Portal Activation — ${uni.code}`
            );
            statusText =
              em.status === 'sent'
                ? `Application approved! Activation email sent immediately to student ${target.fullName} (${target.email}) with code ${data.oneTimeToken}.`
                : `Application approved! Activation code ${data.oneTimeToken} issued for ${target.fullName} (${target.email}). Email status: ${em.status.toUpperCase()} (${em.detail}).`;
            showToast(
              statusText,
              getEmailToastType(em.status),
              em.status === 'sent' ? 'Student Approved & Activation Sent' : 'Student Approved (Email Notice)'
            );
          } else {
            statusText = data.error || 'Approved student record, but failed to issue activation code.';
            showToast(statusText, 'warning', 'Approval Notice');
          }
        } catch {
          statusText = 'Approved student record, but failed to issue activation code.';
          showToast(statusText, 'warning', 'Approval Notice');
        }
      }
    } else {
      showToast(statusText, decision === 'rejected' ? 'warning' : 'info', 'Application Updated');
    }

    appendAuditLog(
      activeUniversity.id,
      'university_admin',
      'INTAKE_REVIEW',
      target.email || intakeId,
      `Updated public intake decision to ${decision}. ${statusText}`
    );
    void getAuthHeaders({ 'Content-Type': 'application/json' })
      .then((headers) => {
        if (!headers.Authorization) return;
        return fetch(`/api/public/intake/${intakeId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ status: decision }),
        });
      })
      .catch(() => {});

    return { ok: true, statusText };
  };

  const handleRecordAiUsage = (
    feature: 'question_gen' | 'study_notes' | 'flashcards' | 'ai_tutor',
    latencyMs: number,
    success: boolean,
    meta?: {
      courseId?: string;
      courseCode?: string;
      teacherUid?: string;
      teacherName?: string;
      actorUid?: string;
      actorName?: string;
      actorRole?: 'teacher' | 'student' | 'university_admin';
      model?: string;
      materialTitle?: string;
      topicFocus?: string;
      questionTypes?: QuestionType[];
      difficulty?: DifficultyLevel;
      bloomLevel?: BloomLevel;
      generatedCount?: number;
      safeError?: string;
    }
  ): string => {
    const id = `ai_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    setAiLogs((prev) => [
      {
        id,
        universityId: activeUniversity.id,
        universityName: activeUniversity.code,
        courseId: meta?.courseId,
        courseCode: meta?.courseCode,
        teacherUid: meta?.teacherUid,
        teacherName: meta?.teacherName,
        actorUid: meta?.actorUid || meta?.teacherUid,
        actorName: meta?.actorName || meta?.teacherName,
        actorRole: meta?.actorRole || (meta?.teacherUid ? 'teacher' : undefined),
        materialTitle: meta?.materialTitle,
        topicFocus: meta?.topicFocus,
        questionTypes: meta?.questionTypes,
        difficulty: meta?.difficulty,
        bloomLevel: meta?.bloomLevel,
        generatedCount: meta?.generatedCount,
        feature,
        model: meta?.model || aiPolicy.model,
        latencyMs,
        success,
        safeError: meta?.safeError,
        createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      },
      ...prev,
    ]);
    if (success) {
      setUniversities((prev) =>
        prev.map((u) =>
          u.id === activeUniversity.id ? { ...u, aiRequestsToday: u.aiRequestsToday + 1 } : u
        )
      );
    }
    return id;
  };

  const handleManageStudentActivation = async (
    uid: string,
    action: 'resend' | 'revoke' | 'deactivate' | 'reactivate'
  ): Promise<{ ok: boolean; statusText?: string }> => {
    const target = users.find((u) => u.uid === uid);
    if (!target) return { ok: false, statusText: 'Student record not found.' };

    if (action === 'resend') {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/auth/student-activation', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'issue',
          uid: target.uid,
          universityId: target.universityId,
          universityName: activeUniversity.name,
          universityCode: activeUniversity.code,
          email: target.email,
          displayName: target.displayName,
        }),
      });
      const data = await res.json();
      if (!res.ok) return { ok: false, statusText: data.error || 'Failed to issue activation token.' };

      setUsers((prev) =>
        prev.map((u) =>
          u.uid === uid
            ? {
                ...u,
                activationStatus: 'pending',
                activationTokenMask: data.tokenMask,
                activationExpiresAt: data.expiresAt,
              }
            : u
        )
      );
      const em = recordEmailDispatchLog(
        data.emailDispatch,
        target.email,
        `AutoQuiz Pro Student Portal Activation — ${activeUniversity.code}`
      );
      appendAuditLog(
        activeUniversity.id,
        'university_admin',
        'STUDENT_ACTIVATION_ISSUED',
        target.email,
        `Issued time-limited activation code ${data.tokenMask}; email status: ${em.status}.`
      );
      const msg =
        em.status === 'sent'
          ? `Activation email sent immediately to student ${target.displayName} (${target.email}) with code ${data.oneTimeToken}.`
          : `Activation code ${data.oneTimeToken} issued for ${target.displayName} (${target.email}). Email status: ${em.status.toUpperCase()} (${em.detail}).`;
      showToast(
        msg,
        getEmailToastType(em.status),
        em.status === 'sent' ? 'Activation Email Sent' : 'Activation Email Notice'
      );
      return { ok: true, statusText: msg };
    }

    if (action === 'revoke') {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      await fetch('/api/auth/student-activation', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'revoke', uid: target.uid, email: target.email }),
      });
      setUsers((prev) =>
        prev.map((u) => (u.uid === uid ? { ...u, activationStatus: 'revoked' } : u))
      );
      appendAuditLog(
        activeUniversity.id,
        'university_admin',
        'STUDENT_ACTIVATION_REVOKED',
        target.email,
        'Revoked pending student activation token.'
      );
      return { ok: true, statusText: `Revoked activation token for ${target.email}.` };
    }

    const nextStatus = action === 'deactivate' ? 'suspended' : 'active';
    setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, status: nextStatus } : u)));
    appendAuditLog(
      activeUniversity.id,
      'university_admin',
      action === 'deactivate' ? 'STUDENT_DEACTIVATED' : 'STUDENT_REACTIVATED',
      target.email,
      `Set student account status to ${nextStatus}.`
    );
    return { ok: true, statusText: `Student ${target.email} is now ${nextStatus}.` };
  };

  const triggerDeviceLoginCheck = async (
    email: string,
    displayName: string,
    role: UserRole,
    universityId: string
  ) => {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      if (!headers.Authorization) return;
      const res = await fetch('/api/auth/device-check', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email,
          displayName,
          device: getDeviceClientInfo(),
        }),
      });
      const data = await res.json();
      if (!res.ok) return;
      if (data.emailDispatch) {
        setEmailLogs((prev) => [
          {
            id: `em_${Date.now().toString(36)}`,
            sender: data.emailDispatch.sender,
            recipient: data.emailDispatch.recipient,
            subject: data.emailDispatch.subject,
            status: data.emailDispatch.status,
            detail: data.emailDispatch.detail,
            createdAt: data.emailDispatch.createdAt,
          },
          ...prev,
        ]);
      }
      if (data.confirmationEmailSent) {
        const deviceLabel = data.device?.deviceLabel || 'another browser/device';
        const isPostSignOut = data.alertReason === 'post_signout';
        const dispatchStatus = data.emailDispatch?.status;
        const statusWord =
          dispatchStatus === 'sent' ? 'sent' : dispatchStatus === 'failed' ? 'failed to send' : 'queued';
        appendAuditLog(
          universityId || 'platform',
          role,
          isPostSignOut ? 'POST_SIGNOUT_LOGIN_CONFIRM' : 'NEW_DEVICE_LOGIN_ALERT',
          email,
          isPostSignOut
            ? `Sign-in after full Sign Out (${deviceLabel}). Confirmation email ${dispatchStatus || 'queued'}.`
            : `New browser/device login detected (${deviceLabel}). Confirmation email ${dispatchStatus || 'queued'}.`
        );
        if (role === 'teacher') {
          setTeacherNotifications((prev) => [
            {
              id: `tnot_dev_${Date.now().toString(36)}`,
              universityId: universityId || activeUniversity.id,
              category: 'device_security',
              title: isPostSignOut ? 'Sign-In Confirmation Requested' : 'New Browser / Device Sign-In Detected',
              message: isPostSignOut
                ? `Signed in after your previous full Sign Out (${deviceLabel}). Confirmation email ${statusWord} to ${email}.`
                : `Signed in from ${deviceLabel}. A confirmation email was dispatched to ${email}.`,
              relatedTab: 'profile',
              read: false,
              createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
            },
            ...prev,
          ]);
        } else if (role === 'student') {
          setStudentNotifications((prev) => [
            {
              id: `snot_dev_${Date.now().toString(36)}`,
              universityId: universityId || activeUniversity.id,
              category: 'device_security',
              title: isPostSignOut ? 'Sign-In Confirmation Requested' : 'New Browser / Device Sign-In Detected',
              message: isPostSignOut
                ? `Signed in after your previous full Sign Out (${deviceLabel}). Confirmation email ${statusWord} to ${email}.`
                : `Signed in from ${deviceLabel}. A confirmation email was dispatched to ${email}.`,
              relatedTab: 'settings',
              read: false,
              createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
            },
            ...prev,
          ]);
        }
        showToast(
          isPostSignOut
            ? `Because you previously signed out from Settings, a sign-in confirmation email ${statusWord} to ${email}.`
            : `New browser/device detected (${deviceLabel}). A confirmation email has been ${statusWord} to ${email}.`,
          dispatchStatus === 'failed' ? 'warning' : 'info',
          isPostSignOut ? 'Sign-In Confirmation Email' : 'Device Verification Email'
        );
      }
    } catch {
      // Non-blocking background security check
    }
  };

  const handleRequestTeacherDepartment = async (
    teacherUid: string,
    departmentId: string,
    reason: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const teacher = users.find((u) => u.uid === teacherUid);
    const dept = departments.find((d) => d.id === departmentId);
    if (!teacher || !dept) return { ok: false, error: 'Selected teacher or department not found.' };
    const v = await validateActionOnServer(
      'request_teacher_department',
      { departmentId, reason },
      teacher.universityId
    );
    if (!v.ok) return { ok: false, error: v.error };
    const existingPending = (teacher.pendingDepartmentRequests || []).some(
      (r) => r.departmentId === departmentId && r.status === 'pending'
    );
    if (existingPending) {
      return { ok: false, error: `A pending request for ${dept.code} is already awaiting admin approval.` };
    }
    const newReq = {
      id: `dreq_${Date.now().toString(36)}`,
      departmentId,
      reason: reason.trim(),
      status: 'pending' as const,
      requestedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    };
    setUsers((prev) =>
      prev.map((u) =>
        u.uid === teacherUid
          ? { ...u, pendingDepartmentRequests: [newReq, ...(u.pendingDepartmentRequests || [])] }
          : u
      )
    );
    appendAuditLog(
      teacher.universityId,
      'teacher',
      'TEACHER_DEPARTMENT_REQUESTED',
      dept.code,
      `${teacher.displayName} requested cross-department access to ${dept.name} (${dept.code}). Reason: ${reason.trim()}`
    );
    showToast(
      `Request submitted for ${dept.code} — ${dept.name}. A University Admin must approve it.`,
      'success',
      'Department Request Sent'
    );
    return { ok: true };
  };

  const handleReviewTeacherDepartmentRequest = async (
    teacherUid: string,
    requestId: string,
    decision: 'approved' | 'rejected'
  ) => {
    const teacher = users.find((u) => u.uid === teacherUid);
    const req = teacher?.pendingDepartmentRequests?.find((r) => r.id === requestId);
    if (!teacher || !req) return;
    const dept = departments.find((d) => d.id === req.departmentId);
    const v = await validateActionOnServer(
      'review_teacher_department',
      { departmentId: req.departmentId, decision },
      teacher.universityId
    );
    if (!v.ok) return;
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const reviewer = activeSessionEmail || 'University Admin';
    setUsers((prev) =>
      prev.map((u) => {
        if (u.uid !== teacherUid) return u;
        const nextAllowed =
          decision === 'approved'
            ? Array.from(
                new Set([
                  ...(u.departmentId ? [u.departmentId] : []),
                  ...(u.allowedDepartmentIds || []),
                  req.departmentId,
                ])
              )
            : u.allowedDepartmentIds;
        return {
          ...u,
          allowedDepartmentIds: nextAllowed,
          pendingDepartmentRequests: (u.pendingDepartmentRequests || []).map((r) =>
            r.id === requestId ? { ...r, status: decision, reviewedBy: reviewer, reviewedAt: nowStr } : r
          ),
        };
      })
    );
    setTeacherNotifications((prev) => [
      {
        id: `tnot_dept_${Date.now().toString(36)}`,
        universityId: teacher.universityId,
        category: 'department_access',
        title: `Department Access ${decision === 'approved' ? 'Approved' : 'Declined'}: ${dept?.code || req.departmentId}`,
        message:
          decision === 'approved'
            ? `Admin approved your access to ${dept?.name || req.departmentId}. Courses, modules, and filters in this department are now available in your portal.`
            : `Admin declined your cross-department access request for ${dept?.name || req.departmentId}.`,
        relatedTab: 'overview',
        read: false,
        createdAt: nowStr,
      },
      ...prev,
    ]);
    appendAuditLog(
      teacher.universityId,
      'university_admin',
      decision === 'approved' ? 'TEACHER_DEPT_APPROVED' : 'TEACHER_DEPT_REJECTED',
      teacher.email,
      `${decision === 'approved' ? 'Approved' : 'Rejected'} ${teacher.displayName}'s access to ${dept?.name || req.departmentId}.`
    );
    showToast(
      `${decision === 'approved' ? 'Approved' : 'Rejected'} ${teacher.displayName} for ${dept?.code || req.departmentId}.`,
      decision === 'approved' ? 'success' : 'warning',
      'Cross-Department Access Updated'
    );
  };

  const handleAuthenticatedSession = (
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
  ) => {
    const nowStamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
    setServerSessionToken(meta?.sessionToken || null);
    setAuthenticatedSessionEmail(session.email);
    setUsers((prev) => {
      const exists = hasUserEmailMatch(prev, session.email);
      if (exists) {
        return prev.map((u) =>
          (u.email || '').toLowerCase() === (session.email || '').toLowerCase()
            ? { ...u, status: 'active', activationStatus: 'active', lastLogin: nowStamp }
            : u
        );
      }
      const uniCourses = courses.filter((c) => c.universityId === session.universityId);
      return [
        {
          uid: session.uid,
          email: session.email,
          displayName: session.displayName,
          role: session.role,
          universityId: session.universityId,
          status: 'active',
          activationStatus: 'active',
          assignedCourseIds:
            session.role === 'teacher' ? [] : uniCourses.slice(0, 1).map((c) => c.id),
          lastLogin: nowStamp,
          createdAt: nowStamp.slice(0, 10),
        },
        ...prev,
      ];
    });
    if (meta?.emailDispatch) {
      setEmailLogs((prev) => [
        {
          id: `em_${Date.now().toString(36)}`,
          sender: meta.emailDispatch!.sender,
          recipient: meta.emailDispatch!.recipient,
          subject: meta.emailDispatch!.subject,
          status: meta.emailDispatch!.status,
          detail: meta.emailDispatch!.detail,
          createdAt: meta.emailDispatch!.createdAt,
        },
        ...prev,
      ]);
    }
    if (meta?.confirmationEmailSent) {
      const isPostSignOut = meta.alertReason === 'post_signout';
      const dispatchStatus = meta.emailDispatch?.status;
      const statusWord =
        dispatchStatus === 'sent' ? 'sent' : dispatchStatus === 'failed' ? 'failed to send' : 'queued';
      showToast(
        isPostSignOut
          ? `Because you previously signed out from Settings, a sign-in confirmation email ${statusWord} to ${session.email}.`
          : `New browser/device sign-in detected. Confirmation email ${statusWord} to ${session.email}.`,
        dispatchStatus === 'failed' ? 'warning' : 'info',
        isPostSignOut ? 'Sign-In Confirmation Email' : 'Device Verification Email'
      );
    } else if (!meta) {
      void triggerDeviceLoginCheck(session.email, session.displayName, session.role, session.universityId);
    }
    appendAuditLog(
      session.universityId,
      session.role,
      'CONTROLLED_SESSION_SIGN_IN',
      session.email,
      `Signed in via controlled backend auth (${session.role}).`
    );
    setForbiddenState(null);
    setOfficialFocusActive(false);
    setSessionLockedRole(session.role);
    setSessionLockedUniId(session.role === 'super_admin' ? null : session.universityId);
    setActiveRole(session.role);
    setActiveTab(PORTAL_NAVS[session.role][0].id);
    if (session.universityId) setSelectedUniId(session.universityId);
    setViewMode('workspace');
    window.history.pushState({}, '', `/portal/${session.role}`);
  };

  if (sessionRestoring && isPortalPathname(window.location.pathname)) {
    return (
      <AppErrorBoundary>
        <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex items-center justify-center p-6">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl px-6 py-5 shadow-sm flex items-center gap-3">
            <div className="w-4 h-4 rounded-full border-2 border-[#4F46E5] border-t-transparent animate-spin" />
            <span className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">
              Restoring portal session...
            </span>
          </div>
        </div>
      </AppErrorBoundary>
    );
  }

  if (forbiddenState) {
    return (
      <AppErrorBoundary>
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
        <Forbidden403Page
          attemptedTarget={forbiddenState.attemptedTarget}
          reason={forbiddenState.reason}
          currentRole={sessionLockedRole}
          currentUserEmail={activeSessionEmail}
          canReturnToDashboard={Boolean(sessionLockedRole)}
          isDarkMode={isDarkMode}
          onToggleDarkMode={toggleDarkMode}
          onReturnToDashboard={() => {
            if (!sessionLockedRole) return;
            setForbiddenState(null);
            setActiveRole(sessionLockedRole);
            setViewMode('workspace');
            window.history.replaceState({}, '', `/portal/${sessionLockedRole}`);
          }}
          onGoHome={() => {
            setForbiddenState(null);
            setOfficialFocusActive(false);
            setViewMode('landing');
            setLandingRoute('home');
            window.history.replaceState({}, '', '/');
          }}
          onSignOutAndSwitch={
            sessionLockedRole || activeSessionEmail
              ? () => {
                  void handleLogOut();
                }
              : undefined
          }
        />
      </AppErrorBoundary>
    );
  }

  if (viewMode === 'landing') {
    return (
      <AppErrorBoundary>
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
        {(platformSettings.maintenanceMode || platformSettings.announcementBanner) && (
          <div className="bg-amber-600 text-white text-xs font-semibold px-4 py-2 text-center">
            {platformSettings.maintenanceMode
              ? 'Scheduled Maintenance Notice: Some administrative operations may experience brief delays.'
              : platformSettings.announcementBanner}
          </div>
        )}
        <LandingPage
          universities={universities}
          platformSettings={platformSettings}
          userEmail={activeSessionEmail}
          activeRole={sessionLockedRole}
          currentRoute={landingRoute}
          onRouteChange={handleLandingRouteChange}
          isDarkMode={isDarkMode}
          onToggleDarkMode={toggleDarkMode}
          onSignInGoogle={handleSignIn}
          onGoogleSetPassword={handleGoogleSetPassword}
          onEnterWorkspace={handleEnterWorkspace}
          onAuthenticatedSession={handleAuthenticatedSession}
          onSubmitApplicantIntake={handleSubmitApplicantIntake}
          onSubmitUniversityApplication={handleSubmitUniversityApplication}
        />
      </AppErrorBoundary>
    );
  }

  return (
    <AppErrorBoundary>
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
      {(platformSettings.maintenanceMode || platformSettings.announcementBanner) && (
        <div className="bg-amber-600 text-white text-xs font-semibold px-4 py-2 text-center">
          {platformSettings.maintenanceMode
            ? `Maintenance Mode Active${platformSettings.announcementBanner ? ` — ${platformSettings.announcementBanner}` : ''}`
            : platformSettings.announcementBanner}
        </div>
      )}
      <DashboardShell
        role={activeRole}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onSwitchRole={handleSwitchRole}
        universities={universities}
        selectedUniversityId={activeUniversity.id}
        onSelectUniversity={handleSelectUniversityGuarded}
        userEmail={activeSessionEmail}
        userName={
          findUserProfileByEmail(users, activeSessionEmail)?.displayName ||
          firebaseUser?.displayName ||
          (activeSessionEmail ? activeSessionEmail.split('@')[0] : ROLE_DISPLAY_NAMES[activeRole])
        }
        userAvatarUrl={firebaseUser?.photoURL || null}
        onLogOut={handleLogOut}
        onBackToLanding={() => {
          setOfficialFocusActive(false);
          setViewMode('landing');
          setLandingRoute('home');
          window.history.pushState({}, '', '/');
        }}
        hideChrome={activeRole === 'student' && officialFocusActive}
        notifications={shellNotifications}
        onToggleNotificationRead={handleToggleShellNotificationRead}
        searchItems={shellSearchItems}
        isDarkMode={isDarkMode}
        onToggleDarkMode={toggleDarkMode}
      >
        {activeRole === 'super_admin' && (
          <SuperAdminPortal
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            universities={universities}
            applications={uniApplications}
            users={users}
            courses={courses}
            materials={materials}
            questions={questions}
            assessments={assessments}
            attempts={attempts}
            billing={billing}
            auditLogs={auditLogs}
            aiLogs={aiLogs}
            aiPolicy={aiPolicy}
            onUpdateAiPolicy={(next) => {
              void validateActionOnServer(
                'update_ai_policy',
                {
                  model: next.model,
                  teacherCourseDailyQuota: next.teacherCourseDailyQuota,
                  maxQuestionsPerGen: next.maxQuestionsPerGen,
                },
                'platform'
              ).then((v) => {
                if (!v.ok) return;
                setAiPolicy(next);
                appendAuditLog(
                  'platform',
                  'super_admin',
                  'UPDATE_AI_POLICY',
                  next.model,
                  `Updated Gemini model to ${next.model}, max questions/gen to ${next.maxQuestionsPerGen}, daily quota to ${next.teacherCourseDailyQuota}/day.`
                );
              });
            }}
            tickets={tickets}
            onUpdateTicket={(ticketId, patch, replyText) => {
              void validateActionOnServer(
                'reply_support_ticket',
                {
                  ticketId,
                  ...(patch.status ? { status: patch.status } : {}),
                  ...(patch.priority ? { priority: patch.priority } : {}),
                  ...(replyText !== undefined ? { replyText } : {}),
                },
                'platform'
              ).then((v) => {
                if (!v.ok) return;
                setTickets((prev) =>
                  prev.map((t) =>
                    t.id === ticketId
                      ? {
                          ...t,
                          ...patch,
                          messages: replyText
                            ? [
                                ...t.messages,
                                {
                                  id: `m_${Date.now()}`,
                                  sender: firebaseUser?.email || 'Super Admin',
                                  role: 'Super Admin',
                                  text: replyText,
                                  timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
                                },
                              ]
                            : t.messages,
                        }
                      : t
                  )
                );
                appendAuditLog('platform', 'super_admin', 'SUPPORT_TICKET_UPDATE', ticketId, 'Updated support ticket.');
              });
            }}
            integrations={integrations}
            emailLogs={emailLogs}
            onSendTestEmail={async (recipient, subject, body) => {
              await dispatchSystemEmail(recipient, subject, body);
              appendAuditLog('platform', 'super_admin', 'SYSTEM_TEST_EMAIL', recipient, `Dispatched test email (${subject}).`);
            }}
            onTestIntegration={async (integrationId) => {
              try {
                const authHeaders = await getAuthHeaders({ 'Content-Type': 'application/json' });
                const res = await fetch('/api/admin/test-integration', {
                  method: 'POST',
                  headers: authHeaders,
                  body: JSON.stringify({ integrationId }),
                });
                const data = await res.json();
                const nowTime = new Date().toISOString().slice(11, 19) + ' UTC';
                const status = (data.status || (data.ok ? 'connected' : 'error')) as IntegrationStatus['status'];
                const feedbackMsg = data.message || (data.ok ? 'Connection check succeeded.' : (data.error || 'Connection check failed.'));

                setIntegrations((prev) =>
                  prev.map((intg) =>
                    intg.id === integrationId
                      ? {
                          ...intg,
                          status,
                          lastSuccess: data.ok ? `Verified ${nowTime} (${data.latencyMs ?? 0}ms)` : intg.lastSuccess,
                          lastError: data.ok ? undefined : (data.error || 'Check failed'),
                          endpointOrAccount: data.endpointOrAccount || intg.endpointOrAccount,
                        }
                      : intg
                  )
                );

                appendAuditLog(
                  'platform',
                  'super_admin',
                  'TEST_INTEGRATION',
                  integrationId,
                  `Connection check on ${integrationId}: ${data.ok ? 'PASS' : 'FAIL'} - ${feedbackMsg}`
                );

                return {
                  ok: Boolean(data.ok),
                  message: feedbackMsg,
                  status,
                };
              } catch (err: unknown) {
                const errMsg = err instanceof Error ? err.message : 'Network failure during check';
                appendAuditLog(
                  'platform',
                  'super_admin',
                  'TEST_INTEGRATION_ERROR',
                  integrationId,
                  `Connection test error on ${integrationId}: ${errMsg}`
                );
                return {
                  ok: false,
                  message: `Network error: ${errMsg}`,
                  status: 'error',
                };
              }
            }}
            jobs={jobs}
            onRetryJob={(jobId) => {
              const targetJob = jobs.find((j) => j.id === jobId);
              setJobs((prev) =>
                prev.map((j) =>
                  j.id === jobId
                    ? { ...j, status: 'running', retries: j.retries + 1, safeError: undefined }
                    : j
                )
              );
              const endpoint =
                targetJob?.type === 'ai_generation'
                  ? { url: '/api/admin/test-integration', body: { integrationId: 'int_gemini' } }
                  : targetJob?.type === 'email'
                  ? { url: '/api/admin/test-integration', body: { integrationId: 'int_email' } }
                  : null;
              const runRetry = endpoint
                ? getAuthHeaders({ 'Content-Type': 'application/json' })
                    .then((headers) =>
                      fetch(endpoint.url, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify(endpoint.body),
                      })
                    )
                    .then((r) => r.json())
                : fetch('/api/health').then((r) => r.json());
              void runRetry
                .then((data) => {
                  const ok = Boolean(data?.ok);
                  const doneAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
                  setJobs((prev) =>
                    prev.map((j) =>
                      j.id === jobId
                        ? {
                            ...j,
                            status: ok ? 'completed' : 'failed',
                            completedAt: doneAt,
                            safeError: ok ? undefined : String(data?.error || data?.message || 'Retry failed.'),
                          }
                        : j
                    )
                  );
                  appendAuditLog(
                    'platform',
                    'super_admin',
                    'RETRY_BACKGROUND_JOB',
                    jobId,
                    `Retry finished with status: ${ok ? 'completed' : 'failed'}.`
                  );
                  showToast(
                    ok ? `Job ${jobId} completed after live retry.` : `Job ${jobId} failed retry check.`,
                    ok ? 'success' : 'error',
                    'Background Job Retry'
                  );
                })
                .catch(() => {
                  setJobs((prev) =>
                    prev.map((j) =>
                      j.id === jobId
                        ? { ...j, status: 'failed', safeError: 'Network error during live retry.' }
                        : j
                    )
                  );
                });
            }}
            platformSettings={platformSettings}
            onSavePlatformSettings={(next) => {
              void validateActionOnServer(
                'update_platform_settings',
                next as unknown as Record<string, unknown>,
                'platform'
              ).then((v) => {
                if (!v.ok) return;
                setPlatformSettings(next);
                appendAuditLog(
                  'platform',
                  'super_admin',
                  'SAVE_PLATFORM_SETTINGS',
                  next.platformName,
                  `Updated platform settings (maintenanceMode=${String(next.maintenanceMode)}).`
                );
              });
            }}
            onApproveUniversityApp={handleApproveUniversityApp}
            onCreateInitialAdmin={handleCreateInitialAdmin}
            onResendAdminInvitation={handleResendAdminInvitation}
            onShowToast={showToast}
            currentUserEmail={activeSessionEmail || 'autoquizproaigenerator2026@gmail.com'}
            onRecordEmailLog={(entry) => setEmailLogs((prev) => [entry, ...prev])}
            onUpdateApplicationStatus={handleUpdateApplicationStatus}
            onRegisterUniversity={handleRegisterUniversity}
            onUpdateUniversityInfo={handleUpdateUniversityInfo}
            onToggleUniversitySuspend={handleToggleUniversitySuspend}
            onChangeUniversityPlan={handleChangeUniversityPlan}
            stripeConfig={stripeConfig}
            onCreateStripeCheckout={handleCreateStripeCheckout}
            onVerifyStripeSession={(sid) => verifyStripeCheckoutSession(sid, { silentPending: true })}
            onToggleUserStatus={handleToggleUserStatus}
            onSeedFirestore={handleSeedFirestore}
            firestoreSyncing={firestoreSyncing}
            onSignOut={handleFullSignOut}
            isSignedIn={Boolean(firebaseUser)}
          />
        )}

        {activeRole === 'university_admin' && (
          <UniversityAdminPortal
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            university={activeUniversity}
            departments={activeDepartments}
            programs={activePrograms}
            courses={activeCourses}
            users={users}
            intakes={applicantIntakes}
            invitations={teacherInvitations}
            assessments={activeAssessments}
            questions={activeQuestions}
            attempts={activeAttempts}
            aiLogs={aiLogs}
            aiPolicy={aiPolicy}
            billing={billing}
            auditLogs={auditLogs}
            onShowToast={showToast}
            onCreateDepartment={({ name, code, headName, description }) => {
              const deptId = `dept_${Date.now().toString(36)}`;
              setDepartments((prev) => [
                ...prev,
                {
                  id: deptId,
                  universityId: activeUniversity.id,
                  name,
                  code,
                  headName: headName || 'Assigned Coordinator',
                  description,
                  programCount: 0,
                  status: 'active',
                },
              ]);
              appendAuditLog(activeUniversity.id, 'university_admin', 'CREATE_DEPARTMENT', code, `Created department ${name}.`);
              void validateActionOnServer('create_department', { name, code, headName, description }, activeUniversity.id).then((v) => {
                if (!v.ok) {
                  setDepartments((prev) => prev.filter((d) => d.id !== deptId));
                }
              });
            }}
            onUpdateDepartment={(deptId, patch) => {
              const prevDept = departments.find((d) => d.id === deptId);
              setDepartments((prev) => prev.map((d) => (d.id === deptId ? { ...d, ...patch } : d)));
              if (prevDept && patch.name && patch.name.trim() !== prevDept.name.trim()) {
                const deptProp = propagateDepartmentNameEdit({
                  universityId: activeUniversity.id,
                  prevName: prevDept.name,
                  nextName: patch.name,
                  applicantIntakes,
                });
                if (deptProp.changed) {
                  setApplicantIntakes(deptProp.applicantIntakes);
                }
              }
              appendAuditLog(activeUniversity.id, 'university_admin', 'UPDATE_DEPARTMENT', deptId, 'Updated department record.');
            }}
            onImportDepartmentsCsv={(items) => {
              setDepartments((prev) => [
                ...items.map((item, idx) => ({
                  ...item,
                  id: `dept_${Date.now().toString(36)}_${idx}`,
                  universityId: activeUniversity.id,
                  programCount: 0,
                  status: item.status || 'active',
                })),
                ...prev,
              ]);
              appendAuditLog(
                activeUniversity.id,
                'university_admin',
                'BULK_DEPARTMENT_IMPORT',
                `${items.length} departments`,
                `Imported ${items.length} department records via CSV.`
              );
              showToast(`Imported ${items.length} departments successfully.`, 'success', 'Departments Imported');
            }}
            onCreateProgram={(payload) => {
              const progId = `prog_${Date.now().toString(36)}`;
              setPrograms((prev) => [
                ...prev,
                {
                  ...payload,
                  id: progId,
                  universityId: activeUniversity.id,
                  studentCount: 0,
                },
              ]);
              appendAuditLog(activeUniversity.id, 'university_admin', 'CREATE_PROGRAM', payload.code, `Created program ${payload.name}.`);
              void validateActionOnServer('create_program', payload as unknown as Record<string, unknown>, activeUniversity.id).then((v) => {
                if (!v.ok) {
                  setPrograms((prev) => prev.filter((p) => p.id !== progId));
                }
              });
            }}
            onUpdateProgram={(progId, patch) => {
              setPrograms((prev) => prev.map((p) => (p.id === progId ? { ...p, ...patch } : p)));
            }}
            onImportProgramsCsv={(items) => {
              setPrograms((prev) => [
                ...items.map((item, idx) => ({
                  ...item,
                  id: `prog_${Date.now().toString(36)}_${idx}`,
                  universityId: activeUniversity.id,
                  studentCount: 0,
                })),
                ...prev,
              ]);
            }}
            onCreateCourse={(payload) => {
              const courseId = `crs_${Date.now().toString(36)}`;
              const teacher = users.find((u) => u.uid === payload.teacherUid);
              const newCourse: Course = {
                ...payload,
                id: courseId,
                universityId: activeUniversity.id,
                teacherUid: teacher?.uid || '',
                teacherName: teacher?.displayName || 'Unassigned',
                studentCount: 0,
              };
              const synced = syncCourseAssignmentToUsers({
                users,
                courses: [...courses, newCourse],
                courseId,
                nextTeacherUid: newCourse.teacherUid,
                departmentId: newCourse.departmentId,
              });
              setCourses(synced.courses);
              setUsers(synced.users);
              appendAuditLog(activeUniversity.id, 'university_admin', 'CREATE_COURSE', payload.code, `Created course ${payload.title}.`);
              void validateActionOnServer('create_course', payload as unknown as Record<string, unknown>, activeUniversity.id).then((v) => {
                if (!v.ok) {
                  setCourses((prev) => prev.filter((c) => c.id !== courseId));
                }
              });
            }}
            onUpdateCourse={(courseId, patch) => {
              const prevCourse = courses.find((c) => c.id === courseId);
              const nextCourses = courses.map((c) => (c.id === courseId ? { ...c, ...patch } : c));
              if (
                prevCourse &&
                (patch.teacherUid !== undefined || patch.departmentId !== undefined)
              ) {
                const synced = syncCourseAssignmentToUsers({
                  users,
                  courses: nextCourses,
                  courseId,
                  nextTeacherUid:
                    patch.teacherUid !== undefined ? patch.teacherUid : prevCourse.teacherUid,
                  prevTeacherUid: prevCourse.teacherUid,
                  departmentId:
                    patch.departmentId !== undefined ? patch.departmentId : prevCourse.departmentId,
                });
                setCourses(synced.courses);
                setUsers(synced.users);
              } else {
                setCourses(nextCourses);
              }
              if (prevCourse && patch.code && patch.code.trim() !== prevCourse.code.trim()) {
                const crsProp = propagateCourseCodeEdit({
                  courseId,
                  nextCode: patch.code,
                  aiLogs,
                  exportHistory,
                });
                if (crsProp.changed) {
                  setAiLogs(crsProp.aiLogs);
                  setExportHistory(crsProp.exportHistory);
                }
              }
              if (prevCourse) {
                const resolvedCode = patch.code || prevCourse.code;
                appendAuditLog(
                  activeUniversity.id,
                  'university_admin',
                  'UPDATE_COURSE',
                  resolvedCode,
                  `Updated course ${patch.title || prevCourse.title}${patch.teacherName ? ` (Instructor: ${patch.teacherName})` : ''}.`
                );
              }
            }}
            onImportCoursesCsv={(items) => {
              const stamp = Date.now().toString(36);
              const createdCourses: Course[] = items.map((item, idx) => {
                const teacher = users.find((u) => u.uid === item.teacherUid);
                return {
                  ...item,
                  id: `crs_${stamp}_${idx}`,
                  universityId: activeUniversity.id,
                  teacherUid: teacher?.uid || '',
                  teacherName: teacher?.displayName || 'Unassigned',
                  studentCount: 0,
                };
              });
              let nextCourses = [...createdCourses, ...courses];
              let nextUsers = users;
              for (const crs of createdCourses) {
                if (crs.teacherUid) {
                  const synced = syncCourseAssignmentToUsers({
                    users: nextUsers,
                    courses: nextCourses,
                    courseId: crs.id,
                    nextTeacherUid: crs.teacherUid,
                    departmentId: crs.departmentId,
                  });
                  nextCourses = synced.courses;
                  nextUsers = synced.users;
                }
              }
              setCourses(nextCourses);
              setUsers(nextUsers);
            }}
            onSendTeacherInvitation={async (payload) => {
              const teacherRoleCheck = checkEmailAvailableForRole({
                email: payload.email,
                targetRole: 'teacher',
                users,
                teacherInvitations,
              });
              if (!teacherRoleCheck.ok) {
                showToast(teacherRoleCheck.message, 'error', 'Role Conflict Blocked');
                appendAuditLog(
                  activeUniversity.id,
                  'university_admin',
                  'ROLE_CONFLICT_BLOCKED',
                  payload.email,
                  teacherRoleCheck.message,
                  'denied'
                );
                return { ok: false, statusText: teacherRoleCheck.message };
              }
              const activePlan = resolveUniversityPlan(activeUniversity);
              const activeTeachers = users.filter(
                (u) => u.universityId === activeUniversity.id && u.role === 'teacher' && u.status === 'active'
              ).length;
              const pendingInvites = teacherInvitations.filter(
                (inv) => inv.universityId === activeUniversity.id && inv.status === 'pending'
              ).length;
              if (activeTeachers + pendingInvites >= activePlan.maxTeachers) {
                const msg = `Faculty seat limit reached (${activeTeachers + pendingInvites}/${activePlan.maxTeachers} seats on ${activePlan.name}). Upgrade your plan or purchase a capacity add-on in Subscription & Billing.`;
                showToast(msg, 'error', 'Faculty Seat Limit Reached');
                appendAuditLog(
                  activeUniversity.id,
                  'university_admin',
                  'SEAT_CAP_BLOCKED',
                  payload.email,
                  msg,
                  'denied'
                );
                return { ok: false, statusText: msg };
              }
              const invId = `inv_${Date.now().toString(36)}`;
              const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
              const allowedDepts =
                payload.allowedDepartmentIds && payload.allowedDepartmentIds.length > 0
                  ? dedupeStrings([payload.departmentId, ...payload.allowedDepartmentIds])
                  : dedupeStrings([payload.departmentId]);
              const res = await fetch('/api/auth/invitations', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                  id: invId,
                  universityId: activeUniversity.id,
                  universityName: activeUniversity.name,
                  universityCode: activeUniversity.code,
                  email: payload.email,
                  displayName: payload.teacherName,
                  expiryHours: payload.expiryHours,
                  departmentId: payload.departmentId,
                  allowedDepartmentIds: allowedDepts,
                  designation: payload.designation,
                  facultyCode: payload.facultyCode,
                  assignedCourseIds: payload.assignedCourseIds,
                }),
              });
              const data = await res.json();
              if (!res.ok) {
                const errMsg = data.error || 'Failed to create hashed invitation.';
                showToast(errMsg, 'error', 'Invitation Blocked');
                return { ok: false, statusText: errMsg };
              }
              const inv: TeacherInvitation = {
                id: data.id || invId,
                universityId: activeUniversity.id,
                teacherName: payload.teacherName,
                email: payload.email,
                facultyCode: payload.facultyCode,
                departmentId: payload.departmentId,
                allowedDepartmentIds:
                  payload.allowedDepartmentIds && payload.allowedDepartmentIds.length > 0
                    ? Array.from(new Set([payload.departmentId, ...payload.allowedDepartmentIds]))
                    : [payload.departmentId],
                designation: payload.designation,
                assignedCourseIds: payload.assignedCourseIds,
                codeMask: data.codeMask,
                codeHash: data.codeHashPrefix,
                expiryHours: payload.expiryHours,
                expiresAt: data.expiresAt,
                status: 'pending',
                resendCount: 0,
                createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
              };
              setTeacherInvitations((prev) => [inv, ...prev]);
              const em = recordEmailDispatchLog(
                data.emailDispatch,
                payload.email,
                `AutoQuiz Pro Faculty Invitation — ${activeUniversity.code}`
              );
              appendAuditLog(
                activeUniversity.id,
                'university_admin',
                'TEACHER_INVITATION_CREATED',
                payload.email,
                `Issued hashed invitation ${data.codeMask} (${data.codeHashPrefix}, ${payload.expiryHours}h expiry); email status: ${em.status}.`
              );
              const localExpires = formatUtcToLocal(data.expiresAt);
              const confirmMsg =
                em.status === 'sent'
                  ? `Invitation email sent immediately to teacher ${payload.teacherName} (${payload.email}) with code ${data.oneTimeCode} (expires ${localExpires}).`
                  : `Invitation code ${data.oneTimeCode} created for ${payload.teacherName} (${payload.email}, expires ${localExpires}). Email status: ${em.status.toUpperCase()} (${em.detail}).`;
              showToast(
                confirmMsg,
                getEmailToastType(em.status),
                em.status === 'sent' ? 'Invitation Email Sent' : 'Invitation Email Notice'
              );
              return {
                ok: true,
                statusText: confirmMsg,
              };
            }}
            onResendTeacherInvitation={async (invId) => {
              const target = teacherInvitations.find((i) => i.id === invId);
              if (!target) return { ok: false, statusText: 'Invitation record not found.' };
              const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
              const res = await fetch('/api/auth/invitations/resend', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                  id: invId,
                  universityName: activeUniversity.name,
                  universityCode: activeUniversity.code,
                }),
              });
              const data = await res.json();
              if (!res.ok) {
                const errMsg = data.error || 'Failed to resend teacher invitation.';
                showToast(errMsg, 'error', 'Resend Failed');
                return { ok: false, statusText: errMsg };
              }
              setTeacherInvitations((prev) =>
                prev.map((i) =>
                  i.id === invId
                    ? {
                        ...i,
                        codeMask: data.codeMask,
                        codeHash: data.codeHashPrefix,
                        expiresAt: data.expiresAt,
                        resendCount: data.resendCount,
                      }
                    : i
                )
              );
              const em = recordEmailDispatchLog(
                data.emailDispatch,
                target.email,
                `Reminder: AutoQuiz Pro Teacher Invitation (${activeUniversity.code})`
              );
              appendAuditLog(
                activeUniversity.id,
                'university_admin',
                'TEACHER_INVITATION_RESENT',
                target.email,
                `Re-issued hashed invitation (${data.codeMask}, count ${data.resendCount}); email status: ${em.status}.`
              );
              const resendMsg =
                em.status === 'sent'
                  ? `Refreshed invitation email sent immediately to ${target.teacherName} (${target.email}) with code ${data.oneTimeCode}.`
                  : `Refreshed invitation code ${data.oneTimeCode} issued for ${target.teacherName} (${target.email}). Email status: ${em.status.toUpperCase()} (${em.detail}).`;
              showToast(
                resendMsg,
                getEmailToastType(em.status),
                em.status === 'sent' ? 'Invitation Resent' : 'Invitation Email Notice'
              );
              return { ok: true, statusText: resendMsg };
            }}
            onRevokeTeacherInvitation={(invId) => {
              void getAuthHeaders({ 'Content-Type': 'application/json' })
                .then((headers) => {
                  if (!headers.Authorization) return;
                  return fetch('/api/auth/invitations/revoke', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ id: invId }),
                  });
                })
                .catch(() => {});
              setTeacherInvitations((prev) =>
                prev.map((i) => (i.id === invId ? { ...i, status: 'revoked' } : i))
              );
              appendAuditLog(activeUniversity.id, 'university_admin', 'TEACHER_INVITATION_REVOKED', invId, 'Revoked unused invitation code.');
              showToast('Teacher invitation code has been revoked.', 'info', 'Invitation Revoked');
            }}
            onCreateStudentDirect={async (payload) => {
              const studentRoleCheck = checkEmailAvailableForRole({
                email: payload.email,
                targetRole: 'student',
                users,
                teacherInvitations,
              });
              if (!studentRoleCheck.ok) {
                showToast(studentRoleCheck.message, 'error', 'Role Conflict Blocked');
                appendAuditLog(
                  activeUniversity.id,
                  'university_admin',
                  'ROLE_CONFLICT_BLOCKED',
                  payload.email,
                  studentRoleCheck.message,
                  'denied'
                );
                return { ok: false, statusText: studentRoleCheck.message };
              }
              const activePlan = resolveUniversityPlan(activeUniversity);
              const activeStudents = users.filter(
                (u) => u.universityId === activeUniversity.id && u.role === 'student' && u.status === 'active'
              ).length;
              if (activeStudents >= activePlan.maxStudents) {
                const msg = `Student seat limit reached (${activeStudents}/${activePlan.maxStudents} seats on ${activePlan.name}). Upgrade your plan or add student seat capacity in Subscription & Billing.`;
                showToast(msg, 'error', 'Student Seat Limit Reached');
                appendAuditLog(
                  activeUniversity.id,
                  'university_admin',
                  'SEAT_CAP_BLOCKED',
                  payload.email,
                  msg,
                  'denied'
                );
                return { ok: false, statusText: msg };
              }
              const uid = `usr_st_${Date.now().toString(36)}`;
              try {
                const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
                const res = await fetch('/api/auth/student-activation', {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({
                    action: 'issue',
                    mode: 'create',
                    uid,
                    universityId: activeUniversity.id,
                    universityName: activeUniversity.name,
                    universityCode: activeUniversity.code,
                    email: payload.email,
                    displayName: payload.displayName,
                  }),
                });
                const data = await res.json();
                if (!res.ok) {
                  const errMsg = data.error || 'Could not enroll student or issue activation code.';
                  showToast(errMsg, 'error', 'Enrollment Blocked');
                  return { ok: false, statusText: errMsg };
                }
                const createdStudent: UserProfile = {
                  uid,
                  email: payload.email,
                  displayName: payload.displayName,
                  role: 'student',
                  universityId: activeUniversity.id,
                  departmentId: payload.departmentId,
                  programId: payload.programId,
                  academicId: payload.academicId,
                  semester: payload.semester,
                  session: payload.session,
                  status: 'active',
                  activationStatus: 'pending',
                  activationTokenMask: data.tokenMask,
                  activationExpiresAt: data.expiresAt,
                  assignedCourseIds: payload.assignedCourseIds,
                  createdAt: new Date().toISOString().slice(0, 10),
                };
                const nextUsersAfterStudent = [createdStudent, ...users];
                setUsers(nextUsersAfterStudent);
                setCourses((prev) => reconcileCourseStudentCounts(prev, nextUsersAfterStudent));
                const em = recordEmailDispatchLog(
                  data.emailDispatch,
                  payload.email,
                  `AutoQuiz Pro Student Portal Activation — ${activeUniversity.code}`
                );
                appendAuditLog(
                  activeUniversity.id,
                  'university_admin',
                  'STUDENT_DIRECT_ENROLLED',
                  payload.email,
                  `Enrolled student ${payload.displayName} and issued activation code ${data.tokenMask}; email status: ${em.status}.`
                );
                const localExpires = formatUtcToLocal(data.expiresAt);
                const msg =
                  em.status === 'sent'
                    ? `Activation email sent immediately to student ${payload.displayName} (${payload.email}) with code ${data.oneTimeToken} (expires ${localExpires}).`
                    : `Activation code ${data.oneTimeToken} issued for ${payload.displayName} (${payload.email}, expires ${localExpires}). Email status: ${em.status.toUpperCase()} (${em.detail}).`;
                showToast(
                  msg,
                  getEmailToastType(em.status),
                  em.status === 'sent' ? 'Student Enrolled & Activation Sent' : 'Activation Email Notice'
                );
                return { ok: true, statusText: msg };
              } catch {
                const fallbackMsg = `Could not reach server to enroll student ${payload.displayName}.`;
                showToast(fallbackMsg, 'error', 'Enrollment Failed');
                return { ok: false, statusText: fallbackMsg };
              }
            }}
            onBulkImportStudents={(items) => {
              const eligibleItems = items.filter(
                (item) =>
                  checkEmailAvailableForRole({
                    email: item.email,
                    targetRole: 'student',
                    users,
                    teacherInvitations,
                  }).ok
              );
              const blockedCount = items.length - eligibleItems.length;
              if (eligibleItems.length === 0) {
                showToast(
                  'All CSV rows were skipped because those email addresses are already assigned to existing roles or invitations.',
                  'warning',
                  'Bulk Import Skipped'
                );
                return;
              }
              if (blockedCount > 0) {
                showToast(
                  `Skipped ${blockedCount} CSV row(s) whose emails are already assigned to existing roles or invitations.`,
                  'warning',
                  'Duplicate / Role-Conflict Emails Skipped'
                );
              }
              const activePlan = resolveUniversityPlan(activeUniversity);
              const activeStudents = users.filter(
                (u) => u.universityId === activeUniversity.id && u.role === 'student' && u.status === 'active'
              ).length;
              const remainingSeats = Math.max(0, activePlan.maxStudents - activeStudents);
              if (activeStudents + eligibleItems.length > activePlan.maxStudents) {
                const msg = `Bulk import blocked: importing ${eligibleItems.length} students would exceed ${activePlan.name} limit (${activeStudents}/${activePlan.maxStudents} used, ${remainingSeats} seats remaining). Upgrade your plan or reduce the CSV batch.`;
                showToast(msg, 'error', 'Student Seat Limit Exceeded');
                appendAuditLog(
                  activeUniversity.id,
                  'university_admin',
                  'BULK_STUDENT_IMPORT_BLOCKED',
                  `${eligibleItems.length} students`,
                  msg,
                  'denied'
                );
                return;
              }
              const batchStamp = Date.now().toString(36);
              const newStudents = eligibleItems.map((item, idx) => ({
                uid: `usr_st_${batchStamp}_${idx}`,
                email: item.email,
                displayName: item.displayName,
                role: 'student' as const,
                universityId: activeUniversity.id,
                departmentId: item.departmentId,
                programId: item.programId,
                academicId: item.academicId,
                semester: item.semester,
                session: item.session,
                status: 'active' as const,
                activationStatus: 'pending' as const,
                assignedCourseIds: activeCourses[0] ? [activeCourses[0].id] : [],
                createdAt: new Date().toISOString().slice(0, 10),
              }));
              const nextUsersAfterBulk = [...newStudents, ...users];
              setUsers(nextUsersAfterBulk);
              setCourses((prev) => reconcileCourseStudentCounts(prev, nextUsersAfterBulk));
              appendAuditLog(
                activeUniversity.id,
                'university_admin',
                'BULK_STUDENT_IMPORT',
                `${eligibleItems.length} students`,
                `Imported ${eligibleItems.length} validated student records via CSV; dispatching activation emails immediately.`
              );
              // Immediately issue activation tokens & dispatch emails in parallel batches of 5
              void (async () => {
                const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
                if (!headers.Authorization) return;
                let sentCount = 0;
                let queuedCount = 0;
                let failedCount = 0;
                for (let i = 0; i < newStudents.length; i += 5) {
                  const slice = newStudents.slice(i, i + 5);
                  const results = await Promise.allSettled(
                    slice.map(async (student) => {
                      const res = await fetch('/api/auth/student-activation', {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({
                          action: 'issue',
                          mode: 'create',
                          uid: student.uid,
                          universityId: activeUniversity.id,
                          universityName: activeUniversity.name,
                          universityCode: activeUniversity.code,
                          email: student.email,
                          displayName: student.displayName,
                        }),
                      });
                      const data = await res.json();
                      if (!res.ok) {
                        setUsers((prev) => prev.filter((u) => u.uid !== student.uid));
                        return 'failed' as const;
                      }
                      if (data.tokenMask) {
                        setUsers((prev) =>
                          prev.map((u) =>
                            u.uid === student.uid
                              ? { ...u, activationTokenMask: data.tokenMask, activationExpiresAt: data.expiresAt }
                              : u
                          )
                        );
                        const em = recordEmailDispatchLog(
                          data.emailDispatch,
                          student.email,
                          `AutoQuiz Pro Student Portal Activation — ${activeUniversity.code}`
                        );
                        return em.status;
                      }
                      return 'failed' as const;
                    })
                  );
                  for (const r of results) {
                    if (r.status === 'fulfilled' && r.value === 'sent') sentCount += 1;
                    else if (r.status === 'fulfilled' && r.value === 'queued') queuedCount += 1;
                    else failedCount += 1;
                  }
                }
                showToast(
                  `Imported ${newStudents.length} students — emails sent: ${sentCount}${
                    queuedCount ? `, queued: ${queuedCount}` : ''
                  }${failedCount ? `, failed: ${failedCount}` : ''}.`,
                  failedCount > 0 ? 'error' : queuedCount > 0 ? 'warning' : 'success',
                  'Bulk Activation Emails Dispatched'
                );
              })();
            }}
            onCreateAdditionalAdmin={handleCreateAdditionalAdmin}
            onToggleAdminStatus={handleToggleUniversityAdminStatus}
            onReviewIntake={handleReviewIntake}
            onManageStudentActivation={handleManageStudentActivation}
            onUpdateUser={(uid, patch) => {
              const prevUser = users.find((u) => u.uid === uid);
              const nextEmailNorm =
                typeof patch.email === 'string' ? patch.email.trim().toLowerCase() : '';
              if (
                nextEmailNorm &&
                prevUser &&
                nextEmailNorm !== (prevUser.email || '').trim().toLowerCase() &&
                users.some(
                  (u) => u.uid !== uid && (u.email || '').trim().toLowerCase() === nextEmailNorm
                )
              ) {
                showToast(
                  `Cannot change email to "${patch.email?.trim()}" because another account already uses that email address.`,
                  'warning',
                  'Email Already In Use'
                );
                return;
              }
              const prevCoursesSnapshot = courses;
              const prevMaterialsSnap = materials;
              const prevAttemptsSnap = attempts;
              const prevProctoringSnap = proctoringEvents;
              const prevReassessSnap = reassessmentAuthorizations;
              const prevAiLogsSnap = aiLogs;
              const prevInvitesSnap = teacherInvitations;
              const prevIntakesSnap = applicantIntakes;
              const synced = syncUserCourseAssignments({
                users,
                courses,
                uid,
                patch,
              });
              const propagated = propagateUserProfileEdit({
                uid,
                prevUser,
                nextName: patch.displayName,
                nextEmail: patch.email,
                universityId: prevUser?.universityId || activeUniversity.id,
                courses: synced.courses,
                materials,
                attempts,
                proctoringEvents,
                reassessmentAuthorizations,
                aiLogs,
                teacherInvitations,
                applicantIntakes,
              });
              setUsers(synced.users);
              setCourses(propagated.courses);
              if (propagated.changed) {
                setMaterials(propagated.materials);
                setAttempts(propagated.attempts);
                setProctoringEvents(propagated.proctoringEvents);
                setReassessmentAuthorizations(propagated.reassessmentAuthorizations);
                setAiLogs(propagated.aiLogs);
                setTeacherInvitations(propagated.teacherInvitations);
                setApplicantIntakes(propagated.applicantIntakes);
              }
              void validateActionOnServer('update_user_profile', patch as Record<string, unknown>, prevUser?.universityId || activeUniversity.id).then((v) => {
                if (!v.ok && prevUser) {
                  setUsers((prev) => prev.map((u) => (u.uid === uid ? prevUser : u)));
                  setCourses(prevCoursesSnapshot);
                  setMaterials(prevMaterialsSnap);
                  setAttempts(prevAttemptsSnap);
                  setProctoringEvents(prevProctoringSnap);
                  setReassessmentAuthorizations(prevReassessSnap);
                  setAiLogs(prevAiLogsSnap);
                  setTeacherInvitations(prevInvitesSnap);
                  setApplicantIntakes(prevIntakesSnap);
                  return;
                }
                appendAuditLog(
                  activeUniversity.id,
                  'university_admin',
                  'UPDATE_USER_PROFILE',
                  uid,
                  `Updated user profile (${patch.displayName || uid}).`
                );
                showToast('User profile updated across all dashboards.', 'success', 'Profile Saved');
              });
            }}
            onUpdateLogoText={(logoText) => {
              setUniversities((prev) =>
                prev.map((u) => (u.id === activeUniversity.id ? { ...u, logoText } : u))
              );
              // Persisted automatically to Supabase PostgreSQL via workspace sync.
            }}
            onUpdateUniversityProfile={(patch) => {
              const prevUni = activeUniversity;
              const prevBillingSnap = billing;
              const prevTicketsSnap = tickets;
              const prevAiLogsSnap = aiLogs;
              const prevJobsSnap = jobs;
              const prevAppsSnap = uniApplications;
              setUniversities((prev) =>
                prev.map((u) => (u.id === activeUniversity.id ? { ...u, ...patch } : u))
              );
              if (patch.name && patch.name.trim() !== prevUni.name.trim()) {
                const uniProp = propagateUniversityNameEdit({
                  uniId: activeUniversity.id,
                  prevName: prevUni.name,
                  nextName: patch.name,
                  billing,
                  tickets,
                  aiLogs,
                  jobs,
                  uniApplications,
                });
                if (uniProp.changed) {
                  setBilling(uniProp.billing);
                  setTickets(uniProp.tickets);
                  setAiLogs(uniProp.aiLogs);
                  setJobs(uniProp.jobs);
                  setUniApplications(uniProp.uniApplications);
                }
              }
              void validateActionOnServer('update_university_profile', patch as Record<string, unknown>, activeUniversity.id).then((v) => {
                if (!v.ok) {
                  setUniversities((prev) => prev.map((u) => (u.id === prevUni.id ? prevUni : u)));
                  setBilling(prevBillingSnap);
                  setTickets(prevTicketsSnap);
                  setAiLogs(prevAiLogsSnap);
                  setJobs(prevJobsSnap);
                  setUniApplications(prevAppsSnap);
                  return;
                }
                // Persisted automatically to Supabase PostgreSQL via workspace sync.
                appendAuditLog(
                  activeUniversity.id,
                  'university_admin',
                  'UPDATE_UNIVERSITY_PROFILE',
                  activeUniversity.code,
                  `Updated university profile settings (${Object.keys(patch).join(', ')}).`
                );
                showToast('University profile settings saved.', 'success', 'University Profile Updated');
              });
            }}
            stripeConfig={stripeConfig}
            onCreateStripeCheckout={handleCreateStripeCheckout}
            onVerifyStripeSession={(sid) => verifyStripeCheckoutSession(sid, { silentPending: true })}
            onRequestCustomPlan={(payload) => handleRequestCustomPlan(activeUniversity.id, payload)}
            onUpdateUniUserAiLimits={handleUpdateUniUserAiLimits}
            onSetUserDailyAiOverride={handleSetUserDailyAiOverride}
            onReviewTeacherDepartmentRequest={handleReviewTeacherDepartmentRequest}
            currentUserEmail={activeSessionEmail || undefined}
            onRecordEmailLog={(entry) => setEmailLogs((prev) => [entry, ...prev])}
            onSignOut={handleFullSignOut}
          />
        )}

        {activeRole === 'teacher' && (
          <TeacherPortal
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            university={activeUniversity}
            departments={activeDepartments}
            allowedDepartments={teacherAllowedDepartments}
            teacherProfile={activeTeacherProfile}
            courses={teacherCourses}
            onRequestDepartmentAccess={(deptId, reason) =>
              handleRequestTeacherDepartment(activeTeacherProfile.uid, deptId, reason)
            }
            users={users}
            modules={teacherModules}
            materials={teacherMaterials}
            questions={teacherQuestions}
            assessments={teacherAssessments}
            attempts={teacherAttempts}
            proctoringEvents={proctoringEvents}
            reassessmentAuthorizations={reassessmentAuthorizations.filter(
              (r) => r.universityId === activeUniversity.id
            )}
            aiLogs={aiLogs}
            aiPolicy={aiPolicy}
            exportHistory={teacherExports}
            notifications={teacherScopedNotifs}
            preferences={teacherPreferences}
            onAddMaterial={(mat) => {
              const newId = `mat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
              const newMat: LectureMaterial = {
                ...mat,
                id: newId,
                version: 1,
                updatedAt: new Date().toISOString().slice(0, 10),
              };
              setMaterials((prev) => [newMat, ...prev]);
              void validateActionOnServer(
                'create_material',
                { title: mat.title, sourceUrl: mat.driveUrl },
                mat.universityId || activeUniversity.id
              ).then((v) => {
                if (!v.ok) {
                  setMaterials((prev) => prev.filter((m) => m.id !== newId));
                }
              });
              appendAuditLog(
                activeUniversity.id,
                'teacher',
                'MATERIAL_UPLOAD',
                newMat.id,
                `Uploaded "${newMat.title}" (${newMat.fileType}${newMat.sourceType ? ` via ${newMat.sourceType}` : ''}) into Central Lecture Materials Repository.`
              );
              return newId;
            }}
            onUpdateMaterial={(matId, patch) =>
              setMaterials((prev) => prev.map((m) => (m.id === matId ? { ...m, ...patch } : m)))
            }
            onToggleMaterialVisibility={(matId) => {
              const targetMat = materials.find((m) => m.id === matId);
              const nextVisibility = targetMat?.visibility === 'shared' ? 'private' : 'shared';
              const nowMinute = new Date().toISOString().slice(0, 16).replace('T', ' ');
              setMaterials((prev) =>
                prev.map((m) =>
                  m.id === matId
                    ? {
                        ...m,
                        visibility: nextVisibility,
                        visibilityChangedBy: activeTeacherProfile.displayName,
                        visibilityChangedAt: nowMinute,
                        updatedAt: nowMinute.slice(0, 10),
                        version: m.version + 1,
                      }
                    : m
                )
              );
              appendAuditLog(
                activeUniversity.id,
                'teacher',
                'MATERIAL_VISIBILITY_CHANGED',
                matId,
                `Changed "${targetMat?.title || matId}" visibility to ${nextVisibility}.`
              );
            }}
            onDeleteMaterial={(matId) => setMaterials((prev) => prev.filter((m) => m.id !== matId))}
            onAddModule={(mod) => {
              const newId = `mod_${Date.now().toString(36)}`;
              setModules((prev) => [
                ...prev,
                {
                  ...mod,
                  status: mod.status || 'draft',
                  updatedAt: mod.updatedAt || new Date().toISOString().slice(0, 10),
                  id: newId,
                  flashcards: [],
                },
              ]);
              void validateActionOnServer(
                'create_module',
                { title: mod.title, passThreshold: mod.passThreshold },
                mod.universityId || activeUniversity.id
              ).then((v) => {
                if (!v.ok) {
                  setModules((prev) => prev.filter((m) => m.id !== newId));
                }
              });
              return newId;
            }}
            onUpdateModule={(modId, patch) => {
              const targetMod = modules.find((m) => m.id === modId);
              const todayStr = new Date().toISOString().slice(0, 10);
              setModules((prev) => {
                const updatedList = prev.map((m) =>
                  m.id === modId ? { ...m, ...patch, updatedAt: todayStr } : m
                );
                if (typeof patch.orderIndex === 'number' && targetMod) {
                  const courseMods = updatedList
                    .filter((m) => m.courseId === targetMod.courseId)
                    .sort((a, b) => a.orderIndex - b.orderIndex);
                  const moved = courseMods.find((m) => m.id === modId);
                  if (moved) {
                    const others = courseMods.filter((m) => m.id !== modId);
                    const targetIdx = Math.max(0, Math.min(others.length, Math.round(patch.orderIndex) - 1));
                    others.splice(targetIdx, 0, moved);
                    const orderMap = new Map(others.map((m, i) => [m.id, i + 1]));
                    return updatedList.map((m) =>
                      orderMap.has(m.id) ? { ...m, orderIndex: orderMap.get(m.id)! } : m
                    );
                  }
                }
                return updatedList;
              });
              if (patch.status && patch.status !== targetMod?.status) {
                appendAuditLog(
                  activeUniversity.id,
                  'teacher',
                  'MODULE_STATUS_UPDATED',
                  modId,
                  `Module "${targetMod?.title || modId}" status changed to ${patch.status}.`
                );
              }
            }}
            onDeleteModule={(modId) => {
              if (attempts.some((a) => a.moduleId === modId)) return;
              const targetMod = modules.find((m) => m.id === modId);
              setModules((prev) => prev.filter((m) => m.id !== modId));
              appendAuditLog(
                activeUniversity.id,
                'teacher',
                'MODULE_DELETED',
                modId,
                `Deleted module "${targetMod?.title || modId}".`
              );
            }}
            onReorderModule={(modId, direction) => {
              setModules((prev) => {
                const target = prev.find((m) => m.id === modId);
                if (!target) return prev;
                const courseSorted = prev
                  .filter((m) => m.courseId === target.courseId)
                  .sort((a, b) => a.orderIndex - b.orderIndex);
                const idx = courseSorted.findIndex((m) => m.id === modId);
                const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
                if (swapIdx < 0 || swapIdx >= courseSorted.length) return prev;
                const reordered = [...courseSorted];
                [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];
                const orderMap = new Map(reordered.map((m, i) => [m.id, i + 1]));
                return prev.map((m) =>
                  orderMap.has(m.id) ? { ...m, orderIndex: orderMap.get(m.id)! } : m
                );
              });
            }}
            onUpdateModuleAiContent={(modId, aiSummary, flashcards) =>
              setModules((prev) =>
                prev.map((m) =>
                  m.id === modId
                    ? {
                        ...m,
                        aiSummary,
                        flashcards: flashcards ?? m.flashcards,
                        updatedAt: new Date().toISOString().slice(0, 10),
                      }
                    : m
                )
              )
            }
            onSaveGeneratedQuestions={(items, logId) => {
              const created = items.map((item, idx) => ({
                ...item,
                id: `q_${Date.now().toString(36)}_${idx}`,
              }));
              const newIds = created.map((c) => c.id);
              setQuestions((prev) => [...created, ...prev]);
              if (logId) {
                setAiLogs((prev) =>
                  prev.map((l) => (l.id === logId ? { ...l, savedQuestionIds: newIds } : l))
                );
              }
              return newIds;
            }}
            onAddManualQuestion={(item) =>
              setQuestions((prev) => [
                {
                  ...item,
                  id: `q_${Date.now().toString(36)}`,
                },
                ...prev,
              ])
            }
            onUpdateQuestion={(qId, patch) =>
              setQuestions((prev) => prev.map((q) => (q.id === qId ? { ...q, ...patch } : q)))
            }
            onDeleteQuestion={(qId) => setQuestions((prev) => prev.filter((q) => q.id !== qId))}
            onCreateAssessment={(asmt) => {
              const newId = `asmt_${Date.now().toString(36)}`;
              setAssessments((prev) => [{ ...asmt, id: newId }, ...prev]);
              void validateActionOnServer(
                'create_assessment',
                {
                  title: asmt.title,
                  timeLimitMinutes: asmt.timeLimitMinutes,
                  questionIds: asmt.questionIds,
                },
                asmt.universityId || activeUniversity.id
              ).then((v) => {
                if (!v.ok) {
                  setAssessments((prev) => prev.filter((a) => a.id !== newId));
                }
              });
              if (asmt.quotaConsumed) {
                appendAuditLog(
                  activeUniversity.id,
                  'teacher',
                  'ASSESSMENT_PUBLISHED_QUOTA',
                  newId,
                  `Published/scheduled "${asmt.title}" and consumed assessment quota.`
                );
              }
              return newId;
            }}
            onUpdateAssessment={(asmtId, patch) =>
              setAssessments((prev) => prev.map((a) => (a.id === asmtId ? { ...a, ...patch } : a)))
            }
            onDeleteAssessment={(asmtId) =>
              setAssessments((prev) => prev.filter((a) => a.id !== asmtId))
            }
            onToggleAssessmentRelease={(asmtId) =>
              setAssessments((prev) =>
                prev.map((a) => (a.id === asmtId ? { ...a, resultsReleased: !a.resultsReleased } : a))
              )
            }
            onConsumeAssessmentQuota={(asmtId, reason) => {
              const target = assessments.find((a) => a.id === asmtId);
              if (!target) return;
              const nextStatus =
                reason === 'live' ? 'live' : reason === 'scheduled' ? 'scheduled' : target.status;
              const shouldLog = !target.quotaConsumed;
              setAssessments((prev) =>
                prev.map((a) =>
                  a.id === asmtId ? { ...a, status: nextStatus, quotaConsumed: true } : a
                )
              );
              if (shouldLog) {
                appendAuditLog(
                  activeUniversity.id,
                  'teacher',
                  'ASSESSMENT_QUOTA_CONSUMED',
                  asmtId,
                  `Consumed initial publishing quota for "${target.title}" via ${reason}.`
                );
              }
            }}
            onRecordExport={(rec) =>
              setExportHistory((prev) => [
                {
                  ...rec,
                  id: `exp_${Date.now().toString(36)}`,
                  createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
                },
                ...prev,
              ])
            }
            onAutoGradeAttempt={(attemptId) => {
              setAttempts((prev) =>
                prev.map((att) => {
                  if (att.id !== attemptId) return att;
                  const asmt = assessments.find((a) => a.id === att.assessmentId);
                  const qIds = asmt?.questionIds || [];
                  let earned = 0;
                  let total = 0;
                  let correctCount = 0;
                  const questionGradingDetails: Record<
                    string,
                    { scoreRatio: number; status: 'graded' | 'pending_review'; note: string }
                  > = {};
                  qIds.forEach((qid) => {
                    const q = questions.find((x) => x.id === qid);
                    if (!q) return;
                    const pts = q.marks ?? 5;
                    total += pts;
                    const ans = att.answers?.[qid] || '';
                    const graded = evaluateQuestionAnswer(q, ans);
                    earned += graded.awardedMarks;
                    if (graded.scoreRatio >= 0.65) correctCount += 1;
                    questionGradingDetails[qid] = {
                      scoreRatio: graded.scoreRatio,
                      status: 'graded',
                      note: graded.note,
                    };
                  });
                  const roundedEarned = Math.round(earned * 2) / 2;
                  const safeTotal = total || att.totalMarks || 20;
                  const pct = Math.min(100, Math.round((roundedEarned / safeTotal) * 100));
                  return {
                    ...att,
                    awardedMarks: roundedEarned,
                    totalMarks: safeTotal,
                    correctCount,
                    scorePercent: pct,
                    passed: pct >= 75,
                    pendingReviewCount: 0,
                    questionGradingDetails,
                    submissionStatus: 'graded',
                    gradedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
                  };
                })
              );
            }}
            onSaveManualGrade={(attemptId, awardedMarks, feedback, finalizeRelease) => {
              const prevAttempt = attempts.find((a) => a.id === attemptId);
              const asmt = assessments.find((a) => a.id === prevAttempt?.assessmentId);
              const safeTotal = prevAttempt?.totalMarks || asmt?.totalMarks || 20;
              let linkedAsmtId: string | undefined;
              setAttempts((prev) =>
                prev.map((att) => {
                  if (att.id !== attemptId) return att;
                  linkedAsmtId = att.assessmentId;
                  const attAsmt = assessments.find((a) => a.id === att.assessmentId);
                  const totalM = att.totalMarks || attAsmt?.totalMarks || 20;
                  const pct = Math.min(100, Math.round((awardedMarks / totalM) * 100));
                  const isTerminatedAttempt =
                    att.submissionStatus === 'terminated' || Boolean(att.terminatedByProctoring);
                  return {
                    ...att,
                    awardedMarks,
                    totalMarks: totalM,
                    scorePercent: pct,
                    passed: isTerminatedAttempt ? false : pct >= 50,
                    teacherFeedback: feedback,
                    submissionStatus: isTerminatedAttempt ? 'terminated' : 'graded',
                    gradedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
                  };
                })
              );
              if (finalizeRelease && linkedAsmtId) {
                setAssessments((prev) =>
                  prev.map((a) => (a.id === linkedAsmtId ? { ...a, resultsReleased: true } : a))
                );
              }
              void validateActionOnServer(
                'save_manual_grade',
                { awardedMarks, totalMarks: safeTotal },
                prevAttempt?.universityId || activeUniversity.id
              ).then((v) => {
                if (!v.ok && prevAttempt) {
                  setAttempts((prev) => prev.map((att) => (att.id === attemptId ? prevAttempt : att)));
                }
              });
            }}
            onReopenAttempt={(attemptId) => {
              const target = attempts.find((a) => a.id === attemptId);
              const asmt = assessments.find((x) => x.id === target?.assessmentId);
              if (!asmt?.allowReopen) return;
              const nowMs = Date.now();
              const nowStr = new Date(nowMs).toISOString().slice(0, 16).replace('T', ' ');
              setAttempts((prev) =>
                prev.map((att) =>
                  att.id === attemptId
                    ? {
                        ...att,
                        submissionStatus: 'in_progress',
                        reopened: true,
                        terminatedByProctoring: false,
                        warningCount: 0,
                        integrityStatus: 'clean',
                        autoSubmittedReason: undefined,
                        startedAt: nowStr,
                        startedAtMs: nowMs,
                      }
                    : att
                )
              );
              appendAuditLog(
                activeUniversity.id,
                'teacher',
                'ATTEMPT_REOPENED',
                attemptId,
                `Returned/reopened submission for ${target?.studentName || attemptId} per assessment policy.`
              );
            }}
            onAuthorizeReassessment={(assessmentId, studentUid, studentName, reason) => {
              const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
              const asmt = assessments.find((a) => a.id === assessmentId);
              const grant: ReassessmentAuthorization = {
                id: `reauth_${Date.now().toString(36)}`,
                universityId: activeUniversity.id,
                assessmentId,
                studentUid,
                studentName,
                authorizedByUid: activeTeacherProfile.uid,
                authorizedByName: activeTeacherProfile.displayName,
                reason,
                consumed: false,
                createdAt: nowStr,
              };
              setReassessmentAuthorizations((prev) => [grant, ...prev]);
              setStudentNotifications((prev) => [
                {
                  id: `snot_${Date.now().toString(36)}`,
                  universityId: activeUniversity.id,
                  category: 'result_release',
                  title: `Exceptional Reassessment Authorized: ${asmt?.title || assessmentId}`,
                  message: `Authorized by ${activeTeacherProfile.displayName}: ${reason}`,
                  relatedTab: 'assessments',
                  read: false,
                  createdAt: nowStr,
                },
                ...prev,
              ]);
              appendAuditLog(
                activeUniversity.id,
                'teacher',
                'OFFICIAL_REASSESSMENT_AUTHORIZED',
                assessmentId,
                `Authorized exceptional reassessment for ${studentName} (${studentUid}). Reason: ${reason}`
              );
            }}
            onRecordAiUsage={handleRecordAiUsage}
            onToggleNotificationRead={(notId) =>
              setTeacherNotifications((prev) =>
                prev.map((n) => (n.id === notId ? { ...n, read: !n.read } : n))
              )
            }
            onMarkAllNotificationsRead={() =>
              setTeacherNotifications((prev) =>
                prev.map((n) => (n.universityId === activeUniversity.id ? { ...n, read: true } : n))
              )
            }
            onSavePreferences={setTeacherPreferences}
            onSignOut={handleFullSignOut}
            currentUserEmail={activeSessionEmail || activeTeacherProfile.email}
            onRecordEmailLog={(entry) => setEmailLogs((prev) => [entry, ...prev])}
            onShowToast={showToast}
          />
        )}

        {activeRole === 'student' && (
          <StudentPortal
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            university={activeUniversity}
            departments={activeDepartments}
            programs={activePrograms}
            studentProfile={activeStudentProfile}
            courses={studentCourses}
            modules={studentModules}
            materials={studentMaterials}
            questions={studentQuestions}
            assessments={studentAssessments}
            attempts={studentAttempts}
            proctoringEvents={studentScopedProctoring}
            reassessmentAuthorizations={reassessmentAuthorizations.filter(
              (r) => r.universityId === activeUniversity.id && r.studentUid === activeStudentProfile.uid
            )}
            aiLogs={aiLogs}
            pdfDownloadCount={studentPdfDownloads}
            notifications={studentScopedNotifs}
            preferences={studentPreferences}
            onOfficialAttemptActiveChange={setOfficialFocusActive}
            onStartOfficialAttempt={(asmt) => {
              const existing = attempts.find(
                (a) =>
                  a.mode === 'official' &&
                  a.assessmentId === asmt.id &&
                  a.studentUid === activeStudentProfile.uid &&
                  (a.submissionStatus === 'in_progress' || a.submissionStatus === 'returned')
              );
              if (existing) {
                const resumedStart = existing.startedAtMs || Date.now();
                setAttempts((prev) =>
                  prev.map((a) =>
                    a.id === existing.id
                      ? { ...a, submissionStatus: 'in_progress', startedAtMs: resumedStart }
                      : a
                  )
                );
                return { ...existing, submissionStatus: 'in_progress', startedAtMs: resumedStart };
              }

              const priorOfficialAttempts = attempts.filter(
                (a) =>
                  a.mode === 'official' &&
                  a.assessmentId === asmt.id &&
                  a.studentUid === activeStudentProfile.uid
              );
              if (priorOfficialAttempts.length > 0) {
                const grant = reassessmentAuthorizations.find(
                  (r) =>
                    !r.consumed &&
                    r.assessmentId === asmt.id &&
                    r.studentUid === activeStudentProfile.uid
                );
                if (!grant) {
                  appendAuditLog(
                    activeUniversity.id,
                    'student',
                    'OFFICIAL_REATTEMPT_BLOCKED',
                    asmt.id,
                    `Blocked duplicate official attempt for ${activeStudentProfile.displayName} without reassessment authorization.`,
                    'denied'
                  );
                  return null;
                }
                setReassessmentAuthorizations((prev) =>
                  prev.map((r) => (r.id === grant.id ? { ...r, consumed: true } : r))
                );
              }

              const nowMs = Date.now();
              const nowStr = new Date(nowMs).toISOString().slice(0, 16).replace('T', ' ');
              const totalMarks =
                asmt.totalMarks ??
                asmt.questionIds.reduce((sum, qid) => {
                  const q = questions.find((item) => item.id === qid);
                  return sum + (q?.marks ?? 5);
                }, 0);
              const created: QuizAttempt = {
                id: `att_off_${nowMs.toString(36)}`,
                universityId: activeUniversity.id,
                courseId: asmt.courseId,
                assessmentId: asmt.id,
                mode: 'official',
                attemptMode: 'OFFICIAL_ASSESSMENT',
                attemptNumber: priorOfficialAttempts.length + 1,
                studentUid: activeStudentProfile.uid,
                studentName: activeStudentProfile.displayName,
                studentEmail: activeStudentProfile.email,
                submissionStatus: 'in_progress',
                answers: {},
                questionIds: asmt.questionIds,
                startedAt: nowStr,
                startedAtMs: nowMs,
                totalMarks,
                scorePercent: 0,
                passed: false,
                totalQuestions: asmt.questionIds.length,
                correctCount: 0,
                createdAt: nowStr,
              };
              setAttempts((prev) => [created, ...prev]);
              return created;
            }}
            onSaveOfficialDraft={(attemptId, answers, elapsedSec) => {
              setAttempts((prev) =>
                prev.map((a) =>
                  a.id === attemptId ? { ...a, answers, timeSpentSeconds: elapsedSec } : a
                )
              );
            }}
            onSubmitAttemptPayload={(payload) => {
              const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
              if (payload.attemptMode === 'SELF_PRACTICE') {
                const priorCount = attempts.filter(
                  (a) =>
                    a.mode === 'practice' &&
                    a.studentUid === activeStudentProfile.uid &&
                    a.moduleId === payload.moduleId
                ).length;
                setAttempts((prev) => [
                  {
                    id: payload.attemptId,
                    universityId: activeUniversity.id,
                    courseId: payload.courseId,
                    moduleId: payload.moduleId,
                    mode: 'practice',
                    attemptMode: 'SELF_PRACTICE',
                    attemptNumber: priorCount + 1,
                    studentUid: activeStudentProfile.uid,
                    studentName: activeStudentProfile.displayName,
                    studentEmail: activeStudentProfile.email,
                    submissionStatus:
                      (payload.pendingReviewCount ?? 0) > 0 ? 'awaiting_review' : 'graded',
                    answers: payload.answers,
                    questionIds: payload.questionIds,
                    timeSpentSeconds: payload.timeSpentSeconds,
                    submissionReceipt: payload.submissionReceipt,
                    scorePercent: payload.scorePercent,
                    passed: payload.passed,
                    totalQuestions: payload.totalQuestions,
                    correctCount: payload.correctCount,
                    pendingReviewCount: payload.pendingReviewCount,
                    questionGradingDetails: payload.questionGradingDetails,
                    ...(payload.practiceToken ? { practiceToken: payload.practiceToken } : {}),
                    createdAt: nowStr,
                  },
                  ...prev,
                ]);
                return;
              }

              const isTerminated = Boolean(payload.terminatedByProctoring);
              const warnCount = Math.max(
                payload.warningCount ?? 0,
                proctoringEvents.filter(
                  (e) => e.attemptId === payload.attemptId && e.policyAction !== 'logged'
                ).length
              );
              const integrityStatus: 'clean' | 'warnings' | 'critical_terminated' = isTerminated
                ? 'critical_terminated'
                : warnCount > 0
                ? 'warnings'
                : 'clean';

              void validateActionOnServer(
                'submit_official_attempt',
                {
                  assessmentId: payload.assessmentId,
                  questionIds: payload.questionIds,
                  answers: payload.answers,
                  autoSubmittedReason: payload.autoSubmittedReason,
                  terminatedByProctoring: isTerminated,
                  warningCount: warnCount,
                },
                activeUniversity.id
              );

              const hasSubjective = payload.questionIds.some((qid) => {
                const q = questions.find((item) => item.id === qid);
                return q && q.type !== 'mcq';
              });
              const asmt = assessments.find((a) => a.id === payload.assessmentId);

              setAttempts((prev) =>
                prev.map((a) =>
                  a.id === payload.attemptId
                    ? {
                        ...a,
                        answers: payload.answers,
                        questionIds: payload.questionIds,
                        timeSpentSeconds: payload.timeSpentSeconds,
                        awardedMarks: payload.awardedMarks,
                        totalMarks: payload.totalMarks,
                        scorePercent: payload.scorePercent,
                        passed: isTerminated ? false : payload.scorePercent >= 50,
                        correctCount: payload.correctCount,
                        totalQuestions: payload.totalQuestions,
                        submissionReceipt: payload.submissionReceipt,
                        autoSubmittedReason: payload.autoSubmittedReason,
                        warningCount: warnCount,
                        terminatedByProctoring: isTerminated,
                        integrityStatus,
                        submissionStatus: isTerminated
                          ? 'terminated'
                          : hasSubjective
                          ? 'awaiting_review'
                          : 'submitted',
                        createdAt: nowStr,
                      }
                    : a
                )
              );

              setStudentNotifications((prev) => [
                {
                  id: `snot_${Date.now().toString(36)}`,
                  universityId: activeUniversity.id,
                  category: 'submission_confirm',
                  title: isTerminated
                    ? `Assessment Locked (3 Warnings): ${asmt?.title || 'Official Assessment'}`
                    : `Submission Receipt: ${asmt?.title || 'Official Assessment'}`,
                  message: isTerminated
                    ? `Closed and locked at ${nowStr} after 3 focus warnings (${payload.submissionReceipt}). Your instructor has been notified and may provide feedback or allow another attempt.`
                    : `Recorded at ${nowStr} (${payload.submissionReceipt}) · ${warnCount === 0 ? 'Clean (0 warnings)' : `${warnCount} warning(s) recorded`}.`,
                  relatedTab: 'attempts',
                  read: false,
                  createdAt: nowStr,
                },
                ...prev,
              ]);
              setTeacherNotifications((prev) => [
                {
                  id: `tnot_${Date.now().toString(36)}`,
                  universityId: activeUniversity.id,
                  category: 'submission',
                  title: isTerminated
                    ? `ALERT — 3 Warnings Lockout: ${activeStudentProfile.displayName}`
                    : `New Official Submission: ${activeStudentProfile.displayName}`,
                  message: isTerminated
                    ? `${activeStudentProfile.displayName}'s attempt for ${asmt?.title || 'Official Assessment'} was closed and locked after 3 focus/proctoring warnings (${payload.submissionReceipt}). Open Submissions & Grading to give feedback or allow another attempt.`
                    : `${asmt?.title || 'Official Assessment'} submitted (${payload.submissionReceipt}) · ${warnCount === 0 ? 'Clean' : `${warnCount} warning(s)`}.`,
                  relatedTab: 'submissions',
                  read: false,
                  createdAt: nowStr,
                },
                ...prev,
              ]);
              appendAuditLog(
                activeUniversity.id,
                'student',
                isTerminated ? 'OFFICIAL_ASSESSMENT_TERMINATED' : 'OFFICIAL_ASSESSMENT_SUBMITTED',
                payload.attemptId,
                isTerminated
                  ? `${activeStudentProfile.displayName}'s attempt for ${asmt?.title || payload.assessmentId} was terminated and locked after 3 critical warnings (${payload.submissionReceipt}).`
                  : `${activeStudentProfile.displayName} submitted ${asmt?.title || payload.assessmentId} (${payload.submissionReceipt}).`
              );
            }}
            onRecordProctoringEvent={(ev) => {
              const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
              setProctoringEvents((prev) => [
                {
                  ...ev,
                  id: `proc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                  timestamp: nowStr,
                },
                ...prev,
              ]);
            }}
            onRecordPdfDownload={() => setStudentPdfDownloads((c) => c + 1)}
            onUpdateModuleAiContent={(modId, aiSummary, flashcards) =>
              setModules((prev) =>
                prev.map((m) =>
                  m.id === modId ? { ...m, aiSummary, flashcards: flashcards ?? m.flashcards } : m
                )
              )
            }
            onRecordAiUsage={handleRecordAiUsage}
            onToggleNotificationRead={(notId) =>
              setStudentNotifications((prev) =>
                prev.map((n) => (n.id === notId ? { ...n, read: !n.read } : n))
              )
            }
            onMarkAllNotificationsRead={() =>
              setStudentNotifications((prev) =>
                prev.map((n) => (n.universityId === activeUniversity.id ? { ...n, read: true } : n))
              )
            }
            onSavePreferences={setStudentPreferences}
            onSignOut={handleFullSignOut}
            currentUserEmail={activeSessionEmail || activeStudentProfile.email}
            onRecordEmailLog={(entry) => setEmailLogs((prev) => [entry, ...prev])}
            onShowToast={showToast}
          />
        )}
      </DashboardShell>
      {needsSuperAdminInitialPassword &&
        activeSessionEmail?.toLowerCase() === 'autoquizproaigenerator2026@gmail.com' && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSuperAdminPwError(null);
                if (superAdminNewPw.length < 8 || !/[A-Za-z]/.test(superAdminNewPw) || !/[0-9]/.test(superAdminNewPw)) {
                  setSuperAdminPwError('Password must be at least 8 characters and include a letter and a number.');
                  return;
                }
                if (superAdminNewPw !== superAdminConfirmPw) {
                  setSuperAdminPwError('Passwords do not match.');
                  return;
                }
                setSuperAdminPwBusy(true);
                try {
                  const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
                  const res = await fetch('/api/auth/super-admin/set-initial-password', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                      newPassword: superAdminNewPw,
                      displayName: firebaseUser?.displayName || 'Platform Owner',
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    setSuperAdminPwError(data.error || 'Could not save initial password.');
                    return;
                  }
                  if (typeof data.sessionToken === 'string') {
                    setServerSessionToken(data.sessionToken);
                  }
                  setNeedsSuperAdminInitialPassword(false);
                  setSuperAdminNewPw('');
                  setSuperAdminConfirmPw('');
                  showToast('Super Admin password saved successfully.', 'success', 'Account Ready');
                } catch {
                  setSuperAdminPwError('Unable to reach server. Please try again.');
                } finally {
                  setSuperAdminPwBusy(false);
                }
              }}
              className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4"
            >
              <div>
                <h2 className="text-lg font-bold text-[#0F172A] dark:text-slate-100">Set Super Admin Password</h2>
                <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
                  Welcome! You signed in with Google as <strong>autoquizproaigenerator2026@gmail.com</strong>. Set a password now so you can also sign in with email and password later.
                </p>
              </div>
              {superAdminPwError && (
                <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                  {superAdminPwError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">New Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={superAdminNewPw}
                  onChange={(e) => setSuperAdminNewPw(e.target.value)}
                  placeholder="Min 8 characters with letters & numbers"
                  className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-[#0F172A] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Confirm Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={superAdminConfirmPw}
                  onChange={(e) => setSuperAdminConfirmPw(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-[#0F172A] dark:text-slate-100"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="submit"
                  disabled={superAdminPwBusy}
                  className="h-9 px-4 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {superAdminPwBusy ? 'Saving...' : 'Save Password'}
                </button>
              </div>
            </form>
          </div>
        )}
    </AppErrorBoundary>
  );
}
