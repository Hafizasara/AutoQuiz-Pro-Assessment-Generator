import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Building2,
  Camera,
  Check,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Filter,
  Globe,
  HelpCircle,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Cpu,
  Loader2,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  resolveUniversityPlan,
  type AiPolicyConfig,
  type AiUsageLog,
  type ApplicantIntake,
  type Assessment,
  type AuditLog,
  type BillingTransaction,
  type Course,
  type Department,
  type EmailDeliveryLog,
  type PlanId,
  type Program,
  type QuestionItem,
  type QuizAttempt,
  type StripeCheckoutResult,
  type StripeConfigStatus,
  type StripeVerifySessionResult,
  type TeacherInvitation,
  type University,
  type UserProfile,
} from '../../types';
import { exportRowsToCsv, parseCsvText } from '../../utils/exporters';
import { getAuthHeaders } from '../../utils/authHeader';
import { sanitizeSafeImageSrc } from '../../utils/xssProtection';
import { formatUtcToLocal, parseUtcTimestamp } from '../../utils/localTime';
import {
  downloadGradeScaleTemplateCsv,
  downloadGradeScaleTemplateXlsx,
  hasUniversityGradeScale,
  parseGradeScaleFile,
  resolveGradeForScore,
  resolveGradeLabel,
  sortGradeBands,
} from '../../utils/gradeScale';
import { bytesToBase64, scanUploadedFileBuffer } from '../../utils/uploadSecurity';
import { BarChartCard, DonutChartCard, DualLineChartCard } from '../Charts';
import { UniversityAdminAcademicModules } from './UniversityAdminAcademicModules';
import { ChangePasswordCard } from '../ChangePasswordCard';
import { DeviceSecurityCard } from '../DeviceSecurityCard';

interface BulkStudentCandidate {
  rowNum: number;
  fullName: string;
  email: string;
  academicId: string;
  departmentId: string;
  departmentLabel: string;
  programId: string;
  programLabel: string;
  semester: string;
  session: string;
  valid: boolean;
  errorReason?: string;
}

interface UniversityAdminPortalProps {
  activeTab: string;
  onSelectTab: (tab: string) => void;
  university: University;
  departments: Department[];
  programs: Program[];
  courses: Course[];
  users: UserProfile[];
  intakes: ApplicantIntake[];
  invitations: TeacherInvitation[];
  assessments: Assessment[];
  questions?: QuestionItem[];
  attempts: QuizAttempt[];
  aiLogs: AiUsageLog[];
  aiPolicy: AiPolicyConfig;
  billing: BillingTransaction[];
  onCreateDepartment: (payload: { name: string; code: string; headName: string; description: string }) => void;
  onUpdateDepartment: (deptId: string, patch: Partial<Department>) => void;
  onCreateProgram: (payload: Omit<Program, 'id' | 'universityId' | 'studentCount'>) => void;
  onUpdateProgram: (progId: string, patch: Partial<Program>) => void;
  onImportProgramsCsv: (items: Omit<Program, 'id' | 'universityId' | 'studentCount'>[]) => void;
  onCreateCourse: (payload: Omit<Course, 'id' | 'universityId' | 'teacherName' | 'studentCount'>) => void;
  onUpdateCourse: (courseId: string, patch: Partial<Course>) => void;
  onImportCoursesCsv: (items: Omit<Course, 'id' | 'universityId' | 'teacherName' | 'studentCount'>[]) => void;
  onSendTeacherInvitation: (payload: {
    teacherName: string;
    email: string;
    facultyCode: string;
    departmentId: string;
    allowedDepartmentIds?: string[];
    designation: string;
    assignedCourseIds: string[];
    expiryHours: 1 | 5 | 24;
  }) => Promise<{ ok: boolean; statusText: string }>;
  onResendTeacherInvitation: (invId: string) => Promise<{ ok: boolean; statusText: string }>;
  onRevokeTeacherInvitation: (invId: string) => void;
  onCreateStudentDirect: (payload: {
    displayName: string;
    email: string;
    academicId: string;
    departmentId: string;
    programId: string;
    semester: string;
    session: string;
    assignedCourseIds: string[];
  }) => Promise<{ ok: boolean; statusText: string }>;
  onBulkImportStudents: (
    items: {
      displayName: string;
      email: string;
      academicId: string;
      departmentId: string;
      programId: string;
      semester: string;
      session: string;
    }[]
  ) => void;
  onReviewIntake: (
    intakeId: string,
    decision: 'approved' | 'rejected' | 'info_requested'
  ) => Promise<{ ok: boolean; statusText: string }>;
  onManageStudentActivation?: (
    uid: string,
    action: 'resend' | 'revoke' | 'deactivate' | 'reactivate'
  ) => Promise<{ ok: boolean; statusText?: string } | void>;
  onUpdateUser?: (uid: string, patch: Partial<UserProfile>) => void;
  onCreateAdditionalAdmin: (displayName: string, email: string) => Promise<{ ok: boolean; error?: string }>;
  onToggleAdminStatus?: (uid: string) => Promise<{ ok: boolean; error?: string } | void>;
  onUpdateLogoText: (logoText: string) => void;
  onUpdateUniversityProfile?: (patch: Partial<University>) => void;
  stripeConfig?: StripeConfigStatus;
  onCreateStripeCheckout?: (
    uniId: string,
    planId: PlanId,
    currency: string,
    customAmount?: number
  ) => Promise<StripeCheckoutResult>;
  onVerifyStripeSession?: (sessionId: string) => Promise<StripeVerifySessionResult>;
  onRequestCustomPlan?: (payload: {
    targetTeachers: number;
    targetStudents: number;
    targetDailyAiRuns: number;
    notes: string;
  }) => void;
  onUpdateUniUserAiLimits?: (
    uniId: string,
    payload: { studentDailyAiLimit: number; facultyDailyAiLimit: number }
  ) => void;
  onSetUserDailyAiOverride?: (uid: string, customLimit: number | null) => void;
  onImportDepartmentsCsv?: (items: Omit<Department, 'id' | 'universityId' | 'programCount'>[]) => void;
  onReviewTeacherDepartmentRequest?: (
    teacherUid: string,
    requestId: string,
    decision: 'approved' | 'rejected'
  ) => void;
  currentUserEmail?: string;
  onRecordEmailLog?: (entry: EmailDeliveryLog) => void;
  auditLogs?: AuditLog[];
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info', title?: string) => void;
  onSignOut?: () => void;
}

export function UniversityAdminPortal({
  activeTab,
  onSelectTab,
  university,
  departments,
  programs,
  courses,
  users,
  intakes,
  invitations,
  assessments,
  questions = [],
  attempts,
  aiLogs,
  aiPolicy,
  billing,
  onCreateDepartment,
  onUpdateDepartment,
  onCreateProgram,
  onUpdateProgram,
  onImportProgramsCsv,
  onCreateCourse,
  onUpdateCourse,
  onImportCoursesCsv,
  onSendTeacherInvitation,
  onResendTeacherInvitation,
  onRevokeTeacherInvitation,
  onCreateStudentDirect,
  onBulkImportStudents,
  onReviewIntake,
  onManageStudentActivation,
  onUpdateUser,
  onCreateAdditionalAdmin,
  onToggleAdminStatus,
  onUpdateLogoText,
  onUpdateUniversityProfile,
  stripeConfig,
  onCreateStripeCheckout,
  onVerifyStripeSession,
  onRequestCustomPlan,
  onUpdateUniUserAiLimits,
  onSetUserDailyAiOverride,
  onImportDepartmentsCsv,
  onReviewTeacherDepartmentRequest,
  currentUserEmail,
  onRecordEmailLog,
  auditLogs = [],
  onShowToast,
  onSignOut,
}: UniversityAdminPortalProps) {
  const [studentActivationMsg, setStudentActivationMsg] = useState<string | null>(null);
  const allUniAdmins = users.filter(
    (u) => u.universityId === university.id && u.role === 'university_admin'
  );
  const uniAdmins = allUniAdmins.filter((u) => u.status === 'active');
  const uniTeachers = users.filter((u) => u.universityId === university.id && u.role === 'teacher');
  const uniStudents = users.filter((u) => u.universityId === university.id && u.role === 'student');
  const uniIntakes = intakes.filter((i) => i.universityId === university.id);
  const uniInvitations = invitations.filter((inv) => inv.universityId === university.id);
  const plan = resolveUniversityPlan(university);
  const remainingAdminSeats = Math.max(0, 5 - uniAdmins.length);
  const currentAdminRecord =
    uniAdmins.find((a) => currentUserEmail && a.email.toLowerCase() === currentUserEmail.toLowerCase()) ||
    uniAdmins[0];

  // Teacher Invite & Directory state
  const defaultDeptId = departments[0]?.id || '';
  const initialDeptCourses = courses.filter((c) => !defaultDeptId || c.departmentId === defaultDeptId);
  const initialDeptPrograms = programs.filter((p) => !defaultDeptId || p.departmentId === defaultDeptId);
  const [selectedTeacherId, setSelectedTeacherId] = useState(uniTeachers[0]?.uid || '');
  const [invForm, setInvForm] = useState<{
    teacherName: string;
    email: string;
    facultyCode: string;
    departmentId: string;
    allowedDepartmentIds: string[];
    designation: string;
    assignedCourseIds: string[];
    expiryHours: 1 | 5 | 24;
  }>({
    teacherName: '',
    email: '',
    facultyCode: '',
    departmentId: defaultDeptId,
    allowedDepartmentIds: defaultDeptId ? [defaultDeptId] : [],
    designation: 'Lecturer',
    assignedCourseIds: initialDeptCourses[0] ? [initialDeptCourses[0].id] : [],
    expiryHours: 5,
  });
  const [invFeedback, setInvFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [invBusy, setInvBusy] = useState(false);
  const invInFlightRef = useRef(false);
  const [invResendBusyId, setInvResendBusyId] = useState<string | null>(null);
  const invResendRef = useRef<string | null>(null);

  // Student Roster & Bulk CSV state
  const [studentSearch, setStudentSearch] = useState('');
  const [directStudent, setDirectStudent] = useState({
    displayName: '',
    email: '',
    academicId: '',
    departmentId: defaultDeptId,
    programId: initialDeptPrograms[0]?.id || programs[0]?.id || '',
    semester: 'Semester 1',
    session: '2026-2030',
    assignedCourseIds: initialDeptCourses[0] ? [initialDeptCourses[0].id] : [],
  });
  const [directStudentFeedback, setDirectStudentFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [directStudentBusy, setDirectStudentBusy] = useState(false);
  const directStudentInFlightRef = useRef(false);
  const [studentActionBusyUid, setStudentActionBusyUid] = useState<string | null>(null);
  const studentActionRef = useRef<string | null>(null);
  const [intakeFeedback, setIntakeFeedback] = useState<string | null>(null);
  const [intakeBusyId, setIntakeBusyId] = useState<string | null>(null);
  const intakeInFlightRef = useRef<string | null>(null);

  const [csvRawText, setCsvRawText] = useState(
    'fullName,email,academicId,departmentCode,programCode,semester,session\nSara Nadeem,sara.nadeem@gmail.com,PTUT-2026-CS-088,CS-AI,BS-CS,Semester 3,2025-2029\nHamza Tariq,hamza.tariq@gmail.com,PTUT-2026-SE-041,SE,BS-SE,Semester 3,2025-2029'
  );
  const [csvPreview, setCsvPreview] = useState<BulkStudentCandidate[] | null>(null);
  const [csvNotice, setCsvNotice] = useState<string | null>(null);

  // View & Edit Modal states for Teachers, Invitations, Students, Intakes, and Admins
  const [viewingTeacherUid, setViewingTeacherUid] = useState<string | null>(null);
  const [editingTeacherUid, setEditingTeacherUid] = useState<string | null>(null);
  const [teacherEditForm, setTeacherEditForm] = useState<{
    displayName: string;
    email: string;
    academicId: string;
    designation: string;
    departmentId: string;
    allowedDepartmentIds: string[];
    assignedCourseIds: string[];
    status: 'active' | 'suspended';
  }>({
    displayName: '',
    email: '',
    academicId: '',
    designation: 'Lecturer',
    departmentId: defaultDeptId,
    allowedDepartmentIds: defaultDeptId ? [defaultDeptId] : [],
    assignedCourseIds: [],
    status: 'active',
  });
  const [viewingInvId, setViewingInvId] = useState<string | null>(null);

  const [confirmDeleteEmail, setConfirmDeleteEmail] = useState<string | null>(null);

  const handleDeleteUserAccount = async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (confirmDeleteEmail !== cleanEmail) {
      setConfirmDeleteEmail(cleanEmail);
      return;
    }
    setConfirmDeleteEmail(null);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/auth/admin/delete-user', {
        method: 'POST',
        headers,
        body: JSON.stringify({ email: cleanEmail, universityId: university.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not delete user account.');
      }
      onShowToast?.(`User ${cleanEmail} deleted and reset successfully. You can now issue a new code.`, 'success', 'User Reset');
      setViewingTeacherUid(null);
      setViewingStudentUid(null);
      window.location.reload();
    } catch (err) {
      onShowToast?.(err instanceof Error ? err.message : 'Error deleting user', 'error', 'Error');
    }
  };

  const [viewingStudentUid, setViewingStudentUid] = useState<string | null>(null);
  const [editingStudentUid, setEditingStudentUid] = useState<string | null>(null);
  const [studentEditForm, setStudentEditForm] = useState<{
    displayName: string;
    email: string;
    academicId: string;
    departmentId: string;
    programId: string;
    semester: string;
    session: string;
    assignedCourseIds: string[];
    status: 'active' | 'suspended';
  }>({
    displayName: '',
    email: '',
    academicId: '',
    departmentId: defaultDeptId,
    programId: programs[0]?.id || '',
    semester: 'Semester 1',
    session: '2026-2030',
    assignedCourseIds: [],
    status: 'active',
  });
  const [viewingIntakeId, setViewingIntakeId] = useState<string | null>(null);
  const [viewingAdminUid, setViewingAdminUid] = useState<string | null>(null);

  // Admin Delegation & Brand
  const [adminForm, setAdminForm] = useState({ displayName: '', email: '' });
  const [adminFeedback, setAdminFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [adminBusy, setAdminBusy] = useState(false);
  const adminInFlightRef = useRef(false);

  // University Admin Settings state
  const activeSettingsAdmin =
    uniAdmins.find((a) => currentUserEmail && a.email.toLowerCase() === currentUserEmail.toLowerCase()) ||
    uniAdmins[0];
  const uniLogoFileRef = useRef<HTMLInputElement | null>(null);
  const adminPhotoFileRef = useRef<HTMLInputElement | null>(null);
  const [uniProfileForm, setUniProfileForm] = useState({
    name: university.name,
    officialEmail: university.officialEmail,
    website: university.website,
    location: university.location,
  });
  const [adminProfileForm, setAdminProfileForm] = useState({
    displayName: activeSettingsAdmin?.displayName || `${university.code} Administrator`,
    email: activeSettingsAdmin?.email || university.officialEmail,
    phone: activeSettingsAdmin?.phone || '+92 42 9923 1140',
    bio: activeSettingsAdmin?.bio || 'Institutional portal administrator overseeing departments, faculty onboarding, and academic integrity.',
    avatarUrl: activeSettingsAdmin?.avatarUrl || '',
  });
  const [notifPrefsForm, setNotifPrefsForm] = useState({
    intakeAlerts: activeSettingsAdmin?.notificationPrefs?.intakeAlerts ?? true,
    quotaAlerts: activeSettingsAdmin?.notificationPrefs?.quotaAlerts ?? true,
    assessmentAlerts: activeSettingsAdmin?.notificationPrefs?.assessmentAlerts ?? true,
    billingReminders: activeSettingsAdmin?.notificationPrefs?.billingReminders ?? true,
    securityDigests: activeSettingsAdmin?.notificationPrefs?.securityDigests ?? true,
  });
  const [twoFactorEnabled, setTwoFactorEnabled] = useState<boolean>(
    activeSettingsAdmin?.twoFactorEnabled ?? false
  );
  const [passwordExpiryDays, setPasswordExpiryDays] = useState<0 | 30 | 60 | 90 | 180>(
    activeSettingsAdmin?.passwordExpiryDays ?? 90
  );
  const [settingsFeedback, setSettingsFeedback] = useState<{ section: 'uni' | 'admin' | 'prefs' | 'security'; text: string } | null>(null);
  const [testingApiKey, setTestingApiKey] = useState(false);
  const [apiKeyTestResult, setApiKeyTestResult] = useState<{ ok: boolean; detail: string } | null>(null);
  const gradeScaleFileRef = useRef<HTMLInputElement | null>(null);
  const [gradeScaleBusy, setGradeScaleBusy] = useState(false);
  const [gradeScaleFeedback, setGradeScaleFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    warnings?: string[];
  } | null>(null);

  useEffect(() => {
    setUniProfileForm({
      name: university.name,
      officialEmail: university.officialEmail,
      website: university.website,
      location: university.location,
    });
  }, [university.id, university.name, university.officialEmail, university.website, university.location]);

  useEffect(() => {
    if (!activeSettingsAdmin) return;
    setAdminProfileForm({
      displayName: activeSettingsAdmin.displayName,
      email: activeSettingsAdmin.email,
      phone: activeSettingsAdmin.phone || '+92 42 9923 1140',
      bio: activeSettingsAdmin.bio || 'Institutional portal administrator overseeing departments, faculty onboarding, and academic integrity.',
      avatarUrl: activeSettingsAdmin.avatarUrl || '',
    });
    setNotifPrefsForm({
      intakeAlerts: activeSettingsAdmin.notificationPrefs?.intakeAlerts ?? true,
      quotaAlerts: activeSettingsAdmin.notificationPrefs?.quotaAlerts ?? true,
      assessmentAlerts: activeSettingsAdmin.notificationPrefs?.assessmentAlerts ?? true,
      billingReminders: activeSettingsAdmin.notificationPrefs?.billingReminders ?? true,
      securityDigests: activeSettingsAdmin.notificationPrefs?.securityDigests ?? true,
    });
    setTwoFactorEnabled(activeSettingsAdmin.twoFactorEnabled ?? false);
    setPasswordExpiryDays(activeSettingsAdmin.passwordExpiryDays ?? 90);
  }, [activeSettingsAdmin?.uid]);

  // Faculty Roster Filters & Search
  const [teacherSearch, setTeacherSearch] = useState('');
  const [teacherDeptFilter, setTeacherDeptFilter] = useState('ALL');
  const [teacherStatusFilter, setTeacherStatusFilter] = useState('ALL');

  // Student Roster Filters & Search
  const [studentDeptFilter, setStudentDeptFilter] = useState('ALL');
  const [studentProgFilter, setStudentProgFilter] = useState('ALL');
  const [studentStatusFilter, setStudentStatusFilter] = useState('ALL');

  // Intakes & Registrations Filters & Search
  const [intakeSearch, setIntakeSearch] = useState('');
  const [intakeStatusFilter, setIntakeStatusFilter] = useState('ALL');
  const [intakeRoleFilter, setIntakeRoleFilter] = useState('ALL');

  // Escape key global listener for all UniversityAdmin modals
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setViewingTeacherUid(null);
        setEditingTeacherUid(null);
        setViewingInvId(null);
        setViewingStudentUid(null);
        setEditingStudentUid(null);
        setViewingIntakeId(null);
        setViewingAdminUid(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // 1. OVERVIEW & ANALYTICS
  if (activeTab === 'overview') {
    const pendingIntakes = uniIntakes.filter((i) => i.status === 'pending').length;
    const uniLogs = aiLogs.filter((l) => l.universityId === university.id);

    const resolveLogDeptId = (log: AiUsageLog): string => {
      const matchedCourse = courses.find(
        (c) =>
          c.id === log.courseId ||
          (log.courseCode && c.code.toLowerCase() === log.courseCode.toLowerCase())
      );
      if (matchedCourse?.departmentId) return matchedCourse.departmentId;
      if (log.teacherUid) {
        const matchedTeacher = uniTeachers.find((t) => t.uid === log.teacherUid);
        if (matchedTeacher?.departmentId) return matchedTeacher.departmentId;
        const teacherCourse = courses.find((c) => c.teacherUid === log.teacherUid);
        if (teacherCourse?.departmentId) return teacherCourse.departmentId;
      }
      return '';
    };

    const deptPerformanceData = departments.map((d) => {
      const deptCourseIds = new Set(courses.filter((c) => c.departmentId === d.id).map((c) => c.id));
      const deptAssessmentIds = new Set(
        assessments.filter((a) => deptCourseIds.has(a.courseId)).map((a) => a.id)
      );
      const deptAttempts = attempts.filter(
        (a) => deptCourseIds.has(a.courseId) || (a.assessmentId && deptAssessmentIds.has(a.assessmentId))
      );
      const avgScore =
        deptAttempts.length > 0
          ? Math.round(deptAttempts.reduce((sum, a) => sum + a.scorePercent, 0) / deptAttempts.length)
          : 0;
      return {
        label: d.code,
        value: avgScore,
        secondary: `${d.name} · ${deptAttempts.length} attempt${deptAttempts.length === 1 ? '' : 's'}`,
      };
    });

    const deptAiUsageData = departments.map((d) => {
      const deptLogs = uniLogs.filter((l) => resolveLogDeptId(l) === d.id);
      const successRuns = deptLogs.filter((l) => l.success).length;
      return {
        label: d.code,
        value: deptLogs.length,
        secondary: `${d.name} · ${successRuns} successful`,
      };
    });

    const deptCourseSet = new Set(courses.map((c) => c.id));
    const deptAssessmentSet = new Set(assessments.map((a) => a.id));
    const deptAttemptsPool = attempts.filter(
      (a) =>
        deptCourseSet.has(a.courseId) ||
        (a.assessmentId && deptAssessmentSet.has(a.assessmentId)) ||
        a.universityId === university.id
    );
    const passedAttemptsCount = deptAttemptsPool.filter((a) => a.passed).length;
    const failedAttemptsCount = deptAttemptsPool.length - passedAttemptsCount;
    const overallPassRate =
      deptAttemptsPool.length > 0 ? Math.round((passedAttemptsCount / deptAttemptsPool.length) * 100) : 0;

    const gradeScaleUploaded = hasUniversityGradeScale(university.gradeScale);
    const sortedGradeBands = gradeScaleUploaded ? sortGradeBands(university.gradeScale!) : [];
    const hasAnyGpa = sortedGradeBands.some((b) => typeof b.gpa === 'number');
    const hasAnyGradePoint = sortedGradeBands.some((b) => typeof b.gradePoint === 'number');
    const hasAnyRemarks = sortedGradeBands.some((b) => Boolean(b.remarks));
    const avgCohortScore =
      deptAttemptsPool.length > 0
        ? Math.round(deptAttemptsPool.reduce((sum, a) => sum + a.scorePercent, 0) / deptAttemptsPool.length)
        : 0;
    const avgCohortGrade = gradeScaleUploaded
      ? resolveGradeLabel(avgCohortScore, university.gradeScale)
      : null;

    const getBandKey = (band: { grade: string; minPercent: number; maxPercent: number }) =>
      `${band.grade}|${band.minPercent}|${band.maxPercent}`;

    const gradeBandCounts = new Map<string, number>();
    let mappedAttemptsCount = 0;
    if (gradeScaleUploaded) {
      deptAttemptsPool.forEach((att) => {
        const matched = resolveGradeForScore(att.scorePercent, university.gradeScale);
        if (matched) {
          const key = getBandKey(matched);
          gradeBandCounts.set(key, (gradeBandCounts.get(key) || 0) + 1);
          mappedAttemptsCount += 1;
        }
      });
    }
    const unmappedAttemptsCount = Math.max(0, deptAttemptsPool.length - mappedAttemptsCount);

    const handleGradeScaleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (!onUpdateUniversityProfile) {
        setGradeScaleFeedback({
          type: 'error',
          message: 'Profile updates are currently unavailable. Please refresh and try again.',
        });
        return;
      }
      setGradeScaleBusy(true);
      setGradeScaleFeedback(null);
      try {
        const result = await parseGradeScaleFile(file);
        if (!result.ok) {
          setGradeScaleFeedback({
            type: 'error',
            message: result.error || 'Could not read grade statistics file.',
            warnings: result.warnings,
          });
          onShowToast?.(result.error || 'Grade scale upload failed.', 'error', 'Upload Failed');
          return;
        }
        // Verify with the role-locked server-side spreadsheet parser & security scanner
        const rawBytes = new Uint8Array(await file.arrayBuffer());
        const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
        const verifyRes = await fetch('/api/spreadsheets/parse', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            purpose: 'grade_scale',
            fileName: file.name || 'grade-scale',
            mimeType: file.type || '',
            contentBase64: bytesToBase64(rawBytes),
          }),
        });
        const verifyJson = (await verifyRes.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!verifyRes.ok || !verifyJson.ok) {
          const msg = verifyJson.error || 'Server rejected this spreadsheet upload.';
          setGradeScaleFeedback({ type: 'error', message: msg });
          onShowToast?.(msg, 'error', 'Upload Blocked');
          return;
        }
        const safeFileName = (file.name || 'grade-scale').slice(0, 160);
        const updatedAt = new Date().toISOString();
        onUpdateUniversityProfile({
          gradeScale: result.bands,
          gradeScaleFileName: safeFileName,
          gradeScaleUpdatedAt: updatedAt,
        });
        setGradeScaleFeedback({
          type: 'success',
          message: `Imported ${result.bands.length} grade band(s) from "${safeFileName}". Grades will now display alongside marks across the portal.`,
          warnings: result.warnings,
        });
        onShowToast?.(
          `Uploaded ${result.bands.length} grade bands from ${safeFileName}.`,
          'success',
          'Grade Scale Saved'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unexpected error while reading the file.';
        setGradeScaleFeedback({ type: 'error', message: msg });
        onShowToast?.(msg, 'error', 'Upload Failed');
      } finally {
        setGradeScaleBusy(false);
      }
    };

    const handleClearGradeScale = () => {
      if (!onUpdateUniversityProfile) return;
      onUpdateUniversityProfile({
        gradeScale: [],
        gradeScaleFileName: '',
        gradeScaleUpdatedAt: '',
      });
      setGradeScaleFeedback({
        type: 'success',
        message: 'University grade scale removed. Letter grades are now hidden alongside marks until a new file is uploaded.',
      });
      onShowToast?.('Grade scale cleared. Grades are now hidden.', 'info', 'Grade Scale Removed');
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">{university.name} — Institutional Hub</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Academic structures, faculty invitations, bulk student onboarding, assessment oversight, and AI quotas.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onSelectTab('teachers')}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer"
            >
              Invite Teacher
            </button>
            <button
              onClick={() => onSelectTab('students')}
              className="px-3.5 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Bulk Student Import
            </button>
            <button
              onClick={() => onSelectTab('reports')}
              className="px-3.5 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Academic Reports
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Departments · Programs</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {departments.length} / {programs.length}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">{courses.length} active courses</div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Faculty &amp; Students</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {uniTeachers.length} / {uniStudents.length}
            </div>
            <div className="text-xs text-amber-700 dark:text-amber-400 mt-1">{pendingIntakes} pending intake applications</div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Assessments &amp; Admins</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {assessments.length} · {uniAdmins.length}/5
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">{remainingAdminSeats} delegated admin seats left</div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">AI Requests Today</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-2">
              {university.aiRequestsToday}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              {aiPolicy.teacherCourseDailyQuota}/course/day · {plan.name}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7">
            <BarChartCard
              title="Department-Wise Performance"
              subtitle="Average assessment scores (%) compared across university departments"
              color="#D97706"
              unit="%"
              data={deptPerformanceData}
            />
          </div>
          <div className="lg:col-span-5">
            <DonutChartCard
              title="Overall Department Pass & Fail Distribution"
              subtitle="Aggregate pass vs fail breakdown across all department assessment attempts"
              centerValue={`${overallPassRate}%`}
              centerLabel="Pass Rate"
              segments={[
                { label: 'Passed', value: passedAttemptsCount, color: '#10B981' },
                { label: 'Failed', value: failedAttemptsCount, color: '#EF4444' },
              ]}
            />
          </div>
        </div>

        <BarChartCard
          title="AI Generation Usage by Department"
          subtitle="Total AI generation runs recorded across university departments"
          color="#4F46E5"
          unit=" runs"
          data={deptAiUsageData}
        />

        {/* University Grade Statistics & Grading Scale Upload */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">
                  University Grade Statistics &amp; Grading Scale
                </h3>
                {gradeScaleUploaded ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300">
                    <Check className="w-3 h-3" />
                    Active · Grades Shown
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-[#475569] dark:text-slate-300">
                    Not Uploaded · Grades Hidden
                  </span>
                )}
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Upload your university&apos;s CSV or Excel (.xlsx / .xls) grading table. Only <strong className="font-semibold text-[#0F172A] dark:text-slate-200">Grade, Min Marks, and Max Marks</strong> are required; optional columns (<strong className="font-semibold text-[#0F172A] dark:text-slate-200">GPA / CGPA, Grade point, Remarks</strong>) and custom grade names are detected automatically.
                {gradeScaleUploaded && university.gradeScaleFileName
                  ? ` Active file: ${university.gradeScaleFileName}${university.gradeScaleUpdatedAt ? ` · Updated ${formatUtcToLocal(university.gradeScaleUpdatedAt)}` : ''}.`
                  : ' When not uploaded, only numeric marks and percentages are shown.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => downloadGradeScaleTemplateCsv(university.code)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV Template</span>
              </button>
              <button
                type="button"
                onClick={() => downloadGradeScaleTemplateXlsx(university.code)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Excel Template</span>
              </button>
              <input
                ref={gradeScaleFileRef}
                type="file"
                accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                onChange={handleGradeScaleUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={gradeScaleBusy}
                onClick={() => gradeScaleFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {gradeScaleBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{gradeScaleUploaded ? 'Replace CSV / Excel' : 'Upload CSV / Excel'}</span>
              </button>
              {gradeScaleUploaded && (
                <button
                  type="button"
                  onClick={handleClearGradeScale}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </div>

          {gradeScaleFeedback && (
            <div
              className={`px-5 py-3 text-xs border-b border-[#E2E8F0] dark:border-slate-800 ${
                gradeScaleFeedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
              }`}
            >
              <div className="font-semibold">{gradeScaleFeedback.message}</div>
              {gradeScaleFeedback.warnings && gradeScaleFeedback.warnings.length > 0 && (
                <ul className="list-disc pl-4 mt-1 space-y-0.5 text-[11px] opacity-90">
                  {gradeScaleFeedback.warnings.slice(0, 5).map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                  {gradeScaleFeedback.warnings.length > 5 && (
                    <li>…and {gradeScaleFeedback.warnings.length - 5} more notice(s).</li>
                  )}
                </ul>
              )}
            </div>
          )}

          {gradeScaleUploaded ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Grade</th>
                      <th className="py-3 px-4 font-semibold">Marks Range (%)</th>
                      {hasAnyGpa && <th className="py-3 px-4 font-semibold text-right">GPA</th>}
                      {hasAnyGradePoint && <th className="py-3 px-4 font-semibold text-right">Grade Point</th>}
                      {hasAnyRemarks && <th className="py-3 px-4 font-semibold">Remarks / Standing</th>}
                      <th className="py-3 px-4 font-semibold text-right">Recorded Attempts</th>
                      <th className="py-3 px-4 font-semibold w-48">Distribution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                    {sortedGradeBands.map((band) => {
                      const bandKey = getBandKey(band);
                      const count = gradeBandCounts.get(bandKey) || 0;
                      const pct =
                        deptAttemptsPool.length > 0
                          ? Math.round((count / deptAttemptsPool.length) * 100)
                          : 0;
                      return (
                        <tr key={bandKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors">
                          <td className="py-3 px-4">
                            <span className="inline-flex items-center justify-center min-w-10 px-2 py-0.5 rounded font-mono font-bold text-xs bg-indigo-50 dark:bg-indigo-950/60 text-[#4F46E5] dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70">
                              {band.grade}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-[#0F172A] dark:text-slate-100">
                            {band.minPercent}% – {band.maxPercent}%
                          </td>
                          {hasAnyGpa && (
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0F172A] dark:text-slate-100">
                              {typeof band.gpa === 'number' ? Number(band.gpa.toFixed(2)).toString() : '—'}
                            </td>
                          )}
                          {hasAnyGradePoint && (
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0F172A] dark:text-slate-100">
                              {typeof band.gradePoint === 'number' ? Number(band.gradePoint.toFixed(2)).toString() : '—'}
                            </td>
                          )}
                          {hasAnyRemarks && (
                            <td className="py-3 px-4 text-[#475569] dark:text-slate-300">
                              {band.remarks || '—'}
                            </td>
                          )}
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#0F172A] dark:text-slate-100">
                            {count}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <progress
                                max={100}
                                value={Math.min(100, Math.max(0, pct))}
                                aria-label={`${band.grade} distribution`}
                                className="flex-1 h-2 w-full appearance-none rounded-full overflow-hidden bg-slate-100 dark:bg-slate-800 [&::-webkit-progress-bar]:bg-slate-100 dark:[&::-webkit-progress-bar]:bg-slate-800 [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:bg-amber-500 [&::-webkit-progress-value]:rounded-full [&::-moz-progress-bar]:bg-amber-500"
                              />
                              <span className="font-mono tabular-nums text-[11px] text-[#64748B] dark:text-slate-400 w-9 text-right">
                                {pct}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-[#475569] dark:text-slate-300">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    <strong className="font-mono tabular-nums text-[#0F172A] dark:text-slate-100">{sortedGradeBands.length}</strong> grade band{sortedGradeBands.length === 1 ? '' : 's'}
                  </span>
                  <span>
                    <strong className="font-mono tabular-nums text-[#0F172A] dark:text-slate-100">{mappedAttemptsCount}</strong> / {deptAttemptsPool.length} attempts mapped
                  </span>
                  {unmappedAttemptsCount > 0 && (
                    <span className="text-amber-700 dark:text-amber-400">
                      {unmappedAttemptsCount} attempt{unmappedAttemptsCount === 1 ? '' : 's'} outside defined bands
                    </span>
                  )}
                </div>
                <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                  Cohort Average:{' '}
                  <span className="font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400">
                    {deptAttemptsPool.length > 0
                      ? `${avgCohortScore}%${avgCohortGrade ? ` (${avgCohortGrade})` : ''}`
                      : '—'}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="p-8 text-center space-y-2">
              <div className="mx-auto w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-[#64748B] dark:text-slate-400">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div className="text-sm font-semibold text-[#0F172A] dark:text-slate-100">
                No university grade scale uploaded yet
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400 max-w-lg mx-auto">
                Download the blank CSV or Excel template above, enter only the grades and columns your university uses (for example, omitting A-, Remarks, or GPA if not used), or upload your existing official grading sheet directly. Until a grade file is uploaded, letter grades stay hidden across results and reports.
              </p>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Quick Academic Actions</h3>
              <button
                onClick={() => onSelectTab('courses')}
                className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Open Course Catalog
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              {[
                { label: 'Manage Departments', tab: 'departments' },
                { label: 'Configure Programs', tab: 'programs' },
                { label: 'Monitor Assessments', tab: 'assessments' },
                { label: 'Review Intake Queue', tab: 'students' },
                { label: 'AI Quota Policy', tab: 'ai_quotas' },
                { label: 'Subscription & Invoices', tab: 'subscription' },
              ].map((qa) => (
                <button
                  key={qa.tab}
                  onClick={() => onSelectTab(qa.tab)}
                  className="p-3 rounded-lg border border-[#E2E8F0] dark:border-slate-800 hover:border-amber-400 hover:bg-amber-50/40 text-left font-semibold text-[#0F172A] dark:text-slate-100 cursor-pointer transition-colors"
                >
                  {qa.label}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-2">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Governance Scope Notice</h3>
            <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
              Departments are academic structural records only—no Department Admin or HOD login role exists in AutoQuiz Pro. Institutional governance stays strictly inside your {uniAdmins.length} active University Admin account(s) (hard limit: 5).
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (activeTab === 'audit_logs') {
    const uniAuditLogs = (auditLogs || []).filter((l) => l.universityId === university.id);
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Administrative Activity &amp; Audit Logs</h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Complete institutional audit trail of administrative actions performed by all authorized admins across your university.
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">University Audit Ledger ({uniAuditLogs.length})</h3>
            <span className="text-xs font-mono text-[#64748B] dark:text-slate-400">Real-time Tenant Security Log</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">Timestamp</th>
                  <th className="py-3 px-4 font-semibold">Admin Actor</th>
                  <th className="py-3 px-4 font-semibold">Action</th>
                  <th className="py-3 px-4 font-semibold">Target Record</th>
                  <th className="py-3 px-4 font-semibold">Activity Details</th>
                  <th className="py-3 px-4 font-semibold text-right">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {uniAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-4 text-center text-[#64748B] dark:text-slate-400">
                      No administrative audit logs recorded for this university yet.
                    </td>
                  </tr>
                ) : (
                  uniAuditLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                      <td className="py-3 px-4 font-mono text-[#64748B] dark:text-slate-400 whitespace-nowrap">{formatUtcToLocal(l.createdAt)}</td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#0F172A] dark:text-slate-100">{l.actorEmail}</div>
                        <div className="text-[11px] text-[#64748B] dark:text-slate-400 capitalize">{l.actorRole || 'admin'}</div>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-[#4F46E5] dark:text-indigo-400">{l.action}</td>
                      <td className="py-3 px-4 font-mono text-[#0F172A] dark:text-slate-100">{l.target || '—'}</td>
                      <td className="py-3 px-4 text-[#475569] dark:text-slate-300 max-w-sm truncate">{l.details}</td>
                      <td className="py-3 px-4 text-right">
                        <span
                          className={`font-semibold px-2 py-0.5 rounded text-[11px] ${
                            l.result === 'denied'
                              ? 'bg-red-100 dark:bg-red-900/60 text-red-800 dark:text-red-300'
                              : l.result === 'failed'
                              ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300'
                              : 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300'
                          }`}
                        >
                          {l.result || 'success'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // Modules 2, 3, 4, 7, 8, 9, 10
  if (
    ['departments', 'programs', 'courses', 'assessments', 'reports', 'ai_quotas', 'subscription'].includes(activeTab)
  ) {
    return (
      <UniversityAdminAcademicModules
        activeTab={activeTab}
        university={university}
        departments={departments}
        programs={programs}
        courses={courses}
        users={users}
        assessments={assessments}
        questions={questions}
        attempts={attempts}
        aiLogs={aiLogs}
        aiPolicy={aiPolicy}
        billing={billing}
        onCreateDepartment={onCreateDepartment}
        onUpdateDepartment={onUpdateDepartment}
        onCreateProgram={onCreateProgram}
        onUpdateProgram={onUpdateProgram}
        onImportProgramsCsv={onImportProgramsCsv}
        onCreateCourse={onCreateCourse}
        onUpdateCourse={onUpdateCourse}
        onImportCoursesCsv={onImportCoursesCsv}
        stripeConfig={stripeConfig}
        onCreateStripeCheckout={onCreateStripeCheckout}
        onVerifyStripeSession={onVerifyStripeSession}
        onRequestCustomPlan={onRequestCustomPlan}
        onUpdateUniUserAiLimits={onUpdateUniUserAiLimits}
        onSetUserDailyAiOverride={onSetUserDailyAiOverride}
        onImportDepartmentsCsv={onImportDepartmentsCsv}
        onShowToast={onShowToast}
      />
    );
  }

  // 5. FACULTY & TEACHERS (Roster + 8-10 Char One-Time Invitation Codes)
  if (activeTab === 'teachers') {
    const getTeacherAllowedDeptIds = (t: UserProfile): string[] => {
      const ids = new Set<string>();
      if (t.departmentId) ids.add(t.departmentId);
      (t.allowedDepartmentIds || []).forEach((id) => ids.add(id));
      courses
        .filter((c) => c.teacherUid === t.uid || t.assignedCourseIds?.includes(c.id))
        .forEach((c) => {
          if (c.departmentId) ids.add(c.departmentId);
        });
      return Array.from(ids);
    };

    const filteredTeachers = uniTeachers.filter((t) => {
      const q = teacherSearch.trim().toLowerCase();
      const allowedIds = getTeacherAllowedDeptIds(t);
      const deptText = allowedIds
        .map((id) => {
          const d = departments.find((x) => x.id === id);
          return d ? `${d.code} ${d.name}` : '';
        })
        .join(' ')
        .toLowerCase();
      const matchesQ =
        !q ||
        t.displayName.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        (t.academicId || '').toLowerCase().includes(q) ||
        (t.designation || '').toLowerCase().includes(q) ||
        deptText.includes(q);
      const matchesDept = teacherDeptFilter === 'ALL' || allowedIds.includes(teacherDeptFilter);
      const matchesStatus = teacherStatusFilter === 'ALL' || t.status === teacherStatusFilter;
      return matchesQ && matchesDept && matchesStatus;
    });
    const pendingDeptRequests = uniTeachers.flatMap((t) =>
      (t.pendingDepartmentRequests || [])
        .filter((r) => r.status === 'pending')
        .map((r) => ({ teacher: t, request: r }))
    );
    const inspectedTeacher = uniTeachers.find((t) => t.uid === selectedTeacherId) || uniTeachers[0];
    const teacherCourses = inspectedTeacher
      ? courses.filter((c) => c.teacherUid === inspectedTeacher.uid || inspectedTeacher.assignedCourseIds?.includes(c.id))
      : [];
    const activeInvDeptId = invForm.departmentId || departments[0]?.id || '';
    const invAllowedDeptSet = new Set([activeInvDeptId, ...invForm.allowedDepartmentIds].filter(Boolean));
    const invDeptCourses = courses.filter((c) => invAllowedDeptSet.size === 0 || invAllowedDeptSet.has(c.departmentId));

    const viewedTeacher = viewingTeacherUid ? uniTeachers.find((t) => t.uid === viewingTeacherUid) || null : null;
    const viewedTeacherDept = viewedTeacher
      ? departments.find((d) => d.id === viewedTeacher.departmentId) ||
        departments.find((d) => courses.some((c) => c.departmentId === d.id && (c.teacherUid === viewedTeacher.uid || viewedTeacher.assignedCourseIds?.includes(c.id))))
      : null;
    const viewedTeacherCourses = viewedTeacher
      ? courses.filter((c) => c.teacherUid === viewedTeacher.uid || viewedTeacher.assignedCourseIds?.includes(c.id))
      : [];

    const viewedInv = viewingInvId ? uniInvitations.find((inv) => inv.id === viewingInvId) || null : null;
    const viewedInvDept = viewedInv ? departments.find((d) => d.id === viewedInv.departmentId) : null;
    const viewedInvCourses = viewedInv ? courses.filter((c) => viewedInv.assignedCourseIds?.includes(c.id)) : [];

    const editAllowedDeptSet = new Set(
      [teacherEditForm.departmentId, ...teacherEditForm.allowedDepartmentIds].filter(Boolean)
    );
    const teacherEditDeptCourses = courses.filter(
      (c) => editAllowedDeptSet.size === 0 || editAllowedDeptSet.has(c.departmentId)
    );

    const openTeacherEditModal = (t: UserProfile) => {
      const inferredAllowed = getTeacherAllowedDeptIds(t);
      const inferredDeptId =
        t.departmentId || inferredAllowed[0] || departments[0]?.id || '';
      const currentCourseIds = courses
        .filter((c) => c.teacherUid === t.uid || t.assignedCourseIds?.includes(c.id))
        .map((c) => c.id);
      setEditingTeacherUid(t.uid);
      setTeacherEditForm({
        displayName: t.displayName,
        email: t.email,
        academicId: t.academicId || '',
        designation: t.designation || 'Lecturer',
        departmentId: inferredDeptId,
        allowedDepartmentIds: Array.from(new Set([inferredDeptId, ...inferredAllowed].filter(Boolean))),
        assignedCourseIds: currentCourseIds,
        status: t.status === 'suspended' ? 'suspended' : 'active',
      });
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Faculty &amp; Teacher Invitations</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Provision teachers via 8–10 character one-time invitation codes sent from autoquizproaigenerator2026@gmail.com with selectable 1h, 5h, or 24h expiration.
            </p>
          </div>
          <button
            onClick={() =>
              exportRowsToCsv(
                `${university.code.toLowerCase()}-faculty.csv`,
                ['Name', 'Email', 'FacultyID', 'Designation', 'Department', 'Status'],
                uniTeachers.map((t) => {
                  const dept = departments.find((d) => d.id === t.departmentId);
                  return [t.displayName, t.email, t.academicId || '', t.designation || '', dept?.code || '', t.status];
                }),
                { universityName: university.name, reportTitle: 'Faculty Directory & Onboarding Roster' }
              )
            }
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer self-start"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Faculty CSV</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Invite Teacher Form */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (invInFlightRef.current || invBusy) return;
              if (!invForm.teacherName.trim() || !invForm.email.includes('@')) return;
              invInFlightRef.current = true;
              setInvBusy(true);
              setInvFeedback(null);
              try {
                const res = await onSendTeacherInvitation({
                  ...invForm,
                  teacherName: invForm.teacherName.trim(),
                  email: invForm.email.trim(),
                  facultyCode:
                    invForm.facultyCode.trim() ||
                    `FAC-${university.code}-${100 + (window.crypto.getRandomValues(new Uint32Array(1))[0] % 900)}`,
                  departmentId: activeInvDeptId,
                });
                setInvFeedback({ ok: res.ok, text: res.statusText });
                if (res.ok) {
                  setInvForm((p) => ({ ...p, teacherName: '', email: '', facultyCode: '' }));
                }
              } finally {
                invInFlightRef.current = false;
                setInvBusy(false);
              }
            }}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3 h-fit"
          >
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Send One-Time Teacher Invitation</h3>
            </div>
            {invFeedback && (
              <div
                className={`p-3 rounded-lg border text-xs font-medium ${
                  invFeedback.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/45 border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-300'
                }`}
              >
                {invFeedback.text}
              </div>
            )}
            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Teacher Full Name *</label>
              <input
                required
                placeholder="e.g. Dr. Bilal Ahmed"
                value={invForm.teacherName}
                onChange={(e) => setInvForm({ ...invForm, teacherName: e.target.value })}
                className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Faculty Email Address *</label>
              <input
                required
                type="email"
                placeholder="teacher@university.edu"
                value={invForm.email}
                onChange={(e) => setInvForm({ ...invForm, email: e.target.value })}
                className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Faculty ID (Optional)</label>
                <input
                  placeholder="FAC-102"
                  value={invForm.facultyCode}
                  onChange={(e) => setInvForm({ ...invForm, facultyCode: e.target.value })}
                  className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Designation</label>
                <input
                  placeholder="Lecturer / Professor"
                  value={invForm.designation}
                  onChange={(e) => setInvForm({ ...invForm, designation: e.target.value })}
                  className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Department</label>
                <select
                  value={activeInvDeptId}
                  onChange={(e) => {
                    const nextDeptId = e.target.value;
                    const nextDeptCourses = courses.filter((c) => c.departmentId === nextDeptId);
                    setInvForm((p) => ({
                      ...p,
                      departmentId: nextDeptId,
                      allowedDepartmentIds: Array.from(new Set([nextDeptId, ...p.allowedDepartmentIds])),
                      assignedCourseIds: p.assignedCourseIds.length > 0 ? p.assignedCourseIds : nextDeptCourses[0] ? [nextDeptCourses[0].id] : [],
                    }));
                  }}
                  className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Code Expiry Window</label>
                <select
                  value={invForm.expiryHours}
                  onChange={(e) => setInvForm({ ...invForm, expiryHours: Number(e.target.value) as 1 | 5 | 24 })}
                  className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value={1}>Code Expires in 1 Hour</option>
                  <option value={5}>Code Expires in 5 Hours</option>
                  <option value={24}>Code Expires in 1 Day (24h)</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                Allowed Departments (Allow Cross-Department Access)
              </label>
              <div className="flex flex-wrap gap-2">
                {departments.map((d) => {
                  const isPrimary = d.id === activeInvDeptId;
                  const checked = isPrimary || invForm.allowedDepartmentIds.includes(d.id);
                  return (
                    <label
                      key={d.id}
                      className={`inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded border ${
                        checked
                          ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800/70'
                          : 'bg-slate-50 dark:bg-slate-800/70 border-[#E2E8F0] dark:border-slate-800'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isPrimary}
                        onChange={(e) =>
                          setInvForm((p) => {
                            const nextDepts = e.target.checked
                              ? Array.from(new Set([...p.allowedDepartmentIds, d.id]))
                              : p.allowedDepartmentIds.filter((id) => id !== d.id);
                            return { ...p, allowedDepartmentIds: nextDepts };
                          })
                        }
                      />
                      <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">{d.code}</span>
                      {isPrimary && <span className="text-[10px] text-[#4F46E5] dark:text-indigo-300">(Primary)</span>}
                    </label>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                Assign Course(s) Across Selected Department(s)
              </label>
              {invDeptCourses.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {invDeptCourses.map((c) => {
                    const checked = invForm.assignedCourseIds.includes(c.id);
                    const cDept = departments.find((d) => d.id === c.departmentId);
                    return (
                      <label key={c.id} className="inline-flex items-center gap-1.5 text-xs bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 px-2 py-1 rounded">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setInvForm((p) => ({
                              ...p,
                              assignedCourseIds: e.target.checked
                                ? [...p.assignedCourseIds, c.id]
                                : p.assignedCourseIds.filter((id) => id !== c.id),
                            }))
                          }
                        />
                        <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">{c.code}</span>
                        <span className="text-[10px] font-mono text-[#4F46E5] dark:text-indigo-300">[{cDept?.code || 'DEPT'}]</span>
                        <span className="text-[#64748B] dark:text-slate-400">· {c.title}</span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-[#64748B] dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-2.5">
                  No courses are currently assigned to the selected department(s).
                </p>
              )}
            </div>
            <button
              type="submit"
              disabled={invBusy}
              className="w-full py-2.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {invBusy ? 'Generating Code & Sending Email...' : 'Generate 8–10 Char Code & Send Invite'}
            </button>
          </form>

          {/* Faculty Roster & Invitations */}
          <div className="lg:col-span-7 space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Active Faculty Directory ({uniTeachers.length})</h3>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#64748B] dark:text-slate-400" />
                    <input
                      value={teacherSearch}
                      onChange={(e) => setTeacherSearch(e.target.value)}
                      placeholder="Search faculty..."
                      className="h-8 pl-8 pr-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg w-44"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={teacherDeptFilter}
                    onChange={(e) => setTeacherDeptFilter(e.target.value)}
                    className="h-8 px-2.5 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-[#0F172A] dark:text-slate-100"
                  >
                    <option value="ALL">All Departments</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={teacherStatusFilter}
                    onChange={(e) => setTeacherStatusFilter(e.target.value)}
                    className="h-8 px-2.5 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-[#0F172A] dark:text-slate-100"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="active">Active Only</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>
              <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {filteredTeachers.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#64748B] dark:text-slate-400">
                    No faculty members match your filter criteria.
                  </div>
                ) : (
                  filteredTeachers.map((t) => {
                    const allowedDeptIds = getTeacherAllowedDeptIds(t);
                    const allowedDepts = allowedDeptIds
                      .map((id) => departments.find((d) => d.id === id))
                      .filter((d): d is Department => Boolean(d));
                    return (
                      <div
                        key={t.uid}
                        onClick={() => setSelectedTeacherId(t.uid)}
                        className={`p-4 flex items-center justify-between gap-3 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 ${
                          inspectedTeacher?.uid === t.uid ? 'bg-amber-50/40' : ''
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="font-bold text-[#0F172A] dark:text-slate-100">{t.displayName}</div>
                          <div className="text-[#64748B] dark:text-slate-400">
                            {t.email} · {t.designation || 'Faculty'} · {t.academicId || 'ID pending'}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {allowedDepts.length > 0 ? (
                              allowedDepts.map((d) => (
                                <span
                                  key={d.id}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                                    d.id === t.departmentId
                                      ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800/70 text-[#4F46E5] dark:text-indigo-300'
                                      : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {d.code}{d.id === t.departmentId ? ' (Primary)' : ' (Cross-Dept)'}
                                </span>
                              ))
                            ) : (
                              <span className="text-[10px] text-[#64748B]">Unassigned Dept</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              t.status === 'active' ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400' : 'bg-red-50 dark:bg-red-950/45 text-red-600 dark:text-red-400'
                            }`}
                          >
                            {t.status}
                          </span>
                          <button
                            type="button"
                            onClick={() => setViewingTeacherUid(t.uid)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                          {onUpdateUser && (
                            <button
                              type="button"
                              onClick={() => openTeacherEditModal(t)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              {inspectedTeacher && (
                <div className="p-4 bg-slate-50 dark:bg-slate-800/70 border-t border-[#E2E8F0] dark:border-slate-800 text-xs">
                  <div className="font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                    Assigned Courses for {inspectedTeacher.displayName}
                  </div>
                  {teacherCourses.length > 0 ? (
                    <div className="text-[#64748B] dark:text-slate-400">
                      {teacherCourses.map((c) => `${c.code} (${c.title})`).join(' · ')}
                    </div>
                  ) : (
                    <div className="text-[#64748B] dark:text-slate-400">No courses currently assigned.</div>
                  )}
                </div>
              )}
            </div>

            {pendingDeptRequests.length > 0 && (
              <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 rounded-xl overflow-hidden">
                <div className="p-4 border-b border-amber-200/70 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/30 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A] dark:text-slate-100">
                      Cross-Department Access Requests ({pendingDeptRequests.length})
                    </h3>
                    <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                      Approve or decline faculty requests to teach and manage courses in additional departments.
                    </p>
                  </div>
                </div>
                <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                  {pendingDeptRequests.map(({ teacher, request }) => {
                    const reqDept = departments.find((d) => d.id === request.departmentId);
                    const homeDept = departments.find((d) => d.id === teacher.departmentId);
                    return (
                      <div key={request.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                        <div className="space-y-1">
                          <div className="font-bold text-[#0F172A] dark:text-slate-100">
                            {teacher.displayName}{' '}
                            <span className="font-normal text-[#64748B] dark:text-slate-400">
                              ({homeDept?.code || 'Primary'} →{' '}
                              <span className="font-mono font-semibold text-[#4F46E5] dark:text-indigo-400">
                                {reqDept?.code || request.departmentId} — {reqDept?.name || 'Department'}
                              </span>
                              )
                            </span>
                          </div>
                          <div className="text-[#64748B] dark:text-slate-400">{request.reason}</div>
                          <div className="text-[10px] font-mono text-[#64748B] dark:text-slate-400">Requested: {request.requestedAt}</div>
                        </div>
                        {onReviewTeacherDepartmentRequest && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => onReviewTeacherDepartmentRequest(teacher.uid, request.id, 'approved')}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                            >
                              Approve Dept
                            </button>
                            <button
                              type="button"
                              onClick={() => onReviewTeacherDepartmentRequest(teacher.uid, request.id, 'rejected')}
                              className="px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800/70 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800">
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Invitation Codes Ledger</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Faculty</th>
                      <th className="py-2.5 px-4 font-semibold">One-Time Code</th>
                      <th className="py-2.5 px-4 font-semibold">Expiry</th>
                      <th className="py-2.5 px-4 font-semibold">Status</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                    {uniInvitations.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-[#0F172A] dark:text-slate-100">{inv.teacherName}</div>
                          <div className="text-[11px] text-[#64748B] dark:text-slate-400">{inv.email}</div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-mono font-bold text-[#4F46E5] dark:text-indigo-400">
                            {inv.codeMask || (inv.code ? `${inv.code.slice(0, 4)}-••••` : '••••-••••')}
                          </div>
                          <div className="text-[10px] font-mono text-[#64748B] dark:text-slate-400">
                            {inv.codeHash ? `${inv.codeHash.slice(0, 14)}…` : 'sha256 hashed'}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[#64748B] dark:text-slate-400">
                          {inv.expiryHours}h · {formatUtcToLocal(inv.expiresAt)}
                          {inv.resendCount ? ` (${inv.resendCount}x resent)` : ''}
                          {inv.status === 'pending' && (() => {
                            const exp = parseUtcTimestamp(inv.expiresAt);
                            return exp && exp.getTime() < Date.now() ? (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/60 text-red-700 dark:text-red-300 text-[10px] font-sans font-semibold">
                                Expired
                              </span>
                            ) : null;
                          })()}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-[#0F172A] dark:text-slate-100">{inv.status}</td>
                        <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setViewingInvId(inv.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                          {inv.status === 'pending' && (
                            <>
                              <button
                                disabled={invResendBusyId === inv.id}
                                onClick={async () => {
                                  if (invResendRef.current === inv.id || invResendBusyId === inv.id) return;
                                  invResendRef.current = inv.id;
                                  setInvResendBusyId(inv.id);
                                  try {
                                    const res = await onResendTeacherInvitation(inv.id);
                                    if (res?.statusText) setInvFeedback({ ok: res.ok, text: res.statusText });
                                  } finally {
                                    invResendRef.current = null;
                                    setInvResendBusyId(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-2xs transition-colors cursor-pointer"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 ${invResendBusyId === inv.id ? 'animate-spin' : ''}`} />
                                <span>{invResendBusyId === inv.id ? 'Sending...' : 'Resend'}</span>
                              </button>
                              <button
                                onClick={() => onRevokeTeacherInvitation(inv.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 hover:bg-red-100 rounded-lg shadow-2xs transition-colors cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Revoke</span>
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        {/* Faculty View Details Modal */}
        {viewedTeacher && (() => {
          const viewedCourseIdSet = new Set(viewedTeacherCourses.map((c) => c.id));
          const teacherAiLogs = aiLogs.filter(
            (l) =>
              l.universityId === university.id &&
              (l.teacherUid === viewedTeacher.uid ||
                (l.teacherName && l.teacherName.toLowerCase() === viewedTeacher.displayName.toLowerCase()) ||
                (!l.teacherUid && l.courseId && viewedCourseIdSet.has(l.courseId)))
          );

          const totalDailyAllowance = viewedTeacherCourses.length * aiPolicy.teacherCourseDailyQuota;
          const usedTotalRuns = teacherAiLogs.length;
          const successfulRuns = teacherAiLogs.filter((l) => l.success).length;

          const todayStr = new Date().toISOString().slice(0, 10);
          const dateWindow: string[] = [];
          for (let offset = 4; offset >= 0; offset -= 1) {
            const d = new Date();
            d.setDate(d.getDate() - offset);
            dateWindow.push(d.toISOString().slice(0, 10));
          }
          const logDates = Array.from(
            new Set([
              ...dateWindow,
              ...teacherAiLogs.map((l) => l.createdAt.slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
            ])
          )
            .sort()
            .slice(-7);

          const aiUsageLinePoints = logDates.map((d) => {
            const usedOnDay = teacherAiLogs.filter((l) => l.createdAt.startsWith(d)).length;
            return {
              label: d.slice(5),
              total: totalDailyAllowance,
              used: usedOnDay,
            };
          });

          const latestActiveDate =
            teacherAiLogs.length > 0
              ? teacherAiLogs
                  .map((l) => l.createdAt.slice(0, 10))
                  .sort()
                  .slice(-1)[0]
              : todayStr;
          const usedLatestQuotaRuns = teacherAiLogs.filter(
            (l) => l.success && l.feature === 'question_gen' && l.createdAt.startsWith(latestActiveDate)
          ).length;
          const remainingDailyRuns = Math.max(0, totalDailyAllowance - usedLatestQuotaRuns);

          return (
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setViewingTeacherUid(null);
              }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
                <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
                  <div>
                    <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">{viewedTeacher.displayName}</h3>
                    <p className="text-xs text-[#64748B] dark:text-slate-400">Faculty Profile, Course Assignments &amp; AI Generation Usage</p>
                  </div>
                  <button
                    onClick={() => setViewingTeacherUid(null)}
                    className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-5 space-y-4 text-xs overflow-y-auto">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Email Address</div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5 break-all">{viewedTeacher.email}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Faculty ID</div>
                      <div className="font-mono font-semibold text-[#4F46E5] dark:text-indigo-400 mt-0.5">{viewedTeacher.academicId || '—'}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Designation</div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">{viewedTeacher.designation || 'Faculty'}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Department</div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">
                        {viewedTeacherDept ? `${viewedTeacherDept.code} — ${viewedTeacherDept.name}` : 'Unassigned'}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Account Status</div>
                      <div className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">{viewedTeacher.status}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Joined Date</div>
                      <div className="font-mono text-[#0F172A] dark:text-slate-100 mt-0.5">{viewedTeacher.createdAt || '—'}</div>
                    </div>
                  </div>

                  {/* AI Generation Usage Totals & Line Graph */}
                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-3">
                      <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900">
                        <div className="text-[11px] text-[#64748B] dark:text-slate-400">Total AI Runs Allowance</div>
                        <div className="text-lg font-mono tabular-nums font-bold text-[#4F46E5] dark:text-indigo-400 mt-0.5">
                          {totalDailyAllowance} / day
                        </div>
                        <div className="text-[10px] text-[#64748B] dark:text-slate-400">
                          {viewedTeacherCourses.length} course(s) × {aiPolicy.teacherCourseDailyQuota}/day
                        </div>
                      </div>
                      <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900">
                        <div className="text-[11px] text-[#64748B] dark:text-slate-400">Used AI Runs</div>
                        <div className="text-lg font-mono tabular-nums font-bold text-amber-700 dark:text-amber-400 mt-0.5">
                          {usedTotalRuns} run{usedTotalRuns === 1 ? '' : 's'}
                        </div>
                        <div className="text-[10px] text-[#64748B] dark:text-slate-400">
                          {successfulRuns} succeeded · {usedLatestQuotaRuns} quota used ({latestActiveDate.slice(5)})
                        </div>
                      </div>
                      <div className="p-3 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900">
                        <div className="text-[11px] text-[#64748B] dark:text-slate-400">Remaining Quota</div>
                        <div className="text-lg font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                          {remainingDailyRuns} left
                        </div>
                        <div className="text-[10px] text-[#64748B] dark:text-slate-400">Daily teacher course balance</div>
                      </div>
                    </div>

                    <DualLineChartCard
                      title="AI Generation Usage Runs (Total Allowance vs Used)"
                      subtitle="Daily comparison of allocated AI run limit against actual AI generation runs used"
                      totalLabel="Total Runs Limit"
                      usedLabel="Used Runs"
                      points={aiUsageLinePoints}
                    />
                  </div>

                  <div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mb-1.5">Assigned Courses ({viewedTeacherCourses.length})</div>
                    {viewedTeacherCourses.length > 0 ? (
                      <div className="space-y-1.5 max-h-36 overflow-y-auto">
                        {viewedTeacherCourses.map((c) => (
                          <div key={c.id} className="p-2 rounded bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 flex justify-between">
                            <span className="font-semibold text-[#0F172A] dark:text-slate-100">
                              <span className="font-mono text-[#4F46E5] dark:text-indigo-400">{c.code}</span> · {c.title}
                            </span>
                            <span className="text-[#64748B] dark:text-slate-400">{c.semester}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[#64748B] dark:text-slate-400">No courses currently assigned.</p>
                    )}
                  </div>
                </div>
                <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
                  {onUpdateUser && (
                    <button
                      onClick={() => {
                        const target = viewedTeacher;
                        setViewingTeacherUid(null);
                        openTeacherEditModal(target);
                      }}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer"
                    >
                      Edit Faculty
                    </button>
                  )}
                  {confirmDeleteEmail === viewedTeacher.email.trim().toLowerCase() ? (
                    <>
                      <button
                        onClick={() => handleDeleteUserAccount(viewedTeacher.email)}
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
                      >
                        Confirm Permanent Delete
                      </button>
                      <button
                        onClick={() => setConfirmDeleteEmail(null)}
                        className="px-3 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => handleDeleteUserAccount(viewedTeacher.email)}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                    >
                      Delete &amp; Reset User
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setConfirmDeleteEmail(null);
                      setViewingTeacherUid(null);
                    }}
                    className="px-4 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Faculty Edit Modal */}
        {editingTeacherUid && onUpdateUser && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditingTeacherUid(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onUpdateUser(editingTeacherUid, {
                  displayName: teacherEditForm.displayName.trim(),
                  email: teacherEditForm.email.trim(),
                  academicId: teacherEditForm.academicId.trim(),
                  designation: teacherEditForm.designation.trim(),
                  departmentId: teacherEditForm.departmentId,
                  allowedDepartmentIds: Array.from(
                    new Set([teacherEditForm.departmentId, ...teacherEditForm.allowedDepartmentIds].filter(Boolean))
                  ),
                  assignedCourseIds: teacherEditForm.assignedCourseIds,
                  status: teacherEditForm.status,
                });
                setEditingTeacherUid(null);
              }}
              className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-lg w-full overflow-hidden"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Edit Faculty Member</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">Update faculty profile, department, and assigned courses.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingTeacherUid(null)}
                  className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Teacher Full Name *</label>
                  <input
                    required
                    value={teacherEditForm.displayName}
                    onChange={(e) => setTeacherEditForm({ ...teacherEditForm, displayName: e.target.value })}
                    className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Faculty Email Address *</label>
                  <input
                    required
                    type="email"
                    value={teacherEditForm.email}
                    onChange={(e) => setTeacherEditForm({ ...teacherEditForm, email: e.target.value })}
                    className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Faculty ID</label>
                    <input
                      value={teacherEditForm.academicId}
                      onChange={(e) => setTeacherEditForm({ ...teacherEditForm, academicId: e.target.value })}
                      className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Designation</label>
                    <input
                      value={teacherEditForm.designation}
                      onChange={(e) => setTeacherEditForm({ ...teacherEditForm, designation: e.target.value })}
                      className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Department</label>
                    <select
                      value={teacherEditForm.departmentId}
                      onChange={(e) => {
                        const nextDeptId = e.target.value;
                        setTeacherEditForm((prev) => ({
                          ...prev,
                          departmentId: nextDeptId,
                          allowedDepartmentIds: Array.from(new Set([nextDeptId, ...prev.allowedDepartmentIds])),
                        }));
                      }}
                      className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Account Status</label>
                    <select
                      value={teacherEditForm.status}
                      onChange={(e) =>
                        setTeacherEditForm({ ...teacherEditForm, status: e.target.value as 'active' | 'suspended' })
                      }
                      className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                    >
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                    Allowed Departments (Multi-Department Access)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {departments.map((d) => {
                      const isPrimary = d.id === teacherEditForm.departmentId;
                      const checked = isPrimary || teacherEditForm.allowedDepartmentIds.includes(d.id);
                      return (
                        <label
                          key={d.id}
                          className={`inline-flex items-center gap-1.5 text-xs px-2 py-1 rounded border ${
                            checked
                              ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800/70'
                              : 'bg-slate-50 dark:bg-slate-800/70 border-[#E2E8F0] dark:border-slate-800'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={isPrimary}
                            onChange={(e) =>
                              setTeacherEditForm((p) => {
                                const nextAllowed = e.target.checked
                                  ? Array.from(new Set([...p.allowedDepartmentIds, d.id]))
                                  : p.allowedDepartmentIds.filter((id) => id !== d.id);
                                return { ...p, allowedDepartmentIds: nextAllowed };
                              })
                            }
                          />
                          <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">{d.code}</span>
                          {isPrimary && <span className="text-[10px] text-[#4F46E5] dark:text-indigo-300">(Primary)</span>}
                        </label>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                    Assigned Course(s) Across Allowed Departments
                  </label>
                  {teacherEditDeptCourses.length > 0 ? (
                    <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
                      {teacherEditDeptCourses.map((c) => {
                        const checked = teacherEditForm.assignedCourseIds.includes(c.id);
                        return (
                          <label key={c.id} className="inline-flex items-center gap-1.5 text-xs bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 px-2 py-1 rounded">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setTeacherEditForm((p) => ({
                                  ...p,
                                  assignedCourseIds: e.target.checked
                                    ? [...p.assignedCourseIds, c.id]
                                    : p.assignedCourseIds.filter((id) => id !== c.id),
                                }))
                              }
                            />
                            <span className="font-mono font-semibold">{c.code}</span>
                            <span className="text-[#64748B] dark:text-slate-400">· {c.title}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-[#64748B] dark:text-slate-400">No courses exist in this department.</p>
                  )}
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setEditingTeacherUid(null)}
                    className="px-4 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer"
                  >
                    Save Faculty Changes
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Invitation Details Modal */}
        {viewedInv && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setViewingInvId(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-lg w-full overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Teacher Invitation Details</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">{viewedInv.teacherName} · {viewedInv.email}</p>
                </div>
                <button
                  onClick={() => setViewingInvId(null)}
                  className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Faculty Name</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">{viewedInv.teacherName}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Faculty Code &amp; Designation</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {viewedInv.facultyCode || '—'} · {viewedInv.designation || 'Faculty'}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Department</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {viewedInvDept ? `${viewedInvDept.code} — ${viewedInvDept.name}` : '—'}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Status</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">{viewedInv.status}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Code Mask &amp; Hash</div>
                    <div className="font-mono font-bold text-[#4F46E5] dark:text-indigo-400 mt-0.5">{viewedInv.codeMask || '••••-••••'}</div>
                    <div className="text-[10px] font-mono text-[#64748B] dark:text-slate-400 break-all">{viewedInv.codeHash || 'sha256 hashed'}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Expiry &amp; Resends</div>
                    <div className="font-mono text-[#0F172A] dark:text-slate-100 mt-0.5">{viewedInv.expiryHours}h · {formatUtcToLocal(viewedInv.expiresAt)}</div>
                    <div className="text-[10px] text-[#64748B] dark:text-slate-400">Resent {viewedInv.resendCount} time(s)</div>
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Assigned Courses ({viewedInvCourses.length})</div>
                  {viewedInvCourses.length > 0 ? (
                    <div className="text-[#64748B] dark:text-slate-400">
                      {viewedInvCourses.map((c) => `${c.code} (${c.title})`).join(' · ')}
                    </div>
                  ) : (
                    <div className="text-[#64748B] dark:text-slate-400">No specific courses pre-assigned.</div>
                  )}
                </div>
                <div className="flex justify-end pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                  <button
                    onClick={() => setViewingInvId(null)}
                    className="px-4 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 6. STUDENTS & ROSTER (Roster, Direct Registration, CSV Bulk Import Preview/Validation)
  if (activeTab === 'students') {
    const filteredStudents = uniStudents.filter((s) => {
      const q = studentSearch.toLowerCase();
      const matchesSearch =
        !q ||
        s.displayName.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (s.academicId || '').toLowerCase().includes(q);
      const matchesDept = studentDeptFilter === 'ALL' || s.departmentId === studentDeptFilter;
      const matchesProg = studentProgFilter === 'ALL' || s.programId === studentProgFilter;
      const matchesStatus = studentStatusFilter === 'ALL' || s.status === studentStatusFilter;
      return matchesSearch && matchesDept && matchesProg && matchesStatus;
    });

    const validateBulkCsv = (raw: string) => {
      const { rows } = parseCsvText(raw);
      const existingEmails = new Set([
        'autoquizproaigenerator2026@gmail.com',
        ...users.map((u) => u.email.toLowerCase()),
        ...invitations.filter((inv) => inv.status !== 'revoked').map((inv) => inv.email.toLowerCase()),
      ]);
      const existingIds = new Set(users.map((u) => (u.academicId || '').toLowerCase()).filter(Boolean));
      const seenBatchEmails = new Set<string>();
      const seenBatchIds = new Set<string>();

      const preview: BulkStudentCandidate[] = rows.map((r, i) => {
        const fullName = (r.fullName || '').trim();
        const email = (r.email || '').trim().toLowerCase();
        const academicId = (r.academicId || '').trim();
        const dept = departments.find((d) => d.code.toLowerCase() === (r.departmentCode || '').toLowerCase());
        const prog = programs.find((p) => p.code.toLowerCase() === (r.programCode || '').toLowerCase());
        const errors: string[] = [];

        if (!fullName) errors.push('Missing fullName');
        if (!email || !email.includes('@')) errors.push('Invalid email');
        if (!academicId) errors.push('Missing academicId');
        if (existingEmails.has(email)) errors.push('Email already assigned to another role/account');
        else if (seenBatchEmails.has(email)) errors.push('Duplicate email in CSV');
        if (academicId && (existingIds.has(academicId.toLowerCase()) || seenBatchIds.has(academicId.toLowerCase()))) {
          errors.push('Duplicate academicId');
        }
        if (email) seenBatchEmails.add(email);
        if (academicId) seenBatchIds.add(academicId.toLowerCase());

        return {
          rowNum: i + 1,
          fullName,
          email,
          academicId,
          departmentId: dept?.id || departments[0]?.id || '',
          departmentLabel: dept?.code || r.departmentCode || 'Default',
          programId: prog?.id || programs[0]?.id || '',
          programLabel: prog?.code || r.programCode || 'Default',
          semester: r.semester || 'Semester 1',
          session: r.session || '2026-2030',
          valid: errors.length === 0,
          errorReason: errors.join('; '),
        };
      });
      setCsvPreview(preview);
      setCsvNotice(null);
    };

    const activeDirectDeptId = directStudent.departmentId || departments[0]?.id || '';
    const directDeptPrograms = programs.filter((p) => !activeDirectDeptId || p.departmentId === activeDirectDeptId);
    const directDeptCourses = courses.filter((c) => !activeDirectDeptId || c.departmentId === activeDirectDeptId);

    const viewedStudent = viewingStudentUid ? uniStudents.find((s) => s.uid === viewingStudentUid) || null : null;
    const viewedStudentDept = viewedStudent ? departments.find((d) => d.id === viewedStudent.departmentId) : null;
    const viewedStudentProg = viewedStudent ? programs.find((p) => p.id === viewedStudent.programId) : null;
    const viewedStudentCourses = viewedStudent
      ? courses.filter((c) => viewedStudent.assignedCourseIds?.includes(c.id))
      : [];

    const viewedIntake = viewingIntakeId ? uniIntakes.find((i) => i.id === viewingIntakeId) || null : null;

    const studentEditDeptPrograms = programs.filter(
      (p) => !studentEditForm.departmentId || p.departmentId === studentEditForm.departmentId
    );
    const studentEditDeptCourses = courses.filter(
      (c) => !studentEditForm.departmentId || c.departmentId === studentEditForm.departmentId
    );

    const openStudentEditModal = (s: UserProfile) => {
      const deptId = s.departmentId || departments[0]?.id || '';
      const deptProgs = programs.filter((p) => !deptId || p.departmentId === deptId);
      setEditingStudentUid(s.uid);
      setStudentEditForm({
        displayName: s.displayName,
        email: s.email,
        academicId: s.academicId || '',
        departmentId: deptId,
        programId: s.programId || deptProgs[0]?.id || programs[0]?.id || '',
        semester: s.semester || 'Semester 1',
        session: s.session || '2026-2030',
        assignedCourseIds: s.assignedCourseIds || [],
        status: s.status === 'suspended' ? 'suspended' : 'active',
      });
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Students, Bulk CSV Import &amp; Public Intake</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Register students directly, validate and import CSV batches, and verify public applicant requests.
            </p>
          </div>
          <button
            onClick={() =>
              exportRowsToCsv(
                `${university.code.toLowerCase()}-students.csv`,
                ['Name', 'Email', 'StudentID', 'Department', 'Program', 'Semester', 'Session', 'Status'],
                filteredStudents.map((s) => {
                  const dept = departments.find((d) => d.id === s.departmentId);
                  const prog = programs.find((p) => p.id === s.programId);
                  return [
                    s.displayName,
                    s.email,
                    s.academicId || '',
                    dept?.code || '',
                    prog?.code || '',
                    s.semester || '',
                    s.session || '',
                    s.status,
                  ];
                }),
                { universityName: university.name, reportTitle: 'Enrolled Students Roster' }
              )
            }
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer self-start"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Students CSV</span>
          </button>
        </div>

        {/* Direct Registration + Bulk CSV Import */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (directStudentInFlightRef.current || directStudentBusy) return;
              if (!directStudent.displayName.trim() || !directStudent.email.includes('@')) return;
              directStudentInFlightRef.current = true;
              setDirectStudentBusy(true);
              setDirectStudentFeedback(null);
              try {
                const res = await onCreateStudentDirect({
                  ...directStudent,
                  departmentId: activeDirectDeptId,
                  programId: directStudent.programId || directDeptPrograms[0]?.id || '',
                  displayName: directStudent.displayName.trim(),
                  email: directStudent.email.trim(),
                  academicId: directStudent.academicId.trim(),
                  assignedCourseIds:
                    directStudent.assignedCourseIds.length > 0
                      ? directStudent.assignedCourseIds
                      : directDeptCourses[0]
                      ? [directDeptCourses[0].id]
                      : [],
                });
                setDirectStudentFeedback({ ok: res.ok, text: res.statusText });
                if (res.ok) {
                  setDirectStudent((p) => ({ ...p, displayName: '', email: '', academicId: '' }));
                }
              } finally {
                directStudentInFlightRef.current = false;
                setDirectStudentBusy(false);
              }
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Direct Student Registration</h3>
            {directStudentFeedback && (
              <div
                className={`p-3 rounded-lg border text-xs font-medium ${
                  directStudentFeedback.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/45 border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-300'
                }`}
              >
                {directStudentFeedback.text}
              </div>
            )}
            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Student Full Name *</label>
              <input
                required
                placeholder="e.g. Ayesha Malik"
                value={directStudent.displayName}
                onChange={(e) => setDirectStudent({ ...directStudent, displayName: e.target.value })}
                className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Student Email Address *</label>
              <input
                required
                type="email"
                placeholder="student@university.edu"
                value={directStudent.email}
                onChange={(e) => setDirectStudent({ ...directStudent, email: e.target.value })}
                className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Roll / Registration ID *</label>
              <input
                required
                placeholder="PTUT-2026-CS-110"
                value={directStudent.academicId}
                onChange={(e) => setDirectStudent({ ...directStudent, academicId: e.target.value })}
                className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Department</label>
                <select
                  value={activeDirectDeptId}
                  onChange={(e) => {
                    const nextDeptId = e.target.value;
                    const nextProgs = programs.filter((p) => p.departmentId === nextDeptId);
                    const nextCourses = courses.filter((c) => c.departmentId === nextDeptId);
                    setDirectStudent({
                      ...directStudent,
                      departmentId: nextDeptId,
                      programId: nextProgs[0]?.id || '',
                      assignedCourseIds: nextCourses[0] ? [nextCourses[0].id] : [],
                    });
                  }}
                  className="w-full h-9 px-2 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Academic Program</label>
                <select
                  value={directStudent.programId}
                  onChange={(e) => setDirectStudent({ ...directStudent, programId: e.target.value })}
                  className="w-full h-9 px-2 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  {directDeptPrograms.length > 0 ? (
                    directDeptPrograms.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name}
                      </option>
                    ))
                  ) : (
                    <option value="">No programs in department</option>
                  )}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Semester</label>
                <input
                  placeholder="Semester 1"
                  value={directStudent.semester}
                  onChange={(e) => setDirectStudent({ ...directStudent, semester: e.target.value })}
                  className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Academic Session</label>
                <input
                  placeholder="2026-2030"
                  value={directStudent.session}
                  onChange={(e) => setDirectStudent({ ...directStudent, session: e.target.value })}
                  className="w-full h-9 px-2.5 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                Enrolled Course(s) in Selected Department
              </label>
              {directDeptCourses.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {directDeptCourses.map((c) => {
                    const checked = directStudent.assignedCourseIds.includes(c.id);
                    return (
                      <label key={c.id} className="inline-flex items-center gap-1 text-[11px] bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 px-2 py-1 rounded">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setDirectStudent((p) => ({
                              ...p,
                              assignedCourseIds: e.target.checked
                                ? [...p.assignedCourseIds, c.id]
                                : p.assignedCourseIds.filter((id) => id !== c.id),
                            }))
                          }
                        />
                        <span className="font-mono font-semibold">{c.code}</span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-[#64748B] dark:text-slate-400">No courses available in this department.</p>
              )}
            </div>
            <button
              type="submit"
              disabled={directStudentBusy}
              className="w-full py-2.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {directStudentBusy ? 'Enrolling & Sending Activation Email...' : 'Enroll Student & Send Activation Code'}
            </button>
          </form>

          {/* CSV Bulk Student Import */}
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Bulk Student CSV Import &amp; Duplicate Validation</h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToCsv(
                      'student-import-template.csv',
                      ['fullName', 'email', 'academicId', 'departmentCode', 'programCode', 'semester', 'session'],
                      [['Ayesha Malik', 'ayesha.malik@gmail.com', 'PTUT-2026-CS-110', 'CS-AI', 'BS-CS', 'Semester 1', '2026-2030']]
                    )
                  }
                  className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Download Template CSV
                </button>
                <label className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                  <Upload className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                  <span>Upload .csv</span>
                  <input
                    type="file"
                    accept=".csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        const txt = typeof reader.result === 'string' ? reader.result : '';
                        setCsvRawText(txt);
                        validateBulkCsv(txt);
                      };
                      reader.readAsText(f);
                    }}
                  />
                </label>
              </div>
            </div>

            <textarea
              rows={4}
              value={csvRawText}
              onChange={(e) => setCsvRawText(e.target.value)}
              className="w-full p-2.5 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => validateBulkCsv(csvRawText)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
              >
                Preview &amp; Validate Rows
              </button>
              {csvPreview && csvPreview.some((r) => r.valid) && (
                <button
                  type="button"
                  onClick={() => {
                    const validRows = csvPreview.filter((r) => r.valid);
                    onBulkImportStudents(
                      validRows.map((r) => ({
                        displayName: r.fullName,
                        email: r.email,
                        academicId: r.academicId,
                        departmentId: r.departmentId,
                        programId: r.programId,
                        semester: r.semester,
                        session: r.session,
                      }))
                    );
                    setCsvNotice(
                      `Imported ${validRows.length} valid student(s). ${
                        csvPreview.length - validRows.length
                      } invalid/duplicate row(s) skipped.`
                    );
                    setCsvPreview(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                >
                  Commit {csvPreview.filter((r) => r.valid).length} Valid Row(s)
                </button>
              )}
              {csvNotice && <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{csvNotice}</span>}
            </div>

            {csvPreview && (
              <div className="overflow-x-auto border border-[#E2E8F0] dark:border-slate-800 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                    <tr>
                      <th className="py-2 px-3">Row</th>
                      <th className="py-2 px-3">Student</th>
                      <th className="py-2 px-3">ID &amp; Track</th>
                      <th className="py-2 px-3">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                    {csvPreview.map((r) => (
                      <tr key={r.rowNum}>
                        <td className="py-2 px-3 font-mono">{r.rowNum}</td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-[#0F172A] dark:text-slate-100">{r.fullName || '—'}</div>
                          <div className="text-[#64748B] dark:text-slate-400">{r.email || '—'}</div>
                        </td>
                        <td className="py-2 px-3 font-mono text-[#64748B] dark:text-slate-400">
                          {r.academicId} · {r.departmentLabel}/{r.programLabel}
                        </td>
                        <td className="py-2 px-3">
                          {r.valid ? (
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">Valid</span>
                          ) : (
                            <span className="font-semibold text-red-600 dark:text-red-400">{r.errorReason}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Enrolled Student Roster */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Active Student Roster ({filteredStudents.length})</h3>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#64748B] dark:text-slate-400" />
                <input
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Search name, email, or roll ID..."
                  className="h-8 pl-8 pr-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg w-56"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={studentDeptFilter}
                onChange={(e) => {
                  setStudentDeptFilter(e.target.value);
                  setStudentProgFilter('ALL');
                }}
                className="h-8 px-2.5 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-[#0F172A] dark:text-slate-100"
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
              <select
                value={studentProgFilter}
                onChange={(e) => setStudentProgFilter(e.target.value)}
                className="h-8 px-2.5 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-[#0F172A] dark:text-slate-100"
              >
                <option value="ALL">All Programs</option>
                {(studentDeptFilter === 'ALL'
                  ? programs
                  : programs.filter((p) => p.departmentId === studentDeptFilter)
                ).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
              <select
                value={studentStatusFilter}
                onChange={(e) => setStudentStatusFilter(e.target.value)}
                className="h-8 px-2.5 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-[#0F172A] dark:text-slate-100"
              >
                <option value="ALL">All Statuses</option>
                <option value="active">Active Only</option>
                <option value="suspended">Suspended Only</option>
              </select>
            </div>
          </div>
          {studentActivationMsg && (
            <div className="mx-4 mt-3 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs font-medium text-emerald-900 dark:text-emerald-200">
              {studentActivationMsg}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Student</th>
                  <th className="py-2.5 px-4 font-semibold">Student ID</th>
                  <th className="py-2.5 px-4 font-semibold">Dept / Program</th>
                  <th className="py-2.5 px-4 font-semibold">Semester / Session</th>
                  <th className="py-2.5 px-4 font-semibold">Account / Activation</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-4 text-center text-xs text-[#64748B] dark:text-slate-400">
                      No students match your search or filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((s) => {
                    const sDept = departments.find((d) => d.id === s.departmentId);
                    const sProg = programs.find((p) => p.id === s.programId);
                    return (
                      <tr key={s.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-[#0F172A] dark:text-slate-100">{s.displayName}</div>
                          <div className="text-[11px] text-[#64748B] dark:text-slate-400">{s.email}</div>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[#4F46E5] dark:text-indigo-400">{s.academicId || '—'}</td>
                        <td className="py-2.5 px-4 text-[#64748B] dark:text-slate-400">
                          {sDept?.code || '—'} · {sProg?.code || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-[#64748B] dark:text-slate-400">
                          {s.semester || '—'} · {s.session || '—'}
                        </td>
                        <td className="py-2.5 px-4">
                          <div
                            className={`font-semibold ${
                              s.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {s.status} · activation: {s.activationStatus || 'active'}
                          </div>
                          {s.activationTokenMask && (
                            <div className="text-[10px] font-mono text-[#64748B] dark:text-slate-400">{s.activationTokenMask}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setViewingStudentUid(s.uid)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                          {onUpdateUser && (
                            <button
                              type="button"
                              onClick={() => openStudentEditModal(s)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                          )}
                          {onManageStudentActivation && (
                            <>
                              <button
                                disabled={studentActionBusyUid === s.uid}
                                onClick={async () => {
                                  if (studentActionRef.current === s.uid || studentActionBusyUid === s.uid) return;
                                  studentActionRef.current = s.uid;
                                  setStudentActionBusyUid(s.uid);
                                  try {
                                    const res = await onManageStudentActivation(s.uid, 'resend');
                                    if (res && res.statusText) setStudentActivationMsg(res.statusText);
                                  } finally {
                                    studentActionRef.current = null;
                                    setStudentActionBusyUid(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-2xs transition-colors cursor-pointer"
                              >
                                <Mail className="w-3.5 h-3.5" />
                                <span>{studentActionBusyUid === s.uid ? 'Working...' : 'Resend'}</span>
                              </button>
                              <button
                                disabled={studentActionBusyUid === s.uid}
                                onClick={async () => {
                                  if (studentActionRef.current === s.uid || studentActionBusyUid === s.uid) return;
                                  studentActionRef.current = s.uid;
                                  setStudentActionBusyUid(s.uid);
                                  try {
                                    const res = await onManageStudentActivation(s.uid, 'revoke');
                                    if (res && res.statusText) setStudentActivationMsg(res.statusText);
                                  } finally {
                                    studentActionRef.current = null;
                                    setStudentActionBusyUid(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/60 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-2xs transition-colors cursor-pointer"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 ${studentActionBusyUid === s.uid ? 'animate-spin' : ''}`} />
                                <span>Revoke</span>
                              </button>
                              <button
                                disabled={studentActionBusyUid === s.uid}
                                onClick={async () => {
                                  if (studentActionRef.current === s.uid || studentActionBusyUid === s.uid) return;
                                  studentActionRef.current = s.uid;
                                  setStudentActionBusyUid(s.uid);
                                  try {
                                    const action = s.status === 'active' ? 'deactivate' : 'reactivate';
                                    const res = await onManageStudentActivation(s.uid, action);
                                    if (res && res.statusText) setStudentActivationMsg(res.statusText);
                                  } finally {
                                    studentActionRef.current = null;
                                    setStudentActionBusyUid(null);
                                  }
                                }}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg shadow-2xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                  s.status === 'active'
                                    ? 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 hover:bg-red-100'
                                    : 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                                }`}
                              >
                                <Shield className="w-3.5 h-3.5" />
                                <span>{s.status === 'active' ? 'Deactivate' : 'Reactivate'}</span>
                              </button>
                            </>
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

        {/* Public Application Details Modal */}
        {viewedIntake && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setViewingIntakeId(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-lg w-full overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Applicant Details</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    {viewedIntake.fullName} · {viewedIntake.roleRequested} application
                  </p>
                </div>
                <button
                  onClick={() => setViewingIntakeId(null)}
                  className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Applicant Name</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">{viewedIntake.fullName}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Requested Role</div>
                    <div className="font-mono font-semibold text-[#4F46E5] dark:text-indigo-400 mt-0.5">{viewedIntake.roleRequested}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Email Address</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5 break-all">{viewedIntake.email}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Academic / Registration Code</div>
                    <div className="font-mono text-[#0F172A] dark:text-slate-100 mt-0.5">{viewedIntake.academicCode || '—'}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Department</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">{viewedIntake.departmentName}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Status · Submitted</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {viewedIntake.status} · {viewedIntake.createdAt}
                    </div>
                  </div>
                </div>
                {viewedIntake.statement && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Applicant Statement</div>
                    <p className="text-[#0F172A] dark:text-slate-100 mt-1 leading-relaxed">{viewedIntake.statement}</p>
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                  {(viewedIntake.status === 'pending' || viewedIntake.status === 'info_requested') && (
                    <button
                      disabled={intakeBusyId === viewedIntake.id}
                      onClick={async () => {
                        if (intakeInFlightRef.current === viewedIntake.id || intakeBusyId === viewedIntake.id) return;
                        intakeInFlightRef.current = viewedIntake.id;
                        setIntakeBusyId(viewedIntake.id);
                        try {
                          const res = await onReviewIntake(viewedIntake.id, 'approved');
                          if (res?.statusText) setIntakeFeedback(res.statusText);
                          setViewingIntakeId(null);
                        } finally {
                          intakeInFlightRef.current = null;
                          setIntakeBusyId(null);
                        }
                      }}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                    >
                      {intakeBusyId === viewedIntake.id ? 'Approving & Emailing...' : 'Approve & Email Code'}
                    </button>
                  )}
                  <button
                    onClick={() => setViewingIntakeId(null)}
                    className="px-4 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Student Details Modal */}
        {viewedStudent && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setViewingStudentUid(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-lg w-full overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">{viewedStudent.displayName}</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">Student Academic &amp; Activation Record</p>
                </div>
                <button
                  onClick={() => setViewingStudentUid(null)}
                  className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Email Address</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5 break-all">{viewedStudent.email}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Roll / Student ID</div>
                    <div className="font-mono font-semibold text-[#4F46E5] dark:text-indigo-400 mt-0.5">{viewedStudent.academicId || '—'}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Department</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {viewedStudentDept ? `${viewedStudentDept.code} — ${viewedStudentDept.name}` : '—'}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Program</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {viewedStudentProg ? `${viewedStudentProg.code} — ${viewedStudentProg.name}` : '—'}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Semester &amp; Session</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {viewedStudent.semester || '—'} · {viewedStudent.session || '—'}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Account &amp; Activation Status</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {viewedStudent.status} · {viewedStudent.activationStatus || 'active'}
                    </div>
                    {viewedStudent.activationTokenMask && (
                      <div className="text-[10px] font-mono text-[#64748B] dark:text-slate-400 mt-0.5">
                        Mask: {viewedStudent.activationTokenMask}
                      </div>
                    )}
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-[#0F172A] dark:text-slate-100 mb-1.5">Enrolled Courses ({viewedStudentCourses.length})</div>
                  {viewedStudentCourses.length > 0 ? (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {viewedStudentCourses.map((c) => (
                        <div key={c.id} className="p-2 rounded bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 flex justify-between">
                          <span className="font-semibold text-[#0F172A] dark:text-slate-100">
                            <span className="font-mono text-[#4F46E5] dark:text-indigo-400">{c.code}</span> · {c.title}
                          </span>
                          <span className="text-[#64748B] dark:text-slate-400">{c.semester}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[#64748B] dark:text-slate-400">No courses currently assigned.</p>
                  )}
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                  {onUpdateUser && (
                    <button
                      onClick={() => {
                        const target = viewedStudent;
                        setViewingStudentUid(null);
                        openStudentEditModal(target);
                      }}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer"
                    >
                      Edit Student
                    </button>
                  )}
                  {confirmDeleteEmail === viewedStudent.email.trim().toLowerCase() ? (
                    <>
                      <button
                        onClick={() => handleDeleteUserAccount(viewedStudent.email)}
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
                      >
                        Confirm Permanent Delete
                      </button>
                      <button
                        onClick={() => setConfirmDeleteEmail(null)}
                        className="px-3 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => handleDeleteUserAccount(viewedStudent.email)}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                    >
                      Delete &amp; Reset User
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setConfirmDeleteEmail(null);
                      setViewingStudentUid(null);
                    }}
                    className="px-4 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Student Edit Modal */}
        {editingStudentUid && onUpdateUser && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditingStudentUid(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onUpdateUser(editingStudentUid, {
                  displayName: studentEditForm.displayName.trim(),
                  email: studentEditForm.email.trim(),
                  academicId: studentEditForm.academicId.trim(),
                  departmentId: studentEditForm.departmentId,
                  programId: studentEditForm.programId,
                  semester: studentEditForm.semester.trim(),
                  session: studentEditForm.session.trim(),
                  assignedCourseIds: studentEditForm.assignedCourseIds,
                  status: studentEditForm.status,
                });
                setEditingStudentUid(null);
              }}
              className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-lg w-full overflow-hidden"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Edit Student Profile</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">Update student academic assignment, program, and enrolled courses.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingStudentUid(null)}
                  className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Student Full Name *</label>
                  <input
                    required
                    value={studentEditForm.displayName}
                    onChange={(e) => setStudentEditForm({ ...studentEditForm, displayName: e.target.value })}
                    className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Student Email Address *</label>
                    <input
                      required
                      type="email"
                      value={studentEditForm.email}
                      onChange={(e) => setStudentEditForm({ ...studentEditForm, email: e.target.value })}
                      className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Roll / Student ID *</label>
                    <input
                      required
                      value={studentEditForm.academicId}
                      onChange={(e) => setStudentEditForm({ ...studentEditForm, academicId: e.target.value })}
                      className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Department</label>
                    <select
                      value={studentEditForm.departmentId}
                      onChange={(e) => {
                        const nextDeptId = e.target.value;
                        const nextProgs = programs.filter((p) => p.departmentId === nextDeptId);
                        const nextCourses = courses.filter((c) => c.departmentId === nextDeptId);
                        setStudentEditForm({
                          ...studentEditForm,
                          departmentId: nextDeptId,
                          programId: nextProgs[0]?.id || '',
                          assignedCourseIds: nextCourses[0] ? [nextCourses[0].id] : [],
                        });
                      }}
                      className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Academic Program</label>
                    <select
                      value={studentEditForm.programId}
                      onChange={(e) => setStudentEditForm({ ...studentEditForm, programId: e.target.value })}
                      className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                    >
                      {studentEditDeptPrograms.length > 0 ? (
                        studentEditDeptPrograms.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code} — {p.name}
                          </option>
                        ))
                      ) : (
                        <option value="">No programs in department</option>
                      )}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Semester</label>
                    <input
                      value={studentEditForm.semester}
                      onChange={(e) => setStudentEditForm({ ...studentEditForm, semester: e.target.value })}
                      className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Session</label>
                    <input
                      value={studentEditForm.session}
                      onChange={(e) => setStudentEditForm({ ...studentEditForm, session: e.target.value })}
                      className="w-full h-9 px-2.5 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Account Status</label>
                    <select
                      value={studentEditForm.status}
                      onChange={(e) =>
                        setStudentEditForm({ ...studentEditForm, status: e.target.value as 'active' | 'suspended' })
                      }
                      className="w-full h-9 px-2 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                    >
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                    Enrolled Course(s) in Selected Department
                  </label>
                  {studentEditDeptCourses.length > 0 ? (
                    <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
                      {studentEditDeptCourses.map((c) => {
                        const checked = studentEditForm.assignedCourseIds.includes(c.id);
                        return (
                          <label key={c.id} className="inline-flex items-center gap-1.5 text-xs bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 px-2 py-1 rounded">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setStudentEditForm((p) => ({
                                  ...p,
                                  assignedCourseIds: e.target.checked
                                    ? [...p.assignedCourseIds, c.id]
                                    : p.assignedCourseIds.filter((id) => id !== c.id),
                                }))
                              }
                            />
                            <span className="font-mono font-semibold">{c.code}</span>
                            <span className="text-[#64748B] dark:text-slate-400">· {c.title}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-[#64748B] dark:text-slate-400">No courses exist in this department.</p>
                  )}
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setEditingStudentUid(null)}
                    className="px-4 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer"
                  >
                    Save Student Changes
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // 6.5. INTAKES & REGISTRATIONS (Dedicated Applications & Approvals Section)
  if (activeTab === 'intakes') {
    const pendingCount = uniIntakes.filter((i) => i.status === 'pending').length;
    const infoReqCount = uniIntakes.filter((i) => i.status === 'info_requested').length;
    const approvedCount = uniIntakes.filter((i) => i.status === 'approved').length;
    const rejectedCount = uniIntakes.filter((i) => i.status === 'rejected').length;

    const filteredIntakes = uniIntakes.filter((item) => {
      const q = intakeSearch.toLowerCase();
      const matchesSearch =
        !q ||
        item.fullName.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        (item.academicCode || '').toLowerCase().includes(q) ||
        item.departmentName.toLowerCase().includes(q);
      const matchesStatus = intakeStatusFilter === 'ALL' || item.status === intakeStatusFilter;
      const matchesRole = intakeRoleFilter === 'ALL' || item.roleRequested === intakeRoleFilter;
      return matchesSearch && matchesStatus && matchesRole;
    });

    const viewedIntake = viewingIntakeId ? uniIntakes.find((i) => i.id === viewingIntakeId) || null : null;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Intakes &amp; Registrations</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Review, verify, and approve public student enrollment requests and faculty onboarding applications.
            </p>
          </div>
          <button
            onClick={() =>
              exportRowsToCsv(
                `${university.code.toLowerCase()}-intakes.csv`,
                ['ApplicantName', 'Email', 'Role', 'AcademicCode', 'Department', 'Status', 'SubmittedAt'],
                filteredIntakes.map((i) => [
                  i.fullName,
                  i.email,
                  i.roleRequested,
                  i.academicCode || '',
                  i.departmentName,
                  i.status,
                  i.createdAt,
                ]),
                { universityName: university.name, reportTitle: 'Admissions & Registration Intakes' }
              )
            }
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer self-start"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Intakes CSV</span>
          </button>
        </div>

        {/* Overview Metric Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 shadow-2xs">
            <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Total Applications</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-1">
              {uniIntakes.length}
            </div>
            <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">Across all roles</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 shadow-2xs">
            <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">Pending Review</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
              {pendingCount}
            </div>
            <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">Awaiting decision</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 shadow-2xs">
            <div className="text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400">Info Requested</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-1">
              {infoReqCount}
            </div>
            <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">Clarification asked</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 shadow-2xs">
            <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Approved</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
              {approvedCount}
            </div>
            <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">Accounts provisioned</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 shadow-2xs">
            <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">Rejected</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
              {rejectedCount}
            </div>
            <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">Declined intakes</div>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(
              [
                { id: 'ALL', label: `All (${uniIntakes.length})` },
                { id: 'pending', label: `Pending (${pendingCount})` },
                { id: 'info_requested', label: `Info Requested (${infoReqCount})` },
                { id: 'approved', label: `Approved (${approvedCount})` },
                { id: 'rejected', label: `Rejected (${rejectedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setIntakeStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  intakeStatusFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 shadow-xs'
                    : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2.5">
            <select
              value={intakeRoleFilter}
              onChange={(e) => setIntakeRoleFilter(e.target.value)}
              className="h-8 px-2.5 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-[#0F172A] dark:text-slate-100"
            >
              <option value="ALL">All Roles</option>
              <option value="student">Students Only</option>
              <option value="teacher">Teachers Only</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#64748B] dark:text-slate-400" />
              <input
                value={intakeSearch}
                onChange={(e) => setIntakeSearch(e.target.value)}
                placeholder="Search applicant, email, ID..."
                className="h-8 pl-8 pr-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg w-56"
              />
            </div>
          </div>
        </div>

        {/* Public Apply Applications Queue */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden shadow-2xs">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Public Apply Student &amp; Teacher Applications</h3>
            <span className="text-xs font-semibold text-[#64748B] dark:text-slate-400">{filteredIntakes.length} record(s)</span>
          </div>
          {intakeFeedback && (
            <div className="mx-4 mt-3 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs font-medium text-emerald-900 dark:text-emerald-200">
              {intakeFeedback}
            </div>
          )}
          <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
            {filteredIntakes.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#64748B] dark:text-slate-400">
                No applications match your selected filters.
              </div>
            ) : (
              filteredIntakes.map((item) => (
                <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-sm font-bold text-[#0F172A] dark:text-slate-100">{item.fullName}</span>
                      <span className="font-semibold text-[#4F46E5] dark:text-indigo-400">{item.roleRequested}</span>
                      <span className="text-[#64748B] dark:text-slate-400">· {item.academicCode}</span>
                    </div>
                    <div className="text-xs text-[#64748B] dark:text-slate-400">
                      {item.email} · {item.departmentName}
                    </div>
                    {item.statement && (
                      <p className="text-xs text-[#475569] dark:text-slate-300 leading-relaxed max-w-2xl">{item.statement}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setViewingIntakeId(item.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View</span>
                    </button>
                    {item.status === 'pending' || item.status === 'info_requested' ? (
                      <>
                        <button
                          disabled={intakeBusyId === item.id}
                          onClick={async () => {
                            if (intakeInFlightRef.current === item.id || intakeBusyId === item.id) return;
                            intakeInFlightRef.current = item.id;
                            setIntakeBusyId(item.id);
                            try {
                              const res = await onReviewIntake(item.id, 'approved');
                              if (res?.statusText) setIntakeFeedback(res.statusText);
                            } finally {
                              intakeInFlightRef.current = null;
                              setIntakeBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-sm transition-colors cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{intakeBusyId === item.id ? 'Approving...' : 'Approve'}</span>
                        </button>
                        <button
                          disabled={intakeBusyId === item.id}
                          onClick={async () => {
                            if (intakeInFlightRef.current === item.id || intakeBusyId === item.id) return;
                            intakeInFlightRef.current = item.id;
                            setIntakeBusyId(item.id);
                            try {
                              const res = await onReviewIntake(item.id, 'info_requested');
                              if (res?.statusText) setIntakeFeedback(res.statusText);
                            } finally {
                              intakeInFlightRef.current = null;
                              setIntakeBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/45 border border-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-2xs transition-colors cursor-pointer"
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                          <span>{intakeBusyId === item.id ? 'Working...' : 'Request Info'}</span>
                        </button>
                        <button
                          disabled={intakeBusyId === item.id}
                          onClick={async () => {
                            if (intakeInFlightRef.current === item.id || intakeBusyId === item.id) return;
                            intakeInFlightRef.current = item.id;
                            setIntakeBusyId(item.id);
                            try {
                              const res = await onReviewIntake(item.id, 'rejected');
                              if (res?.statusText) setIntakeFeedback(res.statusText);
                            } finally {
                              intakeInFlightRef.current = null;
                              setIntakeBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/45 border border-red-300 hover:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-2xs transition-colors cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>{intakeBusyId === item.id ? 'Rejecting...' : 'Reject'}</span>
                        </button>
                      </>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold ${
                          item.status === 'approved'
                            ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70'
                            : 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70'
                        }`}
                      >
                        {item.status === 'approved' ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                        <span className="capitalize">{item.status}</span>
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Public Application Details Modal */}
        {viewedIntake && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setViewingIntakeId(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-lg w-full overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Applicant Details</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    {viewedIntake.fullName} · {viewedIntake.roleRequested} application
                  </p>
                </div>
                <button
                  onClick={() => setViewingIntakeId(null)}
                  className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Applicant Name</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">{viewedIntake.fullName}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Requested Role</div>
                    <div className="font-mono font-semibold text-[#4F46E5] dark:text-indigo-400 mt-0.5">{viewedIntake.roleRequested}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Email Address</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5 break-all">{viewedIntake.email}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Academic / Registration Code</div>
                    <div className="font-mono text-[#0F172A] dark:text-slate-100 mt-0.5">{viewedIntake.academicCode || '—'}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Department</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">{viewedIntake.departmentName}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Status · Submitted</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {viewedIntake.status} · {viewedIntake.createdAt}
                    </div>
                  </div>
                </div>
                {viewedIntake.statement && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Applicant Statement</div>
                    <p className="text-[#0F172A] dark:text-slate-100 mt-1 leading-relaxed">{viewedIntake.statement}</p>
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                  {(viewedIntake.status === 'pending' || viewedIntake.status === 'info_requested') && (
                    <button
                      disabled={intakeBusyId === viewedIntake.id}
                      onClick={async () => {
                        if (intakeInFlightRef.current === viewedIntake.id || intakeBusyId === viewedIntake.id) return;
                        intakeInFlightRef.current = viewedIntake.id;
                        setIntakeBusyId(viewedIntake.id);
                        try {
                          const res = await onReviewIntake(viewedIntake.id, 'approved');
                          if (res?.statusText) setIntakeFeedback(res.statusText);
                          setViewingIntakeId(null);
                        } finally {
                          intakeInFlightRef.current = null;
                          setIntakeBusyId(null);
                        }
                      }}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                    >
                      {intakeBusyId === viewedIntake.id ? 'Approving & Emailing...' : 'Approve & Email Code'}
                    </button>
                  )}
                  <button
                    onClick={() => setViewingIntakeId(null)}
                    className="px-4 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 11. SETTINGS & PASSWORD SECURITY
  if (activeTab === 'settings') {
    const activeAdmin = activeSettingsAdmin;
    const adminEmail = currentUserEmail || activeAdmin?.email || university.officialEmail;
    const adminName = adminProfileForm.displayName || activeAdmin?.displayName || `${university.code} Administrator`;
    const isPtut =
      university.name.toLowerCase().includes('punjab') || university.code.toLowerCase().includes('ptut');
    const defaultLogoAsset = isPtut
      ? '/assets/aistudio/WhatsApp_Image_2026-12-17_at_11.29.50_AM_c02e8120.jpeg'
      : '/assets/aistudio/WhatsApp_Image_2026-12-17_at_11.29.50_AM__2__c96f6371.jpeg';
    const isDataUrlLogo =
      university.logoText?.startsWith('data:image') || university.logoText?.startsWith('http');
    const effectiveUniLogo =
      university.logoUrl === ''
        ? null
        : university.logoUrl || (isDataUrlLogo ? university.logoText : defaultLogoAsset);
    const adminInitials = adminName
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
    const lastRotatedStr = activeAdmin?.passwordLastChangedAt || activeAdmin?.createdAt || '2026-11-01';
    const computeNextExpiryLabel = () => {
      if (passwordExpiryDays === 0) return 'Never expires (disabled)';
      const parsed = Date.parse(lastRotatedStr);
      if (Number.isNaN(parsed)) return `Every ${passwordExpiryDays} days`;
      const nextDate = new Date(parsed + passwordExpiryDays * 86400000);
      return nextDate.toISOString().slice(0, 10);
    };

    const handleUniLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const scan = scanUploadedFileBuffer({
        fileName: file.name,
        mimeType: file.type || '',
        bytes,
        kind: 'image',
      });
      if (!scan.ok) {
        setSettingsFeedback({ section: 'uni', text: scan.summary });
        onShowToast?.(scan.summary, 'error', 'Unsafe File Blocked');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        if (!result) return;
        if (onUpdateUniversityProfile) {
          onUpdateUniversityProfile({ logoUrl: result });
        } else {
          onUpdateLogoText(result);
        }
        setSettingsFeedback({ section: 'uni', text: `Uploaded "${file.name}" as your university logo.` });
      };
      reader.readAsDataURL(file);
    };

    const handleAdminPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const scan = scanUploadedFileBuffer({
        fileName: file.name,
        mimeType: file.type || '',
        bytes,
        kind: 'image',
      });
      if (!scan.ok) {
        setSettingsFeedback({ section: 'admin', text: scan.summary });
        onShowToast?.(scan.summary, 'error', 'Unsafe File Blocked');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        if (!result) return;
        setAdminProfileForm((prev) => ({ ...prev, avatarUrl: result }));
        if (activeAdmin && onUpdateUser) {
          onUpdateUser(activeAdmin.uid, { avatarUrl: result });
        }
        setSettingsFeedback({ section: 'admin', text: 'Administrative profile photo updated.' });
      };
      reader.readAsDataURL(file);
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">University Admin Settings</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Configure institution profile, logo branding, your personal administrative identity, notification preferences, 2FA, password expiry, and email-verified password updates.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 text-xs font-semibold text-amber-800 dark:text-amber-300 self-start">
            <Shield className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>{plan.name} · {university.code}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* 1. EDITABLE UNIVERSITY PROFILE SETTINGS */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!uniProfileForm.name.trim() || !uniProfileForm.officialEmail.trim()) return;
              onUpdateUniversityProfile?.({
                name: uniProfileForm.name.trim(),
                officialEmail: uniProfileForm.officialEmail.trim(),
                website: uniProfileForm.website.trim(),
                location: uniProfileForm.location.trim(),
              });
              setSettingsFeedback({ section: 'uni', text: 'University profile information saved.' });
            }}
            className="xl:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#0F172A] dark:text-slate-100">University Profile Settings</h2>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">Basic institutional information and sidebar emblem controls.</p>
                </div>
              </div>
              <span className="text-[11px] font-mono font-semibold text-[#64748B] dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 px-2.5 py-1 rounded-md">
                {university.code}
              </span>
            </div>

            {settingsFeedback?.section === 'uni' && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{settingsFeedback.text}</span>
              </div>
            )}

            {/* University Logo Preview & Upload / Change / Remove Controls */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                {sanitizeSafeImageSrc(effectiveUniLogo) ? (
                  <img
                    src={sanitizeSafeImageSrc(effectiveUniLogo)}
                    alt={university.name}
                    className="w-16 h-16 rounded-xl object-cover border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 shadow-2xs"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-amber-600 text-white font-mono font-bold text-lg flex items-center justify-center shrink-0 shadow-2xs">
                    {university.code.slice(0, 4)}
                  </div>
                )}
                <div className="text-xs">
                  <div className="font-bold text-[#0F172A] dark:text-slate-100">University Logo</div>
                  <div className="text-[#64748B] dark:text-slate-400 mt-0.5">
                    {effectiveUniLogo
                      ? 'Active emblem displayed in tenant sidebar & official PDF reports.'
                      : 'No logo uploaded — showing university monogram fallback.'}
                  </div>
                </div>
              </div>

              <input
                ref={uniLogoFileRef}
                type="file"
                accept="image/*"
                onChange={handleUniLogoUpload}
                className="hidden"
              />

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => uniLogoFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-2xs cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Logo</span>
                </button>
                <button
                  type="button"
                  onClick={() => uniLogoFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg shadow-2xs cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                  <span>Change Logo</span>
                </button>
                <button
                  type="button"
                  disabled={!effectiveUniLogo}
                  onClick={() => {
                    onUpdateUniversityProfile?.({ logoUrl: '' });
                    setSettingsFeedback({ section: 'uni', text: 'University logo removed.' });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 hover:bg-red-100 disabled:opacity-40 rounded-lg shadow-2xs cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove Logo</span>
                </button>
              </div>
            </div>

            {/* Basic Information Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">University Name</label>
                <input
                  required
                  type="text"
                  value={uniProfileForm.name}
                  onChange={(e) => setUniProfileForm({ ...uniProfileForm, name: e.target.value })}
                  className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Official Email</label>
                <div className="relative">
                  <Mail className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="email"
                    value={uniProfileForm.officialEmail}
                    onChange={(e) => setUniProfileForm({ ...uniProfileForm, officialEmail: e.target.value })}
                    className="w-full h-9 pl-8 pr-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Website</label>
                <div className="relative">
                  <Globe className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={uniProfileForm.website}
                    onChange={(e) => setUniProfileForm({ ...uniProfileForm, website: e.target.value })}
                    placeholder="https://university.edu"
                    className="w-full h-9 pl-8 pr-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Campus Address / Location</label>
                <div className="relative">
                  <MapPin className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={uniProfileForm.location}
                    onChange={(e) => setUniProfileForm({ ...uniProfileForm, location: e.target.value })}
                    placeholder="Campus street address, city, country"
                    className="w-full h-9 pl-8 pr-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-2xs cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save University Profile</span>
              </button>
            </div>
          </form>

          {/* 3. PLATFORM-MANAGED GEMINI AI GATEWAY STATUS & TEST */}
          <div className="xl:col-span-12 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 text-[#4F46E5] dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Cpu className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Platform Gemini AI Gateway</h2>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    AI credentials are stored and verified securely on the server—no raw API keys are exposed or stored in your browser.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={testingApiKey}
                onClick={async () => {
                  setTestingApiKey(true);
                  setApiKeyTestResult(null);
                  try {
                    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
                    const res = await fetch('/api/admin/test-gemini', {
                      method: 'POST',
                      headers,
                      body: JSON.stringify({ model: aiPolicy.model || 'gemini-4-hydrogen' }),
                    });
                    const data = await res.json();
                    if (res.ok && data.ok) {
                      setApiKeyTestResult({ ok: true, detail: `Connected successfully in ${data.latencyMs}ms (${data.model})` });
                    } else {
                      setApiKeyTestResult({ ok: false, detail: data.error || 'Connection test failed.' });
                    }
                  } catch (err) {
                    setApiKeyTestResult({ ok: false, detail: err instanceof Error ? err.message : 'Network error' });
                  } finally {
                    setTestingApiKey(false);
                  }
                }}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-50 rounded-lg cursor-pointer shrink-0"
              >
                {testingApiKey ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Cpu className="w-3.5 h-3.5" />}
                <span>{testingApiKey ? 'Testing...' : 'Test AI Connection'}</span>
              </button>
            </div>

            {apiKeyTestResult && (
              <div className={`p-3 rounded-lg text-xs ${apiKeyTestResult.ok ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/70' : 'bg-red-50 dark:bg-red-950/45 text-red-900 dark:text-red-200 border border-red-200 dark:border-red-800/70'}`}>
                {apiKeyTestResult.detail}
              </div>
            )}
          </div>

          {/* 2. ADMINISTRATIVE PROFILE & CHOOSE PROFILE PHOTO CARD */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!activeAdmin || !onUpdateUser) return;
              onUpdateUser(activeAdmin.uid, {
                displayName: adminProfileForm.displayName.trim() || activeAdmin.displayName,
                email: adminProfileForm.email.trim() || activeAdmin.email,
                phone: adminProfileForm.phone.trim(),
                bio: adminProfileForm.bio.trim(),
                avatarUrl: adminProfileForm.avatarUrl,
              });
              setSettingsFeedback({ section: 'admin', text: 'Administrative profile saved successfully.' });
            }}
            className="xl:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2.5 pb-3 border-b border-[#E2E8F0] dark:border-slate-800">
              <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 text-[#4F46E5] dark:text-indigo-400 flex items-center justify-center shrink-0">
                <User className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Administrative Profile</h2>
                <p className="text-xs text-[#64748B] dark:text-slate-400">Personal administrator details &amp; profile avatar.</p>
              </div>
            </div>

            {settingsFeedback?.section === 'admin' && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{settingsFeedback.text}</span>
              </div>
            )}

            {/* Choose Profile Photo Card */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-3.5">
                {sanitizeSafeImageSrc(adminProfileForm.avatarUrl) ? (
                  <img
                    src={sanitizeSafeImageSrc(adminProfileForm.avatarUrl)}
                    alt={adminName}
                    className="w-16 h-16 rounded-2xl object-cover border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 shadow-2xs"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white font-bold text-lg flex items-center justify-center shrink-0 shadow-2xs">
                    {adminInitials || 'UA'}
                  </div>
                )}
                <div className="text-xs min-w-0">
                  <div className="font-bold text-[#0F172A] dark:text-slate-100">Choose Profile Photo</div>
                  <div className="text-[#64748B] dark:text-slate-400 mt-0.5">
                    PNG, JPG or WEBP avatar shown on administrative logs &amp; profile badges.
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <input
                      ref={adminPhotoFileRef}
                      type="file"
                      accept="image/*"
                      onChange={handleAdminPhotoUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => adminPhotoFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs cursor-pointer"
                    >
                      <Camera className="w-3 h-3" />
                      <span>{adminProfileForm.avatarUrl ? 'Change Photo' : 'Upload Photo'}</span>
                    </button>
                    {adminProfileForm.avatarUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setAdminProfileForm((prev) => ({ ...prev, avatarUrl: '' }));
                          if (activeAdmin && onUpdateUser) {
                            onUpdateUser(activeAdmin.uid, { avatarUrl: '' });
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 hover:bg-red-100 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Admin Full Name</label>
                <input
                  required
                  type="text"
                  value={adminProfileForm.displayName}
                  onChange={(e) => setAdminProfileForm({ ...adminProfileForm, displayName: e.target.value })}
                  className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Admin Email</label>
                  <input
                    required
                    type="email"
                    value={adminProfileForm.email}
                    onChange={(e) => setAdminProfileForm({ ...adminProfileForm, email: e.target.value })}
                    className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Phone Number</label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={adminProfileForm.phone}
                      onChange={(e) => setAdminProfileForm({ ...adminProfileForm, phone: e.target.value })}
                      placeholder="+92 300 0000000"
                      className="w-full h-9 pl-8 pr-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Bio / Administrative Notes</label>
                <textarea
                  rows={3}
                  value={adminProfileForm.bio}
                  onChange={(e) => setAdminProfileForm({ ...adminProfileForm, bio: e.target.value })}
                  placeholder="Brief bio, office hours, or delegation responsibilities..."
                  className="w-full p-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>

            <div className="pt-1 flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-2xs cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Admin Profile</span>
              </button>
            </div>
          </form>
        </div>

        {/* 3. ACCOUNT & PREFERENCES */}
        <div className="space-y-4">
          <div>
            <h2 className="text-lg font-bold text-[#0F172A] dark:text-slate-100">Account &amp; Preferences</h2>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              Manage administrative alerts, two-factor authentication, periodic password rotation policies, and verified password updates.
            </p>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Notification Preferences Card */}
            <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs">
              <div className="flex items-center gap-2.5 pb-3 border-b border-[#E2E8F0] dark:border-slate-800">
                <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Notification Preferences</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">Choose which institutional events trigger alerts.</p>
                </div>
              </div>

              {settingsFeedback?.section === 'prefs' && (
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{settingsFeedback.text}</span>
                </div>
              )}

              <div className="space-y-2.5">
                {[
                  {
                    key: 'intakeAlerts' as const,
                    title: 'Intakes & Registration Approvals',
                    desc: 'Email & workspace alerts for new student or teacher applications.',
                  },
                  {
                    key: 'quotaAlerts' as const,
                    title: 'AI Usage & Daily Quota Warnings',
                    desc: 'Alert when institutional or course AI credits cross 80% capacity.',
                  },
                  {
                    key: 'assessmentAlerts' as const,
                    title: 'Assessment & Proctoring Monitor',
                    desc: 'Notifications when live exams launch or anomalies are flagged.',
                  },
                  {
                    key: 'billingReminders' as const,
                    title: 'Subscription & Invoice Notices',
                    desc: 'Renewal reminders and Stripe payment settlement confirmations.',
                  },
                  {
                    key: 'securityDigests' as const,
                    title: 'Administrative Audit Log Digests',
                    desc: 'Weekly digest of delegated admin role and roster updates.',
                  },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-start justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 hover:border-amber-300 cursor-pointer transition-colors"
                  >
                    <div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100">{item.title}</div>
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">{item.desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={notifPrefsForm[item.key]}
                      onChange={(e) => setNotifPrefsForm({ ...notifPrefsForm, [item.key]: e.target.checked })}
                      className="mt-1 h-4 w-4 accent-amber-600 cursor-pointer"
                    />
                  </label>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (activeAdmin && onUpdateUser) {
                    onUpdateUser(activeAdmin.uid, { notificationPrefs: notifPrefsForm });
                  }
                  setSettingsFeedback({ section: 'prefs', text: 'Notification preferences saved.' });
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-2xs cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Notification Preferences</span>
              </button>
            </div>

            {/* Profile & Security Card (2FA Toggle, Periodic Password Expiry, Change Password with Confirmation Email) */}
            <div className="xl:col-span-7 space-y-5">
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Profile &amp; Security</h3>
                      <p className="text-xs text-[#64748B] dark:text-slate-400">Account hardening, 2FA verification, and periodic password rotation.</p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                      twoFactorEnabled
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {twoFactorEnabled ? '2FA Protected' : '2FA Disabled'}
                  </span>
                </div>

                {settingsFeedback?.section === 'security' && (
                  <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                    <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>{settingsFeedback.text}</span>
                  </div>
                )}

                {/* Active Account Summary Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                  <div>
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Signed-In Admin</div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5 truncate">{adminName}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Account Email</div>
                    <div className="font-mono text-[#0F172A] dark:text-slate-100 mt-0.5 truncate">{adminEmail}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400">Role Authority</div>
                    <div className="font-semibold text-amber-700 dark:text-amber-400 mt-0.5">
                      {activeAdmin?.isInitialUniversityAdmin ? 'Initial University Admin' : 'Delegated Admin'}
                    </div>
                  </div>
                </div>

                {/* 2FA Toggle Row */}
                <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-[#4F46E5] dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="font-bold text-[#0F172A] dark:text-slate-100">Two-Factor Authentication (2FA)</div>
                      <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                        Require a 6-digit verification code via authenticator or institutional email on every sign-in.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={twoFactorEnabled}
                    onClick={() => {
                      const next = !twoFactorEnabled;
                      setTwoFactorEnabled(next);
                      if (activeAdmin && onUpdateUser) {
                        onUpdateUser(activeAdmin.uid, { twoFactorEnabled: next });
                      }
                      setSettingsFeedback({
                        section: 'security',
                        text: next
                          ? 'Two-Factor Authentication (2FA) enabled for your admin account.'
                          : 'Two-Factor Authentication (2FA) disabled.',
                      });
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                      twoFactorEnabled ? 'bg-emerald-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white dark:bg-slate-900 shadow transition duration-200 ${
                        twoFactorEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Periodic Password Expiry Control */}
                <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/45 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                        <Lock className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-bold text-[#0F172A] dark:text-slate-100">Periodic Password Expiry Policy</div>
                        <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                          Automatically prompt for password rotation and email re-verification on a recurring schedule.
                        </p>
                      </div>
                    </div>
                    <select
                      value={passwordExpiryDays}
                      onChange={(e) => {
                        const days = Number(e.target.value) as 0 | 30 | 60 | 90 | 180;
                        setPasswordExpiryDays(days);
                        if (activeAdmin && onUpdateUser) {
                          onUpdateUser(activeAdmin.uid, { passwordExpiryDays: days });
                        }
                        setSettingsFeedback({
                          section: 'security',
                          text:
                            days === 0
                              ? 'Password expiry policy set to Never Expire.'
                              : `Password expiry policy updated to every ${days} days.`,
                        });
                      }}
                      className="h-9 px-3 text-xs font-semibold bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg shrink-0"
                    >
                      <option value={30}>Every 30 Days</option>
                      <option value={60}>Every 60 Days</option>
                      <option value={90}>Every 90 Days (Recommended)</option>
                      <option value={180}>Every 180 Days</option>
                      <option value={0}>Never Expire</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F1F5F9] dark:border-slate-800/80 text-[11px] text-[#64748B] dark:text-slate-400">
                    <span>
                      Last Rotated: <strong className="font-mono text-[#0F172A] dark:text-slate-100">{lastRotatedStr}</strong>
                    </span>
                    <span>
                      Next Required Rotation:{' '}
                      <strong className="font-mono text-amber-700 dark:text-amber-400">{computeNextExpiryLabel()}</strong>
                    </span>
                  </div>
                </div>
              </div>

              {/* Change Password Space with Confirmation Email Button */}
              <ChangePasswordCard
                userEmail={adminEmail}
                displayName={adminName}
                role="university_admin"
                universityId={university.id}
                accentButtonClass="bg-amber-600 hover:bg-amber-700"
                onRecordEmailLog={onRecordEmailLog}
                onShowToast={onShowToast}
              />

              <DeviceSecurityCard
                userEmail={adminEmail}
                displayName={adminName}
                onRecordEmailLog={onRecordEmailLog}
                onShowToast={onShowToast}
              />

              {onSignOut && (
                <div className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/70 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-[#0F172A] dark:text-slate-100">Sign Out of Account</h3>
                    <p className="text-xs text-[#64748B] dark:text-slate-400">
                      Unlike the top <strong>Log Out</strong> button, <strong>Sign Out</strong> sends a confirmation email
                      the next time you sign in (no invitation code or access token required).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 12. ADMINS (Hard Cap: 5)
  const viewedAdmin = viewingAdminUid ? allUniAdmins.find((a) => a.uid === viewingAdminUid) || null : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Delegated University Admins (Max 5)</h1>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          One initial University Admin plus up to four additional delegated admins (5 active accounts maximum).
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (adminInFlightRef.current || adminBusy) return;
            adminInFlightRef.current = true;
            setAdminBusy(true);
            setAdminFeedback(null);
            try {
              const res = await onCreateAdditionalAdmin(adminForm.displayName.trim(), adminForm.email.trim());
              if (res.ok) {
                setAdminFeedback({ type: 'ok', text: 'Additional University Admin provisioned and activation email dispatched.' });
                setAdminForm({ displayName: '', email: '' });
              } else {
                setAdminFeedback({ type: 'err', text: res.error || 'Admin seat limit reached.' });
              }
            } finally {
              adminInFlightRef.current = false;
              setAdminBusy(false);
            }
          }}
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Add University Admin</h3>
            <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400">{uniAdmins.length} / 5 active</span>
          </div>

          {adminFeedback && (
            <div
              className={`p-3 rounded-lg text-xs border ${
                adminFeedback.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/45 border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-300'
              }`}
            >
              {adminFeedback.text}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Admin Full Name *</label>
            <input
              required
              placeholder="e.g. Dr. Kamran Raza"
              value={adminForm.displayName}
              onChange={(e) => setAdminForm({ ...adminForm, displayName: e.target.value })}
              className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Admin Email Address *</label>
            <input
              required
              type="email"
              placeholder="admin@university.edu"
              value={adminForm.email}
              onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
              className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
          </div>

          <button
            type="submit"
            disabled={remainingAdminSeats === 0 || adminBusy}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 disabled:opacity-60 disabled:cursor-not-allowed rounded-lg cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>
              {adminBusy
                ? 'Provisioning Admin & Sending Email...'
                : remainingAdminSeats > 0
                ? `Create Admin (${remainingAdminSeats} seat${remainingAdminSeats > 1 ? 's' : ''} left)`
                : '5-Admin Hard Limit Reached'}
            </span>
          </button>
        </form>

        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Admins for {university.code}</h3>
              </div>
              <span className="font-mono text-xs text-[#64748B] dark:text-slate-400">
                {uniAdmins.length}/5 active · {remainingAdminSeats} seat{remainingAdminSeats === 1 ? '' : 's'} left
              </span>
            </div>
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {allUniAdmins.map((adm) => {
                const isSuspended = adm.status !== 'active';
                const canInitialManage =
                  Boolean(onToggleAdminStatus) &&
                  Boolean(currentAdminRecord?.isInitialUniversityAdmin) &&
                  !adm.isInitialUniversityAdmin &&
                  (adm.email || '').toLowerCase() !== (currentUserEmail || '').toLowerCase();
                return (
                  <div key={adm.uid} className="py-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className={`font-semibold truncate ${isSuspended ? 'text-[#64748B] dark:text-slate-400 line-through' : 'text-[#0F172A] dark:text-slate-100'}`}>
                        {adm.displayName}{' '}
                        {adm.isInitialUniversityAdmin && (
                          <span className="font-mono text-[11px] text-amber-700 dark:text-amber-400">(Initial Admin)</span>
                        )}
                      </div>
                      <div className="text-[#64748B] dark:text-slate-400 truncate">{adm.email}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={
                          isSuspended
                            ? 'font-semibold text-red-600 dark:text-red-400'
                            : 'font-semibold text-emerald-700 dark:text-emerald-400'
                        }
                      >
                        {isSuspended ? 'Deactivated' : 'active'}
                      </span>
                      {canInitialManage && (
                        <button
                          type="button"
                          disabled={isSuspended && remainingAdminSeats === 0}
                          onClick={() => void onToggleAdminStatus?.(adm.uid)}
                          aria-label={`${isSuspended ? 'Reactivate' : 'Deactivate'} admin ${adm.email}`}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                            isSuspended
                              ? 'text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100'
                              : 'text-red-700 dark:text-red-400 border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/45 hover:bg-red-100'
                          }`}
                        >
                          {isSuspended ? 'Reactivate' : 'Deactivate'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setViewingAdminUid(adm.uid)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Admin Details Modal */}
      {viewedAdmin && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingAdminUid(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-md w-full overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">{viewedAdmin.displayName}</h3>
                <p className="text-xs text-[#64748B] dark:text-slate-400">University Administrator Account</p>
              </div>
              <button
                onClick={() => setViewingAdminUid(null)}
                className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                  <div className="text-[11px] text-[#64748B] dark:text-slate-400">Email Address</div>
                  <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5 break-all">{viewedAdmin.email}</div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                  <div className="text-[11px] text-[#64748B] dark:text-slate-400">Admin Type</div>
                  <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-0.5">
                    {viewedAdmin.isInitialUniversityAdmin ? 'Initial University Admin' : 'Delegated Admin'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                  <div className="text-[11px] text-[#64748B] dark:text-slate-400">Account Status</div>
                  <div className={`font-semibold mt-0.5 ${viewedAdmin.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                    {viewedAdmin.status === 'active' ? 'active' : 'Deactivated'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                  <div className="text-[11px] text-[#64748B] dark:text-slate-400">Provisioned On</div>
                  <div className="font-mono text-[#0F172A] dark:text-slate-100 mt-0.5">{viewedAdmin.createdAt || '—'}</div>
                </div>
              </div>
              <div className="flex justify-end pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                <button
                  onClick={() => setViewingAdminUid(null)}
                  className="px-4 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
