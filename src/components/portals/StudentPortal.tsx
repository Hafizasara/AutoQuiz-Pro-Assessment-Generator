import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Layers,
  Lock,
  MessageSquare,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  PLAN_CATALOG,
  resolveUniversityPlan,
  resolveUserDailyAiLimit,
  type AiUsageLog,
  type Assessment,
  type Course,
  type CourseModule,
  type Department,
  type EmailDeliveryLog,
  type FlashcardItem,
  type LectureMaterial,
  type LectureMaterialFigure,
  type ProctoringEvent,
  type Program,
  type QuestionItem,
  type QuizAttempt,
  type ReassessmentAuthorization,
  type SavedStudentSummary,
  type StudentNotification,
  type StudentPreferences,
  type University,
  type UserProfile,
} from '../../types';
import { useBackdropDismiss, useEscapeDismiss } from '../../utils/modalDismiss';
import {
  isPlaceholderMaterialText,
  sanitizeLectureTextForAi,
} from '../../utils/documentTextExtractor';
import { exportTextToPdf } from '../../utils/exporters';
import { getAuthHeaders } from '../../utils/authHeader';
import { formatUtcToLocal } from '../../utils/localTime';
import { resolveGradeLabel } from '../../utils/gradeScale';
import { LectureContentReader } from '../LectureContentReader';
import {
  resolveCourseWideSharedMaterials,
  resolveStudyHubState,
  sortAssessmentsByDeadline,
} from '../../utils/studentWorkspaceState';
import {
  SharedQuizAttemptScreen,
  type AttemptModePolicy,
  type SharedQuizSubmitPayload,
} from './SharedQuizAttemptScreen';
import { StudentOperationsViews } from './StudentOperationsViews';

interface StudentPortalProps {
  activeTab: string;
  onSelectTab: (tab: string) => void;
  university: University;
  departments: Department[];
  programs: Program[];
  studentProfile: UserProfile;
  courses: Course[];
  modules: CourseModule[];
  materials: LectureMaterial[];
  questions: QuestionItem[];
  assessments: Assessment[];
  attempts: QuizAttempt[];
  proctoringEvents: ProctoringEvent[];
  reassessmentAuthorizations?: ReassessmentAuthorization[];
  aiLogs?: AiUsageLog[];
  pdfDownloadCount: number;
  notifications: StudentNotification[];
  preferences: StudentPreferences;
  onOfficialAttemptActiveChange: (active: boolean) => void;
  onStartOfficialAttempt: (asmt: Assessment) => QuizAttempt | null;
  onSaveOfficialDraft: (attemptId: string, answers: Record<string, string>, elapsedSec: number) => void;
  onSubmitAttemptPayload: (payload: SharedQuizSubmitPayload & { courseId: string; moduleId?: string; assessmentId?: string; practiceToken?: string }) => void;
  onRecordProctoringEvent: (event: Omit<ProctoringEvent, 'id' | 'timestamp'>) => void;
  onRecordPdfDownload: () => void;
  onUpdateModuleAiContent: (
    modId: string,
    aiSummary: string,
    flashcards?: { id: string; front: string; back: string; hint?: string }[]
  ) => void;
  onRecordAiUsage: (
    feature: 'question_gen' | 'study_notes' | 'flashcards' | 'ai_tutor',
    latencyMs: number,
    success: boolean,
    meta?: {
      courseId?: string;
      courseCode?: string;
      actorUid?: string;
      actorName?: string;
      actorRole?: 'student';
      safeError?: string;
    }
  ) => void;
  onToggleNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onSavePreferences: (next: StudentPreferences) => void;
  onSignOut: () => void;
  currentUserEmail?: string;
  onRecordEmailLog?: (entry: EmailDeliveryLog) => void;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info', title?: string) => void;
}

interface ActiveQuizSession {
  attemptId: string;
  attemptMode: AttemptModePolicy;
  title: string;
  courseLabel: string;
  instructions: string;
  questions: QuestionItem[];
  passThreshold: number;
  timeLimitMinutes: number;
  startedAtMs?: number;
  initialWarningCount?: number;
  proctoringEnabled: boolean;
  allowQuestionNavigation: boolean;
  initialAnswers: Record<string, string>;
  courseId: string;
  moduleId?: string;
  assessmentId?: string;
  practiceToken?: string;
}



function ModuleConceptualDiagram({
  moduleTitle,
  moduleDescription,
  learningObjectives,
  combinedMaterialText,
  orderIndex,
}: {
  moduleTitle: string;
  moduleDescription: string;
  learningObjectives?: string;
  combinedMaterialText: string;
  orderIndex: number;
}) {
  const topicContext = [moduleTitle, moduleDescription, learningObjectives || '', combinedMaterialText]
    .join(' ')
    .toLowerCase();

  const matchesBiasVariance =
    /\b(bias[- ]variance|bias and variance|overfit(?:ting)?|underfit(?:ting)?|regularization tradeoff)\b/i.test(
      topicContext
    );

  const matchesRecursionTree =
    /\b(recursion tree|recurrence tree|recurrence relation|master theorem|divide[- ]and[- ]conquer|t\(n\/2\))\b/i.test(
      topicContext
    );

  if (matchesBiasVariance) {
    return (
      <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="text-[11px] font-mono font-bold text-[#64748B] dark:text-slate-400 mb-2">
          FIGURE {orderIndex}.1 · BIAS-VARIANCE &amp; REGULARIZATION TRADEOFF
        </div>
        <svg viewBox="0 0 420 130" className="w-full h-28" role="img" aria-label="Bias variance tradeoff chart">
          <line x1="36" y1="108" x2="396" y2="108" stroke="#CBD5E1" strokeWidth="1.5" />
          <line x1="36" y1="16" x2="36" y2="108" stroke="#CBD5E1" strokeWidth="1.5" />
          <path d="M 48 30 Q 170 42 380 94" fill="none" stroke="#94A3B8" strokeWidth="2" strokeDasharray="4 4" />
          <path d="M 48 24 Q 185 112 380 34" fill="none" stroke="#10B981" strokeWidth="2.5" />
          <circle cx="212" cy="70" r="4.5" className="fill-[#0F172A] dark:fill-slate-100" />
          <text x="168" y="20" fontSize="10" className="fill-[#0F172A] dark:fill-slate-100" fontFamily="monospace">Optimal Generalization</text>
          <text x="52" y="122" fontSize="10" fill="#64748B" fontFamily="monospace">Underfit (High Bias)</text>
          <text x="275" y="122" fontSize="10" fill="#64748B" fontFamily="monospace">Overfit (High Variance)</text>
        </svg>
      </div>
    );
  }

  if (matchesRecursionTree) {
    return (
      <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="text-[11px] font-mono font-bold text-[#64748B] dark:text-slate-400 mb-2">
          FIGURE {orderIndex}.1 · RECURSION TREE &amp; HIERARCHICAL DECOMPOSITION
        </div>
        <svg viewBox="0 0 420 124" className="w-full h-28" role="img" aria-label="Recursion tree diagram">
          <line x1="210" y1="24" x2="120" y2="62" stroke="#CBD5E1" strokeWidth="1.5" />
          <line x1="210" y1="24" x2="300" y2="62" stroke="#CBD5E1" strokeWidth="1.5" />
          <line x1="120" y1="62" x2="75" y2="98" stroke="#CBD5E1" strokeWidth="1.5" />
          <line x1="120" y1="62" x2="165" y2="98" stroke="#CBD5E1" strokeWidth="1.5" />
          <line x1="300" y1="62" x2="255" y2="98" stroke="#CBD5E1" strokeWidth="1.5" />
          <line x1="300" y1="62" x2="345" y2="98" stroke="#CBD5E1" strokeWidth="1.5" />
          <rect x="175" y="10" width="70" height="22" rx="6" fill="#0F172A" />
          <text x="210" y="24" textAnchor="middle" fontSize="10" fill="#FFFFFF" fontFamily="monospace">T(n)</text>
          <rect x="85" y="50" width="70" height="22" rx="6" fill="#10B981" />
          <text x="120" y="64" textAnchor="middle" fontSize="10" fill="#FFFFFF" fontFamily="monospace">T(n/2)</text>
          <rect x="265" y="50" width="70" height="22" rx="6" fill="#10B981" />
          <text x="300" y="64" textAnchor="middle" fontSize="10" fill="#FFFFFF" fontFamily="monospace">T(n/2)</text>
          {[75, 165, 255, 345].map((cx) => (
            <g key={cx}>
              <circle cx={cx} cy="102" r="13" fill="#F1F5F9" stroke="#CBD5E1" />
              <text x={cx} y="105" textAnchor="middle" fontSize="9" fill="#0F172A" fontFamily="monospace">n/4</text>
            </g>
          ))}
        </svg>
      </div>
    );
  }

  return null;
}

function SharedMaterialReaderCard({
  mat,
  fallbackTopic,
  pdfHeading,
  pdfSubheading,
  universityName,
  onDownloadPdf,
}: {
  mat: LectureMaterial;
  fallbackTopic: string;
  pdfHeading: string;
  pdfSubheading: string;
  universityName: string;
  onDownloadPdf: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
        <div className="min-w-0">
          <div className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
            {mat.topic || fallbackTopic} · {mat.fileType}
            {mat.fileSizeLabel ? ` · ${mat.fileSizeLabel}` : ''} · v{mat.version} · Updated {mat.updatedAt}
          </div>
          <h3 className="text-sm font-bold text-[#0F172A] dark:text-slate-100 mt-0.5 truncate">
            {mat.title}
          </h3>
        </div>
        <button
          onClick={() => {
            exportTextToPdf(
              pdfHeading,
              pdfSubheading,
              mat.contentText || '',
              universityName,
              mat.figures
            );
            onDownloadPdf();
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Download Material PDF</span>
        </button>
      </div>

      <LectureContentReader
        contentText={mat.contentText}
        figures={mat.figures}
        fallbackFileDataUrl={mat.fileDataUrl}
        materialTitle={mat.title}
      />
    </div>
  );
}

export function StudentPortal({
  activeTab,
  onSelectTab,
  university,
  departments,
  programs,
  studentProfile,
  courses,
  modules,
  materials,
  questions,
  assessments,
  attempts,
  proctoringEvents,
  reassessmentAuthorizations = [],
  aiLogs = [],
  pdfDownloadCount,
  notifications,
  preferences,
  onOfficialAttemptActiveChange,
  onStartOfficialAttempt,
  onSaveOfficialDraft,
  onSubmitAttemptPayload,
  onRecordProctoringEvent,
  onRecordPdfDownload,
  onUpdateModuleAiContent,
  onRecordAiUsage,
  onToggleNotificationRead,
  onMarkAllNotificationsRead,
  onSavePreferences,
  onSignOut,
  currentUserEmail,
  onRecordEmailLog,
  onShowToast,
}: StudentPortalProps) {
  const plan = resolveUniversityPlan(university);
  const hasStudyHubAccess = plan.includesStudyHub;
  const studentUid = studentProfile.uid;
  const studentName = studentProfile.displayName;
  const todayPrefix = new Date().toISOString().slice(0, 10);
  const myDailyAiLimit = resolveUserDailyAiLimit(studentProfile, university);
  const myAiUsedToday = aiLogs.filter(
    (l) =>
      l.universityId === university.id &&
      l.success &&
      (l.actorUid === studentUid || l.teacherUid === studentUid) &&
      (typeof l.createdAt === 'string' && l.createdAt.startsWith(todayPrefix))
  ).length;
  const myAiRemainingToday = Math.max(0, myDailyAiLimit - myAiUsedToday);

  // STRICT DEFENSE-IN-DEPTH: Student UI never accesses private or cross-university materials
  const sharedMaterials = materials.filter(
    (m) => m.universityId === university.id && m.visibility === 'shared'
  );

  const [studyViewMode, setStudyViewMode] = useState<'courses_index' | 'workspace'>('workspace');
  const [selectedCourseId, setSelectedCourseId] = useState(courses[0]?.id || '');
  const [selectedModuleId, setSelectedModuleId] = useState('');
  const [viewingCourseResources, setViewingCourseResources] = useState(false);

  const studyHubState = resolveStudyHubState({
    hasStudyHubAccess,
    courses,
    modules,
    selectedCourseId,
    selectedModuleId,
  });
  const activeCourse = studyHubState.activeCourse;
  const courseModules = studyHubState.courseModules;
  const activeModule = studyHubState.activeModule;

  // Keep selectedCourseId / selectedModuleId synchronized as workspace data hydrates asynchronously
  useEffect(() => {
    if (studyHubState.resolvedCourseId && studyHubState.resolvedCourseId !== selectedCourseId) {
      setSelectedCourseId(studyHubState.resolvedCourseId);
    }
    if (studyHubState.resolvedModuleId !== selectedModuleId) {
      setSelectedModuleId(studyHubState.resolvedModuleId);
    }
  }, [
    studyHubState.resolvedCourseId,
    studyHubState.resolvedModuleId,
    selectedCourseId,
    selectedModuleId,
  ]);

  const [workspacePane, setWorkspacePane] = useState<'materials' | 'notes' | 'flashcards' | 'tutor' | 'practice'>(
    'materials'
  );

  // Sticky module unlock persistence (once unlocked, stays unlocked even on reorder or lower retake score)
  const [stickyUnlockedIds, setStickyUnlockedIds] = useState<string[]>(() => {
    if (!studentUid) return [];
    try {
      const raw = localStorage.getItem(`aq_unlocked_${studentUid}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Saved AI Summaries per student
  const [savedSummaries, setSavedSummaries] = useState<SavedStudentSummary[]>(() => {
    if (!studentUid) return [];
    try {
      const raw = localStorage.getItem(`aq_summaries_${studentUid}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [summarySavedToast, setSummarySavedToast] = useState<string | null>(null);

  // Flashcards & Mastery Tagging (Teacher-Approved vs Student Personal)
  const [fcDeckTab, setFcDeckTab] = useState<'teacher' | 'personal'>('teacher');
  const [fcReviewFilter, setFcReviewFilter] = useState<'all' | 'needs_revision'>('all');
  const [cardIndex, setCardIndex] = useState(0);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [cardMastery, setCardMastery] = useState<Record<string, 'known' | 'needs_revision'>>(() => {
    if (!studentUid) return {};
    try {
      const raw = localStorage.getItem(`aq_fc_mastery_${studentUid}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [personalCardsByMod, setPersonalCardsByMod] = useState<Record<string, FlashcardItem[]>>(() => {
    if (!studentUid) return {};
    try {
      const raw = localStorage.getItem(`aq_personal_fc_${studentUid}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [newPersonalCard, setNewPersonalCard] = useState({ front: '', back: '', hint: '' });

  // AI Notes & Persistent Grounded Ask AI Tutor (per student & module)
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [tutorInput, setTutorInput] = useState('');
  const [tutorChatsByMod, setTutorChatsByMod] = useState<
    Record<string, { role: 'user' | 'model'; text: string }[]>
  >(() => {
    if (!studentUid) return {};
    try {
      const raw = localStorage.getItem(`aq_tutor_${studentUid}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [tutorBusy, setTutorBusy] = useState(false);
  const summaryInFlightRef = useRef(false);
  const tutorInFlightRef = useRef(false);
  const loadedUidRef = useRef<string>(studentUid);
  const [floatingTutorOpen, setFloatingTutorOpen] = useState(false);

  // AI Practice Quiz fallback (when module has no teacher-added practice questions)
  const [practiceAiBusy, setPracticeAiBusy] = useState(false);
  const [practiceAiError, setPracticeAiError] = useState<string | null>(null);
  const [practiceAiCount, setPracticeAiCount] = useState<number>(10);
  const practiceAiInFlightRef = useRef(false);
  const seenAiPromptsByModRef = useRef<Record<string, string[]>>({});

  // Shared dual-mode attempt runner overlay
  const [activeQuizSession, setActiveQuizSession] = useState<ActiveQuizSession | null>(null);

  // Assessments & Quizzes filters + modals
  const [asmtFilterTab, setAsmtFilterTab] = useState<
    'all' | 'available' | 'upcoming' | 'attempted' | 'expired' | 'completed'
  >('all');
  const [asmtSearch, setAsmtSearch] = useState('');
  const [asmtCourseFilter, setAsmtCourseFilter] = useState('ALL');
  const [asmtTypeFilter, setAsmtTypeFilter] = useState('ALL');
  const [asmtDeadlineSort, setAsmtDeadlineSort] = useState<'soonest' | 'latest'>('soonest');
  const [inspectAssessment, setInspectAssessment] = useState<Assessment | null>(null);
  const [confirmStartAsmt, setConfirmStartAsmt] = useState<Assessment | null>(null);
  useEscapeDismiss(Boolean(inspectAssessment), () => setInspectAssessment(null));
  useEscapeDismiss(Boolean(confirmStartAsmt), () => setConfirmStartAsmt(null));
  const inspectBackdrop = useBackdropDismiss(() => setInspectAssessment(null));
  const confirmStartBackdrop = useBackdropDismiss(() => setConfirmStartAsmt(null));
  const [asmtPolicyError, setAsmtPolicyError] = useState<string | null>(null);

  useEffect(() => {
    const isOfficialActive = activeQuizSession?.attemptMode === 'OFFICIAL_ASSESSMENT';
    onOfficialAttemptActiveChange(Boolean(isOfficialActive));
    return () => {
      onOfficialAttemptActiveChange(false);
    };
  }, [activeQuizSession, onOfficialAttemptActiveChange]);

  // Reload per-student local cache when studentUid resolves or changes without overwriting existing data
  useEffect(() => {
    if (!studentUid || loadedUidRef.current === studentUid) return;
    loadedUidRef.current = studentUid;
    try {
      const u = localStorage.getItem(`aq_unlocked_${studentUid}`);
      setStickyUnlockedIds(u ? JSON.parse(u) : []);
      const s = localStorage.getItem(`aq_summaries_${studentUid}`);
      setSavedSummaries(s ? JSON.parse(s) : []);
      const m = localStorage.getItem(`aq_fc_mastery_${studentUid}`);
      setCardMastery(m ? JSON.parse(m) : {});
      const p = localStorage.getItem(`aq_personal_fc_${studentUid}`);
      setPersonalCardsByMod(p ? JSON.parse(p) : {});
      const t = localStorage.getItem(`aq_tutor_${studentUid}`);
      setTutorChatsByMod(t ? JSON.parse(t) : {});
    } catch {
      // ignore malformed storage
    }
  }, [studentUid]);

  useEffect(() => {
    if (!studentUid) return;
    try {
      localStorage.setItem(`aq_unlocked_${studentUid}`, JSON.stringify(stickyUnlockedIds));
    } catch {
      // ignore storage failure
    }
  }, [stickyUnlockedIds, studentUid]);

  useEffect(() => {
    if (!studentUid) return;
    try {
      localStorage.setItem(`aq_summaries_${studentUid}`, JSON.stringify(savedSummaries));
    } catch {
      // ignore
    }
  }, [savedSummaries, studentUid]);

  useEffect(() => {
    if (!studentUid) return;
    try {
      localStorage.setItem(`aq_fc_mastery_${studentUid}`, JSON.stringify(cardMastery));
    } catch {
      // ignore
    }
  }, [cardMastery, studentUid]);

  useEffect(() => {
    if (!studentUid) return;
    try {
      localStorage.setItem(`aq_personal_fc_${studentUid}`, JSON.stringify(personalCardsByMod));
    } catch {
      // ignore
    }
  }, [personalCardsByMod, studentUid]);

  useEffect(() => {
    if (!studentUid) return;
    try {
      localStorage.setItem(`aq_tutor_${studentUid}`, JSON.stringify(tutorChatsByMod));
    } catch {
      // ignore
    }
  }, [tutorChatsByMod, studentUid]);

  const getModuleBestScore = (modId: string) => {
    const modAttempts = attempts.filter(
      (a) => a.mode === 'practice' && a.moduleId === modId && a.studentUid === studentUid
    );
    if (modAttempts.length === 0) return null;
    return Math.max(...modAttempts.map((a) => a.scorePercent));
  };

  const isModuleUnlocked = (mod: CourseModule, list: CourseModule[] = courseModules): boolean => {
    if (mod.orderIndex === 1) return true;
    if (stickyUnlockedIds.includes(mod.id)) return true;
    const prevMod = list.find((m) => m.orderIndex === mod.orderIndex - 1);
    if (!prevMod) return true;
    const prevBest = getModuleBestScore(prevMod.id);
    return prevBest !== null && prevBest >= prevMod.passThreshold;
  };

  // Persist sticky unlock whenever a module qualifies
  useEffect(() => {
    const newlyUnlocked = modules
      .filter((m) => {
        if (m.orderIndex === 1 || stickyUnlockedIds.includes(m.id)) return false;
        const list = modules
          .filter((x) => x.courseId === m.courseId && (x.status ?? 'published') === 'published')
          .sort((a, b) => a.orderIndex - b.orderIndex);
        const prev = list.find((x) => x.orderIndex === m.orderIndex - 1);
        if (!prev) return false;
        const best = getModuleBestScore(prev.id);
        return best !== null && best >= prev.passThreshold;
      })
      .map((m) => m.id);
    if (newlyUnlocked.length > 0) {
      setStickyUnlockedIds((prev) => Array.from(new Set([...prev, ...newlyUnlocked])));
    }
  }, [attempts, modules]); // eslint-disable-line react-hooks/exhaustive-deps

  const launchOfficialAssessment = (asmt: Assessment) => {
    setAsmtPolicyError(null);
    const crs = courses.find((c) => c.id === asmt.courseId);
    const questionById = new Map(questions.map((q) => [q.id, q]));
    const questionIds = Array.isArray(asmt.questionIds) ? asmt.questionIds : [];
    let examQs = questionIds
      .map((qid) => questionById.get(qid))
      .filter((q): q is QuestionItem => Boolean(q));
    if (examQs.length === 0) {
      examQs = questions.filter((q) => q.courseId === asmt.courseId).slice(0, 5);
    }
    if (examQs.length === 0) {
      setConfirmStartAsmt(null);
      setAsmtPolicyError(
        'This official assessment does not have any published questions yet. Please contact your instructor.'
      );
      return;
    }

    const priorForAsmt = attempts
      .filter((a) => a.mode === 'official' && a.assessmentId === asmt.id && a.studentUid === studentUid)
      .sort((a, b) => (b.attemptNumber || 1) - (a.attemptNumber || 1))[0];
    const hasUnusedGrant = reassessmentAuthorizations.some(
      (r) => r.assessmentId === asmt.id && r.studentUid === studentUid && !r.consumed
    );
    if (
      priorForAsmt &&
      !priorForAsmt.reopened &&
      priorForAsmt.submissionStatus !== 'in_progress' &&
      priorForAsmt.submissionStatus !== 'returned' &&
      (priorForAsmt.terminatedByProctoring || priorForAsmt.submissionStatus === 'terminated') &&
      !hasUnusedGrant
    ) {
      setConfirmStartAsmt(null);
      setAsmtPolicyError(
        'This official assessment was closed and locked after 3 critical focus/proctoring warnings. Contact your instructor for feedback or to authorize another attempt.'
      );
      return;
    }

    const attempt = onStartOfficialAttempt(asmt);
    if (!attempt) {
      setConfirmStartAsmt(null);
      setAsmtPolicyError(
        'Single-attempt official assessment policy enforced. You have already submitted this assessment or it is locked, and no unused Exceptional Reassessment Authorization is active.'
      );
      return;
    }

    const existingWarnings = attempt.reopened
      ? attempt.warningCount ?? 0
      : Math.max(
          attempt.warningCount ?? 0,
          proctoringEvents.filter(
            (e) => e.attemptId === attempt.id && e.policyAction !== 'logged'
          ).length
        );

    if (
      asmt.proctoringEnabled !== false &&
      typeof document !== 'undefined' &&
      document.documentElement.requestFullscreen &&
      !document.fullscreenElement
    ) {
      document.documentElement.requestFullscreen().catch(() => {});
    }

    setConfirmStartAsmt(null);
    setInspectAssessment(null);
    setActiveQuizSession({
      attemptId: attempt.id,
      attemptMode: 'OFFICIAL_ASSESSMENT',
      title: asmt.title,
      courseLabel: `${crs?.code || 'COURSE'} — ${crs?.title || ''}`,
      instructions: asmt.instructions || 'Single-attempt graded official assessment.',
      questions: examQs,
      passThreshold: 50,
      timeLimitMinutes: asmt.timeLimitMinutes,
      startedAtMs: attempt.startedAtMs || Date.now(),
      initialWarningCount: existingWarnings,
      proctoringEnabled: asmt.proctoringEnabled,
      allowQuestionNavigation: true,
      initialAnswers: attempt.answers || {},
      courseId: asmt.courseId,
      assessmentId: asmt.id,
    });
  };

  // ============================================================================
  // SHARED FOCUSED QUIZ ATTEMPT SCREEN (OFFICIAL OR SELF-PRACTICE)
  // ============================================================================
  if (activeQuizSession) {
    return (
      <SharedQuizAttemptScreen
        attemptId={activeQuizSession.attemptId}
        attemptMode={activeQuizSession.attemptMode}
        title={activeQuizSession.title}
        courseLabel={activeQuizSession.courseLabel}
        instructions={activeQuizSession.instructions}
        questions={activeQuizSession.questions}
        passThreshold={activeQuizSession.passThreshold}
        timeLimitMinutes={activeQuizSession.timeLimitMinutes}
        startedAtMs={activeQuizSession.startedAtMs}
        initialWarningCount={activeQuizSession.initialWarningCount}
        proctoringEnabled={activeQuizSession.proctoringEnabled}
        allowQuestionNavigation={activeQuizSession.allowQuestionNavigation}
        initialAnswers={activeQuizSession.initialAnswers}
        studentUid={studentUid}
        studentName={studentName}
        universityId={university.id}
        courseId={activeQuizSession.courseId}
        assessmentId={activeQuizSession.assessmentId}
        onSaveDraftAnswers={
          activeQuizSession.attemptMode === 'OFFICIAL_ASSESSMENT' ? onSaveOfficialDraft : undefined
        }
        onRecordProctoringEvent={
          activeQuizSession.attemptMode === 'OFFICIAL_ASSESSMENT' ? onRecordProctoringEvent : undefined
        }
        onSubmitAttempt={(payload) => {
          onSubmitAttemptPayload({
            ...payload,
            courseId: activeQuizSession.courseId,
            moduleId: activeQuizSession.moduleId,
            assessmentId: activeQuizSession.assessmentId,
            practiceToken: activeQuizSession.practiceToken,
          });
        }}
        onExitAttempt={() => {
          const wasOfficial = activeQuizSession.attemptMode === 'OFFICIAL_ASSESSMENT';
          setActiveQuizSession(null);
          onOfficialAttemptActiveChange(false);
          if (wasOfficial) {
            onSelectTab('attempts');
          }
        }}
      />
    );
  }

  // ============================================================================
  // DELEGATED SECTIONS: OVERVIEW, ATTEMPTS, RESULTS, NOTIFICATIONS, PROFILE
  // ============================================================================
  if (
    activeTab === 'overview' ||
    activeTab === 'attempts' ||
    activeTab === 'results' ||
    activeTab === 'notifications' ||
    activeTab === 'profile'
  ) {
    return (
      <StudentOperationsViews
        activeTab={activeTab}
        university={university}
        studentProfile={studentProfile}
        departments={departments}
        programs={programs}
        courses={courses}
        modules={modules}
        sharedMaterials={sharedMaterials}
        questions={questions}
        assessments={assessments}
        attempts={attempts}
        proctoringEvents={proctoringEvents}
        pdfDownloadCount={pdfDownloadCount}
        notifications={notifications}
        preferences={preferences}
        onSelectTab={onSelectTab}
        onRecordPdfDownload={onRecordPdfDownload}
        onResumeCourseLearning={(courseId, moduleId, openCourseResources) => {
          setSelectedCourseId(courseId);
          const mods = modules
            .filter((m) => m.courseId === courseId)
            .sort((a, b) => a.orderIndex - b.orderIndex);
          if (openCourseResources) {
            setViewingCourseResources(true);
          } else {
            setViewingCourseResources(false);
            if (moduleId) {
              setSelectedModuleId(moduleId);
            } else if (mods[0]) {
              setSelectedModuleId(mods[0].id);
            }
          }
          setStudyViewMode('workspace');
          setWorkspacePane('materials');
          onSelectTab('study_hub');
        }}
        onOpenOfficialAssessment={(asmt, startDirectly) => {
          onSelectTab('assessments');
          if (startDirectly) {
            setInspectAssessment(null);
            setConfirmStartAsmt(asmt);
          } else {
            setConfirmStartAsmt(null);
            setInspectAssessment(asmt);
          }
        }}
        onToggleNotificationRead={onToggleNotificationRead}
        onMarkAllNotificationsRead={onMarkAllNotificationsRead}
        onSavePreferences={onSavePreferences}
        onSignOut={onSignOut}
        currentUserEmail={currentUserEmail}
        onRecordEmailLog={onRecordEmailLog}
        onShowToast={onShowToast}
      />
    );
  }

  // ============================================================================
  // SECTION A: COURSE & MODULE LEARNING (SHARED MATERIALS, AI STUDY, UNSEEN PRACTICE)
  // ============================================================================
  if (activeTab === 'study_hub') {
    if (!hasStudyHubAccess) {
      return (
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-8 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-400 mb-2">
            <Lock className="w-4 h-4" />
            <span>Study Hub Locked by Institutional Plan</span>
          </div>
          <h1 className="text-xl font-bold text-[#0F172A] dark:text-slate-100">
            Course &amp; Module Learning is not included in {plan.name}
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400 mt-2 leading-relaxed">
            {university.name} is currently subscribed to <strong>{plan.name}</strong> (${plan.priceAmount.toLocaleString()} USD{' '}
            {plan.cadenceLabel}). Shared course materials, AI notes, flashcards, AI Tutor, and sequential 75% mastery quizzes unlock when the institution subscribes to Management + Student Study Hub ($199/sem) or All-Inclusive Suite ($499/yr).
          </p>
        </div>
      );
    }

    if (courses.length === 0) {
      return (
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Course &amp; Module Learning</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Sequential course study guides, lecture materials, AI study notes, flashcards, and self-practice quizzes.
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-8 max-w-2xl space-y-4">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-400">
              <BookOpen className="w-4 h-4" />
              <span>No Enrolled Courses Yet</span>
            </div>
            <h2 className="text-lg font-bold text-[#0F172A] dark:text-slate-100">
              Your account is not enrolled in any active courses yet
            </h2>
            <p className="text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
              Once your university administrator or faculty assigns a course for {university.name || 'your institution'}, your course guide, lecture materials, AI summaries, flashcards, and practice quizzes will appear here automatically.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={() => onSelectTab('overview')}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
              >
                Back to Overview
              </button>
              <button
                onClick={() => onSelectTab('assessments')}
                className="px-4 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                View Assessments &amp; Quizzes
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (studyViewMode === 'courses_index') {
      return (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Enrolled Courses</h1>
              <p className="text-sm text-[#64748B] dark:text-slate-400">
                Select any enrolled course to open its sequential learning workspace, shared materials, and ungraded practice quizzes.
              </p>
            </div>
            {activeCourse && (
              <button
                onClick={() => setStudyViewMode('workspace')}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer self-start"
              >
                Return to {activeCourse.code} Workspace
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {courses.map((crs) => {
              const cMods = modules
                .filter((m) => m.courseId === crs.id && (m.status ?? 'published') === 'published')
                .sort((a, b) => a.orderIndex - b.orderIndex);
              const doneCount = cMods.filter((m) => {
                const best = getModuleBestScore(m.id);
                return best !== null && best >= m.passThreshold;
              }).length;
              const cSharedCount = sharedMaterials.filter((m) => !m.courseId || m.courseId === crs.id).length;
              const pct = cMods.length > 0 ? Math.round((doneCount / cMods.length) * 100) : 0;

              return (
                <div key={crs.id} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-4">
                  <div>
                    <div className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {crs.code} · {crs.semester} · {crs.session}
                    </div>
                    <h2 className="text-lg font-bold text-[#0F172A] dark:text-slate-100 mt-1">{crs.title}</h2>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
                      Instructor: <strong className="text-[#0F172A] dark:text-slate-100">{crs.teacherName || 'Assigned Faculty'}</strong> · Enrollment:{' '}
                      {crs.status === 'open' ? 'Active' : 'Closed'} · {cMods.length} Modules
                      {cSharedCount > 0 ? ` · ${cSharedCount} Shared Material${cSharedCount === 1 ? '' : 's'}` : ''}
                    </p>
                    {crs.description && <p className="text-xs text-[#64748B] dark:text-slate-400 mt-2">{crs.description}</p>}
                  </div>

                  <div className="space-y-3 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#64748B] dark:text-slate-400">Learning Mastery</span>
                      <span className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100">
                        {doneCount}/{cMods.length} modules ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-emerald-600" style={{ width: `${pct}%` }} />
                    </div>
                    <button
                      onClick={() => {
                        setSelectedCourseId(crs.id);
                        setViewingCourseResources(cMods.length === 0 && cSharedCount > 0);
                        setSelectedModuleId(cMods[0]?.id || '');
                        setStudyViewMode('workspace');
                      }}
                      className="w-full py-2.5 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      Open Course Learning Workspace
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    const activeModUnlocked = activeModule ? isModuleUnlocked(activeModule) : false;
    const activeModBest = activeModule ? getModuleBestScore(activeModule.id) : null;

    const teacherApprovedCards = (activeModule?.flashcards || []).filter(
      (f) => (f.status ?? 'approved') === 'approved' && !f.isPersonal
    );
    const personalCards = activeModule ? personalCardsByMod[activeModule.id] || [] : [];
    const activeDeckRaw = fcDeckTab === 'teacher' ? teacherApprovedCards : personalCards;
    const filteredDeck =
      fcReviewFilter === 'needs_revision'
        ? activeDeckRaw.filter((c) => cardMastery[c.id] === 'needs_revision')
        : activeDeckRaw;
    const currentFlashcards =
      shuffleSeed > 0
        ? [...filteredDeck].sort(
            (a, b) => ((a.id.charCodeAt(a.id.length - 1) + shuffleSeed) % 7) - ((b.id.charCodeAt(b.id.length - 1) + shuffleSeed) % 7)
          )
        : filteredDeck;
    const currentCard = currentFlashcards[cardIndex % Math.max(currentFlashcards.length, 1)];

    const courseWideSharedMaterials = resolveCourseWideSharedMaterials(
      sharedMaterials,
      activeCourse?.id,
      courseModules,
      university.id
    );
    const sharedModuleMaterials = sharedMaterials.filter(
      (m) =>
        Boolean(activeCourse?.id) &&
        Boolean(activeModule?.id) &&
        m.universityId === university.id &&
        m.courseId === activeCourse?.id &&
        (m.moduleId === activeModule?.id || m.moduleIds?.includes(activeModule?.id || ''))
    );
    const cleanModuleMaterialTexts = sharedModuleMaterials
      .map((m) => sanitizeLectureTextForAi(m.contentText))
      .filter(Boolean);
    const cleanStudyTextCombined = cleanModuleMaterialTexts.join('\n\n');
    const cleanMaterialTopics = Array.from(
      new Set(
        sharedModuleMaterials
          .map((m) => (m.topic || '').trim())
          .filter(
            (t) =>
              t.length > 1 &&
              t.toLowerCase() !== 'lecture topic' &&
              !/\.(pptx?|docx?|pdf|xlsx?|txt)$/i.test(t)
          )
      )
    );
    const latestSourceDate = sharedModuleMaterials
      .map((m) => m.updatedAt || '')
      .filter(Boolean)
      .sort()
      .slice(-1)[0] || '2026-12-01';

    const modSavedSummaries = savedSummaries.filter(
      (s) => s.courseId === activeCourse?.id && s.moduleId === activeModule?.id
    );
    const tutorKey = activeModule ? `${activeCourse?.id || ''}_${activeModule.id}` : '';
    const tutorHistory = tutorKey ? tutorChatsByMod[tutorKey] || [] : [];

    const runSummaryGeneration = async (simplerLanguage: boolean) => {
      if (summaryInFlightRef.current || aiBusy || !activeModule) return;
      if (myAiRemainingToday <= 0) {
        setAiError(
          `Your personal daily AI credit limit (${myAiUsedToday}/${myDailyAiLimit} runs today) has been reached. Contact your university admin if you need a higher daily limit.`
        );
        return;
      }
      summaryInFlightRef.current = true;
      setAiError(null);
      setSummarySavedToast(null);
      setAiBusy(true);
      const controller = new AbortController();
      const timeoutHandle = window.setTimeout(() => controller.abort(), 50000);
      try {
        const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/gemini/study-notes', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            universityId: university.id,
            userUid: studentUid,
            userRole: 'student',
            userDailyLimit: myDailyAiLimit,
            moduleTitle: activeModule.title,
            moduleDescription: activeModule.description || '',
            learningObjectives: activeModule.learningObjectives || '',
            materialTopics: cleanMaterialTopics,
            courseTitle: activeCourse?.title,
            materialsText: cleanStudyTextCombined,
            materialVisibility: 'shared',
            simplerLanguage,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          onRecordAiUsage('study_notes', data.latencyMs || 0, false, {
            courseId: activeCourse?.id,
            courseCode: activeCourse?.code,
            actorUid: studentUid,
            actorName: studentName,
            actorRole: 'student',
            safeError: data.error,
          });
          throw new Error(data.error || 'Unable to generate study notes');
        }
        onRecordAiUsage('study_notes', data.latencyMs || 850, true, {
          courseId: activeCourse?.id,
          courseCode: activeCourse?.code,
          actorUid: studentUid,
          actorName: studentName,
          actorRole: 'student',
        });
        onUpdateModuleAiContent(activeModule.id, data.summary);
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        setAiError(
          isAbort ? 'Study notes request timed out. Please try again.' : err instanceof Error ? err.message : 'Error generating notes'
        );
      } finally {
        window.clearTimeout(timeoutHandle);
        summaryInFlightRef.current = false;
        setAiBusy(false);
      }
    };

    const sendTutorQuestion = async (questionText: string) => {
      if (tutorInFlightRef.current || !activeModule || !questionText.trim() || tutorBusy) return;
      if (myAiRemainingToday <= 0) {
        setAiError(
          `Your personal daily AI credit limit (${myAiUsedToday}/${myDailyAiLimit} runs today) has been reached. Contact your university admin if you need a higher daily limit.`
        );
        return;
      }
      const qText = questionText.trim();
      tutorInFlightRef.current = true;
      setAiError(null);
      const nextHist = [...tutorHistory, { role: 'user' as const, text: qText }];
      setTutorChatsByMod((prev) => ({ ...prev, [tutorKey]: nextHist }));
      setTutorBusy(true);
      const controller = new AbortController();
      const timeoutHandle = window.setTimeout(() => controller.abort(), 50000);
      try {
        const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/gemini/tutor', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            universityId: university.id,
            userUid: studentUid,
            userRole: 'student',
            userDailyLimit: myDailyAiLimit,
            moduleTitle: activeModule.title,
            courseTitle: activeCourse?.title,
            materialsText: cleanStudyTextCombined,
            materialVisibility: 'shared',
            question: qText,
            history: nextHist,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          onRecordAiUsage('ai_tutor', data.latencyMs || 0, false, {
            courseId: activeCourse?.id,
            courseCode: activeCourse?.code,
            actorUid: studentUid,
            actorName: studentName,
            actorRole: 'student',
            safeError: data.error,
          });
          throw new Error(data.error || 'Tutor unavailable');
        }
        onRecordAiUsage('ai_tutor', data.latencyMs || 700, true, {
          courseId: activeCourse?.id,
          courseCode: activeCourse?.code,
          actorUid: studentUid,
          actorName: studentName,
          actorRole: 'student',
        });
        setTutorChatsByMod((prev) => ({
          ...prev,
          [tutorKey]: [...(prev[tutorKey] || nextHist), { role: 'model' as const, text: data.reply }],
        }));
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        setAiError(isAbort ? 'Tutor request timed out. Please try again.' : err instanceof Error ? err.message : 'Tutor error');
      } finally {
        window.clearTimeout(timeoutHandle);
        tutorInFlightRef.current = false;
        setTutorBusy(false);
      }
    };

    // UNSEEN QUESTION POOL TRACKING FOR SELF_PRACTICE (Strictly isolated from official-only questions)
    const approvedModuleQuestions = questions.filter(
      (q) =>
        q.courseId === activeCourse?.id &&
        q.moduleId === activeModule?.id &&
        (q.status ?? 'approved') === 'approved' &&
        (q.poolScope === 'practice' || q.poolScope === 'both')
    );
    const seenModuleQuestionIds = new Set<string>();
    attempts
      .filter((a) => a.mode === 'practice' && a.studentUid === studentUid && a.moduleId === activeModule?.id)
      .forEach((a) => {
        (a.questionIds || []).forEach((qid) => seenModuleQuestionIds.add(qid));
      });
    const unseenModulePool = approvedModuleQuestions.filter((q) => !seenModuleQuestionIds.has(q.id));
    const modulePracticeHistory = attempts.filter(
      (a) => a.mode === 'practice' && a.studentUid === studentUid && a.moduleId === activeModule?.id
    );
    const usableSharedModuleMaterials = sharedModuleMaterials.filter(
      (m) => !isPlaceholderMaterialText(m.contentText)
    );
    const usableSharedTextCombined = usableSharedModuleMaterials
      .map((m) => sanitizeLectureTextForAi(m.contentText))
      .filter(Boolean)
      .join('\n\n');

    const startAiMaterialPracticeQuiz = async (requestedCount = practiceAiCount) => {
      if (practiceAiInFlightRef.current || !activeModule || !activeCourse) return;
      if (!usableSharedTextCombined) {
        setPracticeAiError(
          sharedModuleMaterials.length > 0
            ? 'Attached lecture files do not have extracted text yet. Ask your instructor to re-upload the PDF, DOCX, or PPTX file.'
            : 'No shared lecture material is attached to this module yet.'
        );
        return;
      }
      if (myAiRemainingToday <= 0) {
        setPracticeAiError(
          `Your personal daily AI credit limit (${myAiUsedToday}/${myDailyAiLimit} runs today) has been reached. Contact your university admin if you need a higher daily limit.`
        );
        return;
      }
      practiceAiInFlightRef.current = true;
      setPracticeAiError(null);
      setPracticeAiBusy(true);
      const controller = new AbortController();
      const timeoutHandle = window.setTimeout(() => controller.abort(), 60000);
      try {
        const modKey = activeModule.id;
        const previousPrompts = seenAiPromptsByModRef.current[modKey] || [];
        const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/gemini/student-practice-questions', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            universityId: university.id,
            userUid: studentUid,
            userRole: 'student',
            userDailyLimit: myDailyAiLimit,
            courseTitle: `${activeCourse.code} — ${activeCourse.title}`,
            moduleTitle: activeModule.title,
            materialsText: usableSharedTextCombined,
            materialVisibility: 'shared',
            count: requestedCount,
            previousPrompts,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
          onRecordAiUsage('question_gen', data.latencyMs || 0, false, {
            courseId: activeCourse.id,
            courseCode: activeCourse.code,
            actorUid: studentUid,
            actorName: studentName,
            actorRole: 'student',
            safeError: data.error,
          });
          throw new Error(data.error || 'Could not generate AI practice questions from lecture material.');
        }

        onRecordAiUsage('question_gen', data.latencyMs || 900, true, {
          courseId: activeCourse.id,
          courseCode: activeCourse.code,
          actorUid: studentUid,
          actorName: studentName,
          actorRole: 'student',
        });

        const stamp = Date.now().toString(36);
        const generatedBatch: QuestionItem[] = data.questions.map(
          (
            q: {
              id?: string;
              type?: 'mcq' | 'short_answer';
              prompt: string;
              options?: string[];
              correctAnswer: string;
              explanation?: string;
              difficulty?: 'easy' | 'medium' | 'hard';
              bloomLevel?: QuestionItem['bloomLevel'];
              marks?: number;
            },
            idx: number
          ) => ({
            id: typeof q.id === 'string' && q.id.trim() ? q.id.trim() : `ai_prac_${stamp}_${idx}`,
            universityId: university.id,
            courseId: activeCourse.id,
            moduleId: activeModule.id,
            topic: activeModule.title,
            type: q.type === 'short_answer' ? 'short_answer' : 'mcq',
            prompt: q.prompt,
            options: Array.isArray(q.options) ? q.options : [],
            correctAnswer: q.correctAnswer,
            explanation: q.explanation || '',
            difficulty: q.difficulty || 'medium',
            bloomLevel: q.bloomLevel || 'Understand',
            marks: q.marks ?? 5,
            status: 'approved',
            poolScope: 'practice',
            createdAt: new Date().toISOString().slice(0, 10),
          })
        );

        seenAiPromptsByModRef.current[modKey] = [
          ...previousPrompts,
          ...generatedBatch.map((q) => q.prompt),
        ].slice(-40);

        setActiveQuizSession({
          attemptId: `prac_ai_${stamp}`,
          attemptMode: 'SELF_PRACTICE',
          title: `Module ${activeModule.orderIndex}: ${activeModule.title} — AI Practice Quiz`,
          courseLabel: `${activeCourse.code} — ${activeCourse.title}`,
          instructions: `Generated ${generatedBatch.length} grounded practice question(s) directly from attached module lecture material. Pass threshold: ${activeModule.passThreshold}%.`,
          questions: generatedBatch,
          passThreshold: activeModule.passThreshold,
          timeLimitMinutes: Math.max(15, generatedBatch.length * 2),
          proctoringEnabled: false,
          allowQuestionNavigation: true,
          initialAnswers: {},
          courseId: activeCourse.id,
          moduleId: activeModule.id,
          practiceToken: typeof data.practiceToken === 'string' ? data.practiceToken : undefined,
        });
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        setPracticeAiError(
          isAbort
            ? 'AI practice question generation timed out. Please try again.'
            : err instanceof Error
            ? err.message
            : 'Unable to generate AI practice questions.'
        );
      } finally {
        window.clearTimeout(timeoutHandle);
        practiceAiInFlightRef.current = false;
        setPracticeAiBusy(false);
      }
    };

    const courseCompletedCount = courseModules.filter((m) => {
      const b = getModuleBestScore(m.id);
      return b !== null && b >= m.passThreshold;
    }).length;
    const courseProgressPct =
      courseModules.length > 0 ? Math.round((courseCompletedCount / courseModules.length) * 100) : 0;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <button
              onClick={() => setStudyViewMode('courses_index')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline mb-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Enrolled Courses ({courses.length})</span>
            </button>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">
              {activeCourse ? `${activeCourse.code} — ${activeCourse.title}` : 'Course & Module Learning'}
            </h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Instructor: {activeCourse?.teacherName || 'Assigned Faculty'} · Score 75%+ on module practice to unlock the next sequential module.
            </p>
          </div>
          <select
            value={activeCourse?.id || ''}
            onChange={(e) => {
              const cid = e.target.value;
              setSelectedCourseId(cid);
              setViewingCourseResources(false);
              const firstMod = modules
                .filter((m) => m.courseId === cid && (m.status ?? 'published') === 'published')
                .sort((a, b) => a.orderIndex - b.orderIndex)[0];
              setSelectedModuleId(firstMod ? firstMod.id : '');
              setCardIndex(0);
              setCardFlipped(false);
            }}
            className="h-10 px-3 text-xs font-semibold bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.title}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Course Guide Sidebar */}
          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="pb-3 border-b border-[#E2E8F0] dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#0F172A] dark:text-slate-100">Course Guide &amp; Modules</span>
                <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {courseCompletedCount}/{courseModules.length} ({courseProgressPct}%)
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div className="h-full bg-emerald-600" style={{ width: `${courseProgressPct}%` }} />
              </div>
            </div>

            {courseModules.length === 0 ? (
              <div className="p-4 text-center text-xs text-[#64748B] dark:text-slate-400 border border-dashed border-[#E2E8F0] dark:border-slate-800 rounded-lg space-y-1">
                <div className="font-semibold text-[#0F172A] dark:text-slate-100">No published modules yet</div>
                <p>
                  Modules for {activeCourse?.code || 'this course'} will appear here once your instructor publishes them.
                </p>
              </div>
            ) : (
              courseModules.map((mod) => {
                const unlocked = isModuleUnlocked(mod);
                const best = getModuleBestScore(mod.id);
                const passed = best !== null && best >= mod.passThreshold;
                const isSelected = !viewingCourseResources && activeModule?.id === mod.id;

                return (
                  <button
                    key={mod.id}
                    onClick={() => {
                      setViewingCourseResources(false);
                      setSelectedModuleId(mod.id);
                      setCardIndex(0);
                      setCardFlipped(false);
                      setAiError(null);
                    }}
                    className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/35'
                        : 'border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        Module {mod.orderIndex}
                      </span>
                      {unlocked ? (
                        passed ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span className="font-mono tabular-nums">{best}%</span>
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Unlocked</span>
                        )
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                          <Lock className="w-3.5 h-3.5" />
                          <span>Locked (&ge;75% prev)</span>
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100 mt-1">{mod.title}</div>
                  </button>
                );
              })
            )}

            {courseWideSharedMaterials.length > 0 && (
              <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800">
                <button
                  onClick={() => {
                    setViewingCourseResources(true);
                    setAiError(null);
                  }}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    viewingCourseResources
                      ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/35'
                      : 'border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      Course-Wide Resources
                    </span>
                    <span className="text-[11px] font-mono font-semibold tabular-nums text-[#64748B] dark:text-slate-400">
                      {courseWideSharedMaterials.length}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100 mt-1">
                    General Shared Materials
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* Right Active Module Workspace */}
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-5">
            {viewingCourseResources && courseWideSharedMaterials.length > 0 ? (
              <div className="space-y-4">
                <div className="pb-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {activeCourse?.code || 'Course'} · Shared Course Resources ({courseWideSharedMaterials.length})
                    </div>
                    <h2 className="text-lg font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      Course-Wide Lecture Materials
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-slate-400">
                      Public reading materials shared by your instructor for the entire course.
                    </p>
                  </div>
                  {activeModule && (
                    <button
                      onClick={() => setViewingCourseResources(false)}
                      className="px-3 py-1.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      Back to Module {activeModule.orderIndex}
                    </button>
                  )}
                </div>
                {courseWideSharedMaterials.map((mat) => (
                  <SharedMaterialReaderCard
                    key={mat.id}
                    mat={mat}
                    fallbackTopic={activeCourse?.title || 'Course Resource'}
                    pdfHeading={`${activeCourse?.code || 'Course'} — ${mat.title}`}
                    pdfSubheading="Shared Course-Wide Reading Material"
                    universityName={university.name}
                    onDownloadPdf={onRecordPdfDownload}
                  />
                ))}
              </div>
            ) : activeModule && !activeModUnlocked ? (
              <div className="py-12 text-center max-w-md mx-auto space-y-3">
                <Lock className="w-8 h-8 text-slate-400 mx-auto" />
                <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">
                  Module {activeModule.orderIndex}: {activeModule.title} is Locked
                </h3>
                <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
                  Score at least <strong>75%</strong> on Module {activeModule.orderIndex - 1} Self-Practice to unlock these lecture notes, AI summaries, flashcards, and tutor.
                </p>
              </div>
            ) : activeModule ? (
              <>
                <div className="pb-4 border-b border-[#E2E8F0] dark:border-slate-800 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      Module {activeModule.orderIndex} · Mastery Target {activeModule.passThreshold}%
                      {activeModBest !== null ? ` · Best Practice Score: ${activeModBest}%` : ''}
                    </div>
                    <div
                      className={`text-[11px] font-mono font-semibold px-2.5 py-0.5 rounded border ${
                        myAiRemainingToday > 0
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                          : 'bg-red-50 dark:bg-red-950/45 border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-400'
                      }`}
                    >
                      My AI Credits: {myAiRemainingToday} / {myDailyAiLimit} left today
                    </div>
                  </div>
                  <h2 className="text-lg font-bold text-[#0F172A] dark:text-slate-100">{activeModule.title}</h2>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">{activeModule.description}</p>
                </div>

                {/* Segmented Learning Panes */}
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  {[
                    { id: 'materials', label: 'Lecture Content & Materials', icon: FileText },
                    { id: 'notes', label: 'AI Notes & PDF', icon: BookOpen },
                    { id: 'flashcards', label: 'Flashcards', icon: Layers },
                    { id: 'tutor', label: 'Ask AI Tutor', icon: MessageSquare },
                    { id: 'practice', label: 'Practice Quiz', icon: RotateCcw },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setWorkspacePane(tab.id as typeof workspacePane)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          workspacePane === tab.id
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                            : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {aiError && (
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-xs text-red-800 dark:text-red-300">
                    {aiError}
                  </div>
                )}

                {/* Pane 1: Structured Lecture Content & Attached Shared Materials */}
                {workspacePane === 'materials' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {activeModule.learningObjectives && (
                        <div className="text-xs text-[#64748B] dark:text-slate-400">
                          <strong className="text-[#0F172A] dark:text-slate-100">Learning Objectives:</strong> {activeModule.learningObjectives}
                        </div>
                      )}
                      {sharedModuleMaterials.length > 0 && (
                        <button
                          onClick={() => {
                            const combinedFigures: LectureMaterialFigure[] = [];
                            const bundle = sharedModuleMaterials
                              .map((m, idx) => {
                                let text = m.contentText || '';
                                if (m.figures?.length) {
                                  const prefix = `m${idx + 1}_`;
                                  for (const fig of m.figures) {
                                    const scopedId = `${prefix}${fig.id}`;
                                    text = text.replaceAll(`fig:${fig.id})`, `fig:${scopedId})`);
                                    combinedFigures.push({ ...fig, id: scopedId });
                                  }
                                }
                                return `=== ${m.title} (${m.fileType}) ===\n${text}`;
                              })
                              .join('\n\n');
                            exportTextToPdf(
                              `${activeCourse?.code || 'Course'} — Module ${activeModule.orderIndex}: ${activeModule.title}`,
                              `${activeModule.description}\n\n${activeModule.learningObjectives || ''}`,
                              bundle,
                              university.name,
                              combinedFigures
                            );
                            onRecordPdfDownload();
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download Module Content PDF</span>
                        </button>
                      )}
                    </div>

                    <ModuleConceptualDiagram
                      moduleTitle={activeModule.title}
                      moduleDescription={activeModule.description}
                      learningObjectives={activeModule.learningObjectives}
                      combinedMaterialText={cleanStudyTextCombined}
                      orderIndex={activeModule.orderIndex}
                    />

                    {sharedModuleMaterials.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[#64748B] dark:text-slate-400 border border-dashed border-[#E2E8F0] dark:border-slate-800 rounded-lg space-y-2">
                        <div>No shared lecture materials are attached to this module yet.</div>
                        {courseWideSharedMaterials.length > 0 && (
                          <button
                            onClick={() => setViewingCourseResources(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                            <span>View {courseWideSharedMaterials.length} Course-Wide Shared Material(s)</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <>
                        {sharedModuleMaterials.map((mat) => (
                          <SharedMaterialReaderCard
                            key={mat.id}
                            mat={mat}
                            fallbackTopic={activeModule.title}
                            pdfHeading={`${activeCourse?.code || 'Course'} — ${mat.title}`}
                            pdfSubheading={`Shared Module ${activeModule.orderIndex} Reading Material`}
                            universityName={university.name}
                            onDownloadPdf={onRecordPdfDownload}
                          />
                        ))}
                        {courseWideSharedMaterials.length > 0 && (
                          <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-[#475569] dark:text-slate-300">
                              Plus <strong className="text-[#0F172A] dark:text-slate-100">{courseWideSharedMaterials.length}</strong> general course-wide shared material(s) not attached to a specific module.
                            </span>
                            <button
                              onClick={() => setViewingCourseResources(true)}
                              className="px-3 py-1.5 font-semibold text-emerald-700 dark:text-emerald-300 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Open Course-Wide Materials
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* Pane 2: AI Notes, Simpler-Language Regeneration, Save Summary & PDF Export */}
                {workspacePane === 'notes' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!activeModule || aiBusy}
                        onClick={() => runSummaryGeneration(false)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{aiBusy ? 'Synthesizing...' : 'Generate AI Summary'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={!activeModule || aiBusy}
                        onClick={() => runSummaryGeneration(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Regenerate (Simpler Language)</span>
                      </button>

                      {activeModule.aiSummary && (
                        <>
                          <button
                            onClick={() => {
                              const newSaved: SavedStudentSummary = {
                                id: `sum_${Date.now().toString(36)}`,
                                studentUid,
                                courseId: activeCourse?.id || '',
                                moduleId: activeModule.id,
                                title: `${activeCourse?.code} M${activeModule.orderIndex}: ${activeModule.title}`,
                                content: activeModule.aiSummary,
                                simplerLanguage: false,
                                sourceSnapshotDate: latestSourceDate,
                                savedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
                              };
                              setSavedSummaries((prev) => [newSaved, ...prev]);
                              setSummarySavedToast('Saved AI summary to your personal module notes.');
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                          >
                            <BookmarkPlus className="w-3.5 h-3.5" />
                            <span>Save Summary</span>
                          </button>

                          <button
                            onClick={() => {
                              exportTextToPdf(
                                `${activeCourse?.code || 'Course'} — ${activeModule.title}`,
                                'AutoQuiz Pro Grounded Study Summary',
                                activeModule.aiSummary,
                                university.name
                              );
                              onRecordPdfDownload();
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download Summary PDF</span>
                          </button>
                        </>
                      )}
                    </div>

                    {summarySavedToast && (
                      <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200">
                        {summarySavedToast}
                      </div>
                    )}

                    {activeModule.aiSummary ? (
                      <LectureContentReader contentText={activeModule.aiSummary} compact />
                    ) : (
                      <div className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-xs text-[#0F172A] dark:text-slate-100 leading-relaxed">
                        No AI study summary generated yet. Click Generate AI Summary to synthesize structured notes directly from the shared module materials.
                      </div>
                    )}

                    {/* Saved Student Summaries per Course/Module + Outdated Detection */}
                    {modSavedSummaries.length > 0 && (
                      <div className="space-y-2.5 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                        <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100">
                          Saved Personal Summaries ({modSavedSummaries.length})
                        </div>
                        {modSavedSummaries.map((sv) => {
                          const isOutdated = latestSourceDate > sv.sourceSnapshotDate;
                          return (
                            <div key={sv.id} className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <span className="font-semibold text-[#0F172A] dark:text-slate-100">{sv.title}</span>
                                  <span className="text-[#64748B] dark:text-slate-400 font-mono ml-2">Saved {sv.savedAt}</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  {isOutdated && (
                                    <button
                                      disabled={aiBusy}
                                      onClick={() => runSummaryGeneration(true)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/60 disabled:opacity-50 rounded-lg shadow-2xs transition-colors cursor-pointer"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      <span>{aiBusy ? 'Regenerating...' : 'Source updated — Regenerate'}</span>
                                    </button>
                                  )}
                                  <button
                                    onClick={() =>
                                      setSavedSummaries((prev) => prev.filter((item) => item.id !== sv.id))
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 hover:bg-red-100 dark:hover:bg-red-900/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Delete</span>
                                  </button>
                                </div>
                              </div>
                              <LectureContentReader contentText={sv.content} compact />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Pane 3: Teacher-Approved & Personal Flashcards */}
                {workspacePane === 'flashcards' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            setFcDeckTab('teacher');
                            setCardIndex(0);
                            setCardFlipped(false);
                          }}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                            fcDeckTab === 'teacher'
                              ? 'bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400'
                          }`}
                        >
                          Teacher-Approved ({teacherApprovedCards.length})
                        </button>
                        <button
                          onClick={() => {
                            setFcDeckTab('personal');
                            setCardIndex(0);
                            setCardFlipped(false);
                          }}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                            fcDeckTab === 'personal'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400'
                          }`}
                        >
                          My Personal Cards ({personalCards.length})
                        </button>
                      </div>

                      <div className="flex items-center gap-2 text-xs">
                        <select
                          value={fcReviewFilter}
                          onChange={(e) => {
                            setFcReviewFilter(e.target.value as 'all' | 'needs_revision');
                            setCardIndex(0);
                            setCardFlipped(false);
                          }}
                          className="h-8 px-2.5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                        >
                          <option value="all">All Cards</option>
                          <option value="needs_revision">Need Revision Only</option>
                        </select>
                        <button
                          onClick={() => {
                            setShuffleSeed((s) => s + 1);
                            setCardIndex(0);
                            setCardFlipped(false);
                          }}
                          className="inline-flex items-center gap-1 h-8 px-2.5 font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                        >
                          <Shuffle className="w-3.5 h-3.5" />
                          <span>Shuffle</span>
                        </button>
                      </div>
                    </div>

                    {currentCard ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between text-xs font-mono text-[#64748B] dark:text-slate-400">
                          <span>
                            Card {(cardIndex % currentFlashcards.length) + 1} of {currentFlashcards.length}
                            {currentCard.sourceRef ? ` · Source: ${currentCard.sourceRef}` : ''}
                          </span>
                          <span
                            className={`font-semibold ${
                              cardMastery[currentCard.id] === 'known'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : cardMastery[currentCard.id] === 'needs_revision'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-[#64748B] dark:text-slate-400'
                            }`}
                          >
                            {cardMastery[currentCard.id] === 'known'
                              ? 'Marked Known'
                              : cardMastery[currentCard.id] === 'needs_revision'
                              ? 'Needs Revision'
                              : 'Unreviewed'}
                          </span>
                        </div>

                        <div
                          onClick={() => setCardFlipped((f) => !f)}
                          className="min-h-[180px] p-6 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100/70 transition-colors cursor-pointer flex flex-col items-center justify-center text-center"
                        >
                          <div className="text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-400 mb-2">
                            {cardFlipped ? 'ANSWER (Click to flip)' : 'PROMPT (Click to reveal answer)'}
                          </div>
                          <div className="text-base font-bold text-[#0F172A] dark:text-slate-100 max-w-lg">
                            {cardFlipped ? currentCard.back : currentCard.front}
                          </div>
                          {showHint && currentCard.hint && !cardFlipped && (
                            <div className="mt-3 text-xs text-[#64748B] dark:text-slate-400">Hint: {currentCard.hint}</div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => setShowHint((h) => !h)}
                              className="text-xs font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                            >
                              {showHint ? 'Hide Hint' : 'Show Hint'}
                            </button>
                            <button
                              onClick={() =>
                                setCardMastery((prev) => ({ ...prev, [currentCard.id]: 'known' }))
                              }
                              className="px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 rounded-lg cursor-pointer"
                            >
                              Mark Known
                            </button>
                            <button
                              onClick={() =>
                                setCardMastery((prev) => ({ ...prev, [currentCard.id]: 'needs_revision' }))
                              }
                              className="px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 rounded-lg cursor-pointer"
                            >
                              Need Revision
                            </button>
                            {fcDeckTab === 'personal' && (
                              <button
                                onClick={() =>
                                  setPersonalCardsByMod((prev) => ({
                                    ...prev,
                                    [activeModule.id]: (prev[activeModule.id] || []).filter(
                                      (c) => c.id !== currentCard.id
                                    ),
                                  }))
                                }
                                className="p-1 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded cursor-pointer"
                                title="Delete personal card"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div className="flex gap-2">
                            <button
                              onClick={() => {
                                setCardIndex((i) => (i === 0 ? currentFlashcards.length - 1 : i - 1));
                                setCardFlipped(false);
                                setShowHint(false);
                              }}
                              className="px-3 py-1.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
                            >
                              Previous
                            </button>
                            <button
                              onClick={() => {
                                setCardIndex((i) => (i + 1) % currentFlashcards.length);
                                setCardFlipped(false);
                                setShowHint(false);
                              }}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg cursor-pointer"
                            >
                              Next Card
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-8 text-center text-xs text-[#64748B] dark:text-slate-400 border border-dashed border-[#E2E8F0] dark:border-slate-800 rounded-xl">
                        {fcReviewFilter === 'needs_revision'
                          ? 'No cards marked Need Revision in this deck.'
                          : fcDeckTab === 'teacher'
                          ? 'No teacher-approved flashcards published for this module yet.'
                          : 'You have not added any personal flashcards for this module yet.'}
                      </div>
                    )}

                    {/* Create Private Personal Flashcard Form */}
                    {fcDeckTab === 'personal' && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!newPersonalCard.front.trim() || !newPersonalCard.back.trim()) return;
                          const created: FlashcardItem = {
                            id: `pfc_${Date.now().toString(36)}`,
                            front: newPersonalCard.front.trim(),
                            back: newPersonalCard.back.trim(),
                            hint: newPersonalCard.hint.trim() || undefined,
                            status: 'approved',
                            isPersonal: true,
                          };
                          setPersonalCardsByMod((prev) => ({
                            ...prev,
                            [activeModule.id]: [created, ...(prev[activeModule.id] || [])],
                          }));
                          setNewPersonalCard({ front: '', back: '', hint: '' });
                        }}
                        className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 space-y-2.5 text-xs"
                      >
                        <div className="font-bold text-[#0F172A] dark:text-slate-100">
                          Add Private Personal Flashcard (Visible Only to You)
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            required
                            placeholder="Front / Question"
                            value={newPersonalCard.front}
                            onChange={(e) => setNewPersonalCard({ ...newPersonalCard, front: e.target.value })}
                            className="h-9 px-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                          <input
                            required
                            placeholder="Back / Answer"
                            value={newPersonalCard.back}
                            onChange={(e) => setNewPersonalCard({ ...newPersonalCard, back: e.target.value })}
                            className="h-9 px-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                          <input
                            placeholder="Optional Hint"
                            value={newPersonalCard.hint}
                            onChange={(e) => setNewPersonalCard({ ...newPersonalCard, hint: e.target.value })}
                            className="h-9 px-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                        </div>
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Save Personal Flashcard</span>
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {/* Pane 4: Grounded Ask AI Tutor with Persistent History & Source Citations */}
                {workspacePane === 'tutor' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[#64748B] dark:text-slate-400">
                        Sources ({sharedModuleMaterials.length}):{' '}
                        <strong className="text-[#0F172A] dark:text-slate-100">
                          {sharedModuleMaterials.map((m) => m.title).join(', ') || 'None shared'}
                        </strong>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setTutorChatsByMod((prev) => ({ ...prev, [tutorKey]: [] }))}
                          className="px-2.5 py-1 font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          New Chat
                        </button>
                        <button
                          onClick={() =>
                            setTutorChatsByMod((prev) => {
                              const copy = { ...prev };
                              delete copy[tutorKey];
                              return copy;
                            })
                          }
                          className="px-2.5 py-1 font-semibold text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/70 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                        >
                          Delete History
                        </button>
                      </div>
                    </div>

                    <div className="h-64 overflow-y-auto p-3.5 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 space-y-2.5">
                      {tutorHistory.length === 0 && (
                        <div className="text-xs text-[#64748B] dark:text-slate-400 text-center py-12">
                          Ask a concept question about this module&apos;s shared notes (e.g. &quot;Explain Case 2 of the Master Theorem&quot;).
                        </div>
                      )}
                      {tutorHistory.map((msg, idx) => (
                        <div
                          key={idx}
                          className={`p-3 rounded-lg text-xs leading-relaxed max-w-[85%] whitespace-pre-wrap ${
                            msg.role === 'user'
                              ? 'ml-auto bg-emerald-600 text-white'
                              : 'bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 text-[#0F172A] dark:text-slate-100'
                          }`}
                        >
                          {msg.text}
                        </div>
                      ))}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const txt = tutorInput;
                        setTutorInput('');
                        sendTutorQuestion(txt);
                      }}
                      className="flex gap-2"
                    >
                      <input
                        value={tutorInput}
                        onChange={(e) => setTutorInput(e.target.value)}
                        placeholder="Ask about this module..."
                        className="flex-1 h-10 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                      />
                      <button
                        type="submit"
                        disabled={tutorBusy}
                        className="inline-flex items-center gap-1.5 px-4 h-10 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{tutorBusy ? 'Thinking...' : 'Ask'}</span>
                      </button>
                    </form>
                  </div>
                )}

                {/* Pane 5: Self-Practice Quiz (Unseen Question Pool Tracking) */}
                {workspacePane === 'practice' && (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200 space-y-1.5">
                      <div className="font-bold">Self-Practice Policy (Ungraded Study Hub)</div>
                      <p>
                        Questions are drawn strictly from unseen approved items in this module so you never get duplicate retakes. Score{' '}
                        <strong>&ge; {activeModule.passThreshold}%</strong> to unlock Module {activeModule.orderIndex + 1}. Tab switching is unrestricted with zero proctoring logs.
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-3 text-xs">
                      <div className="p-3.5 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-[#64748B] dark:text-slate-400">Approved Module Pool</div>
                        <div className="text-lg font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-0.5">
                          {approvedModuleQuestions.length}
                        </div>
                      </div>
                      <div className="p-3.5 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-[#64748B] dark:text-slate-400">Already Attempted</div>
                        <div className="text-lg font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-0.5">
                          {seenModuleQuestionIds.size}
                        </div>
                      </div>
                      <div className="p-3.5 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
                        <div className="text-[#64748B] dark:text-slate-400">Unseen Questions Ready</div>
                        <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                          {unseenModulePool.length}
                        </div>
                      </div>
                    </div>

                    {approvedModuleQuestions.length === 0 ? (
                      <div className="p-5 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/40 text-xs space-y-3">
                        <div className="flex items-start gap-2.5">
                          <Sparkles className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <div className="font-bold text-[#0F172A] dark:text-slate-100">
                              AI Practice Quiz From Attached Lecture Material
                            </div>
                            <p className="text-[#475569] dark:text-slate-300 leading-relaxed">
                              Your instructor has not added practice questions to this module yet. AI will generate grounded practice questions (default <strong>10</strong>) directly from the attached shared lecture material{usableSharedModuleMaterials.length > 0 ? `: ${usableSharedModuleMaterials.map((m) => m.title).join(', ')}` : ''}.
                            </p>
                          </div>
                        </div>

                        {practiceAiError && (
                          <div className="p-2.5 rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300">
                            {practiceAiError}
                          </div>
                        )}

                        {usableSharedModuleMaterials.length === 0 ? (
                          <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 text-amber-900 dark:text-amber-200">
                            {sharedModuleMaterials.length > 0
                              ? 'The attached lecture file(s) for this module do not contain extracted text yet. Please ask your instructor to re-upload the PDF, DOCX, or PPTX file.'
                              : 'No shared lecture material is attached to this module yet. Once your instructor shares lecture notes or slides, AI practice questions will be available here.'}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <label className="inline-flex items-center gap-2 text-[#475569] dark:text-slate-300 font-medium">
                              <span>Questions:</span>
                              <select
                                value={practiceAiCount}
                                onChange={(e) => setPracticeAiCount(Number(e.target.value) || 10)}
                                disabled={practiceAiBusy}
                                className="h-9 px-2.5 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 font-mono text-xs"
                              >
                                <option value={5}>5</option>
                                <option value={10}>10 (Default)</option>
                                <option value={15}>15</option>
                              </select>
                            </label>
                            <button
                              type="button"
                              disabled={practiceAiBusy}
                              onClick={() => void startAiMaterialPracticeQuiz(practiceAiCount)}
                              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-60 rounded-lg cursor-pointer"
                            >
                              {practiceAiBusy ? (
                                <>
                                  <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                                  <span>Generating {practiceAiCount} Questions from Material...</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-3.5 h-3.5" />
                                  <span>Start AI Practice Quiz ({practiceAiCount} Questions)</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    ) : unseenModulePool.length === 0 ? (
                      <div className="p-5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 text-xs text-amber-900 dark:text-amber-200 space-y-3">
                        <div className="space-y-1">
                          <div className="font-bold">Unseen Practice Pool Exhausted</div>
                          <p>
                            You have already practiced all {approvedModuleQuestions.length} approved question(s) in this module ({seenModuleQuestionIds.size} seen).
                            {usableSharedModuleMaterials.length > 0
                              ? ' You can generate a fresh AI practice set directly from the attached lecture material below.'
                              : ' Ask your instructor to add or approve fresh questions to expand this module\'s practice bank.'}
                          </p>
                        </div>
                        {practiceAiError && (
                          <div className="p-2.5 rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300">
                            {practiceAiError}
                          </div>
                        )}
                        {usableSharedModuleMaterials.length > 0 && (
                          <button
                            type="button"
                            disabled={practiceAiBusy}
                            onClick={() => void startAiMaterialPracticeQuiz(practiceAiCount)}
                            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-60 rounded-lg cursor-pointer"
                          >
                            {practiceAiBusy ? (
                              <>
                                <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                                <span>Generating {practiceAiCount} Fresh Questions...</span>
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-3.5 h-3.5" />
                                <span>Generate {practiceAiCount} Fresh AI Practice Questions</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    ) : (
                      <button
                        onClick={() => {
                          const batch = unseenModulePool.slice(0, 3);
                          setActiveQuizSession({
                            attemptId: `prac_${Date.now().toString(36)}`,
                            attemptMode: 'SELF_PRACTICE',
                            title: `Module ${activeModule.orderIndex}: ${activeModule.title} — Practice Quiz`,
                            courseLabel: `${activeCourse?.code || 'COURSE'} — ${activeCourse?.title || ''}`,
                            instructions: `Drawing ${batch.length} unseen question(s) from the approved module bank. Pass threshold: ${activeModule.passThreshold}%.`,
                            questions: batch,
                            passThreshold: activeModule.passThreshold,
                            timeLimitMinutes: 20,
                            proctoringEnabled: false,
                            allowQuestionNavigation: true,
                            initialAnswers: {},
                            courseId: activeCourse?.id || '',
                            moduleId: activeModule.id,
                          });
                        }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>
                          Start Self-Practice Quiz ({Math.min(3, unseenModulePool.length)} Unseen Questions)
                        </span>
                      </button>
                    )}

                    {modulePracticeHistory.length > 0 && (
                      <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 space-y-2">
                        <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100">
                          Previous Practice Attempts on Module {activeModule.orderIndex}
                        </div>
                        <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-xs">
                          {modulePracticeHistory.map((att) => (
                            <div key={att.id} className="p-3 flex items-center justify-between gap-2">
                              <div>
                                <span className="font-semibold text-[#0F172A] dark:text-slate-100">
                                  Attempt #{att.attemptNumber || 1}
                                </span>
                                <span className="text-[#64748B] dark:text-slate-400 font-mono ml-2">{formatUtcToLocal(att.createdAt)}</span>
                              </div>
                              <div className="font-mono font-bold tabular-nums">
                                <span className={att.passed ? 'text-emerald-700' : 'text-amber-700'}>
                                  {att.scorePercent}% ({att.correctCount}/{att.totalQuestions})
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-5">
                <div className="py-8 px-4 text-center max-w-lg mx-auto space-y-3">
                  <BookOpen className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">
                    {activeCourse ? `${activeCourse.code} — ${activeCourse.title}` : 'Enrolled Course'} · Modules Pending
                  </h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
                    {activeCourse?.teacherName && activeCourse.teacherName !== 'Assigned Faculty'
                      ? `${activeCourse.teacherName} has not published any learning modules for ${activeCourse.title} yet.`
                      : `Your course instructor has not published any learning modules for this course yet.`}{' '}
                    Sequential modules, AI study summaries, flashcards, Ask AI Tutor, and module practice quizzes will unlock here automatically as soon as Module 1 is published.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                    <button
                      onClick={() => setStudyViewMode('courses_index')}
                      className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                    >
                      View Enrolled Courses ({courses.length})
                    </button>
                    <button
                      onClick={() => onSelectTab('assessments')}
                      className="px-4 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      Check Assessments &amp; Quizzes
                    </button>
                  </div>
                </div>
                {activeCourse && sharedMaterials.filter((m) => m.universityId === university.id && (!m.courseId || m.courseId === activeCourse.id)).length > 0 && (
                  <div className="border-t border-[#E2E8F0] dark:border-slate-800 pt-4 space-y-4">
                    <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100">
                      Shared Course Lecture Materials ({sharedMaterials.filter((m) => m.universityId === university.id && (!m.courseId || m.courseId === activeCourse.id)).length})
                    </div>
                    {sharedMaterials
                      .filter((m) => m.universityId === university.id && (!m.courseId || m.courseId === activeCourse.id))
                      .map((mat) => (
                        <SharedMaterialReaderCard
                          key={mat.id}
                          mat={mat}
                          fallbackTopic={activeCourse.title}
                          pdfHeading={`${activeCourse.code} — ${mat.title}`}
                          pdfSubheading="Shared Course Lecture Material"
                          universityName={university.name}
                          onDownloadPdf={onRecordPdfDownload}
                        />
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Floating Bottom-Right Ask AI Tutor Launcher & Responsive Chat Drawer (Section 15.5) */}
        {activeModule && activeModUnlocked && (
          <div className="fixed bottom-5 right-5 z-40">
            {floatingTutorOpen ? (
              <div className="w-[340px] sm:w-[390px] bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
                <div className="px-4 py-3 bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-mono font-bold text-emerald-400">
                      GROUNDED AI TUTOR · M{activeModule.orderIndex}
                    </div>
                    <div className="text-xs font-bold truncate">{activeModule.title}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => setTutorChatsByMod((prev) => ({ ...prev, [tutorKey]: [] }))}
                      className="px-2 py-1 text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 rounded cursor-pointer"
                    >
                      New
                    </button>
                    <button
                      onClick={() => setFloatingTutorOpen(false)}
                      className="p-1 text-slate-300 hover:text-white cursor-pointer"
                      aria-label="Close Ask AI Tutor drawer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="h-64 overflow-y-auto p-3 bg-slate-50 dark:bg-slate-800/70 space-y-2 text-xs">
                  {tutorHistory.length === 0 ? (
                    <div className="text-[#64748B] dark:text-slate-400 text-center py-10 px-3">
                      Grounded in {sharedModuleMaterials.length} shared source(s) for Module {activeModule.orderIndex}. Ask anything without leaving your reading.
                    </div>
                  ) : (
                    tutorHistory.map((msg, idx) => (
                      <div
                        key={idx}
                        className={`p-2.5 rounded-lg leading-relaxed max-w-[88%] whitespace-pre-wrap ${
                          msg.role === 'user'
                            ? 'ml-auto bg-emerald-600 text-white'
                            : 'bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 text-[#0F172A] dark:text-slate-100'
                        }`}
                      >
                        {msg.text}
                      </div>
                    ))
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const txt = tutorInput;
                    setTutorInput('');
                    sendTutorQuestion(txt);
                  }}
                  className="p-2.5 border-t border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 flex gap-2"
                >
                  <input
                    value={tutorInput}
                    onChange={(e) => setTutorInput(e.target.value)}
                    placeholder="Ask tutor about this module..."
                    className="flex-1 h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={tutorBusy}
                    className="h-9 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            ) : (
              <button
                onClick={() => setFloatingTutorOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-3 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-xl shadow-lg cursor-pointer"
              >
                <MessageSquare className="w-4 h-4 text-emerald-400" />
                <span>Ask AI Tutor</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // SECTION B: OFFICIAL TEACHER-ASSIGNED ASSESSMENTS & QUIZZES
  // ============================================================================
  const myOfficialAttempts = attempts.filter((a) => a.mode === 'official' && a.studentUid === studentUid);

  type DerivedAssessmentBucket = 'available' | 'upcoming' | 'attempted' | 'expired' | 'completed';

  const getBucketForAssessment = (
    asmt: Assessment
  ): {
    bucket: DerivedAssessmentBucket;
    statusLabel: string;
    attempt?: QuizAttempt;
    reassessmentGrant?: ReassessmentAuthorization;
    usedAttemptCount: number;
  } => {
    const asmtAtts = myOfficialAttempts
      .filter((a) => a.assessmentId === asmt.id)
      .sort((a, b) => (b.attemptNumber || 1) - (a.attemptNumber || 1));
    const att = asmtAtts[0];
    const activeGrant = reassessmentAuthorizations.find(
      (r) => r.assessmentId === asmt.id && r.studentUid === studentUid && !r.consumed
    );

    if (att) {
      if (att.submissionStatus === 'in_progress' || att.submissionStatus === 'returned') {
        return {
          bucket: 'available',
          statusLabel: att.submissionStatus === 'returned' ? 'Returned (Resume Allowed)' : 'In Progress',
          attempt: att,
          usedAttemptCount: asmtAtts.length,
        };
      }
      if (activeGrant && asmt.status !== 'closed') {
        return {
          bucket: 'available',
          statusLabel: 'Exceptional Reassessment Authorized',
          attempt: att,
          reassessmentGrant: activeGrant,
          usedAttemptCount: asmtAtts.length,
        };
      }
      if (att.terminatedByProctoring || att.submissionStatus === 'terminated') {
        return {
          bucket: 'attempted',
          statusLabel: 'Closed — 3 Warnings (Locked)',
          attempt: att,
          usedAttemptCount: asmtAtts.length,
        };
      }
      if (asmt.resultsReleased || att.submissionStatus === 'graded') {
        return {
          bucket: 'completed',
          statusLabel: asmt.resultsReleased ? 'Completed & Released' : 'Graded (Pending Release)',
          attempt: att,
          usedAttemptCount: asmtAtts.length,
        };
      }
      return {
        bucket: 'attempted',
        statusLabel: 'Submitted / Pending Review',
        attempt: att,
        usedAttemptCount: asmtAtts.length,
      };
    }
    if (asmt.status === 'scheduled') {
      const startStr = (asmt.startTime || '').trim().toLowerCase();
      let isStarted = !startStr || startStr === 'now' || startStr === 'immediate' || startStr.startsWith('now');
      if (!isStarted && asmt.startTime) {
        const parsed = Date.parse(asmt.startTime);
        if (!Number.isNaN(parsed)) {
          isStarted = Date.now() >= parsed;
        }
      }
      if (isStarted) {
        return {
          bucket: 'available',
          statusLabel: 'Live Now',
          usedAttemptCount: 0,
        };
      }
      return { bucket: 'upcoming', statusLabel: 'Upcoming (Scheduled)', usedAttemptCount: 0 };
    }
    if (asmt.status === 'closed') {
      return { bucket: 'expired', statusLabel: 'Expired / Closed', usedAttemptCount: 0 };
    }
    return {
      bucket: 'available',
      statusLabel: asmt.status === 'live' ? 'Live Now' : 'Available',
      usedAttemptCount: 0,
    };
  };

  if (activeTab !== 'assessments') {
    return (
      <StudentOperationsViews
        activeTab="overview"
        university={university}
        studentProfile={studentProfile}
        departments={departments}
        programs={programs}
        courses={courses}
        modules={modules}
        questions={questions}
        assessments={assessments}
        attempts={attempts}
        proctoringEvents={proctoringEvents}
        pdfDownloadCount={pdfDownloadCount}
        notifications={notifications}
        preferences={preferences}
        onSelectTab={onSelectTab}
        onResumeCourseLearning={(courseId, moduleId) => {
          setSelectedCourseId(courseId);
          setSelectedModuleId(moduleId || '');
          setStudyViewMode('workspace');
          setWorkspacePane('materials');
          onSelectTab('study_hub');
        }}
        onOpenOfficialAssessment={(asmt, startDirectly) => {
          onSelectTab('assessments');
          if (startDirectly) {
            setInspectAssessment(null);
            setConfirmStartAsmt(asmt);
          } else {
            setConfirmStartAsmt(null);
            setInspectAssessment(asmt);
          }
        }}
        onToggleNotificationRead={onToggleNotificationRead}
        onMarkAllNotificationsRead={onMarkAllNotificationsRead}
        onSavePreferences={onSavePreferences}
        onSignOut={onSignOut}
        currentUserEmail={currentUserEmail}
        onRecordEmailLog={onRecordEmailLog}
        onShowToast={onShowToast}
      />
    );
  }

  const filteredAssessments = sortAssessmentsByDeadline(
    assessments
      .map((asmt) => ({ asmt, crs: courses.find((c) => c.id === asmt.courseId), ...getBucketForAssessment(asmt) }))
      .filter(({ asmt, bucket }) => {
        if (asmtFilterTab !== 'all' && bucket !== asmtFilterTab) return false;
        if (asmtCourseFilter !== 'ALL' && asmt.courseId !== asmtCourseFilter) return false;
        if (asmtTypeFilter !== 'ALL' && (asmt.assessmentType || 'quiz') !== asmtTypeFilter) return false;
        if (asmtSearch.trim() && !(asmt.title || '').toLowerCase().includes(asmtSearch.trim().toLowerCase())) return false;
        return true;
      }),
    asmtDeadlineSort
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Official Assessments &amp; Quizzes</h1>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          Teacher-assigned timed exams and graded quizzes governed by single-attempt and focus-monitoring policies.
        </p>
      </div>

      {asmtPolicyError && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-xs text-red-800 dark:text-red-300 flex items-center justify-between gap-2">
          <span>{asmtPolicyError}</span>
          <button onClick={() => setAsmtPolicyError(null)} className="font-semibold underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
        <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        <span>
          Official assessments run in distraction-free full-screen focus mode with copy/paste restrictions and 3-warning tab-switch monitoring. Ungraded practice quizzes stay isolated inside <strong>Course &amp; Module Learning</strong>.
        </span>
      </div>

      {/* Tabs + Search & Filters */}
      <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: 'All' },
            { id: 'available', label: 'Available / Live' },
            { id: 'upcoming', label: 'Upcoming' },
            { id: 'attempted', label: 'Attempted' },
            { id: 'completed', label: 'Completed' },
            { id: 'expired', label: 'Expired' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setAsmtFilterTab(tab.id as typeof asmtFilterTab)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                asmtFilterTab === tab.id
                  ? 'bg-[#4F46E5] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-3 top-3" />
            <input
              value={asmtSearch}
              onChange={(e) => setAsmtSearch(e.target.value)}
              placeholder="Search assessment title..."
              className="w-full h-9 pl-8 pr-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
          </div>
          <select
            value={asmtCourseFilter}
            onChange={(e) => setAsmtCourseFilter(e.target.value)}
            className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
          >
            <option value="ALL">All Enrolled Courses</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.title}
              </option>
            ))}
          </select>
          <select
            value={asmtTypeFilter}
            onChange={(e) => setAsmtTypeFilter(e.target.value)}
            className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
          >
            <option value="ALL">All Types</option>
            <option value="quiz">Quiz</option>
            <option value="midterm">Midterm</option>
            <option value="final">Final Exam</option>
            <option value="assignment">Assignment</option>
          </select>
          <select
            value={asmtDeadlineSort}
            onChange={(e) => setAsmtDeadlineSort(e.target.value as 'soonest' | 'latest')}
            className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
          >
            <option value="soonest">Deadline: Soonest First</option>
            <option value="latest">Deadline: Latest First</option>
          </select>
        </div>
      </div>

      {/* Assessment Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {filteredAssessments.map(({ asmt, crs, bucket, statusLabel, attempt, reassessmentGrant }) => {
          const canStart = bucket === 'available';
          const isResume =
            attempt && (attempt.submissionStatus === 'in_progress' || attempt.submissionStatus === 'returned');

          return (
            <div key={asmt.id} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-mono">
                  <span className="font-bold text-[#4F46E5] dark:text-indigo-400">
                    {crs?.code} · {(asmt.assessmentType || 'quiz').toUpperCase()} · {asmt.totalMarks ?? 20} marks
                  </span>
                  <span
                    className={`font-semibold ${
                      bucket === 'available'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : bucket === 'upcoming'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-[#64748B] dark:text-slate-400'
                    }`}
                  >
                    {statusLabel}
                  </span>
                </div>

                <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">{asmt.title}</h3>
                <div className="text-xs text-[#64748B] dark:text-slate-400">
                  Instructor: <strong className="text-[#0F172A] dark:text-slate-100">{crs?.teacherName || 'Assigned Faculty'}</strong> ·{' '}
                  {asmt.timeLimitMinutes} mins · {(asmt.questionIds || []).length} questions
                </div>

                {reassessmentGrant && (
                  <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 text-[11px] text-indigo-900 dark:text-indigo-200">
                    <strong>Reassessment Authorized:</strong> {reassessmentGrant.reason}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] font-mono text-[#64748B] dark:text-slate-400">
                  <div className="flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Opens: {asmt.startTime || asmt.createdAt || 'Immediate'}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Due: {asmt.dueDate || 'No deadline set'}</span>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <button
                  onClick={() => setInspectAssessment(asmt)}
                  className="px-3.5 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Details &amp; Policy
                </button>

                {canStart ? (
                  <button
                    onClick={() => setConfirmStartAsmt(asmt)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                  >
                    {isResume
                      ? 'Resume Official Attempt'
                      : reassessmentGrant
                      ? 'Start Authorized Reassessment'
                      : 'Start Timed Exam'}
                  </button>
                ) : attempt && asmt.resultsReleased ? (
                  <button
                    onClick={() => onSelectTab('results')}
                    className="px-4 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 rounded-lg cursor-pointer"
                  >
                    {(() => {
                      const releasedGrade = resolveGradeLabel(attempt.scorePercent, university.gradeScale);
                      return `Released: ${attempt.scorePercent}%${releasedGrade ? ` (${releasedGrade})` : ''} · View Results`;
                    })()}
                  </button>
                ) : attempt ? (
                  <button
                    onClick={() => onSelectTab('attempts')}
                    className="px-4 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    View Submission Status
                  </button>
                ) : (
                  <span className="text-xs font-semibold text-[#64748B] dark:text-slate-400">
                    {bucket === 'upcoming' ? 'Opens at scheduled window' : 'Submission window closed'}
                  </span>
                )}
              </div>
            </div>
          );
        })}

        {filteredAssessments.length === 0 && (
          <div className="md:col-span-2 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-10 text-center text-xs text-[#64748B] dark:text-slate-400">
            No official assessments match your selected tab or filter criteria.
          </div>
        )}
      </div>

      {/* Assessment Details Modal */}
      {inspectAssessment && (() => {
        const crs = courses.find((c) => c.id === inspectAssessment.courseId);
        const { bucket, statusLabel, reassessmentGrant, usedAttemptCount } =
          getBucketForAssessment(inspectAssessment);
        const qTypes = Array.from(
          new Set(
            (inspectAssessment.questionIds || [])
              .map((qid) => questions.find((q) => q.id === qid)?.type)
              .filter(Boolean)
          )
        );
        return (
          <div
            {...inspectBackdrop}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div className="bg-[#14141C] border border-[#272735] rounded-2xl p-6 max-w-lg w-full space-y-5 text-xs shadow-2xl">
              <div className="flex items-start justify-between border-b border-[#232332] pb-4 gap-3">
                <div>
                  <div className="font-mono font-bold text-[#8B75FF] tracking-wide">
                    {crs?.code} · {(inspectAssessment.assessmentType || 'quiz').toUpperCase()}
                  </div>
                  <h3 className="text-lg font-bold text-white mt-0.5">{inspectAssessment.title}</h3>
                </div>
                <button
                  onClick={() => setInspectAssessment(null)}
                  className="text-[#8B8FA3] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-sm text-[#D1D5DB] leading-relaxed">
                  {inspectAssessment.instructions || 'Complete all items carefully within the official timed window.'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3.5 p-4 rounded-xl bg-[#1B1B26] border border-[#2E2E40]">
                <div>
                  <div className="text-[#8B8FA3] mb-0.5">Availability Window</div>
                  <div className="font-mono font-semibold text-white">
                    {inspectAssessment.startTime || 'Now'} → {inspectAssessment.dueDate}
                  </div>
                </div>
                <div>
                  <div className="text-[#8B8FA3] mb-0.5">Duration &amp; Marks</div>
                  <div className="font-mono font-semibold text-white">
                    {inspectAssessment.timeLimitMinutes} mins · {inspectAssessment.totalMarks ?? 20} marks
                  </div>
                </div>
                <div>
                  <div className="text-[#8B8FA3] mb-0.5">Attempts Allowed / Used</div>
                  <div className="font-mono font-semibold text-white">
                    {usedAttemptCount} / {reassessmentGrant ? usedAttemptCount + 1 : Math.max(1, usedAttemptCount)} allowed ({statusLabel})
                  </div>
                </div>
                <div>
                  <div className="text-[#8B8FA3] mb-0.5">Question Types</div>
                  <div className="font-mono font-semibold text-white">
                    {qTypes.length > 0 ? qTypes.join(', ').toUpperCase() : 'MCQ'}
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-[#2E2E40] bg-[#1B1B26] text-[#B4B8C8] leading-relaxed">
                <strong className="text-white">Result Visibility:</strong>{' '}
                {inspectAssessment.resultsReleased
                  ? 'Grades released by instructor.'
                  : 'Scores & feedback remain hidden until instructor releases results.'}{' '}
                {inspectAssessment.showAnswerKeyOnRelease === false
                  ? 'Answer key release disabled.'
                  : 'Answer key available upon release.'}
              </div>

              <div className="flex justify-end gap-2.5 pt-1">
                <button
                  onClick={() => setInspectAssessment(null)}
                  className="px-4 py-2.5 font-semibold text-[#E5E7EB] bg-[#1A1A24] border border-[#2E2E40] hover:bg-[#242433] rounded-xl cursor-pointer transition-colors"
                >
                  Close
                </button>
                {bucket === 'available' && (
                  <button
                    onClick={() => {
                      const target = inspectAssessment;
                      setInspectAssessment(null);
                      setConfirmStartAsmt(target);
                    }}
                    className="px-5 py-2.5 font-semibold text-white bg-[#6246EA] hover:bg-[#5438DC] rounded-xl cursor-pointer shadow-[0_0_20px_rgba(98,70,234,0.3)] transition-colors"
                  >
                    Proceed to Exam Start
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Confirmation Modal for Timed Official Exam */}
      {confirmStartAsmt && (
        <div
          {...confirmStartBackdrop}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-[#14141C] border border-[#272735] rounded-2xl p-6 max-w-lg w-full space-y-5 shadow-2xl">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#232332]">
              <div className="flex items-center gap-3 font-bold text-base sm:text-lg text-white">
                <span className="w-9 h-9 rounded-full bg-[#211A42] border border-[#3E317A] flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-4.5 h-4.5 text-[#7C65F7]" />
                </span>
                <span>Confirm Official Timed Assessment</span>
              </div>
              <button
                onClick={() => setConfirmStartAsmt(null)}
                className="text-[#8B8FA3] hover:text-white cursor-pointer"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>
            <div className="space-y-4 text-sm text-[#B4B8C8] leading-relaxed">
              <p>
                You are starting <strong className="text-white">{confirmStartAsmt.title}</strong> ({confirmStartAsmt.timeLimitMinutes} minutes,{' '}
                {(confirmStartAsmt.questionIds || []).length} questions, single submission).
              </p>
              <p>
                Launching opens a dedicated, distraction-free full-screen Exam Focus Mode (sidebar and menus hidden) showing only your questions, options, Previous/Next controls, and live countdown timer.
              </p>
              <div className="p-4 rounded-xl bg-[#1B1B26] border border-[#2E2E40] text-[#D1D5DB] text-[13px] leading-relaxed">
                Copy/paste and right-click are restricted. Switching tabs, losing window focus, or exiting full screen (e.g. pressing Esc) logs warnings — on the <strong className="text-white">3rd warning</strong>, the exam closes and locks permanently (cannot be retried or submitted) and notifies your instructor. When the timer reaches <strong className="text-white">00:00</strong>, the assessment auto-submits automatically even if unanswered.
              </div>
            </div>
            <div className="flex gap-3 pt-1">
              <button
                onClick={() => setConfirmStartAsmt(null)}
                className="flex-1 py-2.5 text-sm font-semibold text-[#E5E7EB] bg-[#1A1A24] border border-[#2E2E40] hover:bg-[#242433] rounded-xl cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => launchOfficialAssessment(confirmStartAsmt)}
                className="flex-1 py-2.5 text-sm font-semibold text-white bg-[#6246EA] hover:bg-[#5438DC] rounded-xl cursor-pointer shadow-[0_0_20px_rgba(98,70,234,0.3)] transition-colors"
              >
                Start Official Assessment
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
