import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Cloud,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  HardDrive,
  Layers,
  Link2,
  Loader2,
  Paperclip,
  Plus,
  Presentation,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  resolveUserDailyAiLimit,
  type AiPolicyConfig,
  type AiUsageLog,
  type Assessment,
  type BloomLevel,
  type Course,
  type CourseModule,
  type Department,
  type DifficultyLevel,
  type EmailDeliveryLog,
  type ExportRecord,
  type FlashcardItem,
  type LectureMaterial,
  type LectureMaterialFigure,
  type ProctoringEvent,
  type QuestionItem,
  type QuestionType,
  type QuizAttempt,
  type ReassessmentAuthorization,
  type TeacherNotification,
  type TeacherPreferences,
  type University,
  type UserProfile,
} from '../../types';
import { sanitizeSafeUrl } from '../../utils/xssProtection';
import { getAuthHeaders } from '../../utils/authHeader';
import { formatUtcToLocal } from '../../utils/localTime';
import {
  convertRichHtmlPasteToMarkdown,
  extractTextFromLectureFile,
  isPlaceholderMaterialText,
  sanitizeLectureTextForAi,
} from '../../utils/documentTextExtractor';
import { LectureContentReader } from '../LectureContentReader';
import { useBackdropDismiss, useEscapeDismiss } from '../../utils/modalDismiss';
import {
  downloadTextFile,
  exportAssessmentToMoodleXml,
  exportAssessmentToWord,
  exportQuestionsToPdf,
} from '../../utils/exporters';
import { AreaTrendChart, BarChartCard } from '../Charts';
import { TeacherAssessmentStudio } from './TeacherAssessmentStudio';
import { TeacherOperationsModules } from './TeacherOperationsModules';

interface TeacherPortalProps {
  activeTab: string;
  onSelectTab: (tab: string) => void;
  university: University;
  departments: Department[];
  teacherProfile: UserProfile;
  courses: Course[];
  users: UserProfile[];
  modules: CourseModule[];
  materials: LectureMaterial[];
  questions: QuestionItem[];
  assessments: Assessment[];
  attempts: QuizAttempt[];
  proctoringEvents?: ProctoringEvent[];
  reassessmentAuthorizations?: ReassessmentAuthorization[];
  aiLogs: AiUsageLog[];
  aiPolicy: AiPolicyConfig;
  exportHistory: ExportRecord[];
  notifications: TeacherNotification[];
  preferences: TeacherPreferences;
  onAddMaterial: (mat: Omit<LectureMaterial, 'id' | 'version' | 'updatedAt'>) => string;
  onUpdateMaterial: (matId: string, patch: Partial<LectureMaterial>) => void;
  onToggleMaterialVisibility: (matId: string) => void;
  onDeleteMaterial: (matId: string) => void;
  onAddModule: (mod: Omit<CourseModule, 'id' | 'flashcards'>) => string;
  onUpdateModule: (modId: string, patch: Partial<CourseModule>) => void;
  onDeleteModule: (modId: string) => void;
  onReorderModule: (modId: string, direction: 'up' | 'down') => void;
  onUpdateModuleAiContent: (
    modId: string,
    aiSummary: string,
    flashcards?: FlashcardItem[]
  ) => void;
  onSaveGeneratedQuestions: (items: Omit<QuestionItem, 'id'>[], logId?: string) => string[];
  onAddManualQuestion: (item: Omit<QuestionItem, 'id'>) => void;
  onUpdateQuestion: (qId: string, patch: Partial<QuestionItem>) => void;
  onDeleteQuestion: (qId: string) => void;
  onCreateAssessment: (asmt: Omit<Assessment, 'id'>) => string;
  onUpdateAssessment: (asmtId: string, patch: Partial<Assessment>) => void;
  onDeleteAssessment: (asmtId: string) => void;
  onToggleAssessmentRelease: (asmtId: string) => void;
  onConsumeAssessmentQuota: (asmtId: string, reason: 'live' | 'scheduled' | 'export') => void;
  onRecordExport: (rec: Omit<ExportRecord, 'id' | 'createdAt'>) => void;
  onAutoGradeAttempt: (attemptId: string) => void;
  onSaveManualGrade: (attemptId: string, awardedMarks: number, feedback: string, finalizeRelease: boolean) => void;
  onReopenAttempt: (attemptId: string) => void;
  onAuthorizeReassessment?: (
    assessmentId: string,
    studentUid: string,
    studentName: string,
    reason: string
  ) => void;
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
  onToggleNotificationRead: (notId: string) => void;
  onMarkAllNotificationsRead: () => void;
  onSavePreferences: (next: TeacherPreferences) => void;
  onSignOut: () => void;
  currentUserEmail?: string;
  onRecordEmailLog?: (entry: EmailDeliveryLog) => void;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info', title?: string) => void;
  allowedDepartments?: Department[];
  onRequestDepartmentAccess?: (departmentId: string, reason: string) => Promise<{ ok: boolean; error?: string }>;
}

export function TeacherPortal({
  activeTab,
  onSelectTab,
  university,
  departments,
  teacherProfile,
  courses,
  users,
  modules,
  materials,
  questions,
  assessments,
  attempts,
  proctoringEvents = [],
  reassessmentAuthorizations = [],
  aiLogs,
  aiPolicy,
  exportHistory,
  notifications,
  preferences,
  onAddMaterial,
  onUpdateMaterial,
  onToggleMaterialVisibility,
  onDeleteMaterial,
  onAddModule,
  onUpdateModule,
  onDeleteModule,
  onReorderModule,
  onUpdateModuleAiContent,
  onSaveGeneratedQuestions,
  onAddManualQuestion,
  onUpdateQuestion,
  onDeleteQuestion,
  onCreateAssessment,
  onUpdateAssessment,
  onDeleteAssessment,
  onToggleAssessmentRelease,
  onConsumeAssessmentQuota,
  onRecordExport,
  onAutoGradeAttempt,
  onSaveManualGrade,
  onReopenAttempt,
  onAuthorizeReassessment,
  onRecordAiUsage,
  onToggleNotificationRead,
  onMarkAllNotificationsRead,
  onSavePreferences,
  onSignOut,
  currentUserEmail,
  onRecordEmailLog,
  onShowToast,
  allowedDepartments,
  onRequestDepartmentAccess,
}: TeacherPortalProps) {
  const deptById = new Map(departments.map((d) => [d.id, d]));
  const inferredAllowedDeptIds = Array.from(
    new Set([
      ...(teacherProfile.departmentId ? [teacherProfile.departmentId] : []),
      ...(teacherProfile.allowedDepartmentIds || []),
      ...courses.map((c) => c.departmentId).filter(Boolean),
    ])
  );
  const effectiveAllowedDepts: Department[] =
    allowedDepartments && allowedDepartments.length > 0
      ? allowedDepartments
      : inferredAllowedDeptIds
          .map((id) => deptById.get(id))
          .filter((d): d is Department => Boolean(d));
  const allowedDeptIdSet = new Set(effectiveAllowedDepts.map((d) => d.id));
  const requestableDepts = departments.filter((d) => !allowedDeptIdSet.has(d.id));

  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const activeDeptFilter =
    deptFilter === 'ALL' || effectiveAllowedDepts.some((d) => d.id === deptFilter) ? deptFilter : 'ALL';
  const [deptReqOpen, setDeptReqOpen] = useState(false);
  const [deptReqId, setDeptReqId] = useState('');
  const [deptReqReason, setDeptReqReason] = useState('');
  const [deptReqBusy, setDeptReqBusy] = useState(false);
  const [deptReqMsg, setDeptReqMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const deptScopedCourses =
    activeDeptFilter === 'ALL' ? courses : courses.filter((c) => c.departmentId === activeDeptFilter);
  const deptScopedCourseIdSet = new Set(deptScopedCourses.map((c) => c.id));
  const deptScopedModules = modules.filter((m) => deptScopedCourseIdSet.has(m.courseId));
  const deptScopedMaterials = materials.filter(
    (m) => m.universityId === university.id && deptScopedCourseIdSet.has(m.courseId)
  );
  const deptScopedAssessments = assessments.filter((a) => deptScopedCourseIdSet.has(a.courseId));
  const deptScopedAttempts = attempts.filter((a) => deptScopedCourseIdSet.has(a.courseId));

  const [selectedCourseId, setSelectedCourseId] = useState(courses[0]?.id || '');
  const [exportPreselectTarget, setExportPreselectTarget] = useState<string | null>(null);
  const activeCourse =
    deptScopedCourses.find((c) => c.id === selectedCourseId) ||
    courses.find((c) => c.id === selectedCourseId) ||
    deptScopedCourses[0] ||
    courses[0];
  const assignedCourseIds = courses.map((c) => c.id);

  useEffect(() => {
    const fallbackCourseId = deptScopedCourses[0]?.id || courses[0]?.id || '';
    if (fallbackCourseId && (!selectedCourseId || !courses.some((c) => c.id === selectedCourseId))) {
      setSelectedCourseId(fallbackCourseId);
    }
    setMatForm((prev) => {
      if (prev.courseId && courses.some((c) => c.id === prev.courseId)) return prev;
      return fallbackCourseId ? { ...prev, courseId: fallbackCourseId } : prev;
    });
  }, [courses, deptScopedCourses, selectedCourseId]);
  const todayPrefix = new Date().toISOString().slice(0, 10);
  const teacherDailyAiLimit = resolveUserDailyAiLimit(teacherProfile, university);
  const teacherAiUsedToday = aiLogs.filter(
    (l) =>
      l.universityId === university.id &&
      l.success &&
      (l.actorUid === teacherProfile.uid || l.teacherUid === teacherProfile.uid) &&
      l.createdAt.startsWith(todayPrefix)
  ).length;
  const teacherAiRemainingToday = Math.max(0, teacherDailyAiLimit - teacherAiUsedToday);

  // My Courses search & filters
  const [courseSearch, setCourseSearch] = useState('');
  const [courseStatusFilter, setCourseStatusFilter] = useState<'ALL' | 'open' | 'closed'>('ALL');
  const [courseSemesterFilter, setCourseSemesterFilter] = useState('ALL');
  const [courseDetailTab, setCourseDetailTab] = useState<'overview' | 'roster' | 'assessments'>('overview');

  // Module Management state
  const [modForm, setModForm] = useState({
    title: '',
    description: '',
    learningObjectives: '',
    passThreshold: 75,
    status: 'draft' as 'draft' | 'published',
    attachedMaterialIds: [] as string[],
  });
  const [modCreateLocalFile, setModCreateLocalFile] = useState<{
    fileName: string;
    title: string;
    fileType: LectureMaterial['fileType'];
    fileSizeLabel: string;
    contentText: string;
    figures?: LectureMaterialFigure[];
  } | null>(null);
  const [modStatusFilter, setModStatusFilter] = useState<'ALL' | 'published' | 'draft' | 'archived'>('ALL');
  const [modErrorMsg, setModErrorMsg] = useState<string | null>(null);
  const [modEditingId, setModEditingId] = useState<string | null>(null);
  const [modEditDraft, setModEditDraft] = useState({
    orderIndex: 1,
    title: '',
    description: '',
    learningObjectives: '',
    passThreshold: 75,
    attachedMaterialIds: [] as string[],
  });
  const [modEditLocalFile, setModEditLocalFile] = useState<{
    fileName: string;
    title: string;
    fileType: LectureMaterial['fileType'];
    fileSizeLabel: string;
    contentText: string;
    figures?: LectureMaterialFigure[];
  } | null>(null);
  const [modPreviewId, setModPreviewId] = useState<string | null>(null);
  const [modDeleteConfirmId, setModDeleteConfirmId] = useState<string | null>(null);
  useEscapeDismiss(Boolean(modPreviewId), () => setModPreviewId(null));
  const modPreviewBackdrop = useBackdropDismiss(() => setModPreviewId(null));
  const [modFlashcardsOpenId, setModFlashcardsOpenId] = useState<string | null>(null);
  const [modPracticeOpenId, setModPracticeOpenId] = useState<string | null>(null);
  const [modPqDraft, setModPqDraft] = useState({
    type: 'mcq' as QuestionType,
    topic: '',
    prompt: '',
    optionsText: 'Option A\nOption B\nOption C\nOption D',
    correctAnswer: 'Option A',
    explanation: '',
    rubric: '',
    codeTestCases: '',
    marks: 5,
    poolScope: 'practice' as 'practice' | 'both',
  });
  const [modFcDraft, setModFcDraft] = useState({ front: '', back: '', hint: '', sourceRef: '' });
  const [modFcEditId, setModFcEditId] = useState<string | null>(null);
  const [modFcEditDraft, setModFcEditDraft] = useState({ front: '', back: '', hint: '', sourceRef: '' });
  const [modAiBusyId, setModAiBusyId] = useState<string | null>(null);
  const modAiInFlightRef = useRef(false);
  const [modUploadTargetId, setModUploadTargetId] = useState<string | null>(null);
  const [modUploadSourceTab, setModUploadSourceTab] = useState<'local' | 'lecture_materials' | 'drive'>('local');
  const [modMatDraft, setModMatDraft] = useState<{
    title: string;
    folder: string;
    topic: string;
    fileType: LectureMaterial['fileType'];
    visibility: 'private' | 'shared';
    contentText: string;
    driveUrl: string;
    fileName: string;
    fileSizeLabel: string;
    figures?: LectureMaterialFigure[];
  }>({
    title: '',
    folder: 'Module Handouts',
    topic: '',
    fileType: 'PDF',
    visibility: 'shared',
    contentText: '',
    driveUrl: '',
    fileName: '',
    fileSizeLabel: '',
    figures: undefined,
  });
  const [modRepoSearch, setModRepoSearch] = useState('');
  const [modRepoFilter, setModRepoFilter] = useState<'all' | 'unlinked' | 'linked'>('all');
  const [selectedRepoMatIds, setSelectedRepoMatIds] = useState<string[]>([]);
  const [modMatNotice, setModMatNotice] = useState<string | null>(null);
  const [modPreviewMaterial, setModPreviewMaterial] = useState<LectureMaterial | null>(null);
  useEscapeDismiss(Boolean(modPreviewMaterial), () => setModPreviewMaterial(null));
  const modPreviewMatBackdrop = useBackdropDismiss(() => setModPreviewMaterial(null));
  const [localFileDragActive, setLocalFileDragActive] = useState(false);
  const [localFileUploadedMeta, setLocalFileUploadedMeta] = useState<{
    name: string;
    size: string;
    type: string;
    ok: boolean;
    charCount: number;
    warning?: string;
  } | null>(null);
  const [localFileExtracting, setLocalFileExtracting] = useState(false);

  // Central Lecture Materials state
  const [matUploadSourceTab, setMatUploadSourceTab] = useState<'local' | 'drive' | 'notes'>('local');
  const [matLocalDragActive, setMatLocalDragActive] = useState(false);
  const [matDriveUrl, setMatDriveUrl] = useState('');
  const [matFileExtracting, setMatFileExtracting] = useState(false);
  const [matFileExtractStatus, setMatFileExtractStatus] = useState<{
    ok: boolean;
    fileName: string;
    charCount: number;
    warning?: string;
  } | null>(null);

  const handleLocalFileSelection = async (
    file: File,
    onSuccess: (meta: {
      fileName: string;
      title: string;
      fileType: LectureMaterial['fileType'];
      fileSizeLabel: string;
      contentText: string;
      ok: boolean;
      charCount: number;
      warning?: string;
      figures?: LectureMaterialFigure[];
    }) => void,
    onBusyChange?: (busy: boolean) => void
  ) => {
    onBusyChange?.(true);
    try {
      const result = await extractTextFromLectureFile(file);
      if (result.blockedBySecurity) {
        const reason =
          result.warning || `Upload blocked for security: "${result.fileName}" contains suspicious or unsupported content.`;
        setMatFileExtractStatus({
          ok: false,
          fileName: result.fileName,
          charCount: 0,
          warning: reason,
        });
        onShowToast?.(reason, 'error', 'Unsafe File Blocked');
        return;
      }
      onSuccess({
        fileName: result.fileName,
        title: result.title,
        fileType: result.fileType,
        fileSizeLabel: result.fileSizeLabel,
        contentText: result.contentText,
        ok: result.ok,
        charCount: result.charCount,
        warning: result.warning,
        figures: result.figures,
      });
    } finally {
      onBusyChange?.(false);
    }
  };

  const replaceMatFileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetMatRef = useRef<LectureMaterial | null>(null);
  const [replacingMatId, setReplacingMatId] = useState<string | null>(null);

  const triggerReplaceMaterialFile = (mat: LectureMaterial) => {
    replaceTargetMatRef.current = mat;
    if (replaceMatFileInputRef.current) {
      replaceMatFileInputRef.current.value = '';
      replaceMatFileInputRef.current.click();
    }
  };

  const handleReplaceMaterialFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = replaceTargetMatRef.current;
    e.target.value = '';
    if (!file || !target) return;

    await handleLocalFileSelection(
      file,
      (meta) => {
        if (!meta.ok || (!meta.contentText && !meta.figures?.length)) {
          onShowToast?.(
            meta.warning || `Could not extract readable content from "${meta.fileName}".`,
            'error',
            'Replace File Failed'
          );
          return;
        }
        onUpdateMaterial(target.id, {
          fileName: meta.fileName,
          fileType: meta.fileType,
          fileSizeLabel: meta.fileSizeLabel,
          contentText: meta.contentText,
          figures: meta.figures,
          processingStatus: 'ready',
          version: (target.version || 1) + 1,
          updatedAt: new Date().toISOString().slice(0, 10),
        });
        setModMatNotice(
          `Replaced "${target.title}" from "${meta.fileName}" with full tables, styles & figures.`
        );
        setTimeout(() => setModMatNotice(null), 5000);
        onShowToast?.(
          `Updated "${target.title}" (v${(target.version || 1) + 1}) with tables, styles & figures.`,
          'success',
          'Material Updated'
        );
      },
      (busy) => setReplacingMatId(busy ? target.id : null)
    );
  };

  // Central Lecture Materials state (new uploads default to Private until explicitly shared)
  const [matSearch, setMatSearch] = useState('');
  const [matFilterCourse, setMatFilterCourse] = useState('ALL');
  const [matFilterType, setMatFilterType] = useState('ALL');
  const [matFilterTopic, setMatFilterTopic] = useState('ALL');
  const [matForm, setMatForm] = useState<{
    courseId: string;
    moduleIds: string[];
    folder: string;
    topic: string;
    title: string;
    fileType: LectureMaterial['fileType'];
    fileSizeLabel: string;
    visibility: 'private' | 'shared';
    contentText: string;
    figures?: LectureMaterialFigure[];
  }>({
    courseId: courses[0]?.id || '',
    moduleIds: [],
    folder: 'Lecture Notes',
    topic: '',
    title: '',
    fileType: 'NOTES',
    fileSizeLabel: '120 KB',
    visibility: 'private',
    contentText: '',
    figures: undefined,
  });
  const [previewMaterial, setPreviewMaterial] = useState<LectureMaterial | null>(null);
  useEscapeDismiss(Boolean(previewMaterial), () => setPreviewMaterial(null));
  const [renamingMatId, setRenamingMatId] = useState<string | null>(null);
  const [renameTitleDraft, setRenameTitleDraft] = useState('');

  const todayDatePrefix = new Date().toISOString().slice(0, 10);
  const getUsedAiToday = (courseId: string, courseCode: string) =>
    aiLogs.filter(
      (l) =>
        l.universityId === university.id &&
        l.success &&
        l.feature === 'question_gen' &&
        (l.courseId === courseId || l.courseCode === courseCode) &&
        (l.createdAt.startsWith(todayDatePrefix) || l.createdAt.startsWith('2026-12-14'))
    ).length;

  const handleExportAssessmentAction = async (
    asmt: Assessment,
    format: 'docx' | 'pdf' | 'moodle_xml'
  ) => {
    const crs = courses.find((c) => c.id === asmt.courseId);
    const exportQs = questions.filter((q) => asmt.questionIds.includes(q.id));
    if (exportQs.length === 0) return;

    let fileName = '';
    const exportMeta = {
      universityName: university.name,
      assessmentType: asmt.assessmentType,
      timeLimitMinutes: asmt.timeLimitMinutes,
      totalMarks: asmt.totalMarks ?? exportQs.reduce((sum, q) => sum + (q.marks ?? 5), 0),
      dueDate: asmt.dueDate,
      instructions: asmt.instructions,
    };
    if (format === 'docx') {
      fileName = await exportAssessmentToWord(
        asmt.title,
        `${crs?.code || 'COURSE'} ${crs?.title || ''}`,
        exportQs,
        preferences.defaultExportKey,
        exportMeta
      );
    } else if (format === 'pdf') {
      fileName = exportQuestionsToPdf(
        asmt.title,
        `${crs?.code || 'COURSE'} ${crs?.title || ''}`,
        exportQs,
        preferences.defaultExportKey,
        exportMeta
      );
    } else {
      fileName = exportAssessmentToMoodleXml(asmt.title, crs?.code || 'COURSE', exportQs, university.name);
    }

    onConsumeAssessmentQuota(asmt.id, 'export');
    onRecordExport({
      universityId: university.id,
      courseId: crs?.id || asmt.courseId,
      courseCode: crs?.code || 'COURSE',
      fileName,
      format,
      includeAnswerKey: preferences.defaultExportKey,
      questionCount: exportQs.length,
      status: 'completed',
    });
  };

  // Delegate Sections 4, 5, 6 (Generator, Question Bank, Assessments)
  if (activeTab === 'generator' || activeTab === 'bank' || activeTab === 'assessments') {
    return (
      <TeacherAssessmentStudio
        activeTab={activeTab}
        university={university}
        departments={effectiveAllowedDepts.length > 0 ? effectiveAllowedDepts : departments}
        courses={courses}
        activeCourse={activeCourse}
        onSelectCourse={setSelectedCourseId}
        modules={modules}
        materials={materials}
        questions={questions}
        assessments={assessments}
        attempts={attempts}
        aiLogs={aiLogs}
        aiPolicy={aiPolicy}
        assignedCourseIds={assignedCourseIds}
        teacherUid={teacherProfile.uid}
        teacherName={teacherProfile.displayName}
        teacherDailyAiLimit={teacherDailyAiLimit}
        onSaveGeneratedQuestions={onSaveGeneratedQuestions}
        onAddManualQuestion={onAddManualQuestion}
        onUpdateQuestion={onUpdateQuestion}
        onDeleteQuestion={onDeleteQuestion}
        onCreateAssessment={onCreateAssessment}
        onUpdateAssessment={onUpdateAssessment}
        onDeleteAssessment={onDeleteAssessment}
        onToggleAssessmentRelease={onToggleAssessmentRelease}
        onConsumeAssessmentQuota={onConsumeAssessmentQuota}
        onExportAssessmentAction={handleExportAssessmentAction}
        onAddMaterial={onAddMaterial}
        onUpdateMaterial={onUpdateMaterial}
        onRecordAiUsage={onRecordAiUsage}
        onSelectTab={onSelectTab}
        onExportBank={() => {
          setExportPreselectTarget('bank_recent_100');
          onSelectTab('exports');
        }}
      />
    );
  }

  // Delegate Sections 7–12 (Submissions, Reports, History, Exports, Notifications, Profile)
  if (
    activeTab === 'submissions' ||
    activeTab === 'reports' ||
    activeTab === 'history' ||
    activeTab === 'exports' ||
    activeTab === 'notifications' ||
    activeTab === 'profile'
  ) {
    return (
      <TeacherOperationsModules
        activeTab={activeTab}
        university={university}
        departments={departments}
        allowedDepartments={effectiveAllowedDepts}
        teacherProfile={teacherProfile}
        courses={courses}
        modules={modules}
        users={users}
        questions={questions}
        assessments={assessments}
        attempts={attempts}
        proctoringEvents={proctoringEvents}
        reassessmentAuthorizations={reassessmentAuthorizations}
        aiLogs={aiLogs}
        aiPolicy={aiPolicy}
        exportHistory={exportHistory}
        notifications={notifications}
        preferences={preferences}
        onAutoGradeAttempt={onAutoGradeAttempt}
        onSaveManualGrade={onSaveManualGrade}
        onReopenAttempt={onReopenAttempt}
        onAuthorizeReassessment={onAuthorizeReassessment}
        onRetryFailedGeneration={(log) => {
          if (log.courseId) setSelectedCourseId(log.courseId);
          onSelectTab('generator');
        }}
        onRecordExport={onRecordExport}
        onConsumeAssessmentQuota={onConsumeAssessmentQuota}
        onToggleNotificationRead={onToggleNotificationRead}
        onMarkAllNotificationsRead={onMarkAllNotificationsRead}
        onSavePreferences={onSavePreferences}
        onSignOut={onSignOut}
        onSelectTab={onSelectTab}
        currentUserEmail={currentUserEmail}
        onRecordEmailLog={onRecordEmailLog}
        onShowToast={onShowToast}
        onRequestDepartmentAccess={onRequestDepartmentAccess}
        defaultExportTarget={exportPreselectTarget}
        onClearDefaultExportTarget={() => setExportPreselectTarget(null)}
      />
    );
  }

  const courseModules = modules
    .filter((m) => m.courseId === activeCourse?.id)
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const CourseSwitcher = (
    <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">
          Active Assigned Course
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
      <div className="flex flex-wrap items-center gap-2">
        {effectiveAllowedDepts.length > 1 && (
          <select
            value={activeDeptFilter}
            onChange={(e) => {
              const nextDept = e.target.value;
              setDeptFilter(nextDept);
              const firstInDept = nextDept === 'ALL' ? courses[0] : courses.find((c) => c.departmentId === nextDept);
              if (firstInDept) setSelectedCourseId(firstInDept.id);
            }}
            className="h-9 px-3 text-xs font-semibold bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
          >
            <option value="ALL">All Departments ({effectiveAllowedDepts.length})</option>
            {effectiveAllowedDepts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>
        )}
        <select
          value={activeCourse?.id || ''}
          onChange={(e) => setSelectedCourseId(e.target.value)}
          className="h-9 px-3 text-xs font-semibold bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
        >
          {deptScopedCourses.map((c) => {
            const cDept = deptById.get(c.departmentId);
            return (
              <option key={c.id} value={c.id}>
                {cDept ? `[${cDept.code}] ` : ''}{c.code} — {c.title}
              </option>
            );
          })}
        </select>
      </div>
    </div>
  );

  // ============================================================================
  // 1. OVERVIEW & ANALYTICS
  // ============================================================================
  if (activeTab === 'overview') {
    const officialAttempts = deptScopedAttempts.filter((a) => a.mode === 'official');
    const pendingReviewList = officialAttempts.filter(
      (a) => a.submissionStatus === 'awaiting_review' || a.submissionStatus === 'submitted'
    );
    const totalEnrollment = deptScopedCourses.reduce((s, c) => s + c.studentCount, 0);
    const avgPerformance =
      deptScopedAttempts.length > 0
        ? Math.round(deptScopedAttempts.reduce((s, a) => s + a.scorePercent, 0) / deptScopedAttempts.length)
        : 0;
    const totalQuotaRemaining = deptScopedCourses.reduce(
      (s, c) => s + Math.max(0, aiPolicy.teacherCourseDailyQuota - getUsedAiToday(c.id, c.code)),
      0
    );
    const totalQuotaLimit = deptScopedCourses.length * aiPolicy.teacherCourseDailyQuota;

    const recentGenJobs = aiLogs
      .filter(
        (l) =>
          l.universityId === university.id &&
          l.feature === 'question_gen' &&
          (activeDeptFilter === 'ALL' || !l.courseId || deptScopedCourseIdSet.has(l.courseId))
      )
      .slice(0, 4);
    const publishedResults = deptScopedAssessments.filter((a) => a.resultsReleased);

    const submitDeptAccessRequest = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!onRequestDepartmentAccess || !deptReqId) return;
      setDeptReqBusy(true);
      setDeptReqMsg(null);
      try {
        const res = await onRequestDepartmentAccess(deptReqId, deptReqReason.trim());
        if (res.ok) {
          setDeptReqMsg({ type: 'ok', text: 'Department access request submitted to University Admin for approval.' });
          setDeptReqReason('');
          setDeptReqId('');
        } else {
          setDeptReqMsg({ type: 'err', text: res.error || 'Could not submit request.' });
        }
      } finally {
        setDeptReqBusy(false);
      }
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">
              Faculty Overview — {teacherProfile.displayName}
            </h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              {university.name} · {deptScopedCourses.length} Assigned Course{deptScopedCourses.length === 1 ? '' : 's'} ·{' '}
              {teacherProfile.designation || 'Faculty'}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {effectiveAllowedDepts.map((d) => {
                const isPrimary = d.id === teacherProfile.departmentId;
                return (
                  <span
                    key={d.id}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${
                      isPrimary
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800/70 text-[#4F46E5] dark:text-indigo-300'
                        : 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    <span className="font-mono">{d.code}</span>
                    <span>{d.name}</span>
                    <span className="opacity-75">({isPrimary ? 'Primary' : 'Cross-Dept'})</span>
                  </span>
                );
              })}
              {teacherProfile.pendingDepartmentRequests
                ?.filter((r) => r.status === 'pending')
                .map((r) => {
                  const rDept = deptById.get(r.departmentId);
                  return (
                    <span
                      key={r.id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300"
                    >
                      Pending: {rDept?.code || r.departmentId}
                    </span>
                  );
                })}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {effectiveAllowedDepts.length > 1 && (
              <select
                value={activeDeptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="h-9 px-3 text-xs font-semibold bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              >
                <option value="ALL">All Departments ({effectiveAllowedDepts.length})</option>
                {effectiveAllowedDepts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            )}
            {onRequestDepartmentAccess && requestableDepts.length > 0 && (
              <button
                onClick={() => {
                  setDeptReqOpen((v) => !v);
                  setDeptReqMsg(null);
                  if (!deptReqId && requestableDepts[0]) setDeptReqId(requestableDepts[0].id);
                }}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Request Department Access</span>
              </button>
            )}
            <button
              onClick={() => onSelectTab('assessments')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Assessment</span>
            </button>
            <button
              onClick={() => onSelectTab('materials')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Material</span>
            </button>
            <button
              onClick={() => onSelectTab('submissions')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>Review Submissions ({pendingReviewList.length})</span>
            </button>
          </div>
        </div>

        {deptReqOpen && onRequestDepartmentAccess && requestableDepts.length > 0 && (
          <form
            onSubmit={submitDeptAccessRequest}
            className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-4 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <div className="font-bold text-[#0F172A] dark:text-slate-100">
                Request Cross-Department Teaching Access
              </div>
              <button
                type="button"
                onClick={() => setDeptReqOpen(false)}
                className="text-[#64748B] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {deptReqMsg && (
              <div
                className={`p-2.5 rounded-lg border ${
                  deptReqMsg.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/45 border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300'
                }`}
              >
                {deptReqMsg.text}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                  Target Department
                </label>
                <select
                  value={deptReqId}
                  onChange={(e) => setDeptReqId(e.target.value)}
                  required
                  className="w-full h-9 px-2.5 bg-white dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                >
                  {requestableDepts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-6">
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                  Reason / Courses to Teach
                </label>
                <input
                  type="text"
                  value={deptReqReason}
                  onChange={(e) => setDeptReqReason(e.target.value)}
                  placeholder="e.g. Co-teaching SE-305 Software Architecture this semester"
                  required
                  className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={deptReqBusy || !deptReqId || !deptReqReason.trim()}
                  className="w-full h-9 px-3 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {deptReqBusy ? 'Sending...' : 'Submit'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Department Summary Strip */}
        {effectiveAllowedDepts.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {effectiveAllowedDepts.map((d) => {
              const dCourses = courses.filter((c) => c.departmentId === d.id);
              const dCourseIds = new Set(dCourses.map((c) => c.id));
              const dStudents = dCourses.reduce((s, c) => s + c.studentCount, 0);
              const dMods = modules.filter((m) => dCourseIds.has(m.courseId)).length;
              const dAsmts = assessments.filter((a) => dCourseIds.has(a.courseId)).length;
              const dAtts = attempts.filter((a) => dCourseIds.has(a.courseId));
              const dAvg =
                dAtts.length > 0
                  ? Math.round(dAtts.reduce((s, a) => s + a.scorePercent, 0) / dAtts.length)
                  : 0;
              const isSelected = activeDeptFilter === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDeptFilter(isSelected ? 'ALL' : d.id)}
                  className={`text-left bg-white dark:bg-slate-900 rounded-xl p-4 border transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/15'
                      : 'border-[#E2E8F0] dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#4F46E5] dark:text-indigo-400">
                      {d.code}
                    </span>
                    <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
                      {d.id === teacherProfile.departmentId ? 'Primary Dept' : 'Cross-Dept'}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 mt-0.5 truncate">
                    {d.name}
                  </div>
                  <div className="grid grid-cols-4 gap-2 pt-2.5 mt-2.5 border-t border-[#E2E8F0] dark:border-slate-800 text-[11px]">
                    <div>
                      <div className="text-[#64748B] dark:text-slate-400">Courses</div>
                      <div className="font-mono font-bold text-[#0F172A] dark:text-slate-100">{dCourses.length}</div>
                    </div>
                    <div>
                      <div className="text-[#64748B] dark:text-slate-400">Modules</div>
                      <div className="font-mono font-bold text-[#0F172A] dark:text-slate-100">{dMods}</div>
                    </div>
                    <div>
                      <div className="text-[#64748B] dark:text-slate-400">Exams</div>
                      <div className="font-mono font-bold text-[#0F172A] dark:text-slate-100">{dAsmts}</div>
                    </div>
                    <div>
                      <div className="text-[#64748B] dark:text-slate-400">Avg</div>
                      <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {dAtts.length > 0 ? `${dAvg}%` : '—'}
                      </div>
                    </div>
                  </div>
                  <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-1.5">
                    {dStudents} enrolled students · Click to {isSelected ? 'show all' : 'filter'}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Assessments Created</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {deptScopedAssessments.length}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              {deptScopedAssessments.filter((a) => a.status === 'live').length} live ·{' '}
              {deptScopedAssessments.filter((a) => a.status === 'draft').length} draft
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Avg Student Performance</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-2">
              {avgPerformance}%
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">Across {deptScopedAttempts.length} recorded attempts</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">AI Generations Remaining</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-2">
              {totalQuotaRemaining} / {totalQuotaLimit}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              Resets {aiPolicy.resetTime} {aiPolicy.resetTimezone}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Assigned Courses &amp; Enrollment</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {deptScopedCourses.length} · {totalEnrollment}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              {deptScopedModules.length} modules across {activeDeptFilter === 'ALL' ? effectiveAllowedDepts.length : 1} dept(s)
            </div>
          </div>
        </div>

        {/* Assigned Course Cards + Per-Course AI Quota */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-4">
            {deptScopedCourses.length === 0 ? (
              <div className="md:col-span-2 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-3">
                <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100">
                  {courses.length === 0 ? 'No Assigned Courses Yet' : 'No Courses in Selected Department Filter'}
                </div>
                <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
                  {courses.length === 0
                    ? `Once your university administrator assigns courses to ${teacherProfile.displayName || 'your faculty account'}, those courses, student rosters, modules, and assessments will appear here automatically.`
                    : 'Clear the active department filter above to view your assigned courses across all allowed departments.'}
                </p>
                {courses.length > 0 && activeDeptFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setDeptFilter('ALL')}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                  >
                    Show All Assigned Courses ({courses.length})
                  </button>
                )}
              </div>
            ) : deptScopedCourses.map((c) => {
              const cDept = deptById.get(c.departmentId);
              const cAsmts = deptScopedAssessments.filter((a) => a.courseId === c.id);
              const cLive = cAsmts.filter((a) => a.status === 'live').length;
              const cPending = officialAttempts.filter(
                (a) => a.courseId === c.id && a.submissionStatus === 'awaiting_review'
              ).length;
              const cAttempts = deptScopedAttempts.filter((a) => a.courseId === c.id);
              const cAvg =
                cAttempts.length > 0
                  ? Math.round(cAttempts.reduce((s, a) => s + a.scorePercent, 0) / cAttempts.length)
                  : 0;
              const completionRate =
                c.studentCount > 0 && cAsmts.length > 0
                  ? Math.min(100, Math.round((cAttempts.length / (c.studentCount * cAsmts.length)) * 100))
                  : 0;

              return (
                <div key={c.id} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-[#4F46E5] dark:text-indigo-400">
                        {c.code} · {c.session}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {cDept && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-semibold text-[#475569] dark:text-slate-300">
                            {cDept.code}
                          </span>
                        )}
                        <span className={c.status === 'open' ? 'text-emerald-700 font-semibold' : 'text-[#64748B] dark:text-slate-400'}>
                          {c.status === 'open' ? 'Open' : 'Closed'}
                        </span>
                      </div>
                    </div>
                    <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100 mt-1">{c.title}</h3>
                    <div className="grid grid-cols-3 gap-2 pt-3 mt-3 border-t border-[#E2E8F0] dark:border-slate-800 text-xs">
                      <div>
                        <div className="text-[#64748B] dark:text-slate-400">Enrolled</div>
                        <div className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100">{c.studentCount}</div>
                      </div>
                      <div>
                        <div className="text-[#64748B] dark:text-slate-400">Assessments / Live</div>
                        <div className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100">
                          {cAsmts.length} / {cLive}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#64748B] dark:text-slate-400">Pending Review</div>
                        <div className="font-mono font-bold tabular-nums text-amber-700 dark:text-amber-400">{cPending}</div>
                      </div>
                      <div>
                        <div className="text-[#64748B] dark:text-slate-400">Recent Avg</div>
                        <div className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{cAvg}%</div>
                      </div>
                      <div className="col-span-2">
                        <div className="text-[#64748B] dark:text-slate-400">Completion</div>
                        <div className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100">{completionRate}%</div>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={() => {
                        setSelectedCourseId(c.id);
                        onSelectTab('courses');
                      }}
                      className="flex-1 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      Open Course
                    </button>
                    <button
                      onClick={() => {
                        setSelectedCourseId(c.id);
                        onSelectTab('modules');
                      }}
                      className="flex-1 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                    >
                      Modules
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Per-Course AI Quota Breakdown */}
          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">AI Quota per Course</h3>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Resets daily at {aiPolicy.resetTime} {aiPolicy.resetTimezone}
              </p>
            </div>
            <div className="space-y-3">
              {deptScopedCourses.map((c) => {
                const used = getUsedAiToday(c.id, c.code);
                const rem = Math.max(0, aiPolicy.teacherCourseDailyQuota - used);
                const pct = Math.min(100, Math.round((used / Math.max(1, aiPolicy.teacherCourseDailyQuota)) * 100));
                return (
                  <div key={c.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#0F172A] dark:text-slate-100">{c.code}</span>
                      <span className="font-mono font-bold tabular-nums text-[#4F46E5] dark:text-indigo-400">
                        {rem} of {aiPolicy.teacherCourseDailyQuota} left
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div className="h-full bg-[#4F46E5]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <button
              onClick={() => onSelectTab('generator')}
              className="w-full py-2 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg cursor-pointer"
            >
              Open AI Question Studio
            </button>
          </div>
        </div>

        {/* Course Performance Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6">
            <BarChartCard
              title="Course Assessment Averages (%)"
              subtitle="Mean percentage across submitted attempts per assigned course"
              color="#4F46E5"
              unit="%"
              emptyLabel="No assigned courses available yet."
              data={deptScopedCourses.map((c) => {
                const cAtts = deptScopedAttempts.filter((a) => a.courseId === c.id);
                const cAvg =
                  cAtts.length > 0 ? Math.round(cAtts.reduce((s, a) => s + a.scorePercent, 0) / cAtts.length) : 0;
                return { label: c.code, value: cAvg, secondary: `${cAtts.length} submissions` };
              })}
            />
          </div>
          <div className="lg:col-span-6">
            <AreaTrendChart
              title="Assessment Score Progression"
              subtitle="Recent student score distribution over time"
              color="#10B981"
              points={
                deptScopedAttempts.length > 0
                  ? deptScopedAttempts.slice(0, 6).reverse().map((a, idx) => ({ label: `Attempt ${idx + 1}`, value: a.scorePercent }))
                  : [{ label: 'Baseline', value: 0 }]
              }
            />
          </div>
        </div>

        {/* Recent Submissions, Pending Reviews, Generation Jobs, Published Results */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Recent Submissions &amp; Pending Reviews</h3>
              <button
                onClick={() => onSelectTab('submissions')}
                className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Open Grading Queue
              </button>
            </div>
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-xs">
              {officialAttempts.slice(0, 4).map((att) => {
                const asmt = assessments.find((x) => x.id === att.assessmentId);
                return (
                  <div key={att.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100">{att.studentName}</div>
                      <div className="text-[#64748B] dark:text-slate-400">
                        {asmt?.title || 'Official Assessment'} · {formatUtcToLocal(att.createdAt)}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="font-bold text-[#0F172A] dark:text-slate-100">{att.scorePercent}%</div>
                      <div className={att.submissionStatus === 'awaiting_review' ? 'text-amber-700 font-semibold' : 'text-emerald-700'}>
                        {att.submissionStatus || 'graded'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">AI Generation Jobs &amp; Published Results</h3>
              <button
                onClick={() => onSelectTab('history')}
                className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Full History
              </button>
            </div>
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-xs">
              {recentGenJobs.map((job) => (
                <div key={job.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                      {job.courseCode || 'Course'} · {job.topicFocus || 'Question Generation'}
                    </div>
                    <div className="text-[#64748B] dark:text-slate-400">
                      {job.model} · {formatUtcToLocal(job.createdAt)}
                    </div>
                  </div>
                  <span className={job.success ? 'font-semibold text-emerald-700' : 'font-semibold text-red-600'}>
                    {job.success ? 'Completed' : 'Failed'}
                  </span>
                </div>
              ))}
              {publishedResults.map((asmt) => (
                <div key={asmt.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100">Published: {asmt.title}</div>
                    <div className="text-[#64748B] dark:text-slate-400">Due {asmt.dueDate}</div>
                  </div>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">Results Live</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 2. MY COURSES (CARDS + SEARCH/FILTERS + FULL COURSE DETAIL WORKSPACE)
  // ============================================================================
  if (activeTab === 'courses') {
    const semesters = Array.from(new Set(deptScopedCourses.map((c) => c.semester)));
    const filteredCourses = deptScopedCourses.filter((c) => {
      const s = courseSearch.toLowerCase();
      const cDept = deptById.get(c.departmentId);
      const matchesQuery =
        !s ||
        c.title.toLowerCase().includes(s) ||
        c.code.toLowerCase().includes(s) ||
        c.semester.toLowerCase().includes(s) ||
        c.session.toLowerCase().includes(s) ||
        (cDept?.name || '').toLowerCase().includes(s) ||
        (cDept?.code || '').toLowerCase().includes(s);
      const matchesStatus = courseStatusFilter === 'ALL' || c.status === courseStatusFilter;
      const matchesSem = courseSemesterFilter === 'ALL' || c.semester === courseSemesterFilter;
      return matchesQuery && matchesStatus && matchesSem;
    });

    const dept = departments.find((d) => d.id === activeCourse?.departmentId);
    const enrolledStudents = activeCourse
      ? users.filter(
          (u) =>
            u.universityId === university.id &&
            u.role === 'student' &&
            (u.assignedCourseIds?.includes(activeCourse.id) || u.assignedCourseIds?.length === 0)
        )
      : [];
    const selectedCourseAsmts = activeCourse
      ? assessments.filter((a) => a.courseId === activeCourse.id)
      : [];
    const selectedCourseAttempts = activeCourse
      ? attempts.filter((a) => a.courseId === activeCourse.id)
      : [];
    const selectedCourseAvg =
      selectedCourseAttempts.length > 0
        ? Math.round(
            selectedCourseAttempts.reduce((s, a) => s + a.scorePercent, 0) / selectedCourseAttempts.length
          )
        : 0;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">My Assigned Courses</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Inspect course syllabus details across all allowed departments, student rosters, module progress, and assessments.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search title, code, department..."
                value={courseSearch}
                onChange={(e) => setCourseSearch(e.target.value)}
                className="h-9 pl-8 pr-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            {effectiveAllowedDepts.length > 1 && (
              <select
                value={activeDeptFilter}
                onChange={(e) => {
                  setDeptFilter(e.target.value);
                  setCourseSemesterFilter('ALL');
                }}
                className="h-9 px-2.5 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              >
                <option value="ALL">All Departments ({effectiveAllowedDepts.length})</option>
                {effectiveAllowedDepts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            )}
            <select
              value={courseSemesterFilter}
              onChange={(e) => setCourseSemesterFilter(e.target.value)}
              className="h-9 px-2.5 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Semesters</option>
              {semesters.map((sem) => (
                <option key={sem} value={sem}>
                  {sem}
                </option>
              ))}
            </select>
            <select
              value={courseStatusFilter}
              onChange={(e) => setCourseStatusFilter(e.target.value as 'ALL' | 'open' | 'closed')}
              className="h-9 px-2.5 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Statuses</option>
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </select>
          </div>
        </div>

        {/* Clean Course Card Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredCourses.length === 0 ? (
            <div className="md:col-span-2 lg:col-span-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-2">
              <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100">
                {courses.length === 0 ? 'No Courses Assigned Yet' : 'No Assigned Courses Match Your Filters'}
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                {courses.length === 0
                  ? 'Ask your University Admin to assign you as the instructor on a course in Course Catalog or Faculty Roster.'
                  : 'Try clearing the search query or department/semester/status filters.'}
              </p>
            </div>
          ) : filteredCourses.map((c) => {
            const isSelected = activeCourse?.id === c.id;
            const cAsmts = assessments.filter((a) => a.courseId === c.id).length;
            const cDept = deptById.get(c.departmentId);
            return (
              <button
                key={c.id}
                onClick={() => setSelectedCourseId(c.id)}
                className={`text-left bg-white dark:bg-slate-900 rounded-xl p-5 border transition-colors cursor-pointer space-y-2 ${
                  isSelected ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/15' : 'border-[#E2E8F0] dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-[#4F46E5] dark:text-indigo-400">{c.code}</span>
                  <div className="flex items-center gap-1.5">
                    {cDept && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-semibold text-[#475569] dark:text-slate-300">
                        {cDept.code}
                      </span>
                    )}
                    <span className={c.status === 'open' ? 'text-emerald-700 font-semibold' : 'text-[#64748B] dark:text-slate-400'}>
                      {c.status === 'open' ? 'Open' : 'Closed'}
                    </span>
                  </div>
                </div>
                <div className="text-base font-bold text-[#0F172A] dark:text-slate-100">{c.title}</div>
                <div className="text-xs text-[#64748B] dark:text-slate-400">
                  {c.semester} · Session {c.session} · {c.creditHours} Cr. Hrs
                </div>
                <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-800 flex justify-between text-xs text-[#64748B] dark:text-slate-400">
                  <span>{c.studentCount} Students</span>
                  <span>{cAsmts} Assessments</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Course Details Workspace */}
        {activeCourse && (
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
              <div>
                <div className="text-xs font-mono text-[#4F46E5] dark:text-indigo-400">
                  {activeCourse.code} · {dept?.name || 'Department'} · {activeCourse.creditHours} Credit Hours
                </div>
                <h2 className="text-xl font-bold text-[#0F172A] dark:text-slate-100 mt-1">{activeCourse.title}</h2>
                <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
                  Academic Term: {activeCourse.semester} · Session: {activeCourse.session} · Status:{' '}
                  <span className="font-semibold text-[#0F172A] dark:text-slate-100">{activeCourse.status}</span> · Total Students:{' '}
                  <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">{activeCourse.studentCount}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => onSelectTab('modules')}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                >
                  Open Module Management
                </button>
                <button
                  onClick={() => onSelectTab('assessments')}
                  className="px-3.5 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Manage Assessments
                </button>
              </div>
            </div>

            {/* Sub-Navigation Tabs */}
            <div className="flex flex-wrap gap-2 border-b border-[#E2E8F0] dark:border-slate-800 pb-3 text-xs">
              {[
                { id: 'overview' as const, label: 'Course Overview & Statistics' },
                { id: 'roster' as const, label: `View Students (${enrolledStudents.length})` },
                { id: 'assessments' as const, label: `Course Assessments (${selectedCourseAsmts.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setCourseDetailTab(t.id)}
                  className={`px-3.5 py-1.5 rounded-lg font-semibold cursor-pointer ${
                    courseDetailTab === t.id
                      ? 'bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {courseDetailTab === 'overview' && (
              <div className="space-y-4 text-xs">
                <p className="text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
                  {activeCourse.description || 'Core curriculum course with sequential mastery modules and official assessments.'}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[#64748B] dark:text-slate-400">Enrolled Students</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-1">
                      {activeCourse.studentCount}
                    </div>
                  </div>
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[#64748B] dark:text-slate-400">Average Student Marks</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                      {selectedCourseAvg}%
                    </div>
                  </div>
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[#64748B] dark:text-slate-400">Sequential Modules</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-1">
                      {courseModules.length}
                    </div>
                  </div>
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
                    <div className="text-[#64748B] dark:text-slate-400">Recorded Submissions</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-1">
                      {selectedCourseAttempts.length}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {courseDetailTab === 'roster' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Student Name &amp; ID</th>
                      <th className="py-3 px-4 font-semibold">Email</th>
                      <th className="py-3 px-4 font-semibold">Semester / Session</th>
                      <th className="py-3 px-4 font-semibold text-right">Module Progress</th>
                      <th className="py-3 px-4 font-semibold text-right">Submitted Assessments</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                    {enrolledStudents.map((st) => {
                      const stAtts = selectedCourseAttempts.filter((a) => a.studentUid === st.uid);
                      const officialCount = stAtts.filter((a) => a.mode === 'official').length;
                      const passedMods = new Set(
                        stAtts.filter((a) => a.mode === 'practice' && a.passed).map((a) => a.moduleId)
                      ).size;
                      const pct =
                        courseModules.length > 0
                          ? Math.min(100, Math.round((passedMods / courseModules.length) * 100))
                          : 0;
                      return (
                        <tr key={st.uid}>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-[#0F172A] dark:text-slate-100">{st.displayName}</div>
                            <div className="font-mono text-[#64748B] dark:text-slate-400">{st.academicId || st.uid}</div>
                          </td>
                          <td className="py-3 px-4 text-[#64748B] dark:text-slate-400">{st.email}</td>
                          <td className="py-3 px-4 text-[#64748B] dark:text-slate-400">
                            {st.semester || activeCourse.semester} · {st.session || activeCourse.session}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#4F46E5] dark:text-indigo-400">
                            {pct}%
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">{officialCount}</td>
                        </tr>
                      );
                    })}
                    {enrolledStudents.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-[#64748B] dark:text-slate-400">
                          No individual student records matched in current tenant directory.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {courseDetailTab === 'assessments' && (
              <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-xs">
                {selectedCourseAsmts.map((asmt) => {
                  const subCount = attempts.filter((a) => a.assessmentId === asmt.id).length;
                  return (
                    <div key={asmt.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-[#0F172A] dark:text-slate-100">{asmt.title}</div>
                        <div className="text-[#64748B] dark:text-slate-400">
                          Status: {asmt.status} · {asmt.totalMarks ?? asmt.questionIds.length * 5} marks · Due{' '}
                          {asmt.dueDate} · {subCount} submission(s)
                        </div>
                      </div>
                      <button
                        onClick={() => onSelectTab('assessments')}
                        className="px-3 py-1.5 font-semibold text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 rounded-lg cursor-pointer self-start"
                      >
                        Open in Assessments
                      </button>
                    </div>
                  );
                })}
                {selectedCourseAsmts.length === 0 && (
                  <div className="py-8 text-center text-[#64748B] dark:text-slate-400">
                    No assessments created for {activeCourse.code} yet.
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // 3. DEDICATED MODULE MANAGEMENT (LIFECYCLE, CENTRAL REPOSITORY & FLASHCARD REVIEW)
  // ============================================================================
  if (activeTab === 'modules') {
    const courseMats = materials.filter(
      (m) => Boolean(activeCourse?.id) && m.universityId === university.id && m.courseId === activeCourse?.id
    );
    const filteredModules = courseModules.filter((m) => {
      const st = m.status ?? 'published';
      return modStatusFilter === 'ALL' || st === modStatusFilter;
    });
    const previewMod = modPreviewId ? courseModules.find((m) => m.id === modPreviewId) : null;

    return (
      <div className="space-y-6">
        <input
          ref={replaceMatFileInputRef}
          type="file"
          className="hidden"
          accept=".pdf,.docx,.pptx,.xlsx,.xls,.html,.htm,.txt,.md,.csv,.json,.py,.java,.c,.cpp,.ts,.tsx,.js,.jsx,.sql"
          onChange={handleReplaceMaterialFileChange}
        />
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Module Management</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Create, reorder, preview, publish, and archive sequential mastery modules; approve AI flashcards before student release; manage shared vs. private repository links.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 self-start">
            <button
              onClick={() => onSelectTab('reports')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg cursor-pointer"
            >
              <span>Module Practice Analytics</span>
            </button>
            <button
              onClick={() => onSelectTab('materials')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Open Central Materials Repository</span>
            </button>
          </div>
        </div>

        {CourseSwitcher}

        {modErrorMsg && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-400 flex items-center justify-between gap-2">
            <span>{modErrorMsg}</span>
            <button onClick={() => setModErrorMsg(null)} className="font-semibold underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {modMatNotice && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2 shadow-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{modMatNotice}</span>
            </div>
            <button onClick={() => setModMatNotice(null)} className="font-semibold text-emerald-900 dark:text-emerald-200 hover:underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[#64748B] dark:text-slate-400 font-semibold mr-1">Filter Modules:</span>
          {(['ALL', 'published', 'draft', 'archived'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setModStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                modStatusFilter === st
                  ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                  : 'bg-white dark:bg-slate-900 text-[#64748B] dark:text-slate-400 border-[#E2E8F0] dark:border-slate-800 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              {st === 'ALL' ? `All (${courseModules.length})` : st.charAt(0).toUpperCase() + st.slice(1)}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!activeCourse) return;
              if (!modForm.title.trim()) {
                setModErrorMsg('Module title is required before creating or publishing a module.');
                return;
              }
              setModErrorMsg(null);
              const createdModId = onAddModule({
                universityId: university.id,
                courseId: activeCourse.id,
                orderIndex: courseModules.length + 1,
                title: modForm.title.trim(),
                description: modForm.description.trim(),
                learningObjectives: modForm.learningObjectives.trim() || undefined,
                passThreshold: modForm.passThreshold,
                status: modForm.status,
                aiSummary: '',
                createdByUid: teacherProfile.uid,
                updatedAt: new Date().toISOString().slice(0, 10),
              });
              modForm.attachedMaterialIds.forEach((matId) => {
                const mat = courseMats.find((cm) => cm.id === matId);
                if (mat) {
                  const merged = Array.from(
                    new Set([...(mat.moduleIds || [mat.moduleId]).filter(Boolean), createdModId])
                  );
                  onUpdateMaterial(mat.id, {
                    moduleIds: merged,
                    moduleId: mat.moduleId || createdModId,
                  });
                }
              });
              if (modCreateLocalFile) {
                onAddMaterial({
                  universityId: university.id,
                  courseId: activeCourse.id,
                  moduleId: createdModId,
                  moduleIds: [createdModId],
                  folder: 'Module Handouts',
                  topic: modForm.title.trim(),
                  title: modCreateLocalFile.title,
                  fileType: modCreateLocalFile.fileType,
                  fileSizeLabel: modCreateLocalFile.fileSizeLabel,
                  processingStatus: isPlaceholderMaterialText(modCreateLocalFile.contentText) ? 'failed' : 'ready',
                  contentText: modCreateLocalFile.contentText,
                  figures: modCreateLocalFile.figures,
                  visibility: 'shared',
                  sourceType: 'local',
                  fileName: modCreateLocalFile.fileName,
                  uploadedByUid: teacherProfile.uid,
                  uploaderName: teacherProfile.displayName,
                });
              }
              if (modForm.attachedMaterialIds.length > 0 || modCreateLocalFile) {
                const totalAttached = modForm.attachedMaterialIds.length + (modCreateLocalFile ? 1 : 0);
                setModMatNotice(`Created "${modForm.title.trim()}" with ${totalAttached} attached material(s).`);
                setTimeout(() => setModMatNotice(null), 5000);
              }
              setModForm({
                title: '',
                description: '',
                learningObjectives: '',
                passThreshold: 75,
                status: 'draft',
                attachedMaterialIds: [],
              });
              setModCreateLocalFile(null);
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Add Module #{courseModules.length + 1}</h3>
            <input
              required
              placeholder="Module Title"
              value={modForm.title}
              onChange={(e) => setModForm({ ...modForm, title: e.target.value })}
              className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
            <textarea
              rows={2}
              placeholder="Module summary / description..."
              value={modForm.description}
              onChange={(e) => setModForm({ ...modForm, description: e.target.value })}
              className="w-full p-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
            <textarea
              rows={2}
              placeholder="Learning objectives (e.g. Derive complexity bounds; implement iterative traversals)..."
              value={modForm.learningObjectives}
              onChange={(e) => setModForm({ ...modForm, learningObjectives: e.target.value })}
              className="w-full p-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                  Mastery Threshold (%)
                </label>
                <input
                  type="number"
                  min={50}
                  max={100}
                  value={modForm.passThreshold}
                  onChange={(e) => setModForm({ ...modForm, passThreshold: Number(e.target.value) })}
                  className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                  Initial State
                </label>
                <select
                  value={modForm.status}
                  onChange={(e) => setModForm({ ...modForm, status: e.target.value as 'draft' | 'published' })}
                  className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="draft">Draft (Preview First)</option>
                  <option value="published">Published Immediately</option>
                </select>
              </div>
            </div>

            {/* Attach Material Field directly inside Add Module */}
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0F172A] dark:text-slate-100">
                  <Paperclip className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                  <span>Attach Material with Module</span>
                </label>
                <span className="text-[11px] font-mono text-[#64748B] dark:text-slate-400">
                  {modForm.attachedMaterialIds.length + (modCreateLocalFile ? 1 : 0)} selected
                </span>
              </div>

              {courseMats.length > 0 && (
                <div className="max-h-28 overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-slate-800 border border-[#E2E8F0] dark:border-slate-800 rounded-md bg-white dark:bg-slate-900">
                  {courseMats.map((cm) => {
                    const checked = modForm.attachedMaterialIds.includes(cm.id);
                    return (
                      <label
                        key={cm.id}
                        className="flex items-center gap-2 px-2.5 py-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setModForm((prev) => ({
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
              )}

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <label className="relative inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                  <span>{modCreateLocalFile ? 'Change File' : 'Upload & Attach File'}</span>
                  <input
                    type="file"
                    accept=".pdf,.docx,.doc,.pptx,.ppt,.txt,.md,.csv,.json,.py,.java,.cpp,.html"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        handleLocalFileSelection(file, (meta) => {
                          setModCreateLocalFile(meta);
                        });
                      }
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
                {modCreateLocalFile && (
                  <div className="flex items-center gap-1 min-w-0 text-[11px] text-emerald-700 dark:text-emerald-400">
                    <span className="truncate font-medium">{modCreateLocalFile.fileName}</span>
                    <button
                      type="button"
                      onClick={() => setModCreateLocalFile(null)}
                      className="text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                      title="Remove file"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Sequential Module</span>
            </button>
          </form>

          <div className="lg:col-span-8 space-y-4">
            {filteredModules.map((mod, idx) => {
              const modStatus = mod.status ?? 'published';
              const linkedMaterials = courseMats.filter(
                (m) => m.moduleId === mod.id || m.moduleIds?.includes(mod.id)
              );
              const sharedText = linkedMaterials
                .filter((m) => m.visibility === 'shared')
                .map((m) => sanitizeLectureTextForAi(m.contentText))
                .filter(Boolean)
                .join('\n\n');
              const isUploadingHere = modUploadTargetId === mod.id;
              const isEditingHere = modEditingId === mod.id;
              const isFlashcardsOpen = modFlashcardsOpenId === mod.id;
              const isPracticeOpen = modPracticeOpenId === mod.id;
              const hasStudentHistory = attempts.some((a) => a.moduleId === mod.id);
              const modPracticeQs = questions.filter(
                (q) =>
                  q.moduleId === mod.id &&
                  (q.poolScope === 'practice' || q.poolScope === 'both')
              );

              const approvedCount = mod.flashcards.filter((f) => (f.status ?? 'approved') === 'approved').length;
              const draftCount = mod.flashcards.filter((f) => f.status === 'draft').length;
              const archivedCount = mod.flashcards.filter((f) => f.status === 'archived').length;

              return (
                <div key={mod.id} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        <span className="font-bold text-[#4F46E5] dark:text-indigo-400">Module {mod.orderIndex}</span>
                        <span className="text-[#CBD5E1]">·</span>
                        <span
                          className={`font-semibold uppercase ${
                            modStatus === 'published'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : modStatus === 'archived'
                              ? 'text-[#64748B] dark:text-slate-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {modStatus}
                        </span>
                        <span className="text-[#CBD5E1]">·</span>
                        <span className="text-[#64748B] dark:text-slate-400">Pass {mod.passThreshold}%</span>
                        <span className="text-[#CBD5E1]">·</span>
                        <span className="text-[#64748B] dark:text-slate-400">{linkedMaterials.length} material(s)</span>
                        {mod.updatedAt && (
                          <>
                            <span className="text-[#CBD5E1]">·</span>
                            <span className="text-[#64748B] dark:text-slate-400">Updated {mod.updatedAt}</span>
                          </>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">{mod.title}</h3>
                      {mod.description && <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">{mod.description}</p>}
                      {mod.learningObjectives && (
                        <p className="text-xs text-[#475569] dark:text-slate-300 mt-1">
                          <span className="font-semibold text-[#0F172A] dark:text-slate-100">Objectives:</span> {mod.learningObjectives}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => onReorderModule(mod.id, 'up')}
                        disabled={idx === 0}
                        title="Move module up"
                        className="p-1.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onReorderModule(mod.id, 'down')}
                        disabled={idx === filteredModules.length - 1}
                        title="Move module down"
                        className="p-1.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => {
                          if (isEditingHere) {
                            setModEditingId(null);
                            setModEditLocalFile(null);
                          } else {
                            setModEditingId(mod.id);
                            setModEditLocalFile(null);
                            setModEditDraft({
                              orderIndex: mod.orderIndex,
                              title: mod.title,
                              description: mod.description,
                              learningObjectives: mod.learningObjectives || '',
                              passThreshold: mod.passThreshold,
                              attachedMaterialIds: linkedMaterials.map((lm) => lm.id),
                            });
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>

                      {modStatus !== 'published' ? (
                        <button
                          onClick={() => {
                            if (!mod.title.trim() || !mod.orderIndex || mod.orderIndex < 1) {
                              setModErrorMsg('Cannot preview or publish: module title and valid order index are required.');
                              return;
                            }
                            setModErrorMsg(null);
                            setModPreviewId(mod.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Preview &amp; Publish</span>
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => setModPreviewId(mod.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Student Preview</span>
                          </button>
                          <button
                            onClick={() => onUpdateModule(mod.id, { status: 'draft' })}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 rounded-lg cursor-pointer"
                          >
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Unpublish</span>
                          </button>
                        </>
                      )}

                      {modStatus !== 'archived' ? (
                        <button
                          onClick={() => onUpdateModule(mod.id, { status: 'archived' })}
                          title="Archive module (preserves student history)"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#64748B] dark:text-slate-400 rounded-lg cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          <span>Archive</span>
                        </button>
                      ) : (
                        <button
                          onClick={() => onUpdateModule(mod.id, { status: 'draft' })}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#4F46E5] dark:text-indigo-400 rounded-lg cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </button>
                      )}

                      <button
                        onClick={() => setModDeleteConfirmId(modDeleteConfirmId === mod.id ? null : mod.id)}
                        title="Delete module"
                        className="p-1.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Confirmation-guarded Delete / Student History Protection */}
                  {modDeleteConfirmId === mod.id && (
                    <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      {hasStudentHistory ? (
                        <>
                          <span className="text-red-800 dark:text-red-300">
                            Students already have recorded practice history in this module. Archive it instead of hard deleting to preserve academic records.
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              onClick={() => {
                                onUpdateModule(mod.id, { status: 'archived' });
                                setModDeleteConfirmId(null);
                              }}
                              className="px-3 py-1.5 font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-lg cursor-pointer"
                            >
                              Archive Module
                            </button>
                            <button
                              onClick={() => setModDeleteConfirmId(null)}
                              className="px-2.5 py-1.5 font-semibold text-[#64748B] dark:text-slate-400 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="text-red-800 dark:text-red-300">
                            Permanently delete &ldquo;{mod.title}&rdquo;? Linked central repository files will remain intact.
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              onClick={() => {
                                onDeleteModule(mod.id);
                                setModDeleteConfirmId(null);
                              }}
                              className="px-3 py-1.5 font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                            >
                              Confirm Delete
                            </button>
                            <button
                              onClick={() => setModDeleteConfirmId(null)}
                              className="px-2.5 py-1.5 font-semibold text-[#64748B] dark:text-slate-400 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Inline Edit Form */}
                  {isEditingHere && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-3 text-xs">
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100">Edit Module Details &amp; Order</div>
                      <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                        <div className="sm:col-span-4">
                          <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                            Module Title
                          </label>
                          <input
                            value={modEditDraft.title}
                            onChange={(e) => setModEditDraft({ ...modEditDraft, title: e.target.value })}
                            placeholder="Module Title"
                            className="w-full h-8 px-2.5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                            Module Order (#)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={Math.max(courseModules.length, 1)}
                            value={modEditDraft.orderIndex}
                            onChange={(e) =>
                              setModEditDraft({
                                ...modEditDraft,
                                orderIndex: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            className="w-full h-8 px-2.5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                            Pass (%)
                          </label>
                          <input
                            type="number"
                            min={50}
                            max={100}
                            value={modEditDraft.passThreshold}
                            onChange={(e) => setModEditDraft({ ...modEditDraft, passThreshold: Number(e.target.value) })}
                            className="w-full h-8 px-2.5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg font-mono"
                          />
                        </div>
                      </div>
                      <textarea
                        rows={2}
                        value={modEditDraft.description}
                        onChange={(e) => setModEditDraft({ ...modEditDraft, description: e.target.value })}
                        placeholder="Module description..."
                        className="w-full p-2 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                      />
                      <textarea
                        rows={2}
                        value={modEditDraft.learningObjectives}
                        onChange={(e) => setModEditDraft({ ...modEditDraft, learningObjectives: e.target.value })}
                        placeholder="Learning objectives..."
                        className="w-full p-2 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                      />

                      {/* Attach / Manage Material directly inside Edit Module */}
                      <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0F172A] dark:text-slate-100">
                            <Paperclip className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                            <span>Attached Materials ({modEditDraft.attachedMaterialIds.length + (modEditLocalFile ? 1 : 0)})</span>
                          </span>
                          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold border border-[#E2E8F0] dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-md cursor-pointer">
                            <Upload className="w-3 h-3 text-[#4F46E5] dark:text-indigo-400" />
                            <span>{modEditLocalFile ? 'Replace New File' : 'Upload & Attach File'}</span>
                            <input
                              type="file"
                              accept=".pdf,.docx,.doc,.pptx,.ppt,.txt,.md,.csv,.json,.py,.java,.cpp,.html"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  handleLocalFileSelection(file, (meta) => setModEditLocalFile(meta));
                                }
                                e.target.value = '';
                              }}
                              className="hidden"
                            />
                          </label>
                        </div>
                        {modEditLocalFile && (
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-[11px] text-emerald-800 dark:text-emerald-300">
                            <span className="truncate">New file ready: {modEditLocalFile.fileName} ({modEditLocalFile.fileSizeLabel})</span>
                            <button
                              type="button"
                              onClick={() => setModEditLocalFile(null)}
                              className="text-slate-400 hover:text-red-600 cursor-pointer ml-2"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                        {courseMats.length > 0 && (
                          <div className="max-h-28 overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-slate-800 border border-[#E2E8F0] dark:border-slate-800 rounded-md">
                            {courseMats.map((cm) => {
                              const checked = modEditDraft.attachedMaterialIds.includes(cm.id);
                              return (
                                <label
                                  key={cm.id}
                                  className="flex items-center gap-2 px-2.5 py-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px]"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) =>
                                      setModEditDraft((prev) => ({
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
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (!modEditDraft.title.trim()) {
                              setModErrorMsg('Module title cannot be empty.');
                              return;
                            }
                            setModErrorMsg(null);
                            onUpdateModule(mod.id, {
                              orderIndex: modEditDraft.orderIndex,
                              title: modEditDraft.title.trim(),
                              description: modEditDraft.description.trim(),
                              learningObjectives: modEditDraft.learningObjectives.trim() || undefined,
                              passThreshold: modEditDraft.passThreshold,
                            });
                            courseMats.forEach((cm) => {
                              const wasLinked = cm.moduleId === mod.id || Boolean(cm.moduleIds?.includes(mod.id));
                              const shouldBeLinked = modEditDraft.attachedMaterialIds.includes(cm.id);
                              if (!wasLinked && shouldBeLinked) {
                                const merged = Array.from(
                                  new Set([...(cm.moduleIds || [cm.moduleId]).filter(Boolean), mod.id])
                                );
                                onUpdateMaterial(cm.id, {
                                  moduleIds: merged,
                                  moduleId: cm.moduleId || mod.id,
                                });
                              } else if (wasLinked && !shouldBeLinked) {
                                const currentIds =
                                  cm.moduleIds && cm.moduleIds.length > 0 ? cm.moduleIds : [cm.moduleId];
                                const nextIds = currentIds.filter((id) => id !== mod.id);
                                onUpdateMaterial(cm.id, {
                                  moduleIds: nextIds,
                                  moduleId: cm.moduleId === mod.id ? nextIds[0] || '' : cm.moduleId,
                                });
                              }
                            });
                            if (modEditLocalFile && activeCourse) {
                              onAddMaterial({
                                universityId: university.id,
                                courseId: activeCourse.id,
                                moduleId: mod.id,
                                moduleIds: [mod.id],
                                folder: 'Module Handouts',
                                topic: modEditDraft.title.trim(),
                                title: modEditLocalFile.title,
                                fileType: modEditLocalFile.fileType,
                                fileSizeLabel: modEditLocalFile.fileSizeLabel,
                                processingStatus: isPlaceholderMaterialText(modEditLocalFile.contentText) ? 'failed' : 'ready',
                                contentText: modEditLocalFile.contentText,
                                figures: modEditLocalFile.figures,
                                visibility: 'shared',
                                sourceType: 'local',
                                fileName: modEditLocalFile.fileName,
                                uploadedByUid: teacherProfile.uid,
                                uploaderName: teacherProfile.displayName,
                              });
                            }
                            setModEditLocalFile(null);
                            setModEditingId(null);
                          }}
                          className="px-3 py-1.5 font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                        >
                          Save Changes
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setModEditLocalFile(null);
                            setModEditingId(null);
                          }}
                          className="px-3 py-1.5 font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Action Bar for Materials, AI Notes, and Flashcards Review */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      onClick={() => setModUploadTargetId(isUploadingHere ? null : mod.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Attach / Upload Material</span>
                    </button>

                    <button
                      type="button"
                      disabled={(!sharedText && !mod.title?.trim()) || modAiBusyId !== null || teacherAiRemainingToday <= 0}
                      onClick={async () => {
                        if (modAiInFlightRef.current || modAiBusyId !== null) return;
                        if (teacherAiRemainingToday <= 0) {
                          onShowToast?.(
                            `Personal daily AI credit limit (${teacherAiUsedToday}/${teacherDailyAiLimit}) reached for today.`,
                            'error',
                            'Daily AI Limit Reached'
                          );
                          return;
                        }
                        modAiInFlightRef.current = true;
                        setModAiBusyId(mod.id);
                        const controller = new AbortController();
                        const timeoutId = window.setTimeout(() => controller.abort(), 50000);
                        try {
                          const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
                          const [notesRes, fcRes] = await Promise.all([
                            fetch('/api/gemini/study-notes', {
                              method: 'POST',
                              headers,
                              signal: controller.signal,
                              body: JSON.stringify({
                                universityId: university.id,
                                userUid: teacherProfile.uid,
                                userRole: 'teacher',
                                userDailyLimit: teacherDailyAiLimit,
                                moduleTitle: mod.title,
                                moduleDescription: mod.description || '',
                                learningObjectives: mod.learningObjectives || '',
                                courseTitle: activeCourse?.title,
                                materialsText: sharedText,
                                materialVisibility: 'shared',
                              }),
                            }),
                            fetch('/api/gemini/flashcards', {
                              method: 'POST',
                              headers,
                              signal: controller.signal,
                              body: JSON.stringify({
                                universityId: university.id,
                                userUid: teacherProfile.uid,
                                userRole: 'teacher',
                                userDailyLimit: teacherDailyAiLimit,
                                moduleTitle: mod.title,
                                materialsText: sharedText,
                                materialVisibility: 'shared',
                                count: 4,
                              }),
                            }),
                          ]);
                          const notesJson = await notesRes.json().catch(() => ({}));
                          const fcJson = await fcRes.json().catch(() => ({}));
                          if (notesRes.ok && fcRes.ok) {
                            onRecordAiUsage('study_notes', notesJson.latencyMs || 800, true, {
                              courseId: activeCourse?.id,
                              courseCode: activeCourse?.code,
                              teacherUid: teacherProfile.uid,
                              teacherName: teacherProfile.displayName,
                              actorUid: teacherProfile.uid,
                              actorName: teacherProfile.displayName,
                              actorRole: 'teacher',
                            });
                            onRecordAiUsage('flashcards', fcJson.latencyMs || 700, true, {
                              courseId: activeCourse?.id,
                              courseCode: activeCourse?.code,
                              teacherUid: teacherProfile.uid,
                              teacherName: teacherProfile.displayName,
                              actorUid: teacherProfile.uid,
                              actorName: teacherProfile.displayName,
                              actorRole: 'teacher',
                            });
                            const existingPreserved = mod.flashcards.filter(
                              (f) => (f.status ?? 'approved') === 'approved'
                            );
                            const newDrafts: FlashcardItem[] = (fcJson.flashcards || []).map(
                              (f: { front: string; back: string; hint?: string }, fIdx: number) => ({
                                id: `fc_${Date.now()}_${fIdx}`,
                                front: f.front,
                                back: f.back,
                                hint: f.hint,
                                sourceRef: linkedMaterials.find((lm) => lm.visibility === 'shared')?.title,
                                status: 'draft',
                              })
                            );
                            onUpdateModuleAiContent(mod.id, notesJson.summary || mod.aiSummary, [
                              ...existingPreserved,
                              ...newDrafts,
                            ]);
                            setModFlashcardsOpenId(mod.id);
                          } else {
                            const errMsg = notesJson.error || fcJson.error || 'AI generation failed.';
                            onRecordAiUsage('study_notes', 0, false, {
                              courseId: activeCourse?.id,
                              courseCode: activeCourse?.code,
                              teacherUid: teacherProfile.uid,
                              teacherName: teacherProfile.displayName,
                              actorUid: teacherProfile.uid,
                              actorName: teacherProfile.displayName,
                              actorRole: 'teacher',
                              safeError: errMsg,
                            });
                            onShowToast?.(errMsg, 'error', 'AI Generation Blocked');
                          }
                        } catch (err) {
                          const errMsg =
                            err instanceof Error && err.name === 'AbortError'
                              ? 'AI notes & flashcards request timed out. Please try again.'
                              : err instanceof Error
                              ? err.message
                              : 'Unable to reach AI generation service.';
                          onShowToast?.(errMsg, 'error', 'AI Generation Error');
                        } finally {
                          window.clearTimeout(timeoutId);
                          modAiInFlightRef.current = false;
                          setModAiBusyId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                    >
                      {modAiBusyId === mod.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      <span>
                        {modAiBusyId === mod.id
                          ? 'Generating...'
                          : sharedText
                          ? 'Generate AI Notes & Draft Flashcards'
                          : 'Needs Shared Material'}
                      </span>
                    </button>

                    <button
                      onClick={() => setModFlashcardsOpenId(isFlashcardsOpen ? null : mod.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                      <span>
                        Flashcards ({approvedCount} approved · {draftCount} draft{archivedCount ? ` · ${archivedCount} archived` : ''})
                      </span>
                    </button>

                    <button
                      onClick={() => setModPracticeOpenId(isPracticeOpen ? null : mod.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg cursor-pointer"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span>Practice Quiz Bank ({modPracticeQs.length})</span>
                    </button>
                  </div>

                  {/* Linked Central Materials List with Preview, Download, Drive Link, and Detach */}
                  {linkedMaterials.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                          Linked Lecture Materials ({linkedMaterials.length})
                        </span>
                        <span className="text-[10px] text-[#94A3B8] dark:text-slate-400">Changes sync to Central Repository</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                        {linkedMaterials.map((m) => {
                          const isPdf = m.fileType === 'PDF';
                          const isDocx = m.fileType === 'DOCX';
                          const isSlides = m.fileType === 'SLIDES';
                          const isDrive = m.sourceType === 'drive' || Boolean(m.driveUrl);

                          return (
                            <div
                              key={m.id}
                              className="p-3 rounded-xl bg-slate-50/80 border border-[#E2E8F0] dark:border-slate-800 hover:border-indigo-200 transition-all flex flex-col justify-between gap-2"
                            >
                              <div>
                                <div className="flex items-start justify-between gap-1.5">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    {isDrive ? (
                                      <Cloud className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                                    ) : isPdf ? (
                                      <FileText className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                                    ) : isDocx ? (
                                      <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                    ) : isSlides ? (
                                      <Presentation className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                    ) : (
                                      <FileCode className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400 shrink-0" />
                                    )}
                                    <span className="font-semibold text-[#0F172A] dark:text-slate-100 truncate" title={m.title}>
                                      {m.title}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    title="Detach from this module (preserves in Central Lecture Materials)"
                                    onClick={() => {
                                      const currentIds = m.moduleIds && m.moduleIds.length > 0 ? m.moduleIds : [m.moduleId];
                                      const nextIds = currentIds.filter((id) => id !== mod.id);
                                      onUpdateMaterial(m.id, {
                                        moduleIds: nextIds,
                                        moduleId: m.moduleId === mod.id ? nextIds[0] || '' : m.moduleId,
                                      });
                                      setModMatNotice(`Detached "${m.title}" from Module ${mod.orderIndex}. File remains safe in Central Lecture Materials.`);
                                      setTimeout(() => setModMatNotice(null), 5000);
                                    }}
                                    className="text-slate-400 hover:text-red-600 p-0.5 rounded cursor-pointer shrink-0"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-[#64748B] dark:text-slate-400">
                                  <span className="font-mono px-1.5 py-0.2 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded text-[10px]">
                                    {m.fileType}
                                  </span>
                                  <span>{m.fileSizeLabel || '120 KB'}</span>
                                  {m.sourceType && (
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 capitalize">
                                      · {m.sourceType.replace('_', ' ')}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-1 pt-1.5 border-t border-[#E2E8F0]/80">
                                <button
                                  type="button"
                                  onClick={() => onToggleMaterialVisibility(m.id)}
                                  title="Toggle Shared with Students vs Private to Faculty"
                                  className={`px-2 py-0.5 rounded text-[11px] font-semibold border cursor-pointer ${
                                    m.visibility === 'shared'
                                      ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                                      : 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400'
                                  }`}
                                >
                                  {m.visibility === 'shared' ? 'Shared' : 'Private'}
                                </button>

                                <div className="flex items-center gap-1">
                                  {m.driveUrl && (
                                    <a
                                      href={sanitizeSafeUrl(m.driveUrl)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Open directly in Google Drive"
                                      className="p-1 text-sky-600 hover:text-sky-800 border border-sky-200 bg-sky-50 rounded cursor-pointer"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => triggerReplaceMaterialFile(m)}
                                    disabled={replacingMatId === m.id}
                                    title="Re-upload / Replace source file to refresh formatting, tables & figures"
                                    className="p-1 text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-200 border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 rounded cursor-pointer disabled:opacity-50"
                                  >
                                    {replacingMatId === m.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <UploadCloud className="w-3 h-3" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setModPreviewMaterial(m)}
                                    title="Preview material contents"
                                    className="p-1 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 rounded cursor-pointer"
                                  >
                                    <Eye className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      downloadTextFile(
                                        `${m.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`,
                                        m.contentText
                                      )
                                    }
                                    title="Download content"
                                    className="p-1 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 rounded cursor-pointer"
                                  >
                                    <Download className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Inline Three-Source Material Upload & Attachment Panel */}
                  {isUploadingHere && activeCourse && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-3.5 text-xs">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0] dark:border-slate-800">
                        <div>
                          <div className="font-bold text-[#0F172A] dark:text-slate-100 flex items-center gap-2">
                            <span>Attach / Upload Material to Module {mod.orderIndex}</span>
                            <span className="font-normal text-[#64748B] dark:text-slate-400">· Automatically saved in Lecture Materials</span>
                          </div>
                          <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                            Upload directly from your computer, choose from Central Lecture Materials, or import from Google Drive.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setModUploadTargetId(null);
                            setLocalFileUploadedMeta(null);
                          }}
                          className="self-end sm:self-center p-1 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Source Tabs */}
                      <div className="flex flex-wrap gap-1.5 p-1 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg">
                        <button
                          type="button"
                          onClick={() => setModUploadSourceTab('local')}
                          className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md font-semibold transition-all cursor-pointer ${
                            modUploadSourceTab === 'local'
                              ? 'bg-[#4F46E5] text-white shadow-xs'
                              : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <HardDrive className="w-3.5 h-3.5" />
                          <span>From Local Device</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setModUploadSourceTab('lecture_materials')}
                          className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md font-semibold transition-all cursor-pointer ${
                            modUploadSourceTab === 'lecture_materials'
                              ? 'bg-[#4F46E5] text-white shadow-xs'
                              : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>From Lecture Materials ({courseMats.length})</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setModUploadSourceTab('drive')}
                          className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md font-semibold transition-all cursor-pointer ${
                            modUploadSourceTab === 'drive'
                              ? 'bg-[#4F46E5] text-white shadow-xs'
                              : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Cloud className="w-3.5 h-3.5" />
                          <span>From Google Drive</span>
                        </button>
                      </div>

                      {/* TAB 1: LOCAL DEVICE */}
                      {modUploadSourceTab === 'local' && (
                        <div className="space-y-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800">
                          <div>
                            <label className="block text-[11px] font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                              Choose or Drop a File from Local Device
                            </label>
                            <div
                              onDragOver={(e) => {
                                e.preventDefault();
                                setLocalFileDragActive(true);
                              }}
                              onDragLeave={() => setLocalFileDragActive(false)}
                              onDrop={(e) => {
                                e.preventDefault();
                                setLocalFileDragActive(false);
                                const file = e.dataTransfer.files?.[0];
                                if (file) {
                                  void handleLocalFileSelection(
                                    file,
                                    (meta) => {
                                      setLocalFileUploadedMeta({
                                        name: meta.fileName,
                                        size: meta.fileSizeLabel,
                                        type: meta.fileType,
                                        ok: meta.ok,
                                        charCount: meta.charCount,
                                        warning: meta.warning,
                                      });
                                      setModMatDraft((p) => ({
                                        ...p,
                                        title: meta.title,
                                        fileType: meta.fileType,
                                        fileSizeLabel: meta.fileSizeLabel,
                                        contentText: meta.contentText,
                                        fileName: meta.fileName,
                                        figures: meta.figures,
                                      }));
                                    },
                                    setLocalFileExtracting
                                  );
                                }
                              }}
                              className={`relative border-2 border-dashed rounded-xl p-6 text-center transition-all cursor-pointer ${
                                localFileDragActive
                                  ? 'border-[#4F46E5] bg-indigo-50/50'
                                  : 'border-[#CBD5E1] dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100/70 hover:border-[#94A3B8]'
                              }`}
                            >
                              <input
                                type="file"
                                accept=".pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.txt,.md,.csv,.json,.py,.java,.c,.cpp,.html,.js,.ts,.sql"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    void handleLocalFileSelection(
                                      file,
                                      (meta) => {
                                        setLocalFileUploadedMeta({
                                          name: meta.fileName,
                                          size: meta.fileSizeLabel,
                                          type: meta.fileType,
                                          ok: meta.ok,
                                          charCount: meta.charCount,
                                          warning: meta.warning,
                                        });
                                        setModMatDraft((p) => ({
                                          ...p,
                                          title: meta.title,
                                          fileType: meta.fileType,
                                          fileSizeLabel: meta.fileSizeLabel,
                                          contentText: meta.contentText,
                                          fileName: meta.fileName,
                                          figures: meta.figures,
                                        }));
                                      },
                                      setLocalFileExtracting
                                    );
                                  }
                                  e.target.value = '';
                                }}
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                              />
                              <div className="flex flex-col items-center justify-center gap-1.5 pointer-events-none">
                                {localFileExtracting ? (
                                  <Loader2 className="w-7 h-7 text-[#4F46E5] dark:text-indigo-400 animate-spin" />
                                ) : (
                                  <UploadCloud className="w-7 h-7 text-[#4F46E5] dark:text-indigo-400" />
                                )}
                                <div className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                                  {localFileExtracting
                                    ? 'Extracting text from lecture file...'
                                    : 'Click to browse or drag & drop file from your computer'}
                                </div>
                                <div className="text-[11px] text-[#64748B] dark:text-slate-400">
                                  Supports PDF (.pdf), Word (.docx), PowerPoint (.pptx), Excel (.xlsx), Text (.txt, .md), and Code (.py, .java, etc.)
                                </div>
                              </div>
                            </div>
                          </div>

                          {localFileUploadedMeta && (
                            <div
                              className={`p-2.5 rounded-lg border text-xs flex flex-col gap-1 ${
                                localFileUploadedMeta.ok
                                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  {localFileUploadedMeta.ok ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                  ) : (
                                    <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                                  )}
                                  <span className="truncate">
                                    Loaded: <strong className="font-semibold">{localFileUploadedMeta.name}</strong> ({localFileUploadedMeta.size} · {localFileUploadedMeta.type})
                                  </span>
                                </div>
                                <span className="text-[10px] font-mono bg-white dark:bg-slate-900 px-2 py-0.5 rounded border border-current/20 shrink-0">
                                  {localFileUploadedMeta.ok
                                    ? `${localFileUploadedMeta.charCount.toLocaleString()} chars extracted`
                                    : 'Text needed'}
                                </span>
                              </div>
                              {localFileUploadedMeta.warning && (
                                <p className="text-[11px] leading-snug">{localFileUploadedMeta.warning}</p>
                              )}
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                                Material Title *
                              </label>
                              <input
                                required
                                placeholder="e.g. Week 04 — Memory Hierarchies & Cache Architecture"
                                value={modMatDraft.title}
                                onChange={(e) => setModMatDraft({ ...modMatDraft, title: e.target.value })}
                                className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                                File Format
                              </label>
                              <select
                                value={modMatDraft.fileType}
                                onChange={(e) =>
                                  setModMatDraft({ ...modMatDraft, fileType: e.target.value as LectureMaterial['fileType'] })
                                }
                                className="w-full h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                              >
                                <option value="PDF">PDF Document</option>
                                <option value="DOCX">Word Document (.docx)</option>
                                <option value="SLIDES">PowerPoint Slides (.pptx)</option>
                                <option value="NOTES">Notes / Markdown (.txt)</option>
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                                Folder in Central Repository
                              </label>
                              <input
                                placeholder="Folder name"
                                value={modMatDraft.folder}
                                onChange={(e) => setModMatDraft({ ...modMatDraft, folder: e.target.value })}
                                className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                                Topic
                              </label>
                              <input
                                placeholder="Topic name"
                                value={modMatDraft.topic || mod.title}
                                onChange={(e) => setModMatDraft({ ...modMatDraft, topic: e.target.value })}
                                className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                                Visibility
                              </label>
                              <select
                                value={modMatDraft.visibility}
                                onChange={(e) =>
                                  setModMatDraft({ ...modMatDraft, visibility: e.target.value as 'private' | 'shared' })
                                }
                                className="w-full h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                              >
                                <option value="shared">Shared with Students (Enables AI &amp; Study Hub)</option>
                                <option value="private">Private (Faculty Only)</option>
                              </select>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                              Extracted Content / Lecture Notes (Used by Gemini for AI questions &amp; flashcards)
                            </label>
                            <textarea
                              rows={4}
                              placeholder="File content text or lecture summary notes (supports tables, images, **bold**, *italic*, <u>underline</u>)..."
                              value={modMatDraft.contentText}
                              onChange={(e) => setModMatDraft({ ...modMatDraft, contentText: e.target.value })}
                              onPaste={async (e) => {
                                const html = e.clipboardData?.getData('text/html');
                                if (!html) return;
                                const md = await convertRichHtmlPasteToMarkdown(html);
                                if (!md) return;
                                e.preventDefault();
                                const target = e.currentTarget;
                                const start = target.selectionStart ?? modMatDraft.contentText.length;
                                const end = target.selectionEnd ?? start;
                                setModMatDraft((prev) => ({
                                  ...prev,
                                  contentText:
                                    prev.contentText.slice(0, start) + md + prev.contentText.slice(end),
                                }));
                              }}
                              className="w-full p-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg font-mono text-[11px]"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              if (!modMatDraft.title.trim()) return;
                              const content = modMatDraft.contentText.trim();
                              const hasRealText = !isPlaceholderMaterialText(content);
                              onAddMaterial({
                                universityId: university.id,
                                courseId: activeCourse.id,
                                moduleId: mod.id,
                                moduleIds: [mod.id],
                                folder: modMatDraft.folder || 'Module Handouts',
                                topic: modMatDraft.topic || mod.title,
                                title: modMatDraft.title.trim(),
                                fileType: modMatDraft.fileType,
                                fileSizeLabel: modMatDraft.fileSizeLabel || '150 KB',
                                processingStatus: hasRealText ? 'ready' : 'failed',
                                contentText: content,
                                figures: modMatDraft.figures,
                                visibility: modMatDraft.visibility,
                                sourceType: 'local',
                                fileName: modMatDraft.fileName || undefined,
                                uploadedByUid: teacherProfile.uid,
                                uploaderName: teacherProfile.displayName,
                              });
                              setModMatNotice(`Successfully uploaded "${modMatDraft.title.trim()}" to Central Lecture Materials and linked to Module ${mod.orderIndex}!`);
                              setTimeout(() => setModMatNotice(null), 6000);
                              setModMatDraft({
                                title: '',
                                folder: 'Module Handouts',
                                topic: '',
                                fileType: 'PDF',
                                visibility: 'shared',
                                contentText: '',
                                driveUrl: '',
                                fileName: '',
                                fileSizeLabel: '',
                                figures: undefined,
                              });
                              setLocalFileUploadedMeta(null);
                              setModUploadTargetId(null);
                            }}
                            disabled={!modMatDraft.title.trim()}
                            className="w-full py-2.5 font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-50 rounded-lg cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Check className="w-4 h-4" />
                            <span>Save to Central Lecture Materials &amp; Link to Module {mod.orderIndex}</span>
                          </button>
                        </div>
                      )}

                      {/* TAB 2: FROM CENTRAL LECTURE MATERIALS */}
                      {modUploadSourceTab === 'lecture_materials' && (
                        <div className="space-y-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="relative flex-1">
                              <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                placeholder="Search central repository by title, topic, or folder..."
                                value={modRepoSearch}
                                onChange={(e) => setModRepoSearch(e.target.value)}
                                className="w-full h-8.5 pl-8 pr-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                              />
                            </div>
                            <div className="flex items-center gap-1 text-xs">
                              <button
                                type="button"
                                onClick={() => setModRepoFilter('all')}
                                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                                  modRepoFilter === 'all'
                                    ? 'bg-slate-900 text-white'
                                    : 'bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                                }`}
                              >
                                All ({courseMats.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setModRepoFilter('unlinked')}
                                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                                  modRepoFilter === 'unlinked'
                                    ? 'bg-slate-900 text-white'
                                    : 'bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                                }`}
                              >
                                Unlinked ({courseMats.filter((m) => !(m.moduleId === mod.id || m.moduleIds?.includes(mod.id))).length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setModRepoFilter('linked')}
                                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                                  modRepoFilter === 'linked'
                                    ? 'bg-slate-900 text-white'
                                    : 'bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                                }`}
                              >
                                Linked ({linkedMaterials.length})
                              </button>
                            </div>
                          </div>

                          {/* Repository Items List */}
                          <div className="max-h-72 overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-slate-800 border border-[#E2E8F0] dark:border-slate-800 rounded-lg">
                            {courseMats
                              .filter((cm) => {
                                const q = modRepoSearch.toLowerCase();
                                const matchesSearch =
                                  !q ||
                                  cm.title.toLowerCase().includes(q) ||
                                  (cm.topic || '').toLowerCase().includes(q) ||
                                  (cm.folder || '').toLowerCase().includes(q);
                                const isLinked = cm.moduleId === mod.id || cm.moduleIds?.includes(mod.id);
                                if (modRepoFilter === 'unlinked') return matchesSearch && !isLinked;
                                if (modRepoFilter === 'linked') return matchesSearch && isLinked;
                                return matchesSearch;
                              })
                              .map((cm) => {
                                const isLinked = cm.moduleId === mod.id || cm.moduleIds?.includes(mod.id);
                                const isChecked = selectedRepoMatIds.includes(cm.id);

                                return (
                                  <div
                                    key={cm.id}
                                    className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                                      isLinked ? 'bg-indigo-50/30' : isChecked ? 'bg-slate-50 dark:bg-slate-800/70' : 'bg-white dark:bg-slate-900 hover:bg-slate-50/60'
                                    }`}
                                  >
                                    <div className="flex items-start gap-2.5 min-w-0">
                                      {!isLinked && (
                                        <input
                                          type="checkbox"
                                          checked={isChecked}
                                          onChange={(e) => {
                                            setSelectedRepoMatIds((prev) =>
                                              e.target.checked ? [...prev, cm.id] : prev.filter((id) => id !== cm.id)
                                            );
                                          }}
                                          className="mt-1 cursor-pointer"
                                        />
                                      )}
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                          <FileText className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400 shrink-0" />
                                          <span className="font-semibold text-[#0F172A] dark:text-slate-100 truncate">{cm.title}</span>
                                          {isLinked && (
                                            <span className="px-1.5 py-0.2 bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold rounded">
                                              Linked
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[11px] text-[#64748B] dark:text-slate-400 flex flex-wrap gap-x-2 mt-0.5">
                                          <span>Folder: {cm.folder || 'General'}</span>
                                          {cm.topic && <span>· Topic: {cm.topic}</span>}
                                          <span>· {cm.fileType}</span>
                                          <span>· {cm.fileSizeLabel || '120 KB'}</span>
                                          <span className={cm.visibility === 'shared' ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                                            · {cm.visibility === 'shared' ? 'Shared with Students' : 'Private'}
                                          </span>
                                        </div>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => setModPreviewMaterial(cm)}
                                        className="px-2 py-1 text-[11px] font-semibold border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                                      >
                                        Preview
                                      </button>
                                      {isLinked ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const currentIds = cm.moduleIds && cm.moduleIds.length > 0 ? cm.moduleIds : [cm.moduleId];
                                            const nextIds = currentIds.filter((id) => id !== mod.id);
                                            onUpdateMaterial(cm.id, {
                                              moduleIds: nextIds,
                                              moduleId: cm.moduleId === mod.id ? nextIds[0] || '' : cm.moduleId,
                                            });
                                            setModMatNotice(`Detached "${cm.title}" from Module ${mod.orderIndex}. File remains in Central Repository.`);
                                            setTimeout(() => setModMatNotice(null), 5000);
                                          }}
                                          className="px-2.5 py-1 text-[11px] font-semibold border border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/45 hover:bg-red-100 rounded-md cursor-pointer"
                                        >
                                          Detach
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const merged = Array.from(
                                              new Set([...(cm.moduleIds || [cm.moduleId]).filter(Boolean), mod.id])
                                            );
                                            onUpdateMaterial(cm.id, {
                                              moduleIds: merged,
                                              moduleId: cm.moduleId || mod.id,
                                            });
                                            setModMatNotice(`Attached "${cm.title}" to Module ${mod.orderIndex}!`);
                                            setTimeout(() => setModMatNotice(null), 5000);
                                          }}
                                          className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-md cursor-pointer inline-flex items-center gap-1"
                                        >
                                          <Plus className="w-3 h-3" />
                                          <span>Attach</span>
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            {courseMats.length === 0 && (
                              <div className="p-8 text-center text-[#64748B] dark:text-slate-400">
                                No files found in the Central Lecture Materials repository for this course yet. Use the Local Device or Google Drive tabs to upload your first material!
                              </div>
                            )}
                          </div>

                          {selectedRepoMatIds.length > 0 && (
                            <div className="p-3 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 rounded-lg flex items-center justify-between">
                              <span className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                                {selectedRepoMatIds.length} material(s) selected
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  selectedRepoMatIds.forEach((targetId) => {
                                    const targetMat = courseMats.find((m) => m.id === targetId);
                                    if (targetMat) {
                                      const merged = Array.from(
                                        new Set([...(targetMat.moduleIds || [targetMat.moduleId]).filter(Boolean), mod.id])
                                      );
                                      onUpdateMaterial(targetMat.id, {
                                        moduleIds: merged,
                                        moduleId: targetMat.moduleId || mod.id,
                                      });
                                    }
                                  });
                                  setModMatNotice(`Attached ${selectedRepoMatIds.length} material(s) to Module ${mod.orderIndex}!`);
                                  setTimeout(() => setModMatNotice(null), 5000);
                                  setSelectedRepoMatIds([]);
                                }}
                                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                              >
                                Attach Selected to Module {mod.orderIndex}
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* TAB 3: GOOGLE DRIVE */}
                      {modUploadSourceTab === 'drive' && (
                        <div className="space-y-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800">
                          <div>
                            <label className="block text-[11px] font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                              Google Drive / Google Docs Share Link *
                            </label>
                            <div className="relative">
                              <Cloud className="w-4 h-4 text-sky-600 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                required
                                placeholder="https://docs.google.com/document/d/... or https://drive.google.com/file/d/..."
                                value={modMatDraft.driveUrl}
                                onChange={(e) => {
                                  const url = e.target.value;
                                  let autoType: LectureMaterial['fileType'] = 'NOTES';
                                  if (url.includes('/presentation/d/')) autoType = 'SLIDES';
                                  else if (url.includes('/document/d/')) autoType = 'DOCX';
                                  else if (url.includes('.pdf') || url.includes('/file/d/')) autoType = 'PDF';

                                  setModMatDraft((p) => ({
                                    ...p,
                                    driveUrl: url,
                                    fileType: autoType,
                                    title: p.title || (url.includes('document') ? 'Google Docs Lecture Notes' : url.includes('presentation') ? 'Google Slides Deck' : 'Google Drive Document'),
                                  }));
                                }}
                                className="w-full h-9 pl-9 pr-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-xs"
                              />
                            </div>
                          </div>

                          {/* 1-Click Quick Drive Presets */}
                          <div>
                            <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 block mb-1.5">
                              Quick 1-Click Presets for Live Testing:
                            </span>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setModMatDraft({
                                    title: `${mod.title} — Google Docs Syllabus & Lecture Notes`,
                                    folder: 'Google Drive Materials',
                                    topic: mod.title,
                                    fileType: 'DOCX',
                                    visibility: 'shared',
                                    driveUrl: 'https://docs.google.com/document/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit',
                                    fileName: 'course-lecture-notes.gdoc',
                                    fileSizeLabel: 'Google Docs Link',
                                    contentText: `[Grounded Google Docs Lecture Notes: ${mod.title}]\nSource URL: https://docs.google.com/document/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit\n\nModule Objectives & Core Concepts:\n- In-depth theoretical foundations and real-world implementation patterns.\n- Key architectural trade-offs, formal definitions, and algorithmic proofs.\n- Pre-computed for live Gemini AI assessment authoring and student study summaries.`,
                                  });
                                }}
                                className="px-2.5 py-1 text-[11px] font-semibold border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 rounded-lg cursor-pointer flex items-center gap-1.5"
                              >
                                <FileText className="w-3 h-3 text-sky-600" />
                                <span>Google Docs Syllabus &amp; Notes</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setModMatDraft({
                                    title: `${mod.title} — Google Slides Presentation Deck`,
                                    folder: 'Google Drive Slides',
                                    topic: mod.title,
                                    fileType: 'SLIDES',
                                    visibility: 'shared',
                                    driveUrl: 'https://docs.google.com/presentation/d/1tL1d3c5E7g9H11j13k15m17o19q21s23u25w27y/edit',
                                    fileName: 'lecture-presentation.gslides',
                                    fileSizeLabel: 'Google Slides Link',
                                    contentText: `[Google Slides Presentation Deck: ${mod.title}]\nSource URL: https://docs.google.com/presentation/d/1tL1d3c5E7g9H11j13k15m17o19q21s23u25w27y/edit\n\nSlide Structure:\n- Slide 1-5: Executive Overview & Prerequisite Foundations\n- Slide 6-18: Core Mechanisms, Flow Diagrams & Code Walkthroughs\n- Slide 19-24: Case Studies, Performance Bottlenecks & Edge Cases\n- Slide 25: Self-Practice & Review Prompts`,
                                  });
                                }}
                                className="px-2.5 py-1 text-[11px] font-semibold border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60 rounded-lg cursor-pointer flex items-center gap-1.5"
                              >
                                <Presentation className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                <span>Google Slides Lecture Deck</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setModMatDraft({
                                    title: `${mod.title} — Drive Technical Paper (PDF)`,
                                    folder: 'Google Drive Handouts',
                                    topic: mod.title,
                                    fileType: 'PDF',
                                    visibility: 'shared',
                                    driveUrl: 'https://drive.google.com/file/d/1xYz9876543210AbCdEfGhIjKlMnOpQr/view',
                                    fileName: 'systems-paper.pdf',
                                    fileSizeLabel: '1.4 MB (Drive)',
                                    contentText: `[Google Drive Technical Reference: ${mod.title}]\nSource URL: https://drive.google.com/file/d/1xYz9876543210AbCdEfGhIjKlMnOpQr/view\n\nAbstract & Core Contents:\n- Rigorous academic review paper addressing design specifications, asymptotic bounds, and empirical evaluation.\n- Grounded reference text accessible to faculty assessment authoring and enrolled students.`,
                                  });
                                }}
                                className="px-2.5 py-1 text-[11px] font-semibold border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/45 text-rose-800 hover:bg-rose-100 rounded-lg cursor-pointer flex items-center gap-1.5"
                              >
                                <FileText className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                                <span>Drive Reference Paper (PDF)</span>
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                                Material Title *
                              </label>
                              <input
                                required
                                placeholder="e.g. Distributed Consensus Lecture Slides (Drive)"
                                value={modMatDraft.title}
                                onChange={(e) => setModMatDraft({ ...modMatDraft, title: e.target.value })}
                                className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                                Document Format
                              </label>
                              <select
                                value={modMatDraft.fileType}
                                onChange={(e) =>
                                  setModMatDraft({ ...modMatDraft, fileType: e.target.value as LectureMaterial['fileType'] })
                                }
                                className="w-full h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                              >
                                <option value="DOCX">Google Docs (.docx)</option>
                                <option value="SLIDES">Google Slides (.pptx)</option>
                                <option value="PDF">Google Drive PDF</option>
                                <option value="NOTES">Spreadsheet / Text Notes</option>
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                                Folder in Central Repository
                              </label>
                              <input
                                placeholder="e.g. Google Drive Materials"
                                value={modMatDraft.folder}
                                onChange={(e) => setModMatDraft({ ...modMatDraft, folder: e.target.value })}
                                className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                                Visibility
                              </label>
                              <select
                                value={modMatDraft.visibility}
                                onChange={(e) =>
                                  setModMatDraft({ ...modMatDraft, visibility: e.target.value as 'private' | 'shared' })
                                }
                                className="w-full h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                              >
                                <option value="shared">Shared with Students (Enables AI &amp; Study Hub)</option>
                                <option value="private">Private (Faculty Only)</option>
                              </select>
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                              Lecture Notes / Document Summary (Used for AI questions, summaries &amp; flashcards)
                            </label>
                            <textarea
                              rows={4}
                              placeholder="Key syllabus contents, lecture topics, or summary from this Drive document..."
                              value={modMatDraft.contentText}
                              onChange={(e) => setModMatDraft({ ...modMatDraft, contentText: e.target.value })}
                              className="w-full p-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg font-mono text-[11px]"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              if (!modMatDraft.title.trim()) return;
                              const content =
                                modMatDraft.contentText.trim() ||
                                `[Google Drive Resource: ${modMatDraft.title}]\nURL: ${modMatDraft.driveUrl || 'Not provided'}`;
                              onAddMaterial({
                                universityId: university.id,
                                courseId: activeCourse.id,
                                moduleId: mod.id,
                                moduleIds: [mod.id],
                                folder: modMatDraft.folder || 'Google Drive Materials',
                                topic: modMatDraft.topic || mod.title,
                                title: modMatDraft.title.trim(),
                                fileType: modMatDraft.fileType,
                                fileSizeLabel: modMatDraft.fileSizeLabel || 'Google Drive Link',
                                processingStatus: 'ready',
                                contentText: content,
                                visibility: modMatDraft.visibility,
                                sourceType: 'drive',
                                driveUrl: modMatDraft.driveUrl.trim() || undefined,
                                uploadedByUid: teacherProfile.uid,
                                uploaderName: teacherProfile.displayName,
                              });
                              setModMatNotice(`Successfully saved "${modMatDraft.title.trim()}" (from Google Drive) to Central Lecture Materials and linked to Module ${mod.orderIndex}!`);
                              setTimeout(() => setModMatNotice(null), 6000);
                              setModMatDraft({
                                title: '',
                                folder: 'Module Handouts',
                                topic: '',
                                fileType: 'PDF',
                                visibility: 'shared',
                                contentText: '',
                                driveUrl: '',
                                fileName: '',
                                fileSizeLabel: '',
                                figures: undefined,
                              });
                              setModUploadTargetId(null);
                            }}
                            disabled={!modMatDraft.title.trim()}
                            className="w-full py-2.5 font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Cloud className="w-4 h-4" />
                            <span>Save Drive Material to Central Repository &amp; Link to Module {mod.orderIndex}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Module Flashcards Manager (Teacher Review, Approve, Create, Edit, Reorder, Archive) */}
                  {isFlashcardsOpen && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-[#0F172A] dark:text-slate-100">Module Flashcards Review &amp; Publishing</div>
                          <div className="text-[#64748B] dark:text-slate-400">
                            Students see only Approved cards. AI suggestions stay in Draft until you review and approve them.
                          </div>
                        </div>
                        {draftCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateModule(mod.id, {
                                flashcards: mod.flashcards.map((f) =>
                                  f.status === 'draft' ? { ...f, status: 'approved' } : f
                                ),
                              })
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve All {draftCount} Drafts</span>
                          </button>
                        )}
                      </div>

                      {/* Manual Create Flashcard */}
                      <div className="p-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg space-y-2">
                        <div className="font-semibold text-[#0F172A] dark:text-slate-100">Add Teacher Flashcard</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            placeholder="Front (Question / Concept)"
                            value={modFcDraft.front}
                            onChange={(e) => setModFcDraft({ ...modFcDraft, front: e.target.value })}
                            className="h-8 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                          <input
                            placeholder="Back (Concise Answer / Definition)"
                            value={modFcDraft.back}
                            onChange={(e) => setModFcDraft({ ...modFcDraft, back: e.target.value })}
                            className="h-8 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                          <input
                            placeholder="Optional Hint"
                            value={modFcDraft.hint}
                            onChange={(e) => setModFcDraft({ ...modFcDraft, hint: e.target.value })}
                            className="h-8 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                          <input
                            placeholder="Source Reference (e.g. Week 02 Slides)"
                            value={modFcDraft.sourceRef}
                            onChange={(e) => setModFcDraft({ ...modFcDraft, sourceRef: e.target.value })}
                            className="h-8 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!modFcDraft.front.trim() || !modFcDraft.back.trim()) return;
                              const nextCard: FlashcardItem = {
                                id: `fc_${Date.now().toString(36)}`,
                                front: modFcDraft.front.trim(),
                                back: modFcDraft.back.trim(),
                                hint: modFcDraft.hint.trim() || undefined,
                                sourceRef: modFcDraft.sourceRef.trim() || undefined,
                                status: 'approved',
                              };
                              onUpdateModule(mod.id, { flashcards: [...mod.flashcards, nextCard] });
                              setModFcDraft({ front: '', back: '', hint: '', sourceRef: '' });
                            }}
                            className="px-3 py-1.5 font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                          >
                            Add &amp; Approve Card
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!modFcDraft.front.trim() || !modFcDraft.back.trim()) return;
                              const nextCard: FlashcardItem = {
                                id: `fc_${Date.now().toString(36)}`,
                                front: modFcDraft.front.trim(),
                                back: modFcDraft.back.trim(),
                                hint: modFcDraft.hint.trim() || undefined,
                                sourceRef: modFcDraft.sourceRef.trim() || undefined,
                                status: 'draft',
                              };
                              onUpdateModule(mod.id, { flashcards: [...mod.flashcards, nextCard] });
                              setModFcDraft({ front: '', back: '', hint: '', sourceRef: '' });
                            }}
                            className="px-3 py-1.5 font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                          >
                            Save as Draft
                          </button>
                        </div>
                      </div>

                      {/* Existing Module Flashcards */}
                      <div className="space-y-2">
                        {mod.flashcards.map((fc, fcIdx) => {
                          const fcStatus = fc.status ?? 'approved';
                          const isEditingFc = modFcEditId === fc.id;
                          return (
                            <div key={fc.id} className="p-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg space-y-2">
                              {isEditingFc ? (
                                <div className="space-y-2">
                                  <input
                                    value={modFcEditDraft.front}
                                    onChange={(e) => setModFcEditDraft({ ...modFcEditDraft, front: e.target.value })}
                                    className="w-full h-8 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                                  />
                                  <input
                                    value={modFcEditDraft.back}
                                    onChange={(e) => setModFcEditDraft({ ...modFcEditDraft, back: e.target.value })}
                                    className="w-full h-8 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                                  />
                                  <div className="grid grid-cols-2 gap-2">
                                    <input
                                      placeholder="Hint"
                                      value={modFcEditDraft.hint}
                                      onChange={(e) => setModFcEditDraft({ ...modFcEditDraft, hint: e.target.value })}
                                      className="h-8 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                                    />
                                    <input
                                      placeholder="Source Reference"
                                      value={modFcEditDraft.sourceRef}
                                      onChange={(e) =>
                                        setModFcEditDraft({ ...modFcEditDraft, sourceRef: e.target.value })
                                      }
                                      className="h-8 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                                    />
                                  </div>
                                  <div className="flex gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onUpdateModule(mod.id, {
                                          flashcards: mod.flashcards.map((item) =>
                                            item.id === fc.id
                                              ? {
                                                  ...item,
                                                  front: modFcEditDraft.front.trim() || item.front,
                                                  back: modFcEditDraft.back.trim() || item.back,
                                                  hint: modFcEditDraft.hint.trim() || undefined,
                                                  sourceRef: modFcEditDraft.sourceRef.trim() || undefined,
                                                }
                                              : item
                                          ),
                                        });
                                        setModFcEditId(null);
                                      }}
                                      className="px-2.5 py-1 font-semibold text-white bg-[#4F46E5] rounded-lg cursor-pointer"
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setModFcEditId(null)}
                                      className="px-2.5 py-1 text-[#64748B] dark:text-slate-400 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                                  <div className="space-y-0.5 flex-1">
                                    <div className="flex items-center gap-2 font-mono text-[11px]">
                                      <span className="text-[#64748B] dark:text-slate-400">#{fcIdx + 1}</span>
                                      <span
                                        className={`font-bold uppercase ${
                                          fcStatus === 'approved'
                                            ? 'text-emerald-700 dark:text-emerald-400'
                                            : fcStatus === 'draft'
                                            ? 'text-amber-700 dark:text-amber-400'
                                            : 'text-[#64748B] dark:text-slate-400'
                                        }`}
                                      >
                                        {fcStatus}
                                      </span>
                                      {fc.sourceRef && <span className="text-[#64748B] dark:text-slate-400">· Source: {fc.sourceRef}</span>}
                                    </div>
                                    <div className="font-semibold text-[#0F172A] dark:text-slate-100">{fc.front}</div>
                                    <div className="text-[#475569] dark:text-slate-300">{fc.back}</div>
                                    {fc.hint && <div className="text-[#64748B] dark:text-slate-400">Hint: {fc.hint}</div>}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      disabled={fcIdx === 0}
                                      onClick={() => {
                                        const arr = [...mod.flashcards];
                                        [arr[fcIdx - 1], arr[fcIdx]] = [arr[fcIdx], arr[fcIdx - 1]];
                                        onUpdateModule(mod.id, { flashcards: arr });
                                      }}
                                      className="p-1 border border-[#E2E8F0] dark:border-slate-800 rounded text-[#64748B] dark:text-slate-400 disabled:opacity-30 cursor-pointer"
                                    >
                                      <ArrowUp className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={fcIdx === mod.flashcards.length - 1}
                                      onClick={() => {
                                        const arr = [...mod.flashcards];
                                        [arr[fcIdx + 1], arr[fcIdx]] = [arr[fcIdx], arr[fcIdx + 1]];
                                        onUpdateModule(mod.id, { flashcards: arr });
                                      }}
                                      className="p-1 border border-[#E2E8F0] dark:border-slate-800 rounded text-[#64748B] dark:text-slate-400 disabled:opacity-30 cursor-pointer"
                                    >
                                      <ArrowDown className="w-3 h-3" />
                                    </button>
                                    {fcStatus !== 'approved' ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onUpdateModule(mod.id, {
                                            flashcards: mod.flashcards.map((item) =>
                                              item.id === fc.id ? { ...item, status: 'approved' } : item
                                            ),
                                          })
                                        }
                                        className="px-2 py-1 font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 rounded cursor-pointer"
                                      >
                                        Approve
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onUpdateModule(mod.id, {
                                            flashcards: mod.flashcards.map((item) =>
                                              item.id === fc.id ? { ...item, status: 'draft' } : item
                                            ),
                                          })
                                        }
                                        className="px-2 py-1 font-semibold text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/45 rounded cursor-pointer"
                                      >
                                        Unpublish
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onUpdateModule(mod.id, {
                                          flashcards: mod.flashcards.map((item) =>
                                            item.id === fc.id
                                              ? { ...item, status: fcStatus === 'archived' ? 'draft' : 'archived' }
                                              : item
                                          ),
                                        })
                                      }
                                      className="px-2 py-1 font-semibold text-[#64748B] dark:text-slate-400 border border-[#E2E8F0] dark:border-slate-800 rounded cursor-pointer"
                                    >
                                      {fcStatus === 'archived' ? 'Unarchive' : 'Archive'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setModFcEditId(fc.id);
                                        setModFcEditDraft({
                                          front: fc.front,
                                          back: fc.back,
                                          hint: fc.hint || '',
                                          sourceRef: fc.sourceRef || '',
                                        });
                                      }}
                                      className="p-1 border border-[#E2E8F0] dark:border-slate-800 rounded text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                                    >
                                      <Edit3 className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onUpdateModule(mod.id, {
                                          flashcards: mod.flashcards.filter((item) => item.id !== fc.id),
                                        })
                                      }
                                      className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                        {mod.flashcards.length === 0 && (
                          <div className="text-center py-4 text-[#64748B] dark:text-slate-400">
                            No flashcards yet. Generate AI drafts from shared materials or add cards manually above.
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Per-Module Practice Quiz Bank (Isolated from Official Assessment Pool by Default) */}
                  {isPracticeOpen && activeCourse && (
                    <div className="p-4 rounded-xl bg-emerald-50/40 border border-emerald-200 dark:border-emerald-800/70 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-[#0F172A] dark:text-slate-100">
                            Module {mod.orderIndex} Self-Practice Question Bank
                          </div>
                          <div className="text-[#64748B] dark:text-slate-400">
                            Practice questions stay isolated from Official Assessments unless explicitly marked Shared Both. Supports MCQ (auto-graded), Short Answer (rubric-checked), and Coding (test-case checked).
                          </div>
                        </div>
                      </div>

                      <div className="p-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg space-y-2">
                        <div className="font-semibold text-[#0F172A] dark:text-slate-100">Add Module Practice Question</div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <select
                            value={modPqDraft.type}
                            onChange={(e) =>
                              setModPqDraft({ ...modPqDraft, type: e.target.value as QuestionType })
                            }
                            className="h-8 px-2 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                          >
                            <option value="mcq">MCQ (Auto-Graded)</option>
                            <option value="short_answer">Short Answer (Rubric)</option>
                            <option value="coding">Coding (Test Cases)</option>
                          </select>
                          <input
                            placeholder="Topic"
                            value={modPqDraft.topic}
                            onChange={(e) => setModPqDraft({ ...modPqDraft, topic: e.target.value })}
                            className="h-8 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                          <input
                            type="number"
                            min={1}
                            value={modPqDraft.marks}
                            onChange={(e) => setModPqDraft({ ...modPqDraft, marks: Number(e.target.value) })}
                            placeholder="Marks"
                            className="h-8 px-2.5 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                          <select
                            value={modPqDraft.poolScope}
                            onChange={(e) =>
                              setModPqDraft({
                                ...modPqDraft,
                                poolScope: e.target.value as 'practice' | 'both',
                              })
                            }
                            className="h-8 px-2 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                          >
                            <option value="practice">Practice Only (Isolated)</option>
                            <option value="both">Explicitly Shared (Practice &amp; Official)</option>
                          </select>
                        </div>
                        <textarea
                          rows={2}
                          placeholder="Practice question prompt..."
                          value={modPqDraft.prompt}
                          onChange={(e) => setModPqDraft({ ...modPqDraft, prompt: e.target.value })}
                          className="w-full p-2 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                        />
                        {modPqDraft.type === 'mcq' && (
                          <textarea
                            rows={2}
                            placeholder="Options (one per line)"
                            value={modPqDraft.optionsText}
                            onChange={(e) => setModPqDraft({ ...modPqDraft, optionsText: e.target.value })}
                            className="w-full p-2 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            placeholder="Expected Answer / Model Solution"
                            value={modPqDraft.correctAnswer}
                            onChange={(e) => setModPqDraft({ ...modPqDraft, correctAnswer: e.target.value })}
                            className="h-8 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                          <input
                            placeholder="Explanation for student review"
                            value={modPqDraft.explanation}
                            onChange={(e) => setModPqDraft({ ...modPqDraft, explanation: e.target.value })}
                            className="h-8 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                        </div>
                        {(modPqDraft.type === 'short_answer' || modPqDraft.type === 'coding') && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              placeholder="Grading Rubric keywords (comma-separated)"
                              value={modPqDraft.rubric}
                              onChange={(e) => setModPqDraft({ ...modPqDraft, rubric: e.target.value })}
                              className="h-8 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                            />
                            {modPqDraft.type === 'coding' && (
                              <input
                                placeholder="Sample Input/Output Test Cases"
                                value={modPqDraft.codeTestCases}
                                onChange={(e) =>
                                  setModPqDraft({ ...modPqDraft, codeTestCases: e.target.value })
                                }
                                className="h-8 px-2.5 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                              />
                            )}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (!modPqDraft.prompt.trim() || !modPqDraft.correctAnswer.trim()) return;
                            const opts =
                              modPqDraft.type === 'mcq'
                                ? modPqDraft.optionsText
                                    .split('\n')
                                    .map((s) => s.trim())
                                    .filter(Boolean)
                                : [];
                            onAddManualQuestion({
                              universityId: university.id,
                              courseId: activeCourse.id,
                              moduleId: mod.id,
                              topic: modPqDraft.topic.trim() || mod.title,
                              type: modPqDraft.type,
                              prompt: modPqDraft.prompt.trim(),
                              options: opts,
                              correctAnswer: modPqDraft.correctAnswer.trim(),
                              explanation: modPqDraft.explanation.trim(),
                              rubric: modPqDraft.rubric.trim() || undefined,
                              codeTestCases: modPqDraft.codeTestCases.trim() || undefined,
                              marks: modPqDraft.marks,
                              status: 'approved',
                              poolScope: modPqDraft.poolScope,
                              updatedAt: new Date().toISOString().slice(0, 10),
                              difficulty: 'medium',
                              bloomLevel: 'Apply',
                              source: 'manual',
                              createdByUid: teacherProfile.uid,
                            });
                            setModPqDraft((p) => ({
                              ...p,
                              prompt: '',
                              explanation: '',
                              rubric: '',
                              codeTestCases: '',
                            }));
                          }}
                          className="px-3.5 py-1.5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                        >
                          Add to Practice Quiz Bank
                        </button>
                      </div>

                      <div className="space-y-2">
                        {modPracticeQs.map((pq) => (
                          <div key={pq.id} className="p-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                            <div className="space-y-0.5 flex-1">
                              <div className="font-mono text-[11px] text-[#64748B] dark:text-slate-400">
                                {pq.type.toUpperCase()} · {pq.marks ?? 5} marks · Status: {pq.status || 'approved'} · Pool:{' '}
                                <span className="font-semibold text-[#0F172A] dark:text-slate-100">
                                  {pq.poolScope === 'both' ? 'Shared Both' : 'Practice Only'}
                                </span>
                              </div>
                              <div className="font-semibold text-[#0F172A] dark:text-slate-100">{pq.prompt}</div>
                              <div className="text-[#64748B] dark:text-slate-400">Key: {pq.correctAnswer}</div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateQuestion(pq.id, {
                                    status: (pq.status || 'approved') === 'approved' ? 'draft' : 'approved',
                                  })
                                }
                                className="px-2 py-1 border border-[#E2E8F0] dark:border-slate-800 rounded font-semibold cursor-pointer"
                              >
                                {(pq.status || 'approved') === 'approved' ? 'Set Draft' : 'Approve'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateQuestion(pq.id, {
                                    poolScope: pq.poolScope === 'both' ? 'practice' : 'both',
                                  })
                                }
                                className="px-2 py-1 border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 text-[#4F46E5] dark:text-indigo-400 rounded font-semibold cursor-pointer"
                              >
                                {pq.poolScope === 'both' ? 'Isolate to Practice' : 'Share to Official'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteQuestion(pq.id)}
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                        {modPracticeQs.length === 0 && (
                          <div className="text-center py-3 text-[#64748B] dark:text-slate-400">
                            No practice questions assigned to this module yet.
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {mod.aiSummary && (
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-xs text-[#0F172A] dark:text-slate-100 leading-relaxed">
                      <span className="font-semibold text-[#4F46E5] dark:text-indigo-400">Study Hub Summary: </span>
                      {mod.aiSummary.slice(0, 260)}
                      {mod.aiSummary.length > 260 ? '...' : ''}
                    </div>
                  )}
                </div>
              );
            })}
            {filteredModules.length === 0 && (
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-10 text-center text-xs text-[#64748B] dark:text-slate-400">
                No modules match the selected status filter for {activeCourse?.code || 'this course'}.
              </div>
            )}
          </div>
        </div>

        {/* Student Preview Modal before Publishing */}
        {previewMod && (
          <div
            {...modPreviewBackdrop}
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-mono font-bold uppercase text-[#4F46E5] dark:text-indigo-400">
                    Student Study Hub Preview · Module {previewMod.orderIndex}
                  </div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">{previewMod.title}</h3>
                </div>
                <button
                  onClick={() => setModPreviewId(null)}
                  className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 overflow-y-auto space-y-4 text-xs">
                <div>
                  <div className="font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Description &amp; Objectives</div>
                  <p className="text-[#64748B] dark:text-slate-400">{previewMod.description || 'No description added.'}</p>
                  {previewMod.learningObjectives && (
                    <p className="text-[#475569] dark:text-slate-300 mt-1">
                      <span className="font-semibold">Objectives:</span> {previewMod.learningObjectives}
                    </p>
                  )}
                </div>

                <div>
                  <div className="font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                    Visible Shared Materials (Private materials hidden from students)
                  </div>
                  {(() => {
                    const visShared = courseMats.filter(
                      (m) =>
                        (m.moduleId === previewMod.id || m.moduleIds?.includes(previewMod.id)) &&
                        m.visibility === 'shared'
                    );
                    return visShared.length > 0 ? (
                      <ul className="space-y-1">
                        {visShared.map((m) => (
                          <li key={m.id} className="p-2 bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 rounded-lg">
                            {m.title} · {m.fileType}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="p-2.5 bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 rounded-lg text-amber-800 dark:text-amber-300">
                        No shared lecture materials are linked to this module yet. Students will not see Private files.
                      </div>
                    );
                  })()}
                </div>

                <div>
                  <div className="font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                    Approved Flashcards Visible to Students (
                    {previewMod.flashcards.filter((f) => (f.status ?? 'approved') === 'approved').length})
                  </div>
                  <div className="text-[#64748B] dark:text-slate-400">
                    Draft and archived flashcards remain hidden from students until approved.
                  </div>
                </div>
              </div>
              <div className="px-5 py-3 border-t border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-end gap-2">
                <button
                  onClick={() => setModPreviewId(null)}
                  className="px-3 py-1.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg cursor-pointer"
                >
                  Close Preview
                </button>
                {(previewMod.status ?? 'published') !== 'published' && (
                  <button
                    onClick={() => {
                      onUpdateModule(previewMod.id, { status: 'published' });
                      setModPreviewId(null);
                    }}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Confirm &amp; Publish Module</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Module Material Full Preview Modal */}
        {modPreviewMaterial && (
          <div
            {...modPreviewMatBackdrop}
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
              <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/60">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className="w-5 h-5 text-[#4F46E5] dark:text-indigo-400 shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100 truncate">
                      {modPreviewMaterial.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] dark:text-slate-400">
                      <span className="font-mono">{modPreviewMaterial.fileType}</span>
                      <span>· {modPreviewMaterial.fileSizeLabel || '120 KB'}</span>
                      <span>· {modPreviewMaterial.folder || 'General'}</span>
                      <span
                        className={`font-semibold ${
                          modPreviewMaterial.visibility === 'shared' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        · {modPreviewMaterial.visibility === 'shared' ? 'Shared with Students' : 'Private'}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setModPreviewMaterial(null)}
                  className="p-1.5 text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4 text-xs">
                {modPreviewMaterial.driveUrl && (
                  <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sky-900">
                      <Cloud className="w-4 h-4 text-sky-600 shrink-0" />
                      <span className="truncate">Source: {modPreviewMaterial.driveUrl}</span>
                    </div>
                    <a
                      href={sanitizeSafeUrl(modPreviewMaterial.driveUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <span>Open in Drive</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}

                <div>
                  <div className="font-semibold text-[#0F172A] dark:text-slate-100 mb-2">
                    Lecture Content &amp; Visual Preview
                  </div>
                  <div className="max-h-[60vh] overflow-y-auto pr-1">
                    <LectureContentReader
                      contentText={modPreviewMaterial.contentText}
                      figures={modPreviewMaterial.figures}
                      fallbackFileDataUrl={modPreviewMaterial.fileDataUrl}
                      materialTitle={modPreviewMaterial.title}
                      compact
                    />
                  </div>
                </div>
              </div>

              <div className="px-5 py-3 border-t border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/50">
                <button
                  onClick={() =>
                    downloadTextFile(
                      `${modPreviewMaterial.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`,
                      modPreviewMaterial.contentText
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-xs border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Content</span>
                </button>
                <button
                  onClick={() => setModPreviewMaterial(null)}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // 4. CENTRAL LECTURE MATERIALS REPOSITORY
  // ============================================================================
  const topicScopeMaterials = deptScopedMaterials.filter(
    (m) =>
      (matFilterCourse === 'ALL' || m.courseId === matFilterCourse) &&
      (matFilterType === 'ALL' || m.fileType === matFilterType)
  );
  const allTopics = Array.from(
    new Set(topicScopeMaterials.map((m) => m.topic).filter((x): x is string => Boolean(x)))
  );
  const activeMatTopic =
    matFilterTopic === 'ALL' || allTopics.includes(matFilterTopic) ? matFilterTopic : 'ALL';
  const filteredMaterials = deptScopedMaterials.filter((m) => {
    const s = matSearch.toLowerCase();
    const crs = courses.find((c) => c.id === m.courseId);
    const cDept = crs ? deptById.get(crs.departmentId) : undefined;
    const matchesSearch =
      !s ||
      m.title.toLowerCase().includes(s) ||
      (m.topic || '').toLowerCase().includes(s) ||
      (m.folder || '').toLowerCase().includes(s) ||
      (crs?.code || '').toLowerCase().includes(s) ||
      (cDept?.code || '').toLowerCase().includes(s) ||
      (cDept?.name || '').toLowerCase().includes(s);
    const matchesCourse = matFilterCourse === 'ALL' || m.courseId === matFilterCourse;
    const matchesType = matFilterType === 'ALL' || m.fileType === matFilterType;
    const matchesTopic = activeMatTopic === 'ALL' || m.topic === activeMatTopic;
    return matchesSearch && matchesCourse && matchesType && matchesTopic;
  });

  const targetFormCourseId = matForm.courseId || activeCourse?.id || courses[0]?.id || '';
  const formCourseModules = modules
    .filter((m) => m.courseId === targetFormCourseId)
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void handleLocalFileSelection(
      file,
      (meta) => {
        setMatFileExtractStatus({
          ok: meta.ok,
          fileName: meta.fileName,
          charCount: meta.charCount,
          warning: meta.warning,
        });
        setMatForm((prev) => ({
          ...prev,
          title: prev.title || meta.title,
          fileType: meta.fileType,
          fileSizeLabel: meta.fileSizeLabel,
          contentText: meta.contentText,
          figures: meta.figures,
        }));
      },
      setMatFileExtracting
    );
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Lecture Materials — Central Repository</h1>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          Single source of truth for all course files across allowed departments, module links, and Private vs. Shared with Students access control.
        </p>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
        <div className="relative lg:col-span-2">
          <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filter by filename, folder, dept, or topic..."
            value={matSearch}
            onChange={(e) => setMatSearch(e.target.value)}
            className="w-full h-9 pl-8 pr-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
          />
        </div>
        {effectiveAllowedDepts.length > 1 && (
          <select
            value={activeDeptFilter}
            onChange={(e) => {
              setDeptFilter(e.target.value);
              setMatFilterCourse('ALL');
              setMatFilterTopic('ALL');
            }}
            className="h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
          >
            <option value="ALL">All Departments</option>
            {effectiveAllowedDepts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>
        )}
        <select
          value={matFilterCourse}
          onChange={(e) => {
            setMatFilterCourse(e.target.value);
            setMatFilterTopic('ALL');
          }}
          className="h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
        >
          <option value="ALL">All Assigned Courses</option>
          {deptScopedCourses.map((c) => {
            const cDept = deptById.get(c.departmentId);
            return (
              <option key={c.id} value={c.id}>
                {cDept ? `[${cDept.code}] ` : ''}{c.code}
              </option>
            );
          })}
        </select>
        <select
          value={matFilterType}
          onChange={(e) => setMatFilterType(e.target.value)}
          className="h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
        >
          <option value="ALL">All File Types</option>
          <option value="PDF">PDF</option>
          <option value="DOCX">DOCX</option>
          <option value="SLIDES">SLIDES</option>
          <option value="NOTES">NOTES</option>
        </select>
        <select
          value={activeMatTopic}
          onChange={(e) => setMatFilterTopic(e.target.value)}
          className="h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
        >
          <option value="ALL">All Lecture Topics</option>
          {allTopics.map((tp) => (
            <option key={tp} value={tp}>
              {tp}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Upload Material Form */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3.5 text-xs h-fit">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Add Lecture Material</h3>
            <span className="text-[11px] text-[#64748B] dark:text-slate-400">Central Repository</span>
          </div>

          {/* Source Tabs */}
          <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs font-semibold">
            <button
              type="button"
              onClick={() => setMatUploadSourceTab('local')}
              className={`flex-1 py-1.5 rounded-md transition-all cursor-pointer flex items-center justify-center gap-1 ${
                matUploadSourceTab === 'local' ? 'bg-white dark:bg-slate-900 text-[#4F46E5] dark:text-indigo-400 shadow-xs' : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              <HardDrive className="w-3 h-3" />
              <span>Local File</span>
            </button>
            <button
              type="button"
              onClick={() => setMatUploadSourceTab('drive')}
              className={`flex-1 py-1.5 rounded-md transition-all cursor-pointer flex items-center justify-center gap-1 ${
                matUploadSourceTab === 'drive' ? 'bg-white dark:bg-slate-900 text-[#4F46E5] dark:text-indigo-400 shadow-xs' : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              <Cloud className="w-3 h-3" />
              <span>Google Drive</span>
            </button>
            <button
              type="button"
              onClick={() => setMatUploadSourceTab('notes')}
              className={`flex-1 py-1.5 rounded-md transition-all cursor-pointer flex items-center justify-center gap-1 ${
                matUploadSourceTab === 'notes' ? 'bg-white dark:bg-slate-900 text-[#4F46E5] dark:text-indigo-400 shadow-xs' : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              <FileText className="w-3 h-3" />
              <span>Text Notes</span>
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!matForm.title.trim() || !targetFormCourseId) return;
              const pickedModIds = matForm.moduleIds;

              const finalContent = matForm.contentText.trim();
              const hasRealText = !isPlaceholderMaterialText(finalContent);

              onAddMaterial({
                universityId: university.id,
                courseId: targetFormCourseId,
                moduleId: pickedModIds[0] || '',
                moduleIds: pickedModIds,
                folder: matForm.folder.trim() || 'General',
                topic: matForm.topic.trim() || 'Lecture Topic',
                title: matForm.title.trim(),
                fileType: matForm.fileType,
                fileSizeLabel: matForm.fileSizeLabel || (matUploadSourceTab === 'drive' ? 'Drive Link' : '150 KB'),
                processingStatus: hasRealText ? 'ready' : 'failed',
                contentText:
                  finalContent ||
                  (matUploadSourceTab === 'drive'
                    ? `[Google Drive Resource: ${matForm.title}]\nURL: ${matDriveUrl || 'Drive link'}`
                    : ''),
                figures: matForm.figures,
                visibility: matForm.visibility,
                sourceType: matUploadSourceTab === 'drive' ? 'drive' : matUploadSourceTab === 'local' ? 'local' : undefined,
                driveUrl: matUploadSourceTab === 'drive' && matDriveUrl ? matDriveUrl.trim() : undefined,
                uploadedByUid: teacherProfile.uid,
                uploaderName: teacherProfile.displayName,
              });
              setMatForm((p) => ({ ...p, title: '', topic: '', contentText: '', moduleIds: [], figures: undefined }));
              setMatDriveUrl('');
              setMatFileExtractStatus(null);
            }}
            className="space-y-3"
          >
            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Target Course</label>
              <select
                value={targetFormCourseId}
                onChange={(e) => setMatForm({ ...matForm, courseId: e.target.value, moduleIds: [] })}
                className="w-full h-9 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </select>
            </div>

            {matUploadSourceTab === 'local' && (
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Select File from Computer</label>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setMatLocalDragActive(true);
                  }}
                  onDragLeave={() => setMatLocalDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setMatLocalDragActive(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) {
                      void handleLocalFileSelection(
                        file,
                        (meta) => {
                          setMatFileExtractStatus({
                            ok: meta.ok,
                            fileName: meta.fileName,
                            charCount: meta.charCount,
                            warning: meta.warning,
                          });
                          setMatForm((p) => ({
                            ...p,
                            title: meta.title,
                            fileType: meta.fileType,
                            fileSizeLabel: meta.fileSizeLabel,
                            contentText: meta.contentText,
                            figures: meta.figures,
                          }));
                        },
                        setMatFileExtracting
                      );
                    }
                  }}
                  className={`relative border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors ${
                    matLocalDragActive ? 'border-[#4F46E5] bg-indigo-50/50' : 'border-[#CBD5E1] dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100/70'
                  }`}
                >
                  <input
                    type="file"
                    accept=".pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.txt,.md,.csv,.json,.py,.java,.c,.cpp,.html,.js,.ts,.sql"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        void handleLocalFileSelection(
                          file,
                          (meta) => {
                            setMatFileExtractStatus({
                              ok: meta.ok,
                              fileName: meta.fileName,
                              charCount: meta.charCount,
                              warning: meta.warning,
                            });
                            setMatForm((p) => ({
                              ...p,
                              title: meta.title,
                              fileType: meta.fileType,
                              fileSizeLabel: meta.fileSizeLabel,
                              contentText: meta.contentText,
                              figures: meta.figures,
                            }));
                          },
                          setMatFileExtracting
                        );
                      }
                      e.target.value = '';
                    }}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                  {matFileExtracting ? (
                    <Loader2 className="w-6 h-6 text-[#4F46E5] dark:text-indigo-400 mx-auto mb-1 animate-spin" />
                  ) : (
                    <UploadCloud className="w-6 h-6 text-[#4F46E5] dark:text-indigo-400 mx-auto mb-1" />
                  )}
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-slate-100 block">
                    {matFileExtracting ? 'Extracting text from file...' : 'Choose local file or drop here'}
                  </span>
                  <span className="text-[10px] text-[#64748B] dark:text-slate-400">PDF, DOCX, PPTX, XLSX, TXT, MD, CSV</span>
                </div>
                {matFileExtractStatus && (
                  <div
                    className={`mt-2 p-2 rounded-lg border text-[11px] flex items-start gap-2 ${
                      matFileExtractStatus.ok
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                        : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {matFileExtractStatus.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold truncate">
                        {matFileExtractStatus.ok
                          ? `Extracted ${matFileExtractStatus.charCount.toLocaleString()} characters from ${matFileExtractStatus.fileName}`
                          : `Could not extract text from ${matFileExtractStatus.fileName}`}
                      </div>
                      {matFileExtractStatus.warning && (
                        <div className="mt-0.5 leading-snug">{matFileExtractStatus.warning}</div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {matUploadSourceTab === 'drive' && (
              <div className="space-y-2">
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Google Drive Share URL</label>
                <div className="relative">
                  <Cloud className="w-4 h-4 text-sky-600 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    placeholder="https://docs.google.com/document/d/... or drive.google.com/file/d/..."
                    value={matDriveUrl}
                    onChange={(e) => {
                      const url = e.target.value;
                      setMatDriveUrl(url);
                      let autoType: LectureMaterial['fileType'] = 'NOTES';
                      if (url.includes('/presentation/d/')) autoType = 'SLIDES';
                      else if (url.includes('/document/d/')) autoType = 'DOCX';
                      else if (url.includes('.pdf') || url.includes('/file/d/')) autoType = 'PDF';

                      setMatForm((p) => ({
                        ...p,
                        fileType: autoType,
                        title: p.title || (url.includes('document') ? 'Google Docs Resource' : url.includes('presentation') ? 'Google Slides Deck' : 'Google Drive Document'),
                      }));
                    }}
                    className="w-full h-8.5 pl-9 pr-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMatDriveUrl('https://docs.google.com/document/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit');
                      setMatForm((p) => ({
                        ...p,
                        title: 'Complete Course Syllabus (Google Doc)',
                        fileType: 'DOCX',
                        folder: 'Google Drive Materials',
                        contentText: 'Google Docs syllabus and core course notes reference.',
                      }));
                    }}
                    className="px-2 py-0.5 text-[10px] bg-sky-50 text-sky-700 border border-sky-200 rounded font-medium cursor-pointer"
                  >
                    Preset: Google Doc
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMatDriveUrl('https://docs.google.com/presentation/d/1tL1d3c5E7g9H11j13k15m17o19q21s23u25w27y/edit');
                      setMatForm((p) => ({
                        ...p,
                        title: 'Comprehensive Lecture Slides (Google Slides)',
                        fileType: 'SLIDES',
                        folder: 'Google Drive Slides',
                        contentText: 'Google Slides presentation covering lecture mechanisms.',
                      }));
                    }}
                    className="px-2 py-0.5 text-[10px] bg-amber-50 dark:bg-amber-950/45 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/70 rounded font-medium cursor-pointer"
                  >
                    Preset: Google Slides
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Material Title *</label>
              <input
                required
                placeholder="Material Title (e.g. Week 06 — Dynamic Programming)"
                value={matForm.title}
                onChange={(e) => setMatForm({ ...matForm, title: e.target.value })}
                className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Folder</label>
                <input
                  placeholder="e.g. Week 05"
                  value={matForm.folder}
                  onChange={(e) => setMatForm({ ...matForm, folder: e.target.value })}
                  className="w-full h-8.5 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Topic</label>
                <input
                  placeholder="Lecture / Topic"
                  value={matForm.topic}
                  onChange={(e) => setMatForm({ ...matForm, topic: e.target.value })}
                  className="w-full h-8.5 px-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Format</label>
                <select
                  value={matForm.fileType}
                  onChange={(e) => setMatForm({ ...matForm, fileType: e.target.value as LectureMaterial['fileType'] })}
                  className="w-full h-8.5 px-2 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="PDF">PDF</option>
                  <option value="SLIDES">SLIDES</option>
                  <option value="DOCX">DOCX</option>
                  <option value="NOTES">NOTES</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Visibility</label>
                <select
                  value={matForm.visibility}
                  onChange={(e) => setMatForm({ ...matForm, visibility: e.target.value as 'private' | 'shared' })}
                  className="w-full h-8.5 px-2 border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="shared">Shared with Students</option>
                  <option value="private">Private (Faculty Only)</option>
                </select>
              </div>
            </div>

            {formCourseModules.length > 0 && (
              <div>
                <div className="font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                  Link to Course Module(s) <span className="font-normal">(optional — leave unchecked for course-wide access)</span>
                </div>
                <div className="max-h-28 overflow-y-auto border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-2 space-y-1 bg-slate-50 dark:bg-slate-800/70">
                  {formCourseModules.map((m) => {
                    const checked = matForm.moduleIds.includes(m.id);
                    return (
                      <label key={m.id} className="flex items-center gap-2 cursor-pointer hover:text-[#0F172A] dark:hover:text-white">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setMatForm((p) => ({
                              ...p,
                              moduleIds: e.target.checked
                                ? [...p.moduleIds, m.id]
                                : p.moduleIds.filter((id) => id !== m.id),
                            }))
                          }
                        />
                        <span className="truncate">
                          M{m.orderIndex}: {m.title}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                Extracted Content / Notes
              </label>
              <textarea
                rows={3}
                value={matForm.contentText}
                onChange={(e) => setMatForm({ ...matForm, contentText: e.target.value })}
                onPaste={async (e) => {
                  const html = e.clipboardData?.getData('text/html');
                  if (!html) return;
                  const md = await convertRichHtmlPasteToMarkdown(html);
                  if (!md) return;
                  e.preventDefault();
                  const target = e.currentTarget;
                  const start = target.selectionStart ?? matForm.contentText.length;
                  const end = target.selectionEnd ?? start;
                  setMatForm((prev) => ({
                    ...prev,
                    contentText:
                      prev.contentText.slice(0, start) + md + prev.contentText.slice(end),
                  }));
                }}
                placeholder="Lecture notes / extracted content (supports tables, **bold**, *italic*, <u>underline</u>)..."
                className="w-full p-2 border border-[#E2E8F0] dark:border-slate-800 rounded-lg font-mono text-[11px]"
              />
            </div>

            <button
              type="submit"
              disabled={!matForm.title.trim()}
              className="w-full py-2.5 font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-50 rounded-lg cursor-pointer transition-colors"
            >
              Save to Central Repository
            </button>
          </form>
        </div>

        {/* Central Materials Table / List */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">
              Repository Files ({filteredMaterials.length})
            </h3>
            <span className="text-xs text-[#64748B] dark:text-slate-400">
              Private files are blocked from Student Study Hub APIs
            </span>
          </div>

          <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
            {filteredMaterials.map((mat) => {
              const crs = courses.find((c) => c.id === mat.courseId);
              const linkedIds = mat.moduleIds && mat.moduleIds.length > 0 ? mat.moduleIds : [mat.moduleId];
              const linkedMods = modules.filter((m) => linkedIds.includes(m.id));
              const isRenaming = renamingMatId === mat.id;

              return (
                <div key={mat.id} className="py-4 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      {isRenaming ? (
                        <div className="flex items-center gap-2">
                          <input
                            value={renameTitleDraft}
                            onChange={(e) => setRenameTitleDraft(e.target.value)}
                            className="h-8 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg flex-1"
                          />
                          <button
                            onClick={() => {
                              if (renameTitleDraft.trim()) {
                                onUpdateMaterial(mat.id, {
                                  title: renameTitleDraft.trim(),
                                  version: mat.version + 1,
                                  updatedAt: new Date().toISOString().slice(0, 10),
                                });
                              }
                              setRenamingMatId(null);
                            }}
                            className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 rounded-lg cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setRenamingMatId(null)}
                            className="px-2 py-1 text-xs text-[#64748B] dark:text-slate-400 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400 shrink-0" />
                          <span className="text-sm font-semibold text-[#0F172A] dark:text-slate-100 truncate">{mat.title}</span>
                        </div>
                      )}

                      <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1 flex flex-wrap gap-x-2 gap-y-0.5 items-center">
                        <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">{crs?.code || 'Course'}</span>
                        {crs && deptById.get(crs.departmentId) && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-semibold text-[#475569] dark:text-slate-300">
                            {deptById.get(crs.departmentId)?.code}
                          </span>
                        )}
                        <span>· {mat.folder || 'General'}</span>
                        {mat.topic && <span>· {mat.topic}</span>}
                        <span>· {mat.fileType}</span>
                        <span>· {mat.fileSizeLabel || '180 KB'}</span>
                        <span>· v{mat.version}</span>
                        <span>· Status: {mat.processingStatus || 'ready'}</span>
                        <span>· By {mat.uploaderName || teacherProfile.displayName}</span>
                        <span className="font-mono">· {mat.updatedAt}</span>
                        {mat.visibilityChangedBy && mat.visibilityChangedAt && (
                          <span className="font-mono">
                            · Visibility by {mat.visibilityChangedBy} ({mat.visibilityChangedAt})
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                        Linked Modules:{' '}
                        {linkedMods.length > 0
                          ? linkedMods.map((m) => `M${m.orderIndex} (${m.title})`).join(', ')
                          : 'Unassigned'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0 text-xs">
                      <button
                        onClick={() => onToggleMaterialVisibility(mat.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold rounded-lg border cursor-pointer ${
                          mat.visibility === 'shared'
                            ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                            : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-[#0F172A] dark:text-slate-100'
                        }`}
                      >
                        {mat.visibility === 'shared' ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>{mat.visibility === 'shared' ? 'Shared' : 'Private'}</span>
                      </button>
                      <button
                        onClick={() => triggerReplaceMaterialFile(mat)}
                        disabled={replacingMatId === mat.id}
                        title="Re-upload / Replace file to update formatting, tables & diagrams"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        {replacingMatId === mat.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <UploadCloud className="w-3.5 h-3.5" />
                        )}
                        <span>{replacingMatId === mat.id ? 'Updating...' : 'Replace File'}</span>
                      </button>
                      <button
                        onClick={() => setPreviewMaterial(mat)}
                        className="px-2.5 py-1.5 font-semibold border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        Preview
                      </button>
                      <button
                        onClick={() => {
                          setRenamingMatId(mat.id);
                          setRenameTitleDraft(mat.title);
                        }}
                        title="Rename material"
                        className="p-1.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          downloadTextFile(
                            `${mat.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`,
                            mat.contentText
                          )
                        }
                        title="Download text"
                        className="p-1.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onDeleteMaterial(mat.id)}
                        title="Delete material"
                        className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            <input
              ref={replaceMatFileInputRef}
              type="file"
              className="hidden"
              accept=".pdf,.docx,.pptx,.xlsx,.xls,.html,.htm,.txt,.md,.csv,.json,.py,.java,.c,.cpp,.ts,.tsx,.js,.jsx,.sql"
              onChange={handleReplaceMaterialFileChange}
            />
            {filteredMaterials.length === 0 && (
              <div className="py-10 text-center text-xs text-[#64748B] dark:text-slate-400">
                No lecture materials match the active filters.
              </div>
            )}
          </div>

          {previewMaterial && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100">
                  {previewMaterial.title} ({previewMaterial.visibility})
                </div>
                <button
                  onClick={() => setPreviewMaterial(null)}
                  className="text-xs font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="max-h-[60vh] overflow-y-auto">
                <LectureContentReader
                  contentText={previewMaterial.contentText}
                  figures={previewMaterial.figures}
                  fallbackFileDataUrl={previewMaterial.fileDataUrl}
                  materialTitle={previewMaterial.title}
                  compact
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
