export type UserRole = 'super_admin' | 'university_admin' | 'teacher' | 'student';

export type PlanId = 'plan_management' | 'plan_study_hub' | 'plan_all_inclusive' | 'plan_custom';

export interface CustomPlanConfig {
  priceAmount: number;
  cadenceLabel: string;
  maxTeachers: number;
  maxStudents: number;
  dailyAiRunsLimit: number;
  includesStudyHub: boolean;
  includesTeacherAISuite: boolean;
}

export interface SubscriptionPlan {
  id: PlanId;
  name: string;
  targetAudience: string;
  priceAmount: number;
  currencyCode: string;
  cadenceLabel: string;
  currencyNote: string;
  includesManagement: boolean;
  includesStudyHub: boolean;
  includesTeacherAISuite: boolean;
  isCustom?: boolean;
  maxAdmins: number;
  maxTeachers: number;
  maxStudents: number;
  dailyAiRunsLimit: number;
  summary: string;
  features: string[];
}

export const PLAN_CATALOG: Record<PlanId, SubscriptionPlan> = {
  plan_management: {
    id: 'plan_management',
    name: 'University Management',
    targetAudience: 'For institutions digitizing academic structures & records',
    priceAmount: 99,
    currencyCode: 'USD',
    cadenceLabel: 'per month',
    currencyNote: 'Billed in USD ($) via Stripe Checkout',
    includesManagement: true,
    includesStudyHub: false,
    includesTeacherAISuite: false,
    maxAdmins: 5,
    maxTeachers: 25,
    maxStudents: 500,
    dailyAiRunsLimit: 0,
    summary: 'Full University Management portal, departments, courses, faculty & student memberships.',
    features: [
      'Up to 5 active University Admin accounts',
      'Up to 25 faculty & 500 student seats included',
      'Departments, programs, courses & enrollment roster',
      'Teacher & Student application intake approvals',
      'Excludes Student Self-Practice & Study Hub',
      'Excludes Teacher AI Assessment & Exam Suite',
    ],
  },
  plan_study_hub: {
    id: 'plan_study_hub',
    name: 'Management + Student Study Hub',
    targetAudience: 'For institutions boosting student mastery & exam readiness',
    priceAmount: 199,
    currencyCode: 'USD',
    cadenceLabel: 'per semester',
    currencyNote: 'Billed in USD ($) via Stripe Checkout',
    includesManagement: true,
    includesStudyHub: true,
    includesTeacherAISuite: false,
    maxAdmins: 5,
    maxTeachers: 75,
    maxStudents: 2000,
    dailyAiRunsLimit: 1200,
    summary: 'Complete University Management plus the AI-powered Student Self-Practice & Study Hub.',
    features: [
      'Everything in University Management',
      'Up to 75 faculty & 2,000 student seats · 1,200 AI runs/day',
      'Shared lecture materials & sequential 75% module unlocking',
      'AI Notes/Summaries with PDF export & active-recall Flashcards',
      'Grounded Ask AI Tutor & unlimited retakeable practice quizzes',
      'Excludes Teacher AI Assessment & Exam Suite',
    ],
  },
  plan_all_inclusive: {
    id: 'plan_all_inclusive',
    name: 'All-Inclusive Suite',
    targetAudience: 'For universities deploying campus-wide AI teaching & learning',
    priceAmount: 499,
    currencyCode: 'USD',
    cadenceLabel: 'per year',
    currencyNote: 'Billed in USD ($) via Stripe Checkout',
    includesManagement: true,
    includesStudyHub: true,
    includesTeacherAISuite: true,
    maxAdmins: 5,
    maxTeachers: 250,
    maxStudents: 5000,
    dailyAiRunsLimit: 2500,
    summary: 'Complete University Management, Student Study Hub, and Teacher AI Assessment & Exam Suite.',
    features: [
      'Everything in Management + Student Study Hub',
      'Up to 250 faculty & 5,000 student seats · 2,500 AI runs/day',
      'Gemini AI Question Generator (MCQ, Short Answer, Coding)',
      'Bloom Taxonomy & Difficulty targeting with answer keys',
      'Word (.docx) & PDF assessment exports',
      'Official proctored exams, grading & result release controls',
    ],
  },
  plan_custom: {
    id: 'plan_custom',
    name: 'Custom Enterprise',
    targetAudience: 'For large universities needing tailored seats, AI quotas & dedicated SLA',
    priceAmount: 999,
    currencyCode: 'USD',
    cadenceLabel: 'custom / year',
    currencyNote: 'Custom institutional pricing in USD ($) via Stripe or invoice',
    includesManagement: true,
    includesStudyHub: true,
    includesTeacherAISuite: true,
    isCustom: true,
    maxAdmins: 5,
    maxTeachers: 500,
    maxStudents: 15000,
    dailyAiRunsLimit: 10000,
    summary: 'Tailored faculty & student seat caps, custom daily AI run allowance, and full platform suite.',
    features: [
      'Everything in All-Inclusive Suite',
      'Custom faculty & student seat limits (e.g. 500+ / 15,000+)',
      'Custom daily AI run allowance (10,000+ AI runs/day)',
      'Super Admin configurable quotas & custom Stripe checkout',
      'Priority institutional onboarding & SLA support',
    ],
  },
};

export function resolveUniversityPlan(
  uni: Pick<University, 'subscriptionTier' | 'customPlanConfig'>
): SubscriptionPlan {
  const base = PLAN_CATALOG[uni.subscriptionTier] || PLAN_CATALOG.plan_management;
  if (uni.subscriptionTier !== 'plan_custom' || !uni.customPlanConfig) {
    return base;
  }
  const c = uni.customPlanConfig;
  return {
    ...base,
    priceAmount: c.priceAmount,
    cadenceLabel: c.cadenceLabel || base.cadenceLabel,
    maxTeachers: c.maxTeachers,
    maxStudents: c.maxStudents,
    dailyAiRunsLimit: c.dailyAiRunsLimit,
    includesStudyHub: c.includesStudyHub,
    includesTeacherAISuite: c.includesTeacherAISuite,
  };
}

export function resolveUserDailyAiLimit(
  user: { role: UserProfile['role']; dailyAiLimitOverride?: number },
  uni: Pick<University, 'studentDailyAiLimit' | 'facultyDailyAiLimit'>
): number {
  if (typeof user.dailyAiLimitOverride === 'number' && Number.isFinite(user.dailyAiLimitOverride)) {
    return Math.max(0, Math.round(user.dailyAiLimitOverride));
  }
  if (user.role === 'student') {
    return typeof uni.studentDailyAiLimit === 'number' && Number.isFinite(uni.studentDailyAiLimit)
      ? Math.max(0, Math.round(uni.studentDailyAiLimit))
      : 20;
  }
  if (user.role === 'teacher') {
    return typeof uni.facultyDailyAiLimit === 'number' && Number.isFinite(uni.facultyDailyAiLimit)
      ? Math.max(0, Math.round(uni.facultyDailyAiLimit))
      : 60;
  }
  return 0;
}

export interface University {
  id: string;
  name: string;
  code: string;
  officialEmail: string;
  website: string;
  location: string;
  logoText: string;
  logoUrl?: string;
  status: 'pending' | 'active' | 'suspended';
  suspensionReason?: string;
  subscriptionTier: PlanId;
  subscriptionStatus: 'active' | 'expiring_soon' | 'expired' | 'suspended';
  customPlanConfig?: CustomPlanConfig;
  startDate: string;
  endDate: string;
  activeAdminCount: number;
  aiDailyQuota: number;
  aiRequestsToday: number;
  studentDailyAiLimit?: number;
  facultyDailyAiLimit?: number;
  departmentCount?: number;
  programCount?: number;
  courseCount?: number;
  teacherCount?: number;
  studentCount?: number;
  createdAt: string;
  charterPdfUrl?: string;
  charterPdfName?: string;
  charterPdfSize?: number;
  gradeScale?: GradeScaleBand[];
  gradeScaleFileName?: string;
  gradeScaleUpdatedAt?: string;
}

export interface GradeScaleBand {
  grade: string;
  minPercent: number;
  maxPercent: number;
  gpa?: number;
  gradePoint?: number;
  remarks?: string;
}

export interface DepartmentAccessRequest {
  id: string;
  departmentId: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface DeviceSessionRecord {
  deviceId: string;
  browser: string;
  os: string;
  deviceLabel: string;
  ip: string;
  confirmed: boolean;
  revoked: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
  confirmationEmailStatus?: 'sent' | 'queued' | 'failed' | 'not_sent';
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  universityId: string;
  departmentId?: string;
  allowedDepartmentIds?: string[];
  pendingDepartmentRequests?: DepartmentAccessRequest[];
  programId?: string;
  academicId?: string;
  designation?: string;
  phone?: string;
  bio?: string;
  avatarUrl?: string;
  twoFactorEnabled?: boolean;
  passwordExpiryDays?: 0 | 30 | 60 | 90 | 180;
  passwordLastChangedAt?: string;
  notificationPrefs?: {
    intakeAlerts: boolean;
    quotaAlerts: boolean;
    assessmentAlerts: boolean;
    billingReminders: boolean;
    securityDigests: boolean;
  };
  semester?: string;
  session?: string;
  isInitialUniversityAdmin?: boolean;
  status: 'active' | 'suspended' | 'pending';
  activationStatus?: 'pending' | 'active' | 'revoked';
  activationExpiresAt?: string;
  activationTokenMask?: string;
  assignedCourseIds?: string[];
  permissions?: string[];
  dailyAiLimitOverride?: number;
  lastLogin?: string;
  createdAt: string;
  charterPdfUrl?: string;
  charterPdfName?: string;
  charterPdfSize?: number;
}

export type UniversityApplicationStatus =
  | 'Pending'
  | 'Under Review'
  | 'Needs More Information'
  | 'Approved'
  | 'Rejected';

export interface UniversityApplication {
  id: string;
  universityName: string;
  officialEmail: string;
  website: string;
  location: string;
  contactName: string;
  proposedDomain: string;
  evidenceSummary: string;
  requestedPlan: PlanId;
  status: UniversityApplicationStatus;
  reviewNotes: string;
  submittedByUid: string;
  createdAt: string;
  charterPdfUrl?: string;
  charterPdfName?: string;
  charterPdfSize?: number;
}

export interface ApplicantIntake {
  id: string;
  fullName: string;
  email: string;
  roleRequested: 'student' | 'teacher';
  universityId: string;
  departmentName: string;
  academicCode: string;
  statement: string;
  status: 'pending' | 'approved' | 'rejected' | 'info_requested';
  submittedByUid: string;
  createdAt: string;
}

export interface Department {
  id: string;
  universityId: string;
  name: string;
  code: string;
  description?: string;
  headName: string;
  programCount: number;
  status: 'active' | 'inactive';
}

export interface Program {
  id: string;
  universityId: string;
  departmentId: string;
  name: string;
  code: string;
  degreeType: 'BS' | 'MS' | 'PhD' | 'Diploma';
  durationYears: number;
  coordinatorName: string;
  description?: string;
  studentCount: number;
  status: 'active' | 'inactive';
}

export interface Course {
  id: string;
  universityId: string;
  departmentId: string;
  programId?: string;
  code: string;
  title: string;
  creditHours: number;
  semester: string;
  session: string;
  description?: string;
  teacherUid: string;
  teacherName: string;
  studentCount: number;
  status: 'open' | 'closed';
}

export interface TeacherInvitation {
  id: string;
  universityId: string;
  teacherName: string;
  email: string;
  facultyCode: string;
  departmentId: string;
  allowedDepartmentIds?: string[];
  designation: string;
  assignedCourseIds: string[];
  code?: string;
  codeMask?: string;
  codeHash?: string;
  resendCount?: number;
  expiryHours: 1 | 5 | 24;
  expiresAt: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  createdAt: string;
}

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  hint?: string;
  explanation?: string;
  sourceRef?: string;
  status?: 'draft' | 'approved' | 'archived';
  isPersonal?: boolean;
}

export interface CourseModule {
  id: string;
  universityId: string;
  courseId: string;
  orderIndex: number;
  title: string;
  description: string;
  learningObjectives?: string;
  passThreshold: number;
  status?: 'draft' | 'published' | 'archived';
  aiSummary: string;
  flashcards: FlashcardItem[];
  createdByUid?: string;
  updatedAt?: string;
}

export interface LectureMaterialFigure {
  id: string;
  slideNumber?: number;
  pageNumber?: number;
  caption: string;
  dataUrl: string;
}

export interface LectureMaterial {
  id: string;
  universityId: string;
  courseId: string;
  moduleId: string;
  moduleIds?: string[];
  folder?: string;
  topic?: string;
  title: string;
  fileType: 'PDF' | 'DOCX' | 'SLIDES' | 'NOTES';
  fileSizeLabel?: string;
  processingStatus?: 'ready' | 'processing' | 'failed';
  contentText: string;
  visibility: 'private' | 'shared';
  visibilityChangedBy?: string;
  visibilityChangedAt?: string;
  version: number;
  uploadedByUid: string;
  uploaderName?: string;
  updatedAt: string;
  sourceType?: 'local' | 'lecture_materials' | 'drive';
  driveUrl?: string;
  fileName?: string;
  fileDataUrl?: string;
  figures?: LectureMaterialFigure[];
}

export interface SavedStudentSummary {
  id: string;
  studentUid: string;
  courseId: string;
  moduleId: string;
  title: string;
  content: string;
  simplerLanguage: boolean;
  sourceSnapshotDate: string;
  savedAt: string;
}

export type QuestionType = 'mcq' | 'short_answer' | 'coding';
export type DifficultyLevel = 'easy' | 'medium' | 'hard';
export type BloomLevel = 'Remember' | 'Understand' | 'Apply' | 'Analyze' | 'Evaluate' | 'Create';

export interface QuestionItem {
  id: string;
  universityId: string;
  courseId: string;
  moduleId: string;
  topic?: string;
  type: QuestionType;
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  rubric?: string;
  codeTestCases?: string;
  marks?: number;
  poolScope?: 'practice' | 'official' | 'both';
  status?: 'draft' | 'approved' | 'archived';
  updatedAt?: string;
  difficulty: DifficultyLevel;
  bloomLevel: BloomLevel;
  source: 'ai_gemini' | 'manual';
  createdByUid: string;
}

export interface Assessment {
  id: string;
  universityId: string;
  courseId: string;
  title: string;
  assessmentType?: 'quiz' | 'midterm' | 'final' | 'assignment';
  instructions?: string;
  assignedGroup?: string;
  mode: 'official';
  totalMarks?: number;
  timeLimitMinutes: number;
  startTime?: string;
  proctoringEnabled: boolean;
  allowQuestionNavigation?: boolean;
  allowReopen?: boolean;
  resultsReleased: boolean;
  showAnswerKeyOnRelease?: boolean;
  showFeedbackOnRelease?: boolean;
  quotaConsumed?: boolean;
  questionIds: string[];
  attachedMaterialIds?: string[];
  status: 'draft' | 'scheduled' | 'published' | 'live' | 'closed' | 'archived';
  dueDate: string;
  createdAt?: string;
  createdByUid: string;
}

export interface QuizAttempt {
  id: string;
  universityId: string;
  courseId: string;
  moduleId?: string;
  assessmentId?: string;
  mode: 'practice' | 'official';
  attemptMode?: 'OFFICIAL_ASSESSMENT' | 'SELF_PRACTICE';
  attemptNumber?: number;
  studentUid: string;
  studentName: string;
  studentEmail?: string;
  submissionStatus?:
    | 'pending'
    | 'in_progress'
    | 'submitted'
    | 'awaiting_review'
    | 'graded'
    | 'returned'
    | 'expired'
    | 'abandoned'
    | 'terminated';
  answers?: Record<string, string>;
  questionIds?: string[];
  awardedMarks?: number;
  totalMarks?: number;
  teacherFeedback?: string;
  gradedAt?: string;
  startedAt?: string;
  startedAtMs?: number;
  timeSpentSeconds?: number;
  submissionReceipt?: string;
  autoSubmittedReason?: string;
  warningCount?: number;
  terminatedByProctoring?: boolean;
  integrityStatus?: 'clean' | 'warnings' | 'critical_terminated';
  reopened?: boolean;
  pendingReviewCount?: number;
  questionGradingDetails?: Record<
    string,
    { scoreRatio: number; status: 'graded' | 'pending_review'; note: string }
  >;
  scorePercent: number;
  passed: boolean;
  totalQuestions: number;
  correctCount: number;
  createdAt: string;
}

export interface ReassessmentAuthorization {
  id: string;
  universityId: string;
  assessmentId: string;
  studentUid: string;
  studentName: string;
  authorizedByUid: string;
  authorizedByName: string;
  reason: string;
  consumed: boolean;
  consumedAttemptId?: string;
  createdAt: string;
}

export interface ProctoringEvent {
  id: string;
  attemptId: string;
  assessmentId: string;
  universityId: string;
  courseId: string;
  studentUid: string;
  studentName: string;
  eventType:
    | 'tab_switch'
    | 'window_blur'
    | 'fullscreen_exit'
    | 'copy_paste_blocked'
    | 'context_menu_blocked'
    | 'auto_submit_policy';
  policyAction: 'logged' | 'warning_1' | 'warning_2' | 'warning_3_auto_submit';
  details?: string;
  timestamp: string;
}

export interface BillingTransaction {
  id: string;
  universityId: string;
  universityName: string;
  planId: PlanId;
  amount: number;
  currency: string;
  status: 'paid' | 'succeeded' | 'pending' | 'failed' | 'cancelled' | 'refunded';
  invoiceNumber: string;
  paymentProvider: string;
  webhookEventId?: string;
  stripeSessionId?: string;
  idempotencyKey?: string;
  note?: string;
  createdAt: string;
}

export interface StripeConfigStatus {
  stripeConfigured: boolean;
  webhookConfigured: boolean;
  publishableKeyConfigured: boolean;
  mode: 'live' | 'test' | 'unconfigured';
}

export interface StripeCheckoutResult {
  ok: boolean;
  configured: boolean;
  mode?: 'live' | 'test' | 'unconfigured';
  checkoutUrl?: string;
  sessionId?: string;
  invoiceNumber?: string;
  error?: string;
}

export interface StripeVerifySessionResult {
  ok: boolean;
  paid?: boolean;
  status?: string;
  invoiceNumber?: string;
  universityId?: string;
  planId?: PlanId;
  error?: string;
}

export interface AuditLog {
  id: string;
  universityId: string;
  actorEmail: string;
  actorRole?: string;
  action: string;
  target?: string;
  details: string;
  result?: 'success' | 'denied' | 'failed';
  createdAt: string;
}

export interface AiUsageLog {
  id: string;
  universityId: string;
  universityName: string;
  teacherUid?: string;
  teacherName?: string;
  actorUid?: string;
  actorName?: string;
  actorRole?: 'teacher' | 'student' | 'university_admin';
  courseId?: string;
  courseCode?: string;
  materialTitle?: string;
  topicFocus?: string;
  questionTypes?: QuestionType[];
  difficulty?: DifficultyLevel;
  bloomLevel?: BloomLevel;
  generatedCount?: number;
  savedQuestionIds?: string[];
  feature: 'question_gen' | 'study_notes' | 'flashcards' | 'ai_tutor';
  model: string;
  latencyMs: number;
  success: boolean;
  safeError?: string;
  createdAt: string;
}

export interface ExportRecord {
  id: string;
  universityId: string;
  courseId: string;
  courseCode: string;
  fileName: string;
  format: 'docx' | 'pdf' | 'moodle_xml';
  includeAnswerKey: boolean;
  questionCount: number;
  status: 'completed' | 'failed';
  createdAt: string;
}

export interface TeacherNotification {
  id: string;
  universityId: string;
  category: 'submission' | 'grading' | 'deadline' | 'ai_job' | 'result_release' | 'device_security' | 'department_access';
  title: string;
  message: string;
  relatedTab: string;
  read: boolean;
  createdAt: string;
}

export interface TeacherPreferences {
  notifySubmissions: boolean;
  notifyDeadlines: boolean;
  notifyAiJobs: boolean;
  compactTables: boolean;
  defaultExportKey: boolean;
}

export interface StudentNotification {
  id: string;
  universityId: string;
  category: 'new_assessment' | 'deadline' | 'reminder' | 'submission_confirm' | 'result_release' | 'feedback' | 'device_security';
  title: string;
  message: string;
  relatedTab: string;
  read: boolean;
  createdAt: string;
}

export interface StudentPreferences {
  notifyNewAssessments: boolean;
  notifyDeadlines: boolean;
  notifyResults: boolean;
  notifyFeedback: boolean;
}

export interface AiPolicyConfig {
  provider: string;
  model: string;
  timeoutMs: number;
  maxRetries: number;
  teacherCourseDailyQuota: number;
  resetTimezone: string;
  resetTime: string;
  defaultDifficulty: DifficultyLevel;
  maxQuestionsPerGen: number;
  allowedQuestionTypes: QuestionType[];
}

export type SupportCategory =
  | 'account'
  | 'subscription'
  | 'AI'
  | 'assessment'
  | 'upload'
  | 'integration'
  | 'general';

export type SupportPriority = 'low' | 'medium' | 'high' | 'urgent';
export type SupportStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface SupportTicketMessage {
  id: string;
  sender: string;
  role: string;
  text: string;
  timestamp: string;
}

export interface SupportTicket {
  id: string;
  universityId: string;
  universityName: string;
  submitterName: string;
  submitterEmail: string;
  subject: string;
  category: SupportCategory;
  priority: SupportPriority;
  status: SupportStatus;
  assignee: string;
  createdAt: string;
  messages: SupportTicketMessage[];
}

export interface IntegrationStatus {
  id: string;
  name: string;
  provider: string;
  status: 'connected' | 'configured' | 'not_configured' | 'error';
  lastSuccess: string;
  lastError?: string;
  endpointOrAccount: string;
}

export interface EmailDeliveryLog {
  id: string;
  sender: string;
  recipient: string;
  subject: string;
  status: 'sent' | 'queued' | 'failed' | 'not_configured';
  detail: string;
  createdAt: string;
}

export interface BackgroundJob {
  id: string;
  type: 'ai_generation' | 'material_extraction' | 'email' | 'export';
  universityName: string;
  submittedAt: string;
  completedAt?: string;
  status: 'completed' | 'running' | 'failed' | 'queued';
  retries: number;
  safeError?: string;
}

export interface PlatformSettings {
  platformName: string;
  supportEmail: string;
  senderEmail: string;
  website: string;
  description: string;
  openUniversityApplications: boolean;
  universityOnboardingClosedMessage?: string;
  requireCharterEvidence: boolean;
  gracePeriodDays: number;
  expiryReminderDays: string;
  maintenanceMode: boolean;
  announcementBanner: string;
  requireVerifiedEmail: boolean;
  sessionTimeoutMinutes: number;
}
