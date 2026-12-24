import type {
  AiPolicyConfig,
  AiUsageLog,
  ApplicantIntake,
  Assessment,
  AuditLog,
  BackgroundJob,
  BillingTransaction,
  Course,
  CourseModule,
  Department,
  EmailDeliveryLog,
  ExportRecord,
  IntegrationStatus,
  LectureMaterial,
  PlatformSettings,
  ProctoringEvent,
  Program,
  QuestionItem,
  QuizAttempt,
  StudentNotification,
  StudentPreferences,
  SupportTicket,
  TeacherInvitation,
  TeacherNotification,
  TeacherPreferences,
  University,
  UniversityApplication,
  UserProfile,
} from '../types';

export const SEED_UNIVERSITIES: University[] = [];

export const SEED_UNIVERSITY_APPLICATIONS: UniversityApplication[] = [];

export const SEED_APPLICANT_INTAKES: ApplicantIntake[] = [];

export const SEED_USERS: UserProfile[] = [
  {
    uid: 'usr_super_1',
    email: 'autoquizproaigenerator2026@gmail.com',
    displayName: 'Platform Owner',
    role: 'super_admin',
    universityId: 'platform',
    status: 'active',
    permissions: ['applications', 'universities', 'subscriptions', 'users', 'ai_config', 'audit', 'support', 'settings'],
    createdAt: new Date().toISOString().slice(0, 10),
  },
];

export const SEED_DEPARTMENTS: Department[] = [];

export const SEED_PROGRAMS: Program[] = [];

export const SEED_COURSES: Course[] = [];

export const SEED_TEACHER_INVITATIONS: TeacherInvitation[] = [];

export const SEED_MODULES: CourseModule[] = [];

export const SEED_MATERIALS: LectureMaterial[] = [];

export const SEED_QUESTIONS: QuestionItem[] = [];

export const SEED_ASSESSMENTS: Assessment[] = [];

export const SEED_ATTEMPTS: QuizAttempt[] = [];

export const SEED_PROCTORING_EVENTS: ProctoringEvent[] = [];

export const SEED_BILLING: BillingTransaction[] = [];

export const SEED_AUDIT_LOGS: AuditLog[] = [];

export const SEED_AI_USAGE: AiUsageLog[] = [];

export const SEED_AI_POLICY: AiPolicyConfig = {
  provider: 'Google Gemini (Backend Managed)',
  model: 'gemini-4-hydrogen',
  timeoutMs: 25000,
  maxRetries: 2,
  teacherCourseDailyQuota: 3,
  resetTimezone: 'Asia/Karachi (UTC+05:00)',
  resetTime: '00:00',
  defaultDifficulty: 'medium',
  maxQuestionsPerGen: 60,
  allowedQuestionTypes: ['mcq', 'short_answer', 'coding'],
};

export const SEED_SUPPORT_TICKETS: SupportTicket[] = [];

export const SEED_INTEGRATIONS: IntegrationStatus[] = [
  {
    id: 'int_gemini',
    name: 'Gemini AI Engine',
    provider: 'Google GenAI SDK (@google/genai)',
    status: 'configured',
    lastSuccess: 'Not yet recorded',
    endpointOrAccount: 'gemini-4-hydrogen (server-managed key)',
  },
  {
    id: 'int_email',
    name: 'Transactional Email Provider',
    provider: 'SMTP / Verified Sender Relay',
    status: 'not_configured',
    lastSuccess: 'Not yet recorded',
    endpointOrAccount: 'autoquizproaigenerator2026@gmail.com',
  },
  {
    id: 'int_payments',
    name: 'Subscription Payment Gateway',
    provider: 'Stripe Billing Gateway (USD)',
    status: 'not_configured',
    lastSuccess: 'Not yet recorded',
    endpointOrAccount: 'Awaiting gateway configuration',
  },
  {
    id: 'int_gforms',
    name: 'Google Forms Export',
    provider: 'Google Workspace Forms API (Not Connected)',
    status: 'not_configured',
    lastSuccess: 'Not yet connected',
    endpointOrAccount: 'Not connected',
  },
  {
    id: 'int_moodle',
    name: 'Moodle LMS Connector',
    provider: 'Moodle XML (.xml) Question Bank Exporter',
    status: 'configured',
    lastSuccess: 'Active in Teacher Studio',
    endpointOrAccount: 'Local Moodle XML Exporter Active',
  },
];

export const SEED_EMAIL_LOGS: EmailDeliveryLog[] = [];

export const SEED_JOBS: BackgroundJob[] = [];

export const SEED_PLATFORM_SETTINGS: PlatformSettings = {
  platformName: 'AutoQuiz Pro',
  supportEmail: 'autoquizproaigenerator2026@gmail.com',
  senderEmail: 'autoquizproaigenerator2026@gmail.com',
  website: 'https://autoquizpro.edu',
  description: 'Multi-tenant university governance, AI assessment generation, and sequential mastery learning platform.',
  openUniversityApplications: true,
  universityOnboardingClosedMessage: '',
  requireCharterEvidence: true,
  gracePeriodDays: 7,
  expiryReminderDays: '30, 7',
  maintenanceMode: false,
  announcementBanner: '',
  requireVerifiedEmail: true,
  sessionTimeoutMinutes: 120,
};

export const SEED_EXPORTS: ExportRecord[] = [];

export const SEED_TEACHER_NOTIFICATIONS: TeacherNotification[] = [];

export const SEED_TEACHER_PREFERENCES: TeacherPreferences = {
  notifySubmissions: true,
  notifyDeadlines: true,
  notifyAiJobs: true,
  compactTables: false,
  defaultExportKey: true,
};

export const SEED_STUDENT_NOTIFICATIONS: StudentNotification[] = [];

export const SEED_STUDENT_PREFERENCES: StudentPreferences = {
  notifyNewAssessments: true,
  notifyDeadlines: true,
  notifyResults: true,
  notifyFeedback: true,
};
