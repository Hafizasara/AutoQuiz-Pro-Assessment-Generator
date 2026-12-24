import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  Filter,
  Loader2,
  Lock,
  Paperclip,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  resolveUniversityPlan,
  type AiPolicyConfig,
  type AiUsageLog,
  type Assessment,
  type BloomLevel,
  type Course,
  type CourseModule,
  type Department,
  type DifficultyLevel,
  type LectureMaterial,
  type QuestionItem,
  type QuestionType,
  type QuizAttempt,
  type University,
} from '../../types';
import { getAuthHeaders } from '../../utils/authHeader';
import {
  extractTextFromLectureFile,
  isPlaceholderMaterialText,
} from '../../utils/documentTextExtractor';
import { useBackdropDismiss } from '../../utils/modalDismiss';

const BLOOM_LEVELS: BloomLevel[] = ['Remember', 'Understand', 'Apply', 'Analyze', 'Evaluate', 'Create'];

interface TeacherAssessmentStudioProps {
  activeTab: 'generator' | 'bank' | 'assessments';
  university: University;
  departments?: Department[];
  courses: Course[];
  activeCourse?: Course;
  onSelectCourse: (courseId: string) => void;
  modules: CourseModule[];
  materials: LectureMaterial[];
  questions: QuestionItem[];
  assessments: Assessment[];
  attempts: QuizAttempt[];
  aiLogs: AiUsageLog[];
  aiPolicy: AiPolicyConfig;
  assignedCourseIds: string[];
  teacherUid: string;
  teacherName: string;
  teacherDailyAiLimit?: number;
  preselectedAssessmentId?: string | null;
  onSaveGeneratedQuestions: (items: Omit<QuestionItem, 'id'>[], logId?: string) => string[];
  onAddManualQuestion: (item: Omit<QuestionItem, 'id'>) => void;
  onUpdateQuestion: (qId: string, patch: Partial<QuestionItem>) => void;
  onDeleteQuestion: (qId: string) => void;
  onCreateAssessment: (asmt: Omit<Assessment, 'id'>) => string;
  onUpdateAssessment: (asmtId: string, patch: Partial<Assessment>) => void;
  onDeleteAssessment: (asmtId: string) => void;
  onToggleAssessmentRelease: (asmtId: string) => void;
  onConsumeAssessmentQuota: (asmtId: string, reason: 'live' | 'scheduled' | 'export') => void;
  onExportAssessmentAction: (asmt: Assessment, format: 'docx' | 'pdf' | 'moodle_xml') => Promise<void>;
  onAddMaterial?: (mat: Omit<LectureMaterial, 'id' | 'version' | 'updatedAt'>) => string;
  onUpdateMaterial?: (matId: string, patch: Partial<LectureMaterial>) => void;
  onRecordAiUsage: (
    feature: 'question_gen' | 'study_notes' | 'flashcards',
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
  ) => string;
  onSelectTab: (tab: string) => void;
  onExportBank?: () => void;
}

export function TeacherAssessmentStudio({
  activeTab,
  university,
  departments = [],
  courses,
  activeCourse,
  onSelectCourse,
  modules,
  materials,
  questions,
  assessments,
  attempts,
  aiLogs,
  aiPolicy,
  assignedCourseIds,
  teacherUid,
  teacherName,
  teacherDailyAiLimit = 60,
  onSaveGeneratedQuestions,
  onAddManualQuestion,
  onUpdateQuestion,
  onDeleteQuestion,
  onCreateAssessment,
  onUpdateAssessment,
  onDeleteAssessment,
  onToggleAssessmentRelease,
  onConsumeAssessmentQuota,
  onExportAssessmentAction,
  onAddMaterial,
  onUpdateMaterial,
  onRecordAiUsage,
  onSelectTab,
  onExportBank,
}: TeacherAssessmentStudioProps) {
  const plan = resolveUniversityPlan(university);
  const hasTeacherAISuite = plan.includesTeacherAISuite;
  const deptById = new Map(departments.map((d) => [d.id, d]));

  const courseModules = modules
    .filter((m) => m.courseId === activeCourse?.id)
    .sort((a, b) => a.orderIndex - b.orderIndex);
  const courseMaterials = materials.filter(
    (m) => Boolean(activeCourse?.id) && m.universityId === university.id && m.courseId === activeCourse?.id
  );

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const usedAiTodayForCourse = activeCourse
    ? aiLogs.filter(
        (l) =>
          l.universityId === university.id &&
          l.success &&
          l.feature === 'question_gen' &&
          (l.courseId === activeCourse.id || l.courseCode === activeCourse.code) &&
          (l.createdAt.startsWith(todayPrefix) || l.createdAt.startsWith('2026-12-14'))
      ).length
    : 0;
  const remainingCourseQuota = Math.max(0, aiPolicy.teacherCourseDailyQuota - usedAiTodayForCourse);
  const teacherAiUsedToday = aiLogs.filter(
    (l) =>
      l.universityId === university.id &&
      l.success &&
      (l.actorUid === teacherUid || l.teacherUid === teacherUid) &&
      l.createdAt.startsWith(todayPrefix)
  ).length;
  const remainingTeacherDailyCredits = Math.max(0, teacherDailyAiLimit - teacherAiUsedToday);

  // ---------------- AI GENERATOR STATE ----------------
  const maxAllowedQuestions = Math.min(Math.max(aiPolicy.maxQuestionsPerGen || 60, 1), 60);
  const [genForm, setGenForm] = useState({
    moduleId: courseModules[0]?.id || '',
    materialId: '',
    customText: '',
    topic: '',
    selectedCategories: ['mcq'] as QuestionType[],
    categoryCounts: { mcq: 10, short_answer: 0, coding: 0 } as Record<QuestionType, number>,
    count: 10,
    totalMarks: 25,
    timeLimitMinutes: 30,
    difficultyPercentages: { easy: 30, medium: 50, hard: 20 },
    selectedBloomLevels: ['Remember', 'Understand', 'Apply', 'Analyze', 'Evaluate', 'Create'] as BloomLevel[],
    bloomPercentages: {
      Remember: 15,
      Understand: 25,
      Apply: 30,
      Analyze: 15,
      Evaluate: 10,
      Create: 5,
    } as Record<BloomLevel, number>,
    customInstructions: '',
    poolScope: 'official' as 'official' | 'practice' | 'both',
  });
  const [draftQuestions, setDraftQuestions] = useState<Omit<QuestionItem, 'id'>[]>([]);
  const [lastLogId, setLastLogId] = useState<string | undefined>(undefined);
  const [genLoading, setGenLoading] = useState(false);
  const [genStatus, setGenStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const genInFlightRef = useRef(false);
  const saveReviewInFlightRef = useRef(false);
  const exportInFlightRef = useRef(false);
  const [exportBusyKey, setExportBusyKey] = useState<string | null>(null);

  // ---------------- QUESTION BANK STATE ----------------
  const [bankSearch, setBankSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [filterCourse, setFilterCourse] = useState('ALL');
  const [filterModule, setFilterModule] = useState('ALL');
  const [filterType, setFilterType] = useState('ALL');
  const [filterDifficulty, setFilterDifficulty] = useState('ALL');
  const [filterBloom, setFilterBloom] = useState('ALL');
  const [filterSource, setFilterSource] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterPoolScope, setFilterPoolScope] = useState('ALL');
  const [bankPage, setBankPage] = useState(1);
  const bankPageSize = 6;
  const [selectedQIds, setSelectedQIds] = useState<string[]>([]);
  const [bulkTargetAsmtId, setBulkTargetAsmtId] = useState(assessments[0]?.id || '');
  const [drawerQId, setDrawerQId] = useState<string | null>(null);
  const [drawerEditMode, setDrawerEditMode] = useState(false);
  const [drawerDraft, setDrawerDraft] = useState<Partial<QuestionItem>>({});
  const [showAddQModal, setShowAddQModal] = useState(false);
  const [newQForm, setNewQForm] = useState({
    courseId: activeCourse?.id || courses[0]?.id || '',
    moduleId: courseModules[0]?.id || '',
    topic: '',
    type: 'mcq' as QuestionType,
    difficulty: 'medium' as DifficultyLevel,
    bloomLevel: 'Apply' as BloomLevel,
    poolScope: 'official' as 'official' | 'practice' | 'both',
    marks: 5,
    prompt: '',
    optionsText: 'Option A\nOption B\nOption C\nOption D',
    correctAnswer: 'Option A',
    explanation: '',
    rubric: '',
    codeTestCases: '',
  });
  const [bankNotice, setBankNotice] = useState<string | null>(null);

  // ---------------- ASSESSMENTS STATE ----------------
  const [asmtForm, setAsmtForm] = useState({
    title: '',
    assessmentType: 'quiz' as NonNullable<Assessment['assessmentType']>,
    instructions: 'Answer all questions independently within the allotted window.',
    assignedGroup: 'All Enrolled Students',
    timeLimitMinutes: 30,
    proctoringEnabled: true,
    allowReopen: false,
    dueDate: '2026-12-30',
    status: 'draft' as 'draft' | 'scheduled' | 'live',
    selectedQuestionIds: [] as string[],
    attachedMaterialIds: [] as string[],
  });
  const [formAttachOpen, setFormAttachOpen] = useState(false);
  const [asmtAttachTargetId, setAsmtAttachTargetId] = useState<string | null>(null);
  const [asmtAttachTab, setAsmtAttachTab] = useState<'local' | 'repository'>('local');
  const [allowCrossPoolPracticeReuse, setAllowCrossPoolPracticeReuse] = useState(false);
  const [editingAsmtId, setEditingAsmtId] = useState<string | null>(null);
  const [previewAsmt, setPreviewAsmt] = useState<Assessment | null>(null);
  const [asmtNotice, setAsmtNotice] = useState<string | null>(null);

  const handleUploadMaterialForAssessment = async (
    file: File,
    onLinked: (newMatId: string, matTitle: string, extractWarning?: string) => void
  ) => {
    if (!activeCourse || !onAddMaterial) return;
    const result = await extractTextFromLectureFile(file);
    if (result.blockedBySecurity) {
      const msg =
        result.warning || `Upload blocked for security: "${result.fileName}" contains suspicious or unsafe content.`;
      setAsmtNotice(msg);
      return;
    }
    const createdId = onAddMaterial({
      universityId: university.id,
      courseId: activeCourse.id,
      moduleId: courseModules[0]?.id || '',
      moduleIds: courseModules[0]?.id ? [courseModules[0].id] : [],
      folder: 'Assessment Attachments',
      topic: asmtForm.title.trim() || 'Official Exam Reference',
      title: result.title,
      fileType: result.fileType,
      fileSizeLabel: result.fileSizeLabel,
      processingStatus: result.ok ? 'ready' : 'failed',
      contentText: result.contentText,
      figures: result.figures,
      visibility: 'shared',
      sourceType: 'local',
      fileName: result.fileName,
      uploadedByUid: teacherUid,
      uploaderName: teacherName,
    });
    onLinked(createdId, result.title, result.ok ? result.warning : result.warning || 'No readable text extracted from this file.');
  };

  const drawerBackdrop = useBackdropDismiss(() => setDrawerQId(null));
  const addQBackdrop = useBackdropDismiss(() => setShowAddQModal(false));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerQId(null);
        setPreviewAsmt(null);
        setShowAddQModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const CourseSwitcher = (
    <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">
          Active Course Context
          {activeCourse && deptById.get(activeCourse.departmentId) && (
            <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 text-[10px] font-mono font-bold text-[#4F46E5] dark:text-indigo-300">
              {deptById.get(activeCourse.departmentId)?.code}
            </span>
          )}
        </div>
        <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100">
          {activeCourse ? `${activeCourse.code} — ${activeCourse.title}` : 'No assigned course'}
        </div>
      </div>
      <select
        value={activeCourse?.id || ''}
        onChange={(e) => onSelectCourse(e.target.value)}
        className="h-9 px-3 text-xs font-semibold bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
      >
        {courses.map((c) => {
          const cDept = deptById.get(c.departmentId);
          return (
            <option key={c.id} value={c.id}>
              {cDept ? `[${cDept.code}] ` : ''}{c.code} — {c.title}
            </option>
          );
        })}
      </select>
    </div>
  );

  // ============================================================================
  // 4. GENERATE ASSESSMENT (AI ASSESSMENT GENERATION)
  // ============================================================================
  if (activeTab === 'generator') {
    if (!hasTeacherAISuite) {
      return (
        <div className="space-y-6">
          {CourseSwitcher}
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-8 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-400 mb-2">
              <Lock className="w-4 h-4" />
              <span>Subscription Entitlement Required</span>
            </div>
            <h2 className="text-xl font-bold text-[#0F172A] dark:text-slate-100">
              Teacher AI Assessment &amp; Exam Suite is Locked on {plan.name}
            </h2>
            <p className="text-sm text-[#64748B] dark:text-slate-400 mt-2 leading-relaxed">
              Your institution ({university.name}) is on the <strong>{plan.name}</strong> plan, which excludes Teacher AI Assessment Generation. Ask your Super Admin or University Admin to upgrade to the <strong>All-Inclusive Suite</strong>.
            </p>
          </div>
        </div>
      );
    }

    const CATEGORY_ORDER: QuestionType[] = ['mcq', 'short_answer', 'coding'];
    const CATEGORY_META: Record<QuestionType, { title: string; subtitle: string; short: string }> = {
      mcq: { title: 'MCQ', subtitle: 'Multiple Choice', short: 'MCQ' },
      short_answer: { title: 'Short Answer', subtitle: 'Brief Response', short: 'Short Answer' },
      coding: { title: 'Coding', subtitle: 'Code Challenges', short: 'Coding' },
    };
    const DIFFICULTY_PRESETS = [
      { id: 'balanced', label: 'Balanced (30/50/20)', values: { easy: 30, medium: 50, hard: 20 } },
      { id: 'beginner', label: 'Beginner (60/30/10)', values: { easy: 60, medium: 30, hard: 10 } },
      { id: 'advanced', label: 'Advanced (15/45/40)', values: { easy: 15, medium: 45, hard: 40 } },
    ] as const;
    const STANDARD_BLOOM_MIX: Record<BloomLevel, number> = {
      Remember: 15,
      Understand: 25,
      Apply: 30,
      Analyze: 15,
      Evaluate: 10,
      Create: 5,
    };

    const orderedSelectedCategories = CATEGORY_ORDER.filter((c) => genForm.selectedCategories.includes(c));
    const diffPctSum =
      genForm.difficultyPercentages.easy +
      genForm.difficultyPercentages.medium +
      genForm.difficultyPercentages.hard;
    const bloomPctSum = genForm.selectedBloomLevels.reduce(
      (sum, b) => sum + (genForm.bloomPercentages[b] || 0),
      0
    );

    const dominantDifficulty: DifficultyLevel =
      genForm.difficultyPercentages.hard >= genForm.difficultyPercentages.medium &&
      genForm.difficultyPercentages.hard >= genForm.difficultyPercentages.easy
        ? 'hard'
        : genForm.difficultyPercentages.easy > genForm.difficultyPercentages.medium
        ? 'easy'
        : 'medium';

    const dominantBloom: BloomLevel =
      [...genForm.selectedBloomLevels].sort(
        (a, b) => (genForm.bloomPercentages[b] || 0) - (genForm.bloomPercentages[a] || 0)
      )[0] || 'Apply';

    const distributeAcrossCategories = (
      total: number,
      cats: QuestionType[],
      weights?: Record<QuestionType, number>
    ): Record<QuestionType, number> => {
      const next: Record<QuestionType, number> = { mcq: 0, short_answer: 0, coding: 0 };
      if (cats.length === 0) return next;
      if (cats.length === 1) {
        next[cats[0]] = total;
        return next;
      }
      const weightSum = weights ? cats.reduce((s, c) => s + Math.max(0, weights[c] || 0), 0) : 0;
      if (weightSum <= 0) {
        const base = Math.floor(total / cats.length);
        let rem = total % cats.length;
        cats.forEach((c) => {
          next[c] = base + (rem > 0 ? 1 : 0);
          if (rem > 0) rem -= 1;
        });
        return next;
      }
      const exacts = cats.map((c) => {
        const exact = (total * Math.max(0, weights![c] || 0)) / weightSum;
        const floored = total >= cats.length ? Math.max(1, Math.floor(exact)) : Math.floor(exact);
        next[c] = floored;
        return { c, rem: exact - floored };
      });
      let currentSum = cats.reduce((s, c) => s + next[c], 0);
      while (currentSum > total) {
        const removable = [...cats].sort((a, b) => next[b] - next[a]).find((c) => next[c] > 1);
        if (!removable) break;
        next[removable] -= 1;
        currentSum -= 1;
      }
      exacts.sort((a, b) => b.rem - a.rem);
      let idx = 0;
      while (currentSum < total && idx < exacts.length * 4) {
        const targetCat = exacts[idx % exacts.length].c;
        next[targetCat] += 1;
        currentSum += 1;
        idx += 1;
      }
      return next;
    };

    const toggleCategory = (cat: QuestionType) => {
      const exists = orderedSelectedCategories.includes(cat);
      if (exists && orderedSelectedCategories.length === 1) return;
      const nextSelected = exists
        ? orderedSelectedCategories.filter((c) => c !== cat)
        : CATEGORY_ORDER.filter((c) => c === cat || orderedSelectedCategories.includes(c));
      const nextTotal = Math.min(maxAllowedQuestions, Math.max(nextSelected.length, genForm.count));
      const nextCounts = distributeAcrossCategories(nextTotal, nextSelected);
      setGenForm((prev) => ({
        ...prev,
        selectedCategories: nextSelected,
        count: nextTotal,
        categoryCounts: nextCounts,
      }));
    };

    const handleTotalCountChange = (rawStr: string) => {
      if (rawStr === '') {
        setGenForm((prev) => ({ ...prev, count: 0 }));
        return;
      }
      const parsed = Math.floor(Number(rawStr));
      if (Number.isNaN(parsed)) return;
      const safe = Math.min(maxAllowedQuestions, Math.max(1, parsed));
      const nextCounts = distributeAcrossCategories(safe, orderedSelectedCategories, genForm.categoryCounts);
      setGenForm((prev) => ({
        ...prev,
        count: safe,
        categoryCounts: nextCounts,
      }));
    };

    const clampTotalCountOnBlur = () => {
      const minRequired = orderedSelectedCategories.length > 1 ? orderedSelectedCategories.length : 1;
      const safe = Math.min(maxAllowedQuestions, Math.max(minRequired, genForm.count || minRequired));
      const nextCounts = distributeAcrossCategories(safe, orderedSelectedCategories, genForm.categoryCounts);
      setGenForm((prev) => ({
        ...prev,
        count: safe,
        categoryCounts: nextCounts,
      }));
    };

    const handleCategoryCountChange = (cat: QuestionType, rawStr: string) => {
      if (rawStr === '') {
        setGenForm((prev) => ({
          ...prev,
          categoryCounts: { ...prev.categoryCounts, [cat]: 0 },
        }));
        return;
      }
      const parsed = Math.floor(Number(rawStr));
      if (Number.isNaN(parsed)) return;
      const othersSum = orderedSelectedCategories
        .filter((c) => c !== cat)
        .reduce((s, c) => s + (genForm.categoryCounts[c] || 0), 0);
      const maxForCat = Math.max(1, maxAllowedQuestions - othersSum);
      const clamped = Math.min(maxForCat, Math.max(1, parsed));
      const nextCounts = { ...genForm.categoryCounts, [cat]: clamped };
      const nextTotal = orderedSelectedCategories.reduce((s, c) => s + (nextCounts[c] || 0), 0);
      setGenForm((prev) => ({
        ...prev,
        categoryCounts: nextCounts,
        count: Math.min(maxAllowedQuestions, nextTotal),
      }));
    };

    const clampCategoryCountOnBlur = (cat: QuestionType) => {
      if ((genForm.categoryCounts[cat] || 0) >= 1) return;
      handleCategoryCountChange(cat, '1');
    };

    const handleDifficultySliderChange = (key: 'easy' | 'medium' | 'hard', rawVal: number) => {
      const target = Math.min(100, Math.max(0, Math.round(rawVal)));
      const otherKeys = (['easy', 'medium', 'hard'] as const).filter((k) => k !== key);
      const remaining = 100 - target;
      const prev = genForm.difficultyPercentages;
      const otherSum = otherKeys.reduce((s, k) => s + prev[k], 0);
      const next = { ...prev, [key]: target };
      if (otherSum <= 0) {
        const first = Math.floor(remaining / 2);
        next[otherKeys[0]] = first;
        next[otherKeys[1]] = remaining - first;
      } else {
        const first = Math.round((prev[otherKeys[0]] / otherSum) * remaining);
        next[otherKeys[0]] = Math.min(remaining, Math.max(0, first));
        next[otherKeys[1]] = Math.max(0, remaining - next[otherKeys[0]]);
      }
      setGenForm((p) => ({ ...p, difficultyPercentages: next }));
    };

    const balanceDifficultyTo100 = () => {
      const { easy, medium, hard } = genForm.difficultyPercentages;
      const sum = easy + medium + hard;
      if (sum <= 0) {
        setGenForm((prev) => ({ ...prev, difficultyPercentages: { easy: 30, medium: 50, hard: 20 } }));
        return;
      }
      const nextEasy = Math.round((easy / sum) * 100);
      const nextMedium = Math.round((medium / sum) * 100);
      const nextHard = Math.max(0, 100 - nextEasy - nextMedium);
      setGenForm((prev) => ({
        ...prev,
        difficultyPercentages: { easy: nextEasy, medium: nextMedium, hard: nextHard },
      }));
    };

    const toggleBloomLevel = (level: BloomLevel) => {
      const exists = genForm.selectedBloomLevels.includes(level);
      if (exists && genForm.selectedBloomLevels.length === 1) return;
      const nextSelected = exists
        ? genForm.selectedBloomLevels.filter((b) => b !== level)
        : BLOOM_LEVELS.filter((b) => b === level || genForm.selectedBloomLevels.includes(b));
      const nextPct: Record<BloomLevel, number> = {
        Remember: 0,
        Understand: 0,
        Apply: 0,
        Analyze: 0,
        Evaluate: 0,
        Create: 0,
      };
      nextSelected.forEach((b) => {
        nextPct[b] = genForm.bloomPercentages[b] || 0;
      });
      if (!exists) {
        nextPct[level] = Math.max(10, Math.round(100 / nextSelected.length));
      }
      const rawSum = nextSelected.reduce((s, b) => s + (nextPct[b] || 0), 0);
      if (rawSum <= 0) {
        const base = Math.floor(100 / nextSelected.length);
        let rem = 100 % nextSelected.length;
        nextSelected.forEach((b) => {
          nextPct[b] = base + (rem > 0 ? 1 : 0);
          if (rem > 0) rem -= 1;
        });
      } else {
        let running = 0;
        nextSelected.forEach((b, i) => {
          if (i === nextSelected.length - 1) {
            nextPct[b] = Math.max(0, 100 - running);
          } else {
            const val = Math.round(((nextPct[b] || 0) / rawSum) * 100);
            nextPct[b] = val;
            running += val;
          }
        });
      }
      setGenForm((prev) => ({
        ...prev,
        selectedBloomLevels: nextSelected,
        bloomPercentages: nextPct,
      }));
    };

    const handleBloomSliderChange = (level: BloomLevel, rawVal: number) => {
      const active = genForm.selectedBloomLevels;
      if (!active.includes(level)) return;
      if (active.length === 1) {
        setGenForm((prev) => ({
          ...prev,
          bloomPercentages: {
            Remember: 0,
            Understand: 0,
            Apply: 0,
            Analyze: 0,
            Evaluate: 0,
            Create: 0,
            [level]: 100,
          },
        }));
        return;
      }
      const target = Math.min(100, Math.max(0, Math.round(rawVal)));
      const remaining = 100 - target;
      const otherActive = active.filter((b) => b !== level);
      const prev = genForm.bloomPercentages;
      const otherSum = otherActive.reduce((s, b) => s + (prev[b] || 0), 0);
      const nextPct: Record<BloomLevel, number> = {
        Remember: 0,
        Understand: 0,
        Apply: 0,
        Analyze: 0,
        Evaluate: 0,
        Create: 0,
        [level]: target,
      };
      if (otherSum <= 0) {
        const base = Math.floor(remaining / otherActive.length);
        let rem = remaining % otherActive.length;
        otherActive.forEach((b) => {
          nextPct[b] = base + (rem > 0 ? 1 : 0);
          if (rem > 0) rem -= 1;
        });
      } else {
        let running = 0;
        otherActive.forEach((b, i) => {
          if (i === otherActive.length - 1) {
            nextPct[b] = Math.max(0, remaining - running);
          } else {
            const val = Math.round(((prev[b] || 0) / otherSum) * remaining);
            nextPct[b] = Math.min(remaining - running, Math.max(0, val));
            running += nextPct[b];
          }
        });
      }
      setGenForm((p) => ({ ...p, bloomPercentages: nextPct }));
    };

    const splitSelectedBloomsEvenly = () => {
      const active = genForm.selectedBloomLevels;
      if (active.length === 0) return;
      const nextPct: Record<BloomLevel, number> = {
        Remember: 0,
        Understand: 0,
        Apply: 0,
        Analyze: 0,
        Evaluate: 0,
        Create: 0,
      };
      const base = Math.floor(100 / active.length);
      let rem = 100 % active.length;
      active.forEach((b) => {
        nextPct[b] = base + (rem > 0 ? 1 : 0);
        if (rem > 0) rem -= 1;
      });
      setGenForm((prev) => ({ ...prev, bloomPercentages: nextPct }));
    };

    const balanceSelectedBloomsTo100 = () => {
      const active = genForm.selectedBloomLevels;
      if (active.length === 0) return;
      const sum = active.reduce((s, b) => s + (genForm.bloomPercentages[b] || 0), 0);
      const nextPct: Record<BloomLevel, number> = {
        Remember: 0,
        Understand: 0,
        Apply: 0,
        Analyze: 0,
        Evaluate: 0,
        Create: 0,
      };
      if (sum <= 0) {
        const base = Math.floor(100 / active.length);
        let rem = 100 % active.length;
        active.forEach((b) => {
          nextPct[b] = base + (rem > 0 ? 1 : 0);
          if (rem > 0) rem -= 1;
        });
      } else {
        let running = 0;
        active.forEach((b, i) => {
          if (i === active.length - 1) {
            nextPct[b] = Math.max(0, 100 - running);
          } else {
            const val = Math.round(((genForm.bloomPercentages[b] || 0) / sum) * 100);
            nextPct[b] = val;
            running += val;
          }
        });
      }
      setGenForm((prev) => ({ ...prev, bloomPercentages: nextPct }));
    };

    const appendQuickInstruction = (snippet: string) => {
      setGenForm((prev) => {
        const current = prev.customInstructions.trim();
        if (current.toLowerCase().includes(snippet.toLowerCase())) return prev;
        return {
          ...prev,
          customInstructions: current ? `${current}; ${snippet}` : snippet,
        };
      });
    };

    const categorySelectionSummary =
      orderedSelectedCategories.length === 3
        ? 'Mixed / All 3 Categories'
        : orderedSelectedCategories.length === 1
        ? `${CATEGORY_META[orderedSelectedCategories[0]].title} Category Only`
        : orderedSelectedCategories.map((c) => CATEGORY_META[c].title).join(' + ');

    const handleGenerate = async (e: React.FormEvent) => {
      e.preventDefault();
      if (genInFlightRef.current || genLoading) return;
      const targetCourse = activeCourse || courses[0];
      if (!targetCourse) {
        setGenStatus({
          type: 'err',
          text: 'No assigned course found for question generation. Select or create a course first.',
        });
        return;
      }
      if (remainingCourseQuota <= 0) {
        setGenStatus({
          type: 'err',
          text: `Daily AI quota reached (${aiPolicy.teacherCourseDailyQuota}/${aiPolicy.teacherCourseDailyQuota}) for ${targetCourse.code}. Resets at ${aiPolicy.resetTime} ${aiPolicy.resetTimezone}.`,
        });
        return;
      }
      if (remainingTeacherDailyCredits <= 0) {
        setGenStatus({
          type: 'err',
          text: `Your personal daily faculty AI credit limit (${teacherAiUsedToday}/${teacherDailyAiLimit} runs today) has been reached. Contact your university admin if you need a higher daily limit.`,
        });
        return;
      }
      let effectiveDiff = genForm.difficultyPercentages;
      if (diffPctSum !== 100) {
        if (diffPctSum <= 0) {
          effectiveDiff = { easy: 30, medium: 50, hard: 20 };
        } else {
          const ne = Math.round((effectiveDiff.easy / diffPctSum) * 100);
          const nm = Math.round((effectiveDiff.medium / diffPctSum) * 100);
          effectiveDiff = { easy: ne, medium: nm, hard: Math.max(0, 100 - ne - nm) };
        }
        setGenForm((prev) => ({ ...prev, difficultyPercentages: effectiveDiff }));
      }

      const activeBlooms =
        genForm.selectedBloomLevels.length > 0 ? genForm.selectedBloomLevels : (['Apply'] as BloomLevel[]);
      let effectiveBloom = genForm.bloomPercentages;
      const activeBloomSum = activeBlooms.reduce((s, b) => s + (effectiveBloom[b] || 0), 0);
      if (activeBloomSum !== 100) {
        const nextPct: Record<BloomLevel, number> = {
          Remember: 0,
          Understand: 0,
          Apply: 0,
          Analyze: 0,
          Evaluate: 0,
          Create: 0,
        };
        if (activeBloomSum <= 0) {
          const base = Math.floor(100 / activeBlooms.length);
          let rem = 100 % activeBlooms.length;
          activeBlooms.forEach((b) => {
            nextPct[b] = base + (rem > 0 ? 1 : 0);
            if (rem > 0) rem -= 1;
          });
        } else {
          let running = 0;
          activeBlooms.forEach((b, i) => {
            if (i === activeBlooms.length - 1) {
              nextPct[b] = Math.max(0, 100 - running);
            } else {
              const val = Math.round(((effectiveBloom[b] || 0) / activeBloomSum) * 100);
              nextPct[b] = val;
              running += val;
            }
          });
        }
        effectiveBloom = nextPct;
        setGenForm((prev) => ({ ...prev, selectedBloomLevels: activeBlooms, bloomPercentages: nextPct }));
      }

      const chosenMaterial = courseMaterials.find((m) => m.id === genForm.materialId);
      const chosenModule = courseModules.find((m) => m.id === genForm.moduleId);
      const customExcerpt = genForm.customText.trim();
      const chosenMatUsable = chosenMaterial ? !isPlaceholderMaterialText(chosenMaterial.contentText) : false;

      if (chosenMaterial && !chosenMatUsable && customExcerpt.length < 30) {
        setGenStatus({
          type: 'err',
          text: `"${chosenMaterial.title}" does not contain extracted lecture text yet (only metadata/placeholder or an unreadable file was saved). Please re-upload the PDF, DOCX, or PPTX file in Lecture Materials—or paste the lecture text below—so questions are generated directly from your lecture content.`,
        });
        return;
      }

      const combinedText = [chosenMatUsable ? chosenMaterial?.contentText || '' : '', customExcerpt]
        .filter(Boolean)
        .join('\n\n');
      const minRequired = orderedSelectedCategories.length > 1 ? orderedSelectedCategories.length : 1;
      const finalCount = Math.min(Math.max(genForm.count || minRequired, minRequired), maxAllowedQuestions);

      genInFlightRef.current = true;
      setGenStatus(null);
      setGenLoading(true);
      const controller = new AbortController();
      const timeoutHandle = window.setTimeout(() => controller.abort(), 75000);
      try {
        const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/gemini/generate-questions', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            universityId: university.id,
            userUid: teacherUid,
            userRole: 'teacher',
            userDailyLimit: teacherDailyAiLimit,
            courseId: targetCourse.id,
            courseTitle: `${targetCourse.code} ${targetCourse.title}`,
            assignedCourseIds,
            usedTodayCount: usedAiTodayForCourse,
            dailyQuota: aiPolicy.teacherCourseDailyQuota,
            topic: genForm.topic || chosenModule?.title || 'Core Syllabus Concepts',
            materialTitle: chosenMaterial?.title || undefined,
            materialText: combinedText,
            strictMaterialGrounding: Boolean(combinedText && !isPlaceholderMaterialText(combinedText)),
            count: finalCount,
            questionType: orderedSelectedCategories[0],
            selectedCategories: orderedSelectedCategories,
            categoryCounts: genForm.categoryCounts,
            difficulty: dominantDifficulty,
            difficultyPercentages: effectiveDiff,
            bloomLevel: dominantBloom,
            bloomLevels: activeBlooms,
            bloomPercentages: effectiveBloom,
            customInstructions: genForm.customInstructions.trim(),
            model: aiPolicy.model,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
          const errMsg = data.error || 'Gemini returned invalid or empty structured output. Quota not consumed.';
          onRecordAiUsage('question_gen', data.latencyMs || 0, false, {
            courseId: targetCourse.id,
            courseCode: targetCourse.code,
            teacherUid,
            teacherName,
            actorUid: teacherUid,
            actorName: teacherName,
            actorRole: 'teacher',
            model: aiPolicy.model,
            materialTitle: chosenMaterial?.title || (genForm.customText ? 'Pasted Lecture Text' : 'Topic Prompt'),
            topicFocus: genForm.topic || chosenModule?.title,
            questionTypes: orderedSelectedCategories,
            difficulty: dominantDifficulty,
            bloomLevel: dominantBloom,
            generatedCount: 0,
            safeError: errMsg,
          });
          setGenStatus({ type: 'err', text: errMsg });
          return;
        }

        const logId = onRecordAiUsage('question_gen', data.latencyMs || 900, true, {
          courseId: targetCourse.id,
          courseCode: targetCourse.code,
          teacherUid,
          teacherName,
          actorUid: teacherUid,
          actorName: teacherName,
          actorRole: 'teacher',
          model: data.model || aiPolicy.model,
          materialTitle: chosenMaterial?.title || (genForm.customText ? 'Pasted Lecture Text' : 'Topic Prompt'),
          topicFocus: genForm.topic || chosenModule?.title,
          questionTypes: orderedSelectedCategories,
          difficulty: dominantDifficulty,
          bloomLevel: dominantBloom,
          generatedCount: data.questions.length,
        });
        setLastLogId(logId);

        const rankMap: Record<QuestionType, number> = { mcq: 0, short_answer: 1, coding: 2 };
        const formatted: Omit<QuestionItem, 'id'>[] = data.questions
          .map(
            (q: {
              type?: QuestionType;
              prompt: string;
              options?: string[];
              correctAnswer: string;
              explanation?: string;
              difficulty?: DifficultyLevel;
              bloomLevel?: BloomLevel;
            }) => {
              const qType = q.type || orderedSelectedCategories[0];
              return {
                universityId: university.id,
                courseId: targetCourse.id,
                moduleId: genForm.moduleId || courseModules[0]?.id || '',
                topic: genForm.topic || chosenModule?.title || targetCourse.code,
                type: qType,
                prompt: q.prompt,
                options: Array.isArray(q.options) ? q.options : [],
                correctAnswer: q.correctAnswer,
                explanation: q.explanation || '',
                marks: qType === 'coding' ? 10 : 5,
                status: 'approved' as const,
                poolScope: genForm.poolScope,
                updatedAt: new Date().toISOString().slice(0, 10),
                difficulty: q.difficulty || dominantDifficulty,
                bloomLevel: q.bloomLevel || dominantBloom,
                source: 'ai_gemini' as const,
                createdByUid: teacherUid,
              };
            }
          )
          .sort((a: Omit<QuestionItem, 'id'>, b: Omit<QuestionItem, 'id'>) => rankMap[a.type] - rankMap[b.type]);
        setDraftQuestions(formatted);
        setGenStatus({
          type: 'ok',
          text: `Generated ${formatted.length} validated question(s) in strict sequence (${orderedSelectedCategories
            .map((c) => CATEGORY_META[c].short)
            .join(' → ')}) for ${targetCourse.code}. Edit any question in the Review Queue before saving.`,
        });
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        setGenStatus({
          type: 'err',
          text: isAbort
            ? 'AI question generation timed out. Please try again with fewer questions or retry.'
            : err instanceof Error
            ? err.message
            : 'Unable to reach AI generation endpoint.',
        });
      } finally {
        window.clearTimeout(timeoutHandle);
        genInFlightRef.current = false;
        setGenLoading(false);
      }
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">AI Assessment Generation</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Configure question categories, difficulty percentages, multi-level Bloom targets, and custom AI rules.
            </p>
          </div>
          <button
            onClick={() => onSelectTab('history')}
            className="px-3.5 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer self-start"
          >
            View Generation History
          </button>
        </div>

        {CourseSwitcher}

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <div>
              <span className="font-semibold text-[#0F172A] dark:text-slate-100">Course AI Quota ({activeCourse?.code}): </span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  remainingCourseQuota > 0 ? 'text-[#4F46E5] dark:text-indigo-400' : 'text-red-600 dark:text-red-400'
                }`}
              >
                {remainingCourseQuota} of {aiPolicy.teacherCourseDailyQuota} left today
              </span>
            </div>
            <div>
              <span className="font-semibold text-[#0F172A] dark:text-slate-100">My Personal AI Credits: </span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  remainingTeacherDailyCredits > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                }`}
              >
                {remainingTeacherDailyCredits} of {teacherDailyAiLimit} left today
              </span>
            </div>
            <span className="text-[#64748B] dark:text-slate-400">· Failed requests never consume quota</span>
          </div>
          <div className="font-mono text-[#64748B] dark:text-slate-400">
            Engine: {aiPolicy.model} · Resets {aiPolicy.resetTime} {aiPolicy.resetTimezone}
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <form onSubmit={handleGenerate} className="xl:col-span-6 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-5 h-fit">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-slate-800 pb-3">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Generation Parameters</h3>
              <span className="text-[11px] font-mono tabular-nums text-[#64748B] dark:text-slate-400">
                Max {maxAllowedQuestions} Qs / run
              </span>
            </div>

            {genStatus && (
              <div
                className={`p-3 rounded-lg text-xs border ${
                  genStatus.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/45 border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-300'
                }`}
              >
                {genStatus.text}
              </div>
            )}

            {/* Module & Material Context */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Target Module</label>
                <select
                  value={genForm.moduleId || courseModules[0]?.id || ''}
                  onChange={(e) => setGenForm({ ...genForm, moduleId: e.target.value })}
                  className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                >
                  {courseModules.map((m) => (
                    <option key={m.id} value={m.id}>
                      Module {m.orderIndex}: {m.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                  Source Lecture Material
                </label>
                <select
                  value={genForm.materialId}
                  onChange={(e) => setGenForm({ ...genForm, materialId: e.target.value })}
                  className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                >
                  <option value="">None (use topic or pasted text)</option>
                  {courseMaterials.map((m) => {
                    const hasText = !isPlaceholderMaterialText(m.contentText);
                    return (
                      <option key={m.id} value={m.id}>
                        {m.title} ({m.visibility}) — {hasText ? `${m.contentText.trim().length.toLocaleString()} chars` : 're-upload needed'}
                      </option>
                    );
                  })}
                </select>
                {(() => {
                  const sel = courseMaterials.find((m) => m.id === genForm.materialId);
                  if (!sel) return null;
                  const hasText = !isPlaceholderMaterialText(sel.contentText);
                  return hasText ? (
                    <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                      Grounded in {sel.contentText.trim().length.toLocaleString()} characters of extracted lecture text.
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                      No extracted lecture text stored for this file. Re-upload the PDF/DOCX/PPTX in Lecture Materials or paste the text below.
                    </p>
                  );
                })()}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Topic Focus</label>
                <input
                  type="text"
                  value={genForm.topic}
                  onChange={(e) => setGenForm({ ...genForm, topic: e.target.value })}
                  placeholder="e.g. AVL single/double rotations"
                  className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Question Pool Scope</label>
                <select
                  value={genForm.poolScope}
                  onChange={(e) =>
                    setGenForm({ ...genForm, poolScope: e.target.value as 'official' | 'practice' | 'both' })
                  }
                  className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
                >
                  <option value="official">Official Assessment Bank Only</option>
                  <option value="practice">Module Self-Practice Only</option>
                  <option value="both">Shared Pool (Both)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                Or Paste Lecture Text / Excerpt
              </label>
              <textarea
                rows={2}
                value={genForm.customText}
                onChange={(e) => setGenForm({ ...genForm, customText: e.target.value })}
                placeholder="Paste supplementary notes or syllabus specifications..."
                className="w-full p-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
              />
            </div>

            {/* 1. Question Category Multi-Select */}
            <div className="space-y-2.5 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">Question Category</span>
                <span className="text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400">
                  {categorySelectionSummary}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {CATEGORY_ORDER.map((cat, orderPos) => {
                  const isSelected = orderedSelectedCategories.includes(cat);
                  const isOnly = isSelected && orderedSelectedCategories.length === 1;
                  const meta = CATEGORY_META[cat];
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`p-3 rounded-xl border text-center transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[#4F46E5] border-[#4F46E5] text-white shadow-sm'
                          : 'bg-white dark:bg-slate-950 border-[#E2E8F0] dark:border-slate-800 text-[#0F172A] dark:text-slate-100 hover:border-indigo-300 dark:hover:border-indigo-700'
                      }`}
                    >
                      <div className="text-xs font-bold">{meta.title}</div>
                      <div
                        className={`text-[11px] mt-0.5 ${
                          isSelected ? 'text-indigo-100' : 'text-[#64748B] dark:text-slate-400'
                        }`}
                      >
                        {meta.subtitle}
                      </div>
                      {isSelected && (
                        <div className="mt-1.5 inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/20 text-white">
                          {isOnly ? 'Only' : `Order #${orderPos + 1}`}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-slate-400">
                <span>
                  Sequence:{' '}
                  <strong className="text-[#0F172A] dark:text-slate-200">
                    {orderedSelectedCategories.map((c) => CATEGORY_META[c].short).join(' → ')}
                  </strong>
                </span>
                <span>Click categories to select one or more types</span>
              </div>

              {/* Counts, Total Marks & Time Row */}
              <div className="grid grid-cols-3 gap-2.5 pt-1">
                <div className="p-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400 text-center mb-1.5">
                    No. of Qs (1–{maxAllowedQuestions})
                  </label>
                  <input
                    type="number"
                    min={orderedSelectedCategories.length > 1 ? orderedSelectedCategories.length : 1}
                    max={maxAllowedQuestions}
                    value={genForm.count === 0 ? '' : genForm.count}
                    onChange={(e) => handleTotalCountChange(e.target.value)}
                    onBlur={clampTotalCountOnBlur}
                    className="w-full h-8 px-2 text-center text-sm font-bold font-mono tabular-nums bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100"
                  />
                </div>
                <div className="p-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400 text-center mb-1.5">
                    Total Marks
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={genForm.totalMarks}
                    onChange={(e) => setGenForm({ ...genForm, totalMarks: Math.max(1, Number(e.target.value) || 1) })}
                    className="w-full h-8 px-2 text-center text-sm font-bold font-mono tabular-nums bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100"
                  />
                </div>
                <div className="p-2.5 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400 text-center mb-1.5">
                    Time (Mins)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    value={genForm.timeLimitMinutes}
                    onChange={(e) =>
                      setGenForm({ ...genForm, timeLimitMinutes: Math.max(5, Number(e.target.value) || 5) })
                    }
                    className="w-full h-8 px-2 text-center text-sm font-bold font-mono tabular-nums bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Per-category Count Breakdown when >1 category is selected */}
              {orderedSelectedCategories.length > 1 && (
                <div className="p-3 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/60 dark:bg-indigo-950/35 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-[#0F172A] dark:text-slate-100">
                      Counts per Category (Strict Sequence)
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-[#4F46E5] dark:text-indigo-300">
                      Total: {genForm.count} / {maxAllowedQuestions} max
                    </span>
                  </div>
                  <div
                    className={`grid gap-2.5 ${
                      orderedSelectedCategories.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
                    }`}
                  >
                    {orderedSelectedCategories.map((cat, idx) => (
                      <div
                        key={cat}
                        className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800"
                      >
                        <label className="block text-[10px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                          {idx + 1}. {CATEGORY_META[cat].short}
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={maxAllowedQuestions}
                          value={!genForm.categoryCounts[cat] ? '' : genForm.categoryCounts[cat]}
                          onChange={(e) => handleCategoryCountChange(cat, e.target.value)}
                          onBlur={() => clampCategoryCountOnBlur(cat)}
                          className="w-full h-8 px-2 text-xs font-mono font-bold tabular-nums bg-slate-50 dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded text-[#0F172A] dark:text-slate-100"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 2. Difficulty Percentages & Presets */}
            <div className="space-y-3 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">Difficulty Percentages</span>
                <div className="flex items-center gap-2">
                  {diffPctSum !== 100 && (
                    <button
                      type="button"
                      onClick={balanceDifficultyTo100}
                      className="text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Balance 100%
                    </button>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold tabular-nums border ${
                      diffPctSum === 100
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {diffPctSum}% / 100%
                  </span>
                </div>
              </div>

              {/* Stacked Proportional Bar */}
              <div className="h-2 w-full rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 flex">
                <div
                  style={{ width: `${diffPctSum > 0 ? (genForm.difficultyPercentages.easy / diffPctSum) * 100 : 34}%` }}
                  className="bg-emerald-500 transition-all"
                />
                <div
                  style={{ width: `${diffPctSum > 0 ? (genForm.difficultyPercentages.medium / diffPctSum) * 100 : 33}%` }}
                  className="bg-amber-500 transition-all"
                />
                <div
                  style={{ width: `${diffPctSum > 0 ? (genForm.difficultyPercentages.hard / diffPctSum) * 100 : 33}%` }}
                  className="bg-rose-500 transition-all"
                />
              </div>

              <div className="space-y-2">
                {(
                  [
                    { key: 'easy', label: 'Easy', accent: 'accent-emerald-600', text: 'text-emerald-700 dark:text-emerald-400' },
                    { key: 'medium', label: 'Medium', accent: 'accent-amber-500', text: 'text-amber-700 dark:text-amber-400' },
                    { key: 'hard', label: 'Hard', accent: 'accent-rose-600', text: 'text-rose-700 dark:text-rose-400' },
                  ] as const
                ).map((row) => (
                  <div key={row.key} className="grid grid-cols-12 items-center gap-2">
                    <span className={`col-span-3 text-xs font-semibold ${row.text}`}>{row.label}</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={genForm.difficultyPercentages[row.key]}
                      onChange={(e) => handleDifficultySliderChange(row.key, Number(e.target.value))}
                      className={`col-span-7 w-full cursor-pointer ${row.accent}`}
                    />
                    <span className="col-span-2 text-right text-xs font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100">
                      {genForm.difficultyPercentages[row.key]}%
                    </span>
                  </div>
                ))}
              </div>

              {/* Difficulty Presets */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">Presets:</span>
                {DIFFICULTY_PRESETS.map((preset) => {
                  const isActive =
                    genForm.difficultyPercentages.easy === preset.values.easy &&
                    genForm.difficultyPercentages.medium === preset.values.medium &&
                    genForm.difficultyPercentages.hard === preset.values.hard;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        setGenForm((prev) => ({
                          ...prev,
                          difficultyPercentages: { ...preset.values },
                        }))
                      }
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#4F46E5] border-[#4F46E5] text-white'
                          : 'bg-slate-50 dark:bg-slate-950 border-[#E2E8F0] dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Bloom's Taxonomy (6 Levels, Multi-Select + Percentages) */}
            <div className="space-y-3 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                    Bloom&apos;s Taxonomy (6 Levels)
                  </span>
                  <span className="block text-[11px] text-[#64748B] dark:text-slate-400">
                    Select 1 or more levels · auto-balances to 100% ({genForm.selectedBloomLevels.length} active)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {bloomPctSum !== 100 && (
                    <button
                      type="button"
                      onClick={balanceSelectedBloomsTo100}
                      className="text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Balance 100%
                    </button>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold tabular-nums border ${
                      bloomPctSum === 100
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {bloomPctSum}% / 100%
                  </span>
                  <button
                    type="button"
                    onClick={splitSelectedBloomsEvenly}
                    className="text-[11px] font-semibold text-[#64748B] dark:text-slate-300 hover:text-[#4F46E5] dark:hover:text-indigo-400 cursor-pointer"
                  >
                    Equal Split
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setGenForm((prev) => ({
                        ...prev,
                        selectedBloomLevels: [...BLOOM_LEVELS],
                        bloomPercentages: { ...STANDARD_BLOOM_MIX },
                      }))
                    }
                    className="text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    Standard Mix
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {BLOOM_LEVELS.map((level) => {
                  const isActive = genForm.selectedBloomLevels.includes(level);
                  const pct = genForm.bloomPercentages[level] || 0;
                  return (
                    <div
                      key={level}
                      className={`p-2.5 rounded-xl border transition-colors ${
                        isActive
                          ? 'bg-white dark:bg-slate-950 border-indigo-200 dark:border-indigo-800/80'
                          : 'bg-slate-50/70 dark:bg-slate-900/50 border-[#E2E8F0] dark:border-slate-800 opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isActive}
                            onChange={() => toggleBloomLevel(level)}
                            className="accent-[#4F46E5] rounded cursor-pointer"
                          />
                          <span>{level}</span>
                        </label>
                        <span className="text-xs font-mono font-bold tabular-nums text-[#4F46E5] dark:text-indigo-400">
                          {pct}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        disabled={!isActive}
                        value={pct}
                        onChange={(e) => handleBloomSliderChange(level, Number(e.target.value))}
                        className="w-full accent-[#4F46E5] cursor-pointer disabled:cursor-not-allowed"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 4. Custom Instructions for AI */}
            <div className="space-y-2 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
              <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                Custom Instructions for AI
              </label>
              <textarea
                rows={2}
                value={genForm.customInstructions}
                onChange={(e) => setGenForm({ ...genForm, customInstructions: e.target.value })}
                placeholder="e.g. Focus on memory allocation edge cases, include at least 1 real-world debugging scenario, avoid negative phrasing..."
                className="w-full p-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#64748B] dark:text-slate-400 mr-1">Quick add:</span>
                {[
                  { label: '+ Real-world Scenarios', text: 'Include practical real-world engineering scenarios' },
                  { label: '+ Edge Cases', text: 'Test boundary conditions and subtle edge cases' },
                  { label: '+ Analytical', text: 'Prioritize multi-step analytical reasoning over rote recall' },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => appendQuickInstruction(chip.text)}
                    className="px-2.5 py-1 text-[11px] font-medium rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-[#0F172A] dark:text-slate-200 border border-[#E2E8F0] dark:border-slate-700 cursor-pointer transition-colors"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={genLoading || remainingCourseQuota === 0 || remainingTeacherDailyCredits === 0}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg cursor-pointer transition-colors"
            >
              {genLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>
                {remainingCourseQuota === 0
                  ? 'Daily Course AI Quota Reached'
                  : remainingTeacherDailyCredits === 0
                  ? 'Personal Daily AI Credits Reached'
                  : genLoading
                  ? 'Generating Assessment Questions...'
                  : `Generate ${genForm.count || 1} Assessment Question${(genForm.count || 1) > 1 ? 's' : ''}`}
              </span>
            </button>
          </form>

          {/* Draft Review & Save Queue */}
          <div className="xl:col-span-6 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">
                  Review Queue ({draftQuestions.length})
                </h3>
                {draftQuestions.length > 0 && (
                  <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                    All generated questions are editable below before saving to Question Bank or Assessment Drafts.
                  </p>
                )}
              </div>
              {draftQuestions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={genLoading}
                    onClick={() => {
                      if (saveReviewInFlightRef.current || draftQuestions.length === 0) return;
                      saveReviewInFlightRef.current = true;
                      try {
                        const itemsToSave = draftQuestions;
                        setDraftQuestions([]);
                        onSaveGeneratedQuestions(itemsToSave, lastLogId);
                        setGenStatus({ type: 'ok', text: `Saved ${itemsToSave.length} reviewed question(s) to your Question Bank.` });
                      } finally {
                        saveReviewInFlightRef.current = false;
                      }
                    }}
                    className="px-3.5 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    Save All to Question Bank
                  </button>
                  <button
                    type="button"
                    disabled={genLoading}
                    onClick={() => {
                      if (saveReviewInFlightRef.current || draftQuestions.length === 0) return;
                      saveReviewInFlightRef.current = true;
                      try {
                        const itemsToSave = draftQuestions;
                        setDraftQuestions([]);
                        const savedIds = onSaveGeneratedQuestions(itemsToSave, lastLogId);
                        const targetCourse = activeCourse || courses[0];
                        if (targetCourse) {
                          onCreateAssessment({
                            universityId: university.id,
                            courseId: targetCourse.id,
                            title: `${targetCourse.code} Draft Assessment (${new Date().toISOString().slice(5, 10)})`,
                            assessmentType: 'quiz',
                            instructions: 'Draft assessment created from Gemini review queue.',
                            assignedGroup: 'All Enrolled Students',
                            mode: 'official',
                            totalMarks: genForm.totalMarks || itemsToSave.reduce((s, q) => s + (q.marks || 5), 0),
                            timeLimitMinutes: genForm.timeLimitMinutes || 30,
                            proctoringEnabled: true,
                            allowReopen: false,
                            resultsReleased: false,
                            quotaConsumed: false,
                            questionIds: savedIds,
                            status: 'draft',
                            dueDate: '2026-12-30',
                            createdAt: new Date().toISOString().slice(0, 10),
                            createdByUid: teacherUid,
                          });
                        }
                        onSelectTab('assessments');
                      } finally {
                        saveReviewInFlightRef.current = false;
                      }
                    }}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    Save &amp; Create Draft Assessment
                  </button>
                </div>
              )}
            </div>

            {genLoading ? (
              <div className="py-16 text-center space-y-3">
                <Loader2 className="w-7 h-7 animate-spin text-[#4F46E5] mx-auto" />
                <div className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                  Generating {genForm.count || 1} question(s) via Gemini AI...
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-slate-400">
                  Validating schema, strict category sequence, difficulty distribution, and Bloom targets.
                </div>
              </div>
            ) : draftQuestions.length === 0 ? (
              <div className="py-14 text-center text-xs text-[#64748B] dark:text-slate-400">
                Configure generation parameters and submit to inspect structured questions, edit prompts/options/answers/tags, save to Question Bank, or build an assessment draft.
              </div>
            ) : (
              <div className="space-y-4">
                {draftQuestions.map((dq, idx) => (
                  <div key={idx} className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono font-bold text-[#4F46E5] dark:text-indigo-400">
                        <span>Q{idx + 1}</span>
                        <span>·</span>
                        <span>{dq.type === 'short_answer' ? 'SHORT ANSWER' : dq.type.toUpperCase()}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 font-sans">
                        <select
                          aria-label="Question difficulty"
                          value={dq.difficulty}
                          onChange={(e) =>
                            setDraftQuestions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, difficulty: e.target.value as DifficultyLevel } : item
                              )
                            )
                          }
                          className="h-7 px-2 text-[11px] font-medium border border-[#E2E8F0] dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100"
                        >
                          <option value="easy">Easy</option>
                          <option value="medium">Medium</option>
                          <option value="hard">Hard</option>
                        </select>
                        <select
                          aria-label="Bloom level"
                          value={dq.bloomLevel}
                          onChange={(e) =>
                            setDraftQuestions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, bloomLevel: e.target.value as BloomLevel } : item
                              )
                            )
                          }
                          className="h-7 px-2 text-[11px] font-medium border border-[#E2E8F0] dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100"
                        >
                          {BLOOM_LEVELS.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                        </select>
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            max={100}
                            aria-label="Question marks"
                            value={dq.marks ?? 5}
                            onChange={(e) =>
                              setDraftQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, marks: Math.max(1, Number(e.target.value) || 1) } : item
                                )
                              )
                            }
                            className="w-12 h-7 px-1.5 text-center text-[11px] font-mono font-bold border border-[#E2E8F0] dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100"
                          />
                          <span className="text-[10px] text-[#64748B] dark:text-slate-400">pts</span>
                        </div>
                        <select
                          aria-label="Pool scope"
                          value={dq.poolScope || 'official'}
                          onChange={(e) =>
                            setDraftQuestions((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, poolScope: e.target.value as 'official' | 'practice' | 'both' }
                                  : item
                              )
                            )
                          }
                          className="h-7 px-1.5 text-[11px] border border-[#E2E8F0] dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100"
                        >
                          <option value="official">Official Only</option>
                          <option value="practice">Practice Only</option>
                          <option value="both">Both</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setDraftQuestions((prev) => prev.filter((_, i) => i !== idx))}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 hover:bg-red-100 dark:hover:bg-red-900/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400 mb-1">
                        Question Prompt
                      </label>
                      <textarea
                        rows={2}
                        value={dq.prompt}
                        onChange={(e) =>
                          setDraftQuestions((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, prompt: e.target.value } : item))
                          )
                        }
                        className="w-full p-2.5 text-xs font-medium bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100"
                      />
                    </div>

                    {dq.type === 'mcq' && dq.options.length > 0 && (
                      <div className="space-y-1.5">
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                          Options (Edit text or mark correct option)
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                          {dq.options.map((opt, oi) => {
                            const isCorrect = opt === dq.correctAnswer;
                            return (
                              <div
                                key={oi}
                                className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border ${
                                  isCorrect
                                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700'
                                    : 'bg-white dark:bg-slate-900 border-[#E2E8F0] dark:border-slate-700'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`dq-correct-${idx}`}
                                  checked={isCorrect}
                                  onChange={() =>
                                    setDraftQuestions((prev) =>
                                      prev.map((item, i) => (i === idx ? { ...item, correctAnswer: opt } : item))
                                    )
                                  }
                                  title="Mark as correct option"
                                  className="accent-emerald-600 cursor-pointer shrink-0"
                                />
                                <span className="text-[11px] font-mono font-bold text-[#64748B] dark:text-slate-400 shrink-0">
                                  {String.fromCharCode(65 + oi)})
                                </span>
                                <input
                                  type="text"
                                  value={opt}
                                  onChange={(e) => {
                                    const newVal = e.target.value;
                                    setDraftQuestions((prev) =>
                                      prev.map((item, i) => {
                                        if (i !== idx) return item;
                                        const nextOpts = item.options.map((o, oIdx) => (oIdx === oi ? newVal : o));
                                        const shouldSyncCorrect = item.correctAnswer === opt;
                                        return {
                                          ...item,
                                          options: nextOpts,
                                          correctAnswer: shouldSyncCorrect ? newVal : item.correctAnswer,
                                        };
                                      })
                                    );
                                  }}
                                  className="w-full h-7 px-1.5 text-xs bg-transparent focus:outline-none text-[#0F172A] dark:text-slate-100"
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400 mb-1">
                          {dq.type === 'coding' ? 'Reference Solution' : 'Correct / Model Answer'}
                        </label>
                        <input
                          value={dq.correctAnswer}
                          onChange={(e) =>
                            setDraftQuestions((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, correctAnswer: e.target.value } : item))
                            )
                          }
                          className="w-full h-8 px-2.5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100"
                          placeholder="Correct Answer"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400 mb-1">
                          Explanation / Rubric Note
                        </label>
                        <input
                          value={dq.explanation}
                          onChange={(e) =>
                            setDraftQuestions((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, explanation: e.target.value } : item))
                            )
                          }
                          className="w-full h-8 px-2.5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-slate-100"
                          placeholder="Explanation"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 6. QUESTION BANK (USABILITY REDESIGN)
  // ============================================================================
  if (activeTab === 'bank') {
    const scopedBankModules =
      filterCourse === 'ALL' ? modules : modules.filter((m) => m.courseId === filterCourse);
    const activeFilterModule =
      filterModule === 'ALL' || scopedBankModules.some((m) => m.id === filterModule)
        ? filterModule
        : 'ALL';

    const filteredBank = questions.filter((q) => {
      const s = bankSearch.toLowerCase();
      const mod = modules.find((m) => m.id === q.moduleId);
      const crs = courses.find((c) => c.id === q.courseId);
      const cDept = crs ? deptById.get(crs.departmentId) : undefined;
      const matchesSearch =
        !s ||
        q.prompt.toLowerCase().includes(s) ||
        (q.topic || '').toLowerCase().includes(s) ||
        (mod?.title || '').toLowerCase().includes(s) ||
        (crs?.code || '').toLowerCase().includes(s) ||
        (crs?.title || '').toLowerCase().includes(s) ||
        (cDept?.code || '').toLowerCase().includes(s) ||
        (cDept?.name || '').toLowerCase().includes(s);
      const matchesCourse = filterCourse === 'ALL' || q.courseId === filterCourse;
      const matchesModule = activeFilterModule === 'ALL' || q.moduleId === activeFilterModule;
      const matchesType = filterType === 'ALL' || q.type === filterType;
      const matchesDiff = filterDifficulty === 'ALL' || q.difficulty === filterDifficulty;
      const matchesBloom = filterBloom === 'ALL' || q.bloomLevel === filterBloom;
      const matchesSource = filterSource === 'ALL' || q.source === filterSource;
      const matchesStatus = filterStatus === 'ALL' || (q.status || 'approved') === filterStatus;
      const matchesPool = filterPoolScope === 'ALL' || (q.poolScope || 'official') === filterPoolScope;
      return (
        matchesSearch &&
        matchesCourse &&
        matchesModule &&
        matchesType &&
        matchesDiff &&
        matchesBloom &&
        matchesSource &&
        matchesStatus &&
        matchesPool
      );
    });

    const totalPages = Math.max(1, Math.ceil(filteredBank.length / bankPageSize));
    const safePage = Math.min(bankPage, totalPages);
    const pagedQuestions = filteredBank.slice((safePage - 1) * bankPageSize, safePage * bankPageSize);

    // Duplicate detection on normalized stem
    const stemCounts = new Map<string, number>();
    questions.forEach((q) => {
      const norm = q.prompt.trim().toLowerCase().slice(0, 60);
      stemCounts.set(norm, (stemCounts.get(norm) || 0) + 1);
    });
    const duplicateCount = questions.filter((q) => (stemCounts.get(q.prompt.trim().toLowerCase().slice(0, 60)) || 0) > 1).length;

    const activeFilterChips: { key: string; label: string; clear: () => void }[] = [];
    if (filterCourse !== 'ALL') {
      const c = courses.find((x) => x.id === filterCourse);
      activeFilterChips.push({ key: 'c', label: `Course: ${c?.code || filterCourse}`, clear: () => setFilterCourse('ALL') });
    }
    if (filterModule !== 'ALL') {
      const m = modules.find((x) => x.id === filterModule);
      activeFilterChips.push({ key: 'm', label: `Module: ${m?.title || filterModule}`, clear: () => setFilterModule('ALL') });
    }
    if (filterType !== 'ALL') activeFilterChips.push({ key: 't', label: `Type: ${filterType}`, clear: () => setFilterType('ALL') });
    if (filterDifficulty !== 'ALL') activeFilterChips.push({ key: 'd', label: `Difficulty: ${filterDifficulty}`, clear: () => setFilterDifficulty('ALL') });
    if (filterBloom !== 'ALL') activeFilterChips.push({ key: 'b', label: `Bloom: ${filterBloom}`, clear: () => setFilterBloom('ALL') });
    if (filterSource !== 'ALL') activeFilterChips.push({ key: 'src', label: `Source: ${filterSource}`, clear: () => setFilterSource('ALL') });
    if (filterStatus !== 'ALL') activeFilterChips.push({ key: 'st', label: `Status: ${filterStatus}`, clear: () => setFilterStatus('ALL') });
    if (filterPoolScope !== 'ALL') activeFilterChips.push({ key: 'pool', label: `Pool: ${filterPoolScope}`, clear: () => setFilterPoolScope('ALL') });

    const drawerQuestion = questions.find((q) => q.id === drawerQId) || null;
    const allVisibleSelected = pagedQuestions.length > 0 && pagedQuestions.every((q) => selectedQIds.includes(q.id));

    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Question Bank</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Search, filter, inspect full answer keys in a focused drawer, and bulk-assign questions to assessments.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowAddQModal(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Question</span>
            </button>
            <button
              onClick={() => (onExportBank ? onExportBank() : onSelectTab('exports'))}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Bank</span>
            </button>
          </div>
        </div>

        {bankNotice && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
            <span>{bankNotice}</span>
            <button onClick={() => setBankNotice(null)} className="font-semibold underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {duplicateCount > 0 && (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200">
            Duplicate check: {duplicateCount} questions share near-identical stems. Review before adding to an official assessment.
          </div>
        )}

        {/* Prominent Search + Organized Collapsible Filters */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={bankSearch}
                onChange={(e) => {
                  setBankSearch(e.target.value);
                  setBankPage(1);
                }}
                placeholder="Search question stem, topic, or module..."
                className="w-full h-10 pl-10 pr-4 text-xs bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#4F46E5]"
              />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                className="inline-flex items-center gap-1.5 h-10 px-3.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <Filter className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                <span>Filters{activeFilterChips.length > 0 ? ` (${activeFilterChips.length})` : ''}</span>
              </button>
              <span className="text-xs font-mono tabular-nums text-[#64748B] dark:text-slate-400 px-2">
                {filteredBank.length} result{filteredBank.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          {showFilters && (
            <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-xs">
              <select
                value={filterCourse}
                onChange={(e) => {
                  setFilterCourse(e.target.value);
                  setFilterModule('ALL');
                  setBankPage(1);
                }}
                className="h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">All Courses</option>
                {courses.map((c) => {
                  const cDept = deptById.get(c.departmentId);
                  return (
                    <option key={c.id} value={c.id}>
                      {cDept ? `[${cDept.code}] ` : ''}{c.code}
                    </option>
                  );
                })}
              </select>
              <select
                value={activeFilterModule}
                onChange={(e) => {
                  setFilterModule(e.target.value);
                  setBankPage(1);
                }}
                className="h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">All Modules ({scopedBankModules.length})</option>
                {scopedBankModules.map((m) => (
                  <option key={m.id} value={m.id}>
                    M{m.orderIndex}: {m.title.slice(0, 20)}
                  </option>
                ))}
              </select>
              <select
                value={filterType}
                onChange={(e) => {
                  setFilterType(e.target.value);
                  setBankPage(1);
                }}
                className="h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">All Types</option>
                <option value="mcq">MCQ</option>
                <option value="short_answer">Short Answer</option>
                <option value="coding">Coding</option>
              </select>
              <select
                value={filterDifficulty}
                onChange={(e) => {
                  setFilterDifficulty(e.target.value);
                  setBankPage(1);
                }}
                className="h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">All Difficulties</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
              <select
                value={filterBloom}
                onChange={(e) => {
                  setFilterBloom(e.target.value);
                  setBankPage(1);
                }}
                className="h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">All Bloom Levels</option>
                {BLOOM_LEVELS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <select
                value={filterSource}
                onChange={(e) => {
                  setFilterSource(e.target.value);
                  setBankPage(1);
                }}
                className="h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">All Sources</option>
                <option value="ai_gemini">Gemini AI</option>
                <option value="manual">Manual</option>
              </select>
              <select
                value={filterStatus}
                onChange={(e) => {
                  setFilterStatus(e.target.value);
                  setBankPage(1);
                }}
                className="h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">All Statuses</option>
                <option value="approved">Approved</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
              <select
                value={filterPoolScope}
                onChange={(e) => {
                  setFilterPoolScope(e.target.value);
                  setBankPage(1);
                }}
                className="h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">All Pools</option>
                <option value="official">Official Only</option>
                <option value="practice">Practice Only</option>
                <option value="both">Shared Both</option>
              </select>
            </div>
          )}

          {activeFilterChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              {activeFilterChips.map((chip) => (
                <button
                  key={chip.key}
                  onClick={chip.clear}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-[#4F46E5] dark:text-indigo-400 font-medium hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer"
                >
                  <span>{chip.label}</span>
                  <X className="w-3 h-3" />
                </button>
              ))}
              <button
                onClick={() => {
                  setFilterCourse('ALL');
                  setFilterModule('ALL');
                  setFilterType('ALL');
                  setFilterDifficulty('ALL');
                  setFilterBloom('ALL');
                  setFilterSource('ALL');
                  setFilterStatus('ALL');
                  setFilterPoolScope('ALL');
                  setBankSearch('');
                }}
                className="text-xs font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white underline cursor-pointer"
              >
                Clear All
              </button>
            </div>
          )}
        </div>

        {/* Multi-Select Tray */}
        {selectedQIds.length > 0 && (
          <div className="bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="font-semibold">
              <span className="font-mono tabular-nums text-indigo-300 mr-1.5">{selectedQIds.length}</span>
              question(s) selected
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {assessments.length > 0 && (
                <>
                  <select
                    value={bulkTargetAsmtId || assessments[0].id}
                    onChange={(e) => setBulkTargetAsmtId(e.target.value)}
                    className="h-8 px-2.5 rounded-md bg-slate-800 border border-slate-700 text-slate-100"
                  >
                    {assessments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => {
                      const targetId = bulkTargetAsmtId || assessments[0].id;
                      const asmt = assessments.find((a) => a.id === targetId);
                      if (!asmt) return;
                      const merged = Array.from(new Set([...asmt.questionIds, ...selectedQIds]));
                      onUpdateAssessment(targetId, { questionIds: merged });
                      setBankNotice(`Added ${selectedQIds.length} question(s) to "${asmt.title}".`);
                      setSelectedQIds([]);
                    }}
                    className="h-8 px-3 rounded-md bg-[#4F46E5] hover:bg-indigo-500 font-semibold cursor-pointer"
                  >
                    Bulk Add to Assessment
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  selectedQIds.forEach((id) => onUpdateQuestion(id, { status: 'approved' }));
                  setSelectedQIds([]);
                }}
                className="h-8 px-3 rounded-md bg-slate-800 hover:bg-slate-700 font-semibold cursor-pointer"
              >
                Approve
              </button>
              <button
                onClick={() => {
                  selectedQIds.forEach((id) => onUpdateQuestion(id, { status: 'archived' }));
                  setSelectedQIds([]);
                }}
                className="h-8 px-3 rounded-md bg-slate-800 hover:bg-slate-700 font-semibold cursor-pointer"
              >
                Archive
              </button>
              <button
                onClick={() => setSelectedQIds([])}
                className="h-8 px-2.5 text-slate-300 hover:text-white cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Desktop Clean Spacious Table */}
        <div className="hidden md:block bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3.5 px-4 w-10">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      aria-label="Select all questions on page"
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedQIds((prev) => Array.from(new Set([...prev, ...pagedQuestions.map((q) => q.id)])));
                        } else {
                          const pageSet = new Set(pagedQuestions.map((q) => q.id));
                          setSelectedQIds((prev) => prev.filter((id) => !pageSet.has(id)));
                        }
                      }}
                    />
                  </th>
                  <th className="py-3.5 px-4 font-semibold">Question Preview &amp; Topic</th>
                  <th className="py-3.5 px-4 font-semibold w-28">Type</th>
                  <th className="py-3.5 px-4 font-semibold w-36">Level &amp; Bloom</th>
                  <th className="py-3.5 px-4 font-semibold w-20 text-right">Marks</th>
                  <th className="py-3.5 px-4 font-semibold w-32">Source · Status</th>
                  <th className="py-3.5 px-4 font-semibold w-28">Updated</th>
                  <th className="py-3.5 px-4 font-semibold w-36 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {pagedQuestions.map((q) => {
                  const crs = courses.find((c) => c.id === q.courseId);
                  const mod = modules.find((m) => m.id === q.moduleId);
                  const checked = selectedQIds.includes(q.id);
                  return (
                    <tr key={q.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                      <td className="py-4 px-4 align-top">
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={`Select question ${q.id}`}
                          onChange={(e) =>
                            setSelectedQIds((prev) =>
                              e.target.checked ? [...prev, q.id] : prev.filter((id) => id !== q.id)
                            )
                          }
                        />
                      </td>
                      <td
                        className="py-4 px-4 cursor-pointer"
                        onClick={() => {
                          setDrawerQId(q.id);
                          setDrawerEditMode(false);
                          setDrawerDraft(q);
                        }}
                      >
                        <div className="text-sm font-medium text-[#0F172A] dark:text-slate-100 leading-relaxed whitespace-normal break-words">
                          {q.prompt}
                        </div>
                        <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-1">
                          {crs?.code || 'Course'} · {mod ? `M${mod.orderIndex}` : 'Module'} · {q.topic || 'General'} ·{' '}
                          <span
                            className={`font-semibold ${
                              q.poolScope === 'practice'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : q.poolScope === 'both'
                                ? 'text-[#4F46E5] dark:text-indigo-400'
                                : 'text-[#0F172A] dark:text-slate-100'
                            }`}
                          >
                            {q.poolScope === 'practice'
                              ? 'Practice Pool'
                              : q.poolScope === 'both'
                              ? 'Official + Practice'
                              : 'Official Pool'}
                          </span>
                        </div>
                      </td>
                      <td className="py-4 px-4 align-top font-mono text-[#0F172A] dark:text-slate-100">
                        {q.type === 'short_answer' ? 'Short' : q.type.toUpperCase()}
                      </td>
                      <td className="py-4 px-4 align-top text-[#64748B] dark:text-slate-400">
                        <span className="capitalize text-[#0F172A] dark:text-slate-100 font-medium">{q.difficulty}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{q.bloomLevel}</span>
                      </td>
                      <td className="py-4 px-4 align-top text-right font-mono tabular-nums font-semibold text-[#0F172A] dark:text-slate-100">
                        {q.marks ?? 5}
                      </td>
                      <td className="py-4 px-4 align-top text-[#64748B] dark:text-slate-400">
                        <span>{q.source === 'ai_gemini' ? 'Gemini' : 'Manual'}</span>
                        <span aria-hidden="true"> · </span>
                        <span className={q.status === 'archived' ? 'text-slate-400' : 'text-emerald-700 font-semibold'}>
                          {q.status || 'approved'}
                        </span>
                      </td>
                      <td className="py-4 px-4 align-top font-mono tabular-nums text-[#64748B] dark:text-slate-400">
                        {q.updatedAt || '2026-12-14'}
                      </td>
                      <td className="py-4 px-4 align-top text-right space-x-1.5 whitespace-nowrap">
                        <button
                          onClick={() => {
                            setDrawerQId(q.id);
                            setDrawerEditMode(false);
                            setDrawerDraft(q);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Inspect</span>
                        </button>
                        <button
                          onClick={() => {
                            onAddManualQuestion({
                              ...q,
                              prompt: `${q.prompt} (Copy)`,
                              source: 'manual',
                              status: 'draft',
                              updatedAt: new Date().toISOString().slice(0, 10),
                            });
                            setBankNotice('Duplicated question as draft.');
                          }}
                          title="Duplicate question"
                          className="inline-flex items-center justify-center p-1.5 text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onDeleteQuestion(q.id)}
                          title="Delete question"
                          className="inline-flex items-center justify-center p-1.5 text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 hover:bg-red-100 dark:hover:bg-red-900/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {pagedQuestions.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-[#64748B] dark:text-slate-400">
                      No questions match your current search or filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Responsive Mobile Cards */}
        <div className="md:hidden space-y-3">
          {pagedQuestions.map((q) => (
            <div key={q.id} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <input
                  type="checkbox"
                  checked={selectedQIds.includes(q.id)}
                  onChange={(e) =>
                    setSelectedQIds((prev) =>
                      e.target.checked ? [...prev, q.id] : prev.filter((id) => id !== q.id)
                    )
                  }
                />
                <div
                  className="flex-1 text-sm font-medium text-[#0F172A] dark:text-slate-100"
                  onClick={() => {
                    setDrawerQId(q.id);
                    setDrawerEditMode(false);
                    setDrawerDraft(q);
                  }}
                >
                  {q.prompt}
                </div>
              </div>
              <div className="text-xs text-[#64748B] dark:text-slate-400">
                {q.type.toUpperCase()} · {q.difficulty} · {q.bloomLevel} · {q.marks ?? 5} pts · {q.status || 'approved'}
              </div>
            </div>
          ))}
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400">
          <span className="font-mono tabular-nums">
            Page {safePage} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              disabled={safePage <= 1}
              onClick={() => setBankPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </button>
            <button
              disabled={safePage >= totalPages}
              onClick={() => setBankPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg disabled:opacity-40 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Focused Detail & Edit Drawer */}
        {drawerQuestion && (
          <div
            {...drawerBackdrop}
            className="fixed inset-0 z-50 flex justify-end bg-slate-950/40"
          >
            <div className="w-full max-w-xl bg-white dark:bg-slate-900 h-full overflow-y-auto p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
                <div>
                  <div className="text-xs font-mono text-[#4F46E5] dark:text-indigo-400">
                    {drawerQuestion.type.toUpperCase()} · {drawerQuestion.bloomLevel} · {drawerQuestion.difficulty} ·{' '}
                    {drawerQuestion.marks ?? 5} pts
                  </div>
                  <h3 className="text-lg font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">Question Inspector</h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setDrawerEditMode((v) => !v);
                      setDrawerDraft(drawerQuestion);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{drawerEditMode ? 'Preview' : 'Edit'}</span>
                  </button>
                  <button
                    onClick={() => setDrawerQId(null)}
                    aria-label="Close question drawer"
                    className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {drawerEditMode ? (
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-semibold mb-1">Question Stem</label>
                    <textarea
                      rows={3}
                      value={drawerDraft.prompt ?? ''}
                      onChange={(e) => setDrawerDraft({ ...drawerDraft, prompt: e.target.value })}
                      className="w-full p-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block font-semibold mb-1">Marks</label>
                      <input
                        type="number"
                        min={1}
                        value={drawerDraft.marks ?? 5}
                        onChange={(e) => setDrawerDraft({ ...drawerDraft, marks: Number(e.target.value) })}
                        className="w-full h-9 px-2.5 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Topic</label>
                      <input
                        value={drawerDraft.topic ?? ''}
                        onChange={(e) => setDrawerDraft({ ...drawerDraft, topic: e.target.value })}
                        className="w-full h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Status</label>
                      <select
                        value={drawerDraft.status ?? 'approved'}
                        onChange={(e) =>
                          setDrawerDraft({ ...drawerDraft, status: e.target.value as QuestionItem['status'] })
                        }
                        className="w-full h-9 px-2 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                      >
                        <option value="approved">Approved</option>
                        <option value="draft">Draft</option>
                        <option value="archived">Archived</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Pool Scope (Official vs. Practice Isolation)</label>
                    <select
                      value={drawerDraft.poolScope ?? 'official'}
                      onChange={(e) =>
                        setDrawerDraft({
                          ...drawerDraft,
                          poolScope: e.target.value as 'official' | 'practice' | 'both',
                        })
                      }
                      className="w-full h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                    >
                      <option value="official">Official Assessment Pool Only</option>
                      <option value="practice">Module Self-Practice Only</option>
                      <option value="both">Explicitly Shared (Official &amp; Practice)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Correct Answer / Model Solution</label>
                    <textarea
                      rows={2}
                      value={drawerDraft.correctAnswer ?? ''}
                      onChange={(e) => setDrawerDraft({ ...drawerDraft, correctAnswer: e.target.value })}
                      className="w-full p-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Explanation</label>
                    <textarea
                      rows={2}
                      value={drawerDraft.explanation ?? ''}
                      onChange={(e) => setDrawerDraft({ ...drawerDraft, explanation: e.target.value })}
                      className="w-full p-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Grading Rubric (Optional)</label>
                    <textarea
                      rows={2}
                      value={drawerDraft.rubric ?? ''}
                      onChange={(e) => setDrawerDraft({ ...drawerDraft, rubric: e.target.value })}
                      className="w-full p-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Code Test Cases (Optional)</label>
                    <textarea
                      rows={2}
                      value={drawerDraft.codeTestCases ?? ''}
                      onChange={(e) => setDrawerDraft({ ...drawerDraft, codeTestCases: e.target.value })}
                      className="w-full p-2.5 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <button
                    onClick={() => {
                      onUpdateQuestion(drawerQuestion.id, {
                        ...drawerDraft,
                        updatedAt: new Date().toISOString().slice(0, 10),
                      });
                      setDrawerEditMode(false);
                      setBankNotice('Updated question details.');
                    }}
                    className="w-full py-2.5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                  >
                    Save Question Updates
                  </button>
                </div>
              ) : (
                <div className="space-y-4 text-xs">
                  <div className="text-sm font-semibold text-[#0F172A] dark:text-slate-100 leading-relaxed">{drawerQuestion.prompt}</div>

                  {drawerQuestion.options.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-semibold text-[#64748B] dark:text-slate-400">Answer Options</div>
                      {drawerQuestion.options.map((opt, idx) => (
                        <div
                          key={idx}
                          className={`px-3 py-2 rounded-lg border ${
                            opt === drawerQuestion.correctAnswer
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 font-semibold'
                              : 'bg-slate-50 dark:bg-slate-800/70 border-[#E2E8F0] dark:border-slate-800 text-[#0F172A] dark:text-slate-100'
                          }`}
                        >
                          {String.fromCharCode(65 + idx)}) {opt}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-1.5">
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100">Correct Answer</div>
                    <p className="text-[#0F172A] dark:text-slate-100">{drawerQuestion.correctAnswer}</p>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-1.5">
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100">Explanation</div>
                    <p className="text-[#64748B] dark:text-slate-400 leading-relaxed">{drawerQuestion.explanation}</p>
                  </div>

                  {drawerQuestion.rubric && (
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-1">
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100">Grading Rubric</div>
                      <p className="text-[#64748B] dark:text-slate-400">{drawerQuestion.rubric}</p>
                    </div>
                  )}

                  {drawerQuestion.codeTestCases && (
                    <div className="p-3.5 rounded-lg bg-slate-900 text-slate-100 font-mono space-y-1">
                      <div className="text-[11px] text-indigo-300">Code Test Cases</div>
                      <pre className="whitespace-pre-wrap text-[11px]">{drawerQuestion.codeTestCases}</pre>
                    </div>
                  )}

                  <div className="text-[#64748B] dark:text-slate-400 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                    Source: {drawerQuestion.source === 'ai_gemini' ? 'Gemini AI' : 'Faculty Manual'} · Status:{' '}
                    {drawerQuestion.status || 'approved'} · Updated {drawerQuestion.updatedAt || '2026-12-14'}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Add Manual Question Modal */}
        {showAddQModal && (
          <div
            {...addQBackdrop}
            className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newQForm.prompt.trim() || !newQForm.correctAnswer.trim()) return;
                const opts =
                  newQForm.type === 'mcq'
                    ? newQForm.optionsText
                        .split('\n')
                        .map((s) => s.trim())
                        .filter(Boolean)
                    : [];
                onAddManualQuestion({
                  universityId: university.id,
                  courseId: newQForm.courseId || activeCourse?.id || courses[0]?.id || '',
                  moduleId: newQForm.moduleId || courseModules[0]?.id || '',
                  topic: newQForm.topic.trim() || 'Core Concept',
                  type: newQForm.type,
                  prompt: newQForm.prompt.trim(),
                  options: opts,
                  correctAnswer: newQForm.correctAnswer.trim(),
                  explanation: newQForm.explanation.trim(),
                  rubric: newQForm.rubric.trim() || undefined,
                  codeTestCases: newQForm.codeTestCases.trim() || undefined,
                  marks: newQForm.marks,
                  status: 'approved',
                  poolScope: newQForm.poolScope,
                  updatedAt: new Date().toISOString().slice(0, 10),
                  difficulty: newQForm.difficulty,
                  bloomLevel: newQForm.bloomLevel,
                  source: 'manual',
                  createdByUid: teacherUid,
                });
                setShowAddQModal(false);
                setBankNotice('Added new manual question to Question Bank.');
              }}
              className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 max-w-lg w-full space-y-3 text-xs max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Add Question to Bank</h3>
                <button type="button" onClick={() => setShowAddQModal(false)} className="text-[#64748B] dark:text-slate-400">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label htmlFor="newq-type" className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                    Question Type
                  </label>
                  <select
                    id="newq-type"
                    value={newQForm.type}
                    onChange={(e) => setNewQForm({ ...newQForm, type: e.target.value as QuestionType })}
                    className="w-full h-9 px-2 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                  >
                    <option value="mcq">MCQ</option>
                    <option value="short_answer">Short Answer</option>
                    <option value="coding">Coding</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="newq-diff" className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                    Difficulty
                  </label>
                  <select
                    id="newq-diff"
                    value={newQForm.difficulty}
                    onChange={(e) => setNewQForm({ ...newQForm, difficulty: e.target.value as DifficultyLevel })}
                    className="w-full h-9 px-2 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="newq-pool" className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                    Question Pool
                  </label>
                  <select
                    id="newq-pool"
                    value={newQForm.poolScope}
                    onChange={(e) =>
                      setNewQForm({ ...newQForm, poolScope: e.target.value as 'official' | 'practice' | 'both' })
                    }
                    className="w-full h-9 px-2 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                  >
                    <option value="official">Official Pool</option>
                    <option value="practice">Practice Pool</option>
                    <option value="both">Shared Both</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="newq-marks" className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                    Marks
                  </label>
                  <input
                    id="newq-marks"
                    type="number"
                    min={1}
                    value={newQForm.marks}
                    onChange={(e) => setNewQForm({ ...newQForm, marks: Number(e.target.value) })}
                    placeholder="e.g. 5"
                    className="w-full h-9 px-2.5 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="newq-topic" className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                  Topic / Concept
                </label>
                <input
                  id="newq-topic"
                  placeholder="e.g. Dynamic Programming"
                  value={newQForm.topic}
                  onChange={(e) => setNewQForm({ ...newQForm, topic: e.target.value })}
                  className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="newq-prompt" className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                  Question Prompt <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="newq-prompt"
                  required
                  rows={3}
                  placeholder="Enter the full question text..."
                  value={newQForm.prompt}
                  onChange={(e) => setNewQForm({ ...newQForm, prompt: e.target.value })}
                  className="w-full p-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              {newQForm.type === 'mcq' && (
                <div>
                  <label htmlFor="newq-options" className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                    Answer Options (one per line)
                  </label>
                  <textarea
                    id="newq-options"
                    rows={4}
                    placeholder="Option A&#10;Option B&#10;Option C&#10;Option D"
                    value={newQForm.optionsText}
                    onChange={(e) => setNewQForm({ ...newQForm, optionsText: e.target.value })}
                    className="w-full p-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                </div>
              )}
              <div>
                <label htmlFor="newq-answer" className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                  Correct Answer / Model Solution <span className="text-red-500">*</span>
                </label>
                <input
                  id="newq-answer"
                  required
                  placeholder="Exact matching option or expected solution"
                  value={newQForm.correctAnswer}
                  onChange={(e) => setNewQForm({ ...newQForm, correctAnswer: e.target.value })}
                  className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="newq-explanation" className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                  Explanation (optional)
                </label>
                <input
                  id="newq-explanation"
                  placeholder="Brief rationale shown after results release"
                  value={newQForm.explanation}
                  onChange={(e) => setNewQForm({ ...newQForm, explanation: e.target.value })}
                  className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
              >
                Save Question
              </button>
            </form>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // 5. ASSESSMENTS (CREATE, EDIT, ORDER QUESTIONS, STUDENT PREVIEW, QUOTA RULE)
  // ============================================================================
  const courseAsmts = assessments.filter((a) => !activeCourse || a.courseId === activeCourse.id);
  const courseBankQs = questions.filter(
    (q) =>
      (!activeCourse || q.courseId === activeCourse.id) &&
      (allowCrossPoolPracticeReuse || (q.poolScope || 'official') !== 'practice')
  );

  const moveQuestionOrder = (asmt: Assessment, idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= asmt.questionIds.length) return;
    const copy = [...asmt.questionIds];
    [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
    onUpdateAssessment(asmt.id, { questionIds: copy });
  };

  const getAssessmentStatusMeta = (status: Assessment['status']) => {
    switch (status) {
      case 'live':
        return {
          label: 'LIVE',
          badgeClass:
            'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70',
          dotClass: 'bg-emerald-500 animate-pulse',
          cardClass:
            'bg-white dark:bg-slate-900 border-[#E2E8F0] dark:border-slate-800 border-l-4 border-l-emerald-500 shadow-xs',
        };
      case 'published':
        return {
          label: 'PUBLISHED',
          badgeClass:
            'bg-indigo-50 dark:bg-indigo-950/60 text-[#4F46E5] dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/70',
          dotClass: 'bg-[#4F46E5]',
          cardClass:
            'bg-white dark:bg-slate-900 border-[#E2E8F0] dark:border-slate-800 border-l-4 border-l-[#4F46E5] shadow-xs',
        };
      case 'scheduled':
        return {
          label: 'SCHEDULED',
          badgeClass:
            'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/70',
          dotClass: 'bg-sky-500',
          cardClass:
            'bg-white dark:bg-slate-900 border-[#E2E8F0] dark:border-slate-800 border-l-4 border-l-sky-500',
        };
      case 'draft':
        return {
          label: 'DRAFT',
          badgeClass:
            'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
          dotClass: 'bg-amber-500',
          cardClass:
            'bg-white dark:bg-slate-900 border-[#E2E8F0] dark:border-slate-800 border-l-4 border-l-amber-400',
        };
      case 'closed':
        return {
          label: 'CLOSED',
          badgeClass:
            'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700',
          dotClass: 'bg-slate-400',
          cardClass:
            'bg-slate-50/80 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800/80 border-l-4 border-l-slate-300 dark:border-l-slate-700 opacity-75 hover:opacity-100 transition-opacity',
        };
      case 'archived':
      default:
        return {
          label: String(status).toUpperCase(),
          badgeClass:
            'bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700',
          dotClass: 'bg-slate-400',
          cardClass:
            'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800/70 border-l-4 border-l-slate-300 dark:border-l-slate-700 opacity-65 hover:opacity-100 transition-opacity',
        };
    }
  };

  const selectedFormMarks = asmtForm.selectedQuestionIds.reduce(
    (s, id) => s + (questions.find((q) => q.id === id)?.marks ?? 5),
    0
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Official Assessments &amp; Exam Publishing</h1>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          Create drafts without consuming quota; going live, scheduling, or exporting for the first time deducts quota.
        </p>
      </div>

      {CourseSwitcher}

      {asmtNotice && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200">
          {asmtNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!asmtForm.title.trim() || !activeCourse) return;
            const qIds =
              asmtForm.selectedQuestionIds.length > 0
                ? asmtForm.selectedQuestionIds
                : courseBankQs.slice(0, 4).map((q) => q.id);
            const totalMarks = qIds.reduce(
              (s, id) => s + (questions.find((q) => q.id === id)?.marks ?? 5),
              0
            );
            if (editingAsmtId) {
              onUpdateAssessment(editingAsmtId, {
                title: asmtForm.title.trim(),
                assessmentType: asmtForm.assessmentType,
                instructions: asmtForm.instructions,
                assignedGroup: asmtForm.assignedGroup,
                timeLimitMinutes: asmtForm.timeLimitMinutes,
                proctoringEnabled: asmtForm.proctoringEnabled,
                allowReopen: asmtForm.allowReopen,
                dueDate: asmtForm.dueDate,
                questionIds: qIds,
                attachedMaterialIds: asmtForm.attachedMaterialIds,
                totalMarks,
              });
              setEditingAsmtId(null);
              setAsmtNotice('Updated assessment configuration.');
            } else {
              const id = onCreateAssessment({
                universityId: university.id,
                courseId: activeCourse.id,
                title: asmtForm.title.trim(),
                assessmentType: asmtForm.assessmentType,
                instructions: asmtForm.instructions,
                assignedGroup: asmtForm.assignedGroup,
                mode: 'official',
                totalMarks,
                timeLimitMinutes: asmtForm.timeLimitMinutes,
                proctoringEnabled: asmtForm.proctoringEnabled,
                allowReopen: asmtForm.allowReopen,
                resultsReleased: false,
                quotaConsumed: asmtForm.status !== 'draft',
                questionIds: qIds,
                attachedMaterialIds: asmtForm.attachedMaterialIds,
                status: asmtForm.status,
                dueDate: asmtForm.dueDate,
                createdAt: new Date().toISOString().slice(0, 10),
                createdByUid: teacherUid,
              });
              setAsmtNotice(
                asmtForm.status === 'draft'
                  ? `Saved draft "${asmtForm.title}" (no quota reduced yet).`
                  : `Created & ${asmtForm.status} assessment (${id}); initial publishing quota applied.`
              );
            }
            setAsmtForm({
              title: '',
              assessmentType: 'quiz',
              instructions: 'Answer all questions independently within the allotted window.',
              assignedGroup: 'All Enrolled Students',
              timeLimitMinutes: 30,
              proctoringEnabled: true,
              allowReopen: false,
              dueDate: '2026-12-30',
              status: 'draft',
              selectedQuestionIds: [],
              attachedMaterialIds: [],
            });
            setFormAttachOpen(false);
          }}
          className="lg:col-span-6 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4 h-fit"
        >
          <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-slate-800 pb-3">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">
              {editingAsmtId ? 'Edit Assessment' : 'Create Official Assessment'}
            </h3>
            <span className="text-[11px] font-mono tabular-nums text-[#64748B] dark:text-slate-400">
              {asmtForm.selectedQuestionIds.length} Qs · {selectedFormMarks} pts
            </span>
          </div>

          <div>
            <label htmlFor="asmt-title" className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
              Assessment Title <span className="text-red-500">*</span>
            </label>
            <input
              id="asmt-title"
              required
              placeholder="e.g. CS-301 Midterm Examination"
              value={asmtForm.title}
              onChange={(e) => setAsmtForm({ ...asmtForm, title: e.target.value })}
              className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="asmt-type" className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                Assessment Type
              </label>
              <select
                id="asmt-type"
                value={asmtForm.assessmentType}
                onChange={(e) =>
                  setAsmtForm({
                    ...asmtForm,
                    assessmentType: e.target.value as NonNullable<Assessment['assessmentType']>,
                  })
                }
                className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
              >
                <option value="quiz">Graded Quiz</option>
                <option value="midterm">Midterm Exam</option>
                <option value="final">Final Exam</option>
                <option value="assignment">Written / Coding Exam</option>
              </select>
            </div>
            <div>
              <label htmlFor="asmt-status" className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                Publishing Status
              </label>
              <select
                id="asmt-status"
                value={asmtForm.status}
                onChange={(e) => setAsmtForm({ ...asmtForm, status: e.target.value as 'draft' | 'scheduled' | 'live' })}
                disabled={Boolean(editingAsmtId)}
                className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 disabled:opacity-60"
              >
                <option value="draft">Save as Draft (0 quota)</option>
                <option value="scheduled">Schedule Immediately</option>
                <option value="live">Publish Live Immediately</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="asmt-instructions" className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
              Student Instructions
            </label>
            <textarea
              id="asmt-instructions"
              rows={2}
              placeholder="Rules, permitted materials, or submission guidance..."
              value={asmtForm.instructions}
              onChange={(e) => setAsmtForm({ ...asmtForm, instructions: e.target.value })}
              className="w-full p-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="asmt-group" className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                Target Group / Section
              </label>
              <input
                id="asmt-group"
                placeholder="e.g. All Enrolled Students"
                value={asmtForm.assignedGroup}
                onChange={(e) => setAsmtForm({ ...asmtForm, assignedGroup: e.target.value })}
                className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="asmt-duration" className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                Duration (Minutes)
              </label>
              <input
                id="asmt-duration"
                type="number"
                min={5}
                max={240}
                value={asmtForm.timeLimitMinutes}
                onChange={(e) => setAsmtForm({ ...asmtForm, timeLimitMinutes: Number(e.target.value) })}
                className="w-full h-9 px-2.5 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="asmt-due" className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                Due Date
              </label>
              <input
                id="asmt-due"
                type="date"
                value={asmtForm.dueDate}
                onChange={(e) => setAsmtForm({ ...asmtForm, dueDate: e.target.value })}
                className="w-full h-9 px-2.5 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                Question Bank Selection ({asmtForm.selectedQuestionIds.length} picked of {courseBankQs.length})
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#4F46E5] dark:text-indigo-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowCrossPoolPracticeReuse}
                  onChange={(e) => setAllowCrossPoolPracticeReuse(e.target.checked)}
                />
                <span>Include Module Practice items</span>
              </label>
            </div>
            <div className="max-h-96 overflow-y-auto border border-[#E2E8F0] dark:border-slate-800 rounded-xl divide-y divide-[#E2E8F0] dark:divide-slate-800 bg-slate-50/40 dark:bg-slate-950/40">
              {courseBankQs.length === 0 ? (
                <div className="p-5 text-center text-xs text-[#64748B] dark:text-slate-400">
                  No questions available for this course pool yet. Generate or add questions in the Question Bank.
                </div>
              ) : (
                courseBankQs.map((q) => {
                  const picked = asmtForm.selectedQuestionIds.includes(q.id);
                  const scope = q.poolScope || 'official';
                  return (
                    <label
                      key={q.id}
                      className={`flex items-start gap-3 p-3.5 cursor-pointer transition-colors ${
                        picked
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/35'
                          : 'hover:bg-white dark:hover:bg-slate-900'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={picked}
                        onChange={(e) =>
                          setAsmtForm((p) => ({
                            ...p,
                            selectedQuestionIds: e.target.checked
                              ? [...p.selectedQuestionIds, q.id]
                              : p.selectedQuestionIds.filter((id) => id !== q.id),
                          }))
                        }
                        className="mt-0.5 shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                          <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[#334155] dark:text-slate-300 font-mono uppercase">
                            {q.type === 'short_answer' ? 'Short Answer' : q.type}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono uppercase ${
                              scope === 'practice'
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : scope === 'both'
                                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-[#4F46E5] dark:text-indigo-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-[#475569] dark:text-slate-300'
                            }`}
                          >
                            {scope}
                          </span>
                          <span className="text-[#64748B] dark:text-slate-400 font-mono">
                            {q.marks ?? 5} pts · {q.difficulty} · {q.bloomLevel}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-[#0F172A] dark:text-slate-100 whitespace-normal break-words">
                          {q.prompt}
                        </p>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setFormAttachOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[#0F172A] dark:text-slate-100 rounded-lg cursor-pointer"
              >
                <Paperclip className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                <span>Attach Material ({asmtForm.attachedMaterialIds.length})</span>
              </button>
              {asmtForm.attachedMaterialIds.length > 0 && (
                <span className="text-[11px] text-[#64748B] dark:text-slate-400">
                  {asmtForm.attachedMaterialIds.length} material(s) attached
                </span>
              )}
            </div>

            {asmtForm.attachedMaterialIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {asmtForm.attachedMaterialIds.map((matId) => {
                  const mat = courseMaterials.find((m) => m.id === matId) || materials.find((m) => m.id === matId);
                  if (!mat) return null;
                  return (
                    <span
                      key={matId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 text-[11px] text-indigo-900 dark:text-indigo-200"
                    >
                      <FileText className="w-3 h-3 shrink-0" />
                      <span className="truncate max-w-[180px]">{mat.title}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setAsmtForm((prev) => ({
                            ...prev,
                            attachedMaterialIds: prev.attachedMaterialIds.filter((id) => id !== matId),
                          }))
                        }
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {formAttachOpen && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#0F172A] dark:text-slate-100">
                    Attach Reference Sheet / Exam Material
                  </span>
                  {onAddMaterial && (
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-md cursor-pointer">
                      <Upload className="w-3 h-3" />
                      <span>Upload Local File</span>
                      <input
                        type="file"
                        accept=".pdf,.docx,.doc,.pptx,.ppt,.txt,.md,.csv,.json,.py,.java,.cpp,.html"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            void handleUploadMaterialForAssessment(file, (newMatId, matTitle, warning) => {
                              setAsmtForm((prev) => ({
                                ...prev,
                                attachedMaterialIds: Array.from(new Set([...prev.attachedMaterialIds, newMatId])),
                              }));
                              setAsmtNotice(
                                warning
                                  ? `Uploaded "${matTitle}" (note: ${warning})`
                                  : `Uploaded & attached "${matTitle}" to assessment draft.`
                              );
                            });
                          }
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>
                {courseMaterials.length > 0 ? (
                  <div className="max-h-28 overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-slate-800 border border-[#E2E8F0] dark:border-slate-800 rounded-md bg-white dark:bg-slate-900">
                    {courseMaterials.map((cm) => {
                      const picked = asmtForm.attachedMaterialIds.includes(cm.id);
                      return (
                        <label
                          key={cm.id}
                          className="flex items-center gap-2 px-2.5 py-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px]"
                        >
                          <input
                            type="checkbox"
                            checked={picked}
                            onChange={(e) =>
                              setAsmtForm((prev) => ({
                                ...prev,
                                attachedMaterialIds: e.target.checked
                                  ? [...prev.attachedMaterialIds, cm.id]
                                  : prev.attachedMaterialIds.filter((id) => id !== cm.id),
                              }))
                            }
                          />
                          <span className="truncate font-medium text-[#0F172A] dark:text-slate-100">{cm.title}</span>
                          <span className="ml-auto font-mono text-[10px] text-[#64748B] dark:text-slate-400 shrink-0">
                            {cm.fileType}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[11px] text-[#64748B] dark:text-slate-400">
                    No repository materials for this course yet. Upload a local file above to attach one.
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2 pt-1 border-t border-[#E2E8F0] dark:border-slate-800">
            <label className="flex items-center gap-2 text-xs text-[#0F172A] dark:text-slate-100 cursor-pointer">
              <input
                type="checkbox"
                checked={asmtForm.proctoringEnabled}
                onChange={(e) => setAsmtForm({ ...asmtForm, proctoringEnabled: e.target.checked })}
              />
              <span>Enable Exam Focus Mode &amp; 3-warning proctoring monitor</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#0F172A] dark:text-slate-100 cursor-pointer">
              <input
                type="checkbox"
                checked={asmtForm.allowReopen}
                onChange={(e) => setAsmtForm({ ...asmtForm, allowReopen: e.target.checked })}
              />
              <span>Permit teacher reopen/return of graded submissions</span>
            </label>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 py-2.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
            >
              {editingAsmtId ? 'Save Changes' : 'Save Assessment'}
            </button>
            {editingAsmtId && (
              <button
                type="button"
                onClick={() => {
                  setEditingAsmtId(null);
                  setAsmtForm((p) => ({ ...p, attachedMaterialIds: [] }));
                }}
                className="px-3 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        <div className="lg:col-span-6 space-y-4">
          {courseAsmts.map((asmt) => {
            const subCount = attempts.filter((a) => a.assessmentId === asmt.id).length;
            const statusMeta = getAssessmentStatusMeta(asmt.status);
            const isMutedCard = asmt.status === 'closed' || asmt.status === 'archived';
            return (
              <div
                key={asmt.id}
                className={`border rounded-xl p-5 space-y-3 ${statusMeta.cardClass}`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border font-mono text-[10px] font-bold tracking-wide ${statusMeta.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                        <span>{statusMeta.label}</span>
                      </span>
                      <span className="font-mono font-semibold text-[#4F46E5] dark:text-indigo-400">
                        {(asmt.assessmentType || 'quiz').toUpperCase()}
                      </span>
                      <span className="text-[#64748B] dark:text-slate-400 font-mono">
                        · {asmt.timeLimitMinutes} mins · {asmt.totalMarks ?? asmt.questionIds.length * 5} pts
                      </span>
                    </div>
                    <h3
                      className={`text-base font-bold mt-1.5 ${
                        isMutedCard ? 'text-[#475569] dark:text-slate-300' : 'text-[#0F172A] dark:text-slate-100'
                      }`}
                    >
                      {asmt.title}
                    </h3>
                    <div className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                      {asmt.assignedGroup || 'All Enrolled'} · Due {asmt.dueDate} · {subCount} submission(s) ·{' '}
                      {asmt.quotaConsumed ? 'Quota Applied' : 'Draft (Quota Uncharged)'}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 shrink-0 text-xs">
                    <button
                      type="button"
                      onClick={() => setAsmtAttachTargetId(asmtAttachTargetId === asmt.id ? null : asmt.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                    >
                      <Paperclip className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                      <span>Attach Material</span>
                    </button>
                    <button
                      onClick={() => setPreviewAsmt(asmt)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>
                    {asmt.status === 'draft' && (
                      <>
                        <button
                          onClick={() => {
                            onConsumeAssessmentQuota(asmt.id, 'live');
                            setAsmtNotice(`"${asmt.title}" is now LIVE (publishing quota applied).`);
                          }}
                          className="px-2.5 py-1.5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                        >
                          Go Live
                        </button>
                        <button
                          onClick={() => {
                            onConsumeAssessmentQuota(asmt.id, 'scheduled');
                            setAsmtNotice(`"${asmt.title}" scheduled (publishing quota applied).`);
                          }}
                          className="px-2.5 py-1.5 font-semibold text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 rounded-lg cursor-pointer"
                        >
                          Schedule
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => onToggleAssessmentRelease(asmt.id)}
                      className={`px-2.5 py-1.5 font-semibold border rounded-lg cursor-pointer ${
                        asmt.resultsReleased
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                          : 'border-[#E2E8F0] dark:border-slate-800 text-[#0F172A] dark:text-slate-100'
                      }`}
                    >
                      {asmt.resultsReleased ? 'Results Released' : 'Release Results'}
                    </button>
                  </div>
                </div>

                {/* Attached Reference Materials List */}
                {(asmt.attachedMaterialIds || []).length > 0 && (
                  <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-800 space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                      <span>Attached Exam / Reference Materials ({(asmt.attachedMaterialIds || []).length})</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(asmt.attachedMaterialIds || []).map((matId) => {
                        const mat =
                          courseMaterials.find((m) => m.id === matId) || materials.find((m) => m.id === matId);
                        if (!mat) return null;
                        return (
                          <div
                            key={matId}
                            className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-xs"
                          >
                            <FileText className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400 shrink-0" />
                            <span className="font-medium text-[#0F172A] dark:text-slate-100">{mat.title}</span>
                            <span className="font-mono text-[10px] text-[#64748B] dark:text-slate-400">
                              {mat.fileType}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateAssessment(asmt.id, {
                                  attachedMaterialIds: (asmt.attachedMaterialIds || []).filter((id) => id !== matId),
                                })
                              }
                              title="Detach material"
                              className="text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Inline Attach Material Panel on Assessment Card */}
                {asmtAttachTargetId === asmt.id && (
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0] dark:border-slate-800">
                      <span className="font-bold text-[#0F172A] dark:text-slate-100">
                        Attach Material to &ldquo;{asmt.title}&rdquo;
                      </span>
                      <button
                        type="button"
                        onClick={() => setAsmtAttachTargetId(null)}
                        className="text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex gap-1.5 p-1 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => setAsmtAttachTab('local')}
                        className={`flex-1 py-1.5 px-2.5 rounded-md font-semibold cursor-pointer ${
                          asmtAttachTab === 'local'
                            ? 'bg-[#4F46E5] text-white'
                            : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                        }`}
                      >
                        Upload from Local Device
                      </button>
                      <button
                        type="button"
                        onClick={() => setAsmtAttachTab('repository')}
                        className={`flex-1 py-1.5 px-2.5 rounded-md font-semibold cursor-pointer ${
                          asmtAttachTab === 'repository'
                            ? 'bg-[#4F46E5] text-white'
                            : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                        }`}
                      >
                        From Lecture Materials ({courseMaterials.length})
                      </button>
                    </div>

                    {asmtAttachTab === 'local' ? (
                      <label className="flex flex-col items-center justify-center gap-1.5 p-4 border-2 border-dashed border-[#CBD5E1] dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 hover:border-[#4F46E5] cursor-pointer text-center">
                        <UploadCloud className="w-6 h-6 text-[#4F46E5] dark:text-indigo-400" />
                        <span className="font-semibold text-[#0F172A] dark:text-slate-100">
                          Click to upload &amp; attach PDF, DOCX, Slides, or Notes
                        </span>
                        <span className="text-[11px] text-[#64748B] dark:text-slate-400">
                          Saves automatically to Central Materials and links to this assessment
                        </span>
                        <input
                          type="file"
                          accept=".pdf,.docx,.doc,.pptx,.ppt,.txt,.md,.csv,.json,.py,.java,.cpp,.html"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              void handleUploadMaterialForAssessment(file, (newMatId, matTitle, warning) => {
                                const merged = Array.from(new Set([...(asmt.attachedMaterialIds || []), newMatId]));
                                onUpdateAssessment(asmt.id, { attachedMaterialIds: merged });
                                setAsmtNotice(
                                  warning
                                    ? `Uploaded "${matTitle}" (note: ${warning})`
                                    : `Uploaded & attached "${matTitle}" to "${asmt.title}".`
                                );
                                setAsmtAttachTargetId(null);
                              });
                            }
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                      </label>
                    ) : (
                      <div className="max-h-40 overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-slate-800 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900">
                        {courseMaterials.map((cm) => {
                          const linked = (asmt.attachedMaterialIds || []).includes(cm.id);
                          return (
                            <div key={cm.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]">
                              <div className="min-w-0">
                                <div className="font-semibold text-[#0F172A] dark:text-slate-100 truncate">{cm.title}</div>
                                <div className="text-[#64748B] dark:text-slate-400">
                                  {cm.fileType} · {cm.fileSizeLabel || '120 KB'}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextIds = linked
                                    ? (asmt.attachedMaterialIds || []).filter((id) => id !== cm.id)
                                    : Array.from(new Set([...(asmt.attachedMaterialIds || []), cm.id]));
                                  onUpdateAssessment(asmt.id, { attachedMaterialIds: nextIds });
                                  setAsmtNotice(
                                    linked
                                      ? `Detached "${cm.title}" from "${asmt.title}".`
                                      : `Attached "${cm.title}" to "${asmt.title}".`
                                  );
                                }}
                                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer shrink-0 ${
                                  linked
                                    ? 'bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-400'
                                    : 'bg-[#4F46E5] text-white'
                                }`}
                              >
                                {linked ? 'Detach' : 'Attach'}
                              </button>
                            </div>
                          );
                        })}
                        {courseMaterials.length === 0 && (
                          <div className="p-4 text-center text-[#64748B] dark:text-slate-400">
                            No materials in repository yet. Switch to Upload from Local Device above.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Question Ordering Controls */}
                {asmt.questionIds.length > 0 && (
                  <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-800 space-y-1">
                    {asmt.questionIds.map((qid, qi) => {
                      const qObj = questions.find((q) => q.id === qid);
                      if (!qObj) return null;
                      return (
                        <div key={qid} className="flex items-start justify-between gap-2 text-xs py-1.5">
                          <span className="text-[#475569] dark:text-slate-300 leading-relaxed whitespace-normal break-words pr-2">
                            <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100 mr-1.5">Q{qi + 1}.</span>
                            {qObj.prompt}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => moveQuestionOrder(asmt, qi, -1)}
                              disabled={qi === 0}
                              className="p-1 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white disabled:opacity-30 cursor-pointer"
                              aria-label="Move question up"
                            >
                              <ChevronUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => moveQuestionOrder(asmt, qi, 1)}
                              disabled={qi === asmt.questionIds.length - 1}
                              className="p-1 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white disabled:opacity-30 cursor-pointer"
                              aria-label="Move question down"
                            >
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => {
                        setEditingAsmtId(asmt.id);
                        setAsmtForm({
                          title: asmt.title,
                          assessmentType: asmt.assessmentType || 'quiz',
                          instructions: asmt.instructions || '',
                          assignedGroup: asmt.assignedGroup || 'All Enrolled Students',
                          timeLimitMinutes: asmt.timeLimitMinutes,
                          proctoringEnabled: asmt.proctoringEnabled,
                          allowReopen: Boolean(asmt.allowReopen),
                          dueDate: asmt.dueDate,
                          status: 'draft',
                          selectedQuestionIds: asmt.questionIds,
                          attachedMaterialIds: asmt.attachedMaterialIds || [],
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      onClick={() => {
                        onCreateAssessment({
                          ...asmt,
                          title: `${asmt.title} (Copy)`,
                          status: 'draft',
                          resultsReleased: false,
                          quotaConsumed: false,
                          createdAt: new Date().toISOString().slice(0, 10),
                        });
                        setAsmtNotice('Duplicated assessment as draft.');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplicate</span>
                    </button>
                    <button
                      onClick={() => onUpdateAssessment(asmt.id, { status: 'archived' })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>Archive</span>
                    </button>
                    {asmt.status === 'draft' && subCount === 0 && (
                      <button
                        onClick={() => onDeleteAssessment(asmt.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 hover:bg-red-100 dark:hover:bg-red-900/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Draft</span>
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      disabled={exportBusyKey !== null}
                      onClick={async () => {
                        if (exportInFlightRef.current) return;
                        exportInFlightRef.current = true;
                        setExportBusyKey(`${asmt.id}:docx`);
                        try {
                          await onExportAssessmentAction(asmt, 'docx');
                        } finally {
                          exportInFlightRef.current = false;
                          setExportBusyKey(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 disabled:opacity-50 rounded-lg shadow-2xs transition-colors cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{exportBusyKey === `${asmt.id}:docx` ? 'Exporting...' : 'Word (.docx)'}</span>
                    </button>
                    <button
                      disabled={exportBusyKey !== null}
                      onClick={async () => {
                        if (exportInFlightRef.current) return;
                        exportInFlightRef.current = true;
                        setExportBusyKey(`${asmt.id}:moodle_xml`);
                        try {
                          await onExportAssessmentAction(asmt, 'moodle_xml');
                        } finally {
                          exportInFlightRef.current = false;
                          setExportBusyKey(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg shadow-2xs transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{exportBusyKey === `${asmt.id}:moodle_xml` ? 'Exporting...' : 'Moodle (.xml)'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Student-Facing Assessment Preview Modal */}
      {previewAsmt && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewAsmt(null);
          }}
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-start justify-between border-b border-[#E2E8F0] dark:border-slate-800 pb-3">
              <div>
                <div className="text-xs font-mono text-[#4F46E5] dark:text-indigo-400">
                  STUDENT-FACING PREVIEW · {previewAsmt.timeLimitMinutes} MINS · SINGLE ATTEMPT
                </div>
                <h3 className="text-lg font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">{previewAsmt.title}</h3>
              </div>
              <button onClick={() => setPreviewAsmt(null)} className="text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            {previewAsmt.instructions && (
              <p className="text-xs text-[#64748B] dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-lg border border-[#E2E8F0] dark:border-slate-800">
                {previewAsmt.instructions}
              </p>
            )}
            {(previewAsmt.attachedMaterialIds || []).length > 0 && (
              <div className="p-3 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 space-y-1.5 text-xs">
                <div className="font-semibold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Attached Exam Reference Materials</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(previewAsmt.attachedMaterialIds || []).map((matId) => {
                    const mat = courseMaterials.find((m) => m.id === matId) || materials.find((m) => m.id === matId);
                    return mat ? (
                      <span
                        key={matId}
                        className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 text-[11px] font-medium text-[#0F172A] dark:text-slate-100"
                      >
                        {mat.title} ({mat.fileType})
                      </span>
                    ) : null;
                  })}
                </div>
              </div>
            )}
            <div className="space-y-4">
              {previewAsmt.questionIds.map((qid, idx) => {
                const q = questions.find((x) => x.id === qid);
                if (!q) return null;
                return (
                  <div key={qid} className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 space-y-2 text-xs">
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                      Q{idx + 1}. ({q.marks ?? 5} pts) {q.prompt}
                    </div>
                    {q.options.length > 0 ? (
                      <div className="space-y-1.5 pl-2">
                        {q.options.map((opt, oi) => (
                          <div key={oi} className="flex items-center gap-2 text-[#64748B] dark:text-slate-400">
                            <span className="w-3.5 h-3.5 rounded-full border border-slate-300 dark:border-slate-700 inline-block" />
                            <span>
                              {String.fromCharCode(65 + oi)}) {opt}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="h-16 rounded-lg border border-dashed border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 p-2 text-[#64748B] dark:text-slate-400">
                        Student text / code response field
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
