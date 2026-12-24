import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileCheck,
  GraduationCap,
  Lock,
  LogOut,
  Shield,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type {
  Assessment,
  Course,
  CourseModule,
  Department,
  EmailDeliveryLog,
  LectureMaterial,
  ProctoringEvent,
  Program,
  QuestionItem,
  QuizAttempt,
  StudentNotification,
  StudentPreferences,
  University,
  UserProfile,
} from '../../types';
import { AreaTrendChart, BarChartCard } from '../Charts';
import { ChangePasswordCard } from '../ChangePasswordCard';
import { formatUtcToLocal } from '../../utils/localTime';
import { exportTextToPdf } from '../../utils/exporters';
import { hasUniversityGradeScale, resolveGradeLabel } from '../../utils/gradeScale';
import { evaluateQuestionAnswer } from '../../utils/rubricGrader';
import { handleOverlayBackdropClick, useEscapeDismiss } from '../../utils/modalDismiss';
import {
  formatNotificationCategoryLabel,
  getStudentInitials,
  normalizeStudentPreferences,
} from '../../utils/studentWorkspaceState';
import { DeviceSecurityCard } from '../DeviceSecurityCard';

interface StudentOperationsViewsProps {
  activeTab: 'overview' | 'attempts' | 'results' | 'notifications' | 'profile';
  university: University;
  studentProfile: UserProfile;
  departments: Department[];
  programs: Program[];
  courses: Course[];
  modules: CourseModule[];
  sharedMaterials?: LectureMaterial[];
  questions: QuestionItem[];
  assessments: Assessment[];
  attempts: QuizAttempt[];
  proctoringEvents: ProctoringEvent[];
  pdfDownloadCount: number;
  notifications: StudentNotification[];
  preferences: StudentPreferences;
  onSelectTab: (tab: string) => void;
  onResumeCourseLearning: (courseId: string, moduleId?: string, openCourseResources?: boolean) => void;
  onRecordPdfDownload?: () => void;
  onOpenOfficialAssessment: (asmt: Assessment, startDirectly?: boolean) => void;
  onToggleNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  onSavePreferences: (next: StudentPreferences) => void;
  onSignOut: () => void;
  currentUserEmail?: string;
  onRecordEmailLog?: (entry: EmailDeliveryLog) => void;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info', title?: string) => void;
}

function formatDurationSeconds(sec?: number): string {
  if (!sec || sec <= 0) return '0m 00s';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

type DerivedAttemptStatus =
  | 'Not Started'
  | 'In Progress'
  | 'Submitted'
  | 'Pending Review'
  | 'Graded'
  | 'Returned'
  | 'Terminated'
  | 'Expired'
  | 'Abandoned';

export function StudentOperationsViews({
  activeTab,
  university,
  studentProfile,
  departments,
  programs,
  courses,
  modules,
  sharedMaterials = [],
  questions,
  assessments,
  attempts,
  proctoringEvents,
  pdfDownloadCount,
  notifications,
  preferences,
  onSelectTab,
  onResumeCourseLearning,
  onRecordPdfDownload,
  onOpenOfficialAssessment,
  onToggleNotificationRead,
  onMarkAllNotificationsRead,
  onSavePreferences,
  onSignOut,
  currentUserEmail,
  onRecordEmailLog,
  onShowToast,
}: StudentOperationsViewsProps) {
  const [attemptDetailId, setAttemptDetailId] = useState<string | null>(null);
  const [attemptStatusFilter, setAttemptStatusFilter] = useState<string>('ALL');
  const [resultDetailAttemptId, setResultDetailAttemptId] = useState<string | null>(null);
  const [notifCategoryFilter, setNotifCategoryFilter] = useState<string>('ALL');
  const [prefDraft, setPrefDraft] = useState<StudentPreferences>(() => normalizeStudentPreferences(preferences));
  const [prefSavedMsg, setPrefSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setPrefDraft(normalizeStudentPreferences(preferences));
  }, [preferences]);

  useEscapeDismiss(Boolean(attemptDetailId), () => setAttemptDetailId(null));
  useEscapeDismiss(Boolean(resultDetailAttemptId), () => setResultDetailAttemptId(null));

  const myUid = studentProfile.uid;
  const myPractice = attempts.filter((a) => a.mode === 'practice' && a.studentUid === myUid);
  const myOfficial = attempts.filter((a) => a.mode === 'official' && a.studentUid === myUid);

  const getModuleBestScore = (modId: string) => {
    const modAttempts = myPractice.filter((a) => a.moduleId === modId);
    if (modAttempts.length === 0) return null;
    return Math.max(...modAttempts.map((a) => a.scorePercent));
  };

  const isModuleCompleted = (mod: CourseModule) => {
    const best = getModuleBestScore(mod.id);
    return best !== null && best >= mod.passThreshold;
  };

  const isModuleUnlocked = (mod: CourseModule): boolean => {
    if (mod.orderIndex === 1) return true;
    const crsMods = modules.filter((m) => m.courseId === mod.courseId).sort((a, b) => a.orderIndex - b.orderIndex);
    const prev = crsMods.find((m) => m.orderIndex === mod.orderIndex - 1);
    if (!prev) return true;
    return isModuleCompleted(prev);
  };

  const completedModuleCount = modules.filter((m) => isModuleCompleted(m)).length;
  const totalModuleCount = modules.length;
  const semesterProgressPct =
    totalModuleCount > 0 ? Math.round((completedModuleCount / totalModuleCount) * 100) : 0;

  // ============================================================================
  // 1. OVERVIEW & ANALYTICS
  // ============================================================================
  if (activeTab === 'overview') {
    // Next recommended unlocked incomplete module for Continue Learning
    const nextStudyModule =
      modules
        .slice()
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .find((m) => isModuleUnlocked(m) && !isModuleCompleted(m)) || modules[0];
    const nextStudyCourse = courses.find((c) => c.id === nextStudyModule?.courseId) || courses[0];

    const upcomingOfficial = assessments.filter((a) => {
      const done = myOfficial.some(
        (att) => att.assessmentId === a.id && att.submissionStatus !== 'in_progress' && att.submissionStatus !== 'returned'
      );
      return !done && (a.status === 'live' || a.status === 'published' || a.status === 'scheduled');
    });

    const releasedOfficialAttempts = myOfficial.filter((att) => {
      const asmt = assessments.find((a) => a.id === att.assessmentId);
      return asmt?.resultsReleased;
    });

    const recentBarData = [
      ...releasedOfficialAttempts.map((att) => {
        const asmt = assessments.find((a) => a.id === att.assessmentId);
        return {
          label: `${(asmt?.title || 'Official').slice(0, 12)} (Off.)`,
          value: att.scorePercent,
          secondary: 'Official Grade',
        };
      }),
      ...myPractice.slice(0, 4).map((att) => {
        const mod = modules.find((m) => m.id === att.moduleId);
        return {
          label: `${mod ? `M${mod.orderIndex}` : 'Mod'} (Prac.)`,
          value: att.scorePercent,
          secondary: 'Self-Practice',
        };
      }),
    ].slice(0, 6);

    const completionTrajectoryPoints = courses.map((c) => {
      const cMods = modules.filter((m) => m.courseId === c.id);
      const cDone = cMods.filter((m) => isModuleCompleted(m)).length;
      const pct = cMods.length > 0 ? Math.round((cDone / cMods.length) * 100) : 0;
      return { label: c.code, value: pct };
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">
              Welcome back, {studentProfile.displayName || 'Student'}
            </h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              {university.name} · {studentProfile.academicId || 'Student'} · {studentProfile.semester || 'Active Term'}
            </p>
          </div>
          {nextStudyCourse && (
            <button
              onClick={() => onResumeCourseLearning(nextStudyCourse.id, nextStudyModule?.id)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer self-start"
            >
              <Sparkles className="w-4 h-4" />
              <span>Continue Learning: {nextStudyCourse.code}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* 6 Live Stored KPI Cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {[
            {
              label: 'Enrolled Courses',
              value: String(courses.length),
              sub: courses[0] ? `${courses[0].code} · ${courses[0].title}` : 'No courses yet',
              onClick: () => onSelectTab('study_hub'),
            },
            {
              label: 'Modules Completed',
              value: `${completedModuleCount} of ${totalModuleCount}`,
              sub: '75% practice mastery',
            },
            { label: 'Practice Attempts', value: String(myPractice.length), sub: 'Ungraded Study Hub' },
            { label: 'Official Attempts', value: String(myOfficial.length), sub: 'Assigned exams/quizzes' },
            { label: 'PDF Downloads', value: String(pdfDownloadCount), sub: 'AI notes exported' },
            { label: 'Semester Progress', value: `${semesterProgressPct}%`, sub: 'Module completion' },
          ].map((kpi) => (
            <div
              key={kpi.label}
              onClick={kpi.onClick}
              role={kpi.onClick ? 'button' : undefined}
              tabIndex={kpi.onClick ? 0 : undefined}
              onKeyDown={
                kpi.onClick
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        kpi.onClick?.();
                      }
                    }
                  : undefined
              }
              className={`bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 ${
                kpi.onClick ? 'cursor-pointer hover:border-emerald-400 dark:hover:border-emerald-700 transition-colors' : ''
              }`}
            >
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">{kpi.label}</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-1.5">
                {kpi.value}
              </div>
              <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-1 truncate" title={kpi.sub}>
                {kpi.sub}
              </div>
            </div>
          ))}
        </div>

        {/* My Enrolled Courses (Prominent Above-the-Fold Visibility) */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0F172A] dark:text-slate-100">
                My Enrolled Courses ({courses.length})
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Courses assigned to your student enrollment for the active academic term.
              </p>
            </div>
            {courses.length > 0 && (
              <button
                onClick={() => onSelectTab('study_hub')}
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer shrink-0"
              >
                Open Course &amp; Module Learning
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {courses.length === 0 ? (
              <div className="md:col-span-2 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100">No Enrolled Courses Yet</div>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Your course enrollments and sequential module progress will appear here as soon as courses are assigned for your account.
                  </p>
                </div>
                <button
                  onClick={() => onSelectTab('study_hub')}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer shrink-0 self-start sm:self-center"
                >
                  Open Study Hub
                </button>
              </div>
            ) : (
              courses.map((crs) => {
                const cMods = modules.filter((m) => m.courseId === crs.id).sort((a, b) => a.orderIndex - b.orderIndex);
                const cSharedCount = sharedMaterials.filter(
                  (m) => m.universityId === crs.universityId && m.courseId === crs.id
                ).length;
                const cDone = cMods.filter((m) => isModuleCompleted(m)).length;
                const cPct = cMods.length > 0 ? Math.round((cDone / cMods.length) * 100) : 0;
                const cOfficialReleased = releasedOfficialAttempts.filter((a) => a.courseId === crs.id);
                const cOfficialAvg =
                  cOfficialReleased.length > 0
                    ? Math.round(cOfficialReleased.reduce((s, a) => s + a.scorePercent, 0) / cOfficialReleased.length)
                    : null;

                return (
                  <div key={crs.id} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {crs.code} · {crs.semester} · {crs.creditHours} Cr. Hrs
                        </div>
                        <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">{crs.title}</h3>
                        <div className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                          Instructor: {crs.teacherName && crs.teacherName !== 'Assigned Faculty' ? crs.teacherName : 'Faculty Assignment Pending'}
                          {cSharedCount > 0 ? ` · ${cSharedCount} shared material${cSharedCount === 1 ? '' : 's'}` : ''}
                        </div>
                      </div>
                      <button
                        onClick={() => onResumeCourseLearning(crs.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer shrink-0"
                      >
                        Open Study Hub
                      </button>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-[#64748B] dark:text-slate-400">Module Mastery Progress</span>
                        <span className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100">
                          {cDone}/{cMods.length} ({cPct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-emerald-600" style={{ width: `${cPct}%` }} />
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400">
                      <span>Official Course Average</span>
                      <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">
                        {cOfficialAvg !== null ? `${cOfficialAvg}% (${cOfficialReleased.length} released)` : 'No released official grades yet'}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Shared Course Lecture Materials (module-linked & unassigned course-wide resources) */}
        {sharedMaterials.length > 0 && (
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#0F172A] dark:text-slate-100">
                  Shared Lecture Materials ({sharedMaterials.length})
                </h2>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Public lecture files and notes shared by your course instructors, including general course-wide resources.
                </p>
              </div>
              <button
                onClick={() => onSelectTab('study_hub')}
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer shrink-0"
              >
                Open Material Reader
              </button>
            </div>
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {sharedMaterials.slice(0, 8).map((mat) => {
                const crs = courses.find((c) => c.id === mat.courseId) || courses[0];
                const linkedModuleIds = [
                  ...(mat.moduleId ? [mat.moduleId] : []),
                  ...(Array.isArray(mat.moduleIds) ? mat.moduleIds : []),
                ].filter(Boolean);
                const linkedPublishedMod = modules.find(
                  (m) =>
                    m.universityId === mat.universityId &&
                    m.courseId === mat.courseId &&
                    linkedModuleIds.includes(m.id)
                );

                return (
                  <div
                    key={mat.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {crs?.code || 'Course'} ·{' '}
                        {linkedPublishedMod
                          ? `Module ${linkedPublishedMod.orderIndex}: ${linkedPublishedMod.title}`
                          : 'Course-Wide Material'}
                        {' · '}
                        {mat.fileType}
                        {mat.fileSizeLabel ? ` · ${mat.fileSizeLabel}` : ''}
                      </div>
                      <div className="font-semibold text-sm text-[#0F172A] dark:text-slate-100 mt-0.5 truncate">
                        {mat.title}
                      </div>
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">
                        {mat.topic ? `Topic: ${mat.topic} · ` : ''}Updated {mat.updatedAt}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        onClick={() => {
                          if (!crs) return;
                          onResumeCourseLearning(
                            crs.id,
                            linkedPublishedMod?.id,
                            !linkedPublishedMod
                          );
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Read Material</span>
                      </button>
                      <button
                        onClick={() => {
                          exportTextToPdf(
                            `${crs?.code || 'Course'} — ${mat.title}`,
                            linkedPublishedMod
                              ? `Shared Module ${linkedPublishedMod.orderIndex} Reading Material`
                              : 'Shared Course-Wide Reading Material',
                            mat.contentText || '',
                            university.name,
                            mat.figures
                          );
                          onRecordPdfDownload?.();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Assessment Submission Integrity Summary Card */}
        {(() => {
          const finishedOfficial = myOfficial.filter(
            (att) => att.submissionStatus !== 'in_progress' && att.submissionStatus !== 'returned'
          );
          const attemptWarningCounts = finishedOfficial.map((att) =>
            Math.max(
              att.warningCount ?? 0,
              proctoringEvents.filter((e) => e.attemptId === att.id && e.policyAction !== 'logged').length
            )
          );
          const terminatedCount = finishedOfficial.filter(
            (att, idx) =>
              att.terminatedByProctoring ||
              att.submissionStatus === 'terminated' ||
              attemptWarningCounts[idx] >= 3
          ).length;
          const withWarningsCount = finishedOfficial.filter(
            (att, idx) =>
              !(
                att.terminatedByProctoring ||
                att.submissionStatus === 'terminated' ||
                attemptWarningCounts[idx] >= 3
              ) && attemptWarningCounts[idx] > 0
          ).length;
          const cleanCount = finishedOfficial.length - terminatedCount - withWarningsCount;
          const totalCriticalWarnings = attemptWarningCounts.reduce((s, c) => s + c, 0);
          const cleanRatePct =
            finishedOfficial.length > 0
              ? Math.round((cleanCount / finishedOfficial.length) * 100)
              : null;

          const statusMeta =
            finishedOfficial.length === 0
              ? {
                  label: 'No Finished Assessments Yet',
                  tone: 'bg-slate-50 dark:bg-slate-800/70 border-[#E2E8F0] dark:border-slate-700 text-[#475569] dark:text-slate-300',
                  badge: 'bg-slate-200 dark:bg-slate-700 text-[#0F172A] dark:text-slate-100',
                }
              : terminatedCount > 0
              ? {
                  label: 'Flagged — Terminated Attempt',
                  tone: 'bg-red-50/70 dark:bg-red-950/35 border-red-200 dark:border-red-800/70 text-red-900 dark:text-red-200',
                  badge: 'bg-red-600 text-white',
                }
              : withWarningsCount > 0
              ? {
                  label: 'Warnings Recorded',
                  tone: 'bg-amber-50/70 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200',
                  badge: 'bg-amber-500 text-white',
                }
              : {
                  label: 'Clean — 0 Critical Warnings',
                  tone: 'bg-emerald-50/70 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200',
                  badge: 'bg-emerald-600 text-white',
                };

          return (
            <div className={`rounded-xl border p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${statusMeta.tone}`}>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Shield className="w-4 h-4 shrink-0" />
                  <span className="text-sm font-bold">Assessment Submission Integrity</span>
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statusMeta.badge}`}>
                    {statusMeta.label}
                  </span>
                </div>
                <p className="text-xs opacity-90">
                  {finishedOfficial.length === 0
                    ? 'Complete an official timed assessment to see your proctoring integrity status and clean submission percentage.'
                    : `${cleanCount} of ${finishedOfficial.length} finished official assessment${finishedOfficial.length === 1 ? '' : 's'} submitted cleanly (${cleanRatePct}% Clean) · ${totalCriticalWarnings} total critical warning${totalCriticalWarnings === 1 ? '' : 's'} recorded.`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 shrink-0">
                <div className="grid grid-cols-4 gap-3 text-center text-xs bg-white/80 dark:bg-slate-900/70 border border-black/5 dark:border-white/10 rounded-lg px-4 py-2.5">
                  <div>
                    <div className="font-mono font-bold text-base tabular-nums text-[#0F172A] dark:text-slate-100">
                      {cleanRatePct !== null ? `${cleanRatePct}%` : '—'}
                    </div>
                    <div className="text-[10px] text-[#64748B] dark:text-slate-400">Clean Rate</div>
                  </div>
                  <div>
                    <div className="font-mono font-bold text-base tabular-nums text-emerald-700 dark:text-emerald-400">
                      {cleanCount}
                    </div>
                    <div className="text-[10px] text-[#64748B] dark:text-slate-400">Clean</div>
                  </div>
                  <div>
                    <div className="font-mono font-bold text-base tabular-nums text-amber-700 dark:text-amber-400">
                      {withWarningsCount}
                    </div>
                    <div className="text-[10px] text-[#64748B] dark:text-slate-400">Warnings</div>
                  </div>
                  <div>
                    <div className="font-mono font-bold text-base tabular-nums text-red-700 dark:text-red-400">
                      {terminatedCount}
                    </div>
                    <div className="text-[10px] text-[#64748B] dark:text-slate-400">Terminated</div>
                  </div>
                </div>
                <button
                  onClick={() => onSelectTab('attempts')}
                  className="px-3.5 py-2 text-xs font-semibold bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 border border-[#CBD5E1] dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  View Details
                </button>
              </div>
            </div>
          );
        })()}

        {/* Prominent Continue Learning Shortcut + Institutional Academic Standing Note */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="text-xs font-mono font-bold text-emerald-400">
                CONTINUE COURSE &amp; MODULE LEARNING
              </div>
              <h2 className="text-lg font-bold">
                {nextStudyCourse
                  ? `${nextStudyCourse.code}: ${nextStudyModule?.title || nextStudyCourse.title}`
                  : 'Open Course & Module Learning'}
              </h2>
              <p className="text-xs text-slate-300 max-w-xl">
                Review shared faculty lecture materials, download AI study summaries, practice flashcards, or take an unseen-question self-practice quiz to unlock the next module.
              </p>
            </div>
            {nextStudyCourse && (
              <button
                onClick={() => onResumeCourseLearning(nextStudyCourse.id, nextStudyModule?.id)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-emerald-400 hover:bg-emerald-300 rounded-lg cursor-pointer shrink-0"
              >
                <BookOpen className="w-4 h-4" />
                <span>Resume Module</span>
              </button>
            )}
          </div>

          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between">
            <div>
              <div className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">Institutional Academic Record</div>
              <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1.5 leading-relaxed">
                CGPA and official batch standing are shown only when synced by your institution&apos;s registrar office. AutoQuiz Pro never fabricates batch percentiles or unofficial rankings.
              </p>
            </div>
            <div className="pt-3 mt-3 border-t border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="text-[#64748B] dark:text-slate-400">Official Released Grades</span>
              <span className="font-mono font-bold text-[#0F172A] dark:text-slate-100">{releasedOfficialAttempts.length} recorded</span>
            </div>
          </div>
        </div>



        {/* Charts: Separated Official/Practice Performance & Completion Trajectory */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6">
            <BarChartCard
              title="Recent Assessment & Practice Scores"
              subtitle="Released official scores (Off.) and ungraded module mastery checks (Prac.)"
              color="#4F46E5"
              unit="%"
              data={
                recentBarData.length > 0
                  ? recentBarData
                  : [{ label: 'No attempts', value: 0, secondary: 'Complete a quiz to chart scores' }]
              }
            />
          </div>
          <div className="lg:col-span-6">
            <AreaTrendChart
              title="Course Module Completion Trajectory"
              subtitle="Percentage of sequential modules mastered per enrolled course"
              color="#10B981"
              points={
                completionTrajectoryPoints.length > 0
                  ? completionTrajectoryPoints
                  : [{ label: 'Enrolled', value: 0 }]
              }
            />
          </div>
        </div>

        {/* Upcoming Official Deadlines & Recent Attempt Statuses */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Upcoming Official Assessments</h3>
              <button
                onClick={() => onSelectTab('assessments')}
                className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
              >
                View All
              </button>
            </div>
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {upcomingOfficial.map((asmt) => {
                const crs = courses.find((c) => c.id === asmt.courseId);
                return (
                  <div key={asmt.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100">{asmt.title}</div>
                      <div className="text-[#64748B] dark:text-slate-400 font-mono">
                        {crs?.code} · {asmt.timeLimitMinutes} mins · Due {asmt.dueDate} · Status: {asmt.status}
                      </div>
                    </div>
                    <button
                      onClick={() => onOpenOfficialAssessment(asmt)}
                      className="px-3 py-1.5 font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer shrink-0"
                    >
                      Inspect
                    </button>
                  </div>
                );
              })}
              {upcomingOfficial.length === 0 && (
                <div className="py-8 text-center text-xs text-[#64748B] dark:text-slate-400">
                  No pending official assessments right now.
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Recent Official &amp; Practice Activity</h3>
              <button
                onClick={() => onSelectTab('attempts')}
                className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Attempt Status
              </button>
            </div>
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-xs">
              {[...myOfficial, ...myPractice].slice(0, 5).map((att) => {
                const isOff = att.mode === 'official';
                const asmt = assessments.find((a) => a.id === att.assessmentId);
                const mod = modules.find((m) => m.id === att.moduleId);
                const hiddenOfficial = isOff && asmt && !asmt.resultsReleased;
                return (
                  <div key={att.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                        <span className={`font-mono mr-2 ${isOff ? 'text-[#4F46E5] dark:text-indigo-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                          {isOff ? 'OFFICIAL' : 'PRACTICE'}
                        </span>
                        {isOff ? asmt?.title || 'Official Assessment' : mod?.title || 'Module Practice'}
                      </div>
                      <div className="text-[#64748B] dark:text-slate-400 font-mono">{formatUtcToLocal(att.createdAt)}</div>
                    </div>
                    <div className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100 shrink-0">
                      {hiddenOfficial
                        ? 'Awaiting Release'
                        : (() => {
                            const g = resolveGradeLabel(att.scorePercent, university.gradeScale);
                            return g ? `${att.scorePercent}% (${g})` : `${att.scorePercent}%`;
                          })()}
                    </div>
                  </div>
                );
              })}
              {myOfficial.length === 0 && myPractice.length === 0 && (
                <div className="py-8 text-center text-xs text-[#64748B] dark:text-slate-400">
                  No quiz or official assessment activity recorded yet.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 4. ATTEMPT STATUS (OFFICIAL ASSESSMENTS LIFECYCLE)
  // ============================================================================
  if (activeTab === 'attempts') {
    interface AttemptRow {
      key: string;
      assessment: Assessment;
      course?: Course;
      attempt?: QuizAttempt;
      derivedStatus: DerivedAttemptStatus;
      attemptNumber: number;
      startTimeLabel: string;
      submitTimeLabel: string;
      visibleScore: string;
    }

    const rows: AttemptRow[] = assessments.map((asmt) => {
      const crs = courses.find((c) => c.id === asmt.courseId);
      const att = myOfficial.find((a) => a.assessmentId === asmt.id);
      let derivedStatus: DerivedAttemptStatus = 'Not Started';

      if (!att) {
        derivedStatus = asmt.status === 'closed' ? 'Expired' : 'Not Started';
      } else {
        switch (att.submissionStatus) {
          case 'in_progress':
            derivedStatus = 'In Progress';
            break;
          case 'submitted':
            derivedStatus = 'Submitted';
            break;
          case 'awaiting_review':
          case 'pending':
            derivedStatus = 'Pending Review';
            break;
          case 'graded':
            derivedStatus = 'Graded';
            break;
          case 'returned':
            derivedStatus = 'Returned';
            break;
          case 'terminated':
            derivedStatus = 'Terminated';
            break;
          case 'expired':
            derivedStatus = 'Expired';
            break;
          case 'abandoned':
            derivedStatus = 'Abandoned';
            break;
          default:
            derivedStatus = 'Graded';
        }
      }

      const releasedGrade =
        att && asmt.resultsReleased ? resolveGradeLabel(att.scorePercent, university.gradeScale) : null;
      const visibleScore =
        !att
          ? '—'
          : derivedStatus === 'Terminated' && !asmt.resultsReleased
          ? 'Locked (3 Warnings)'
          : asmt.resultsReleased
          ? `${att.awardedMarks ?? att.scorePercent}${att.totalMarks ? `/${att.totalMarks}` : '%'} (${att.scorePercent}%${releasedGrade ? ` · ${releasedGrade}` : ''})`
          : 'Withheld until release';

      return {
        key: att?.id || `unstarted_${asmt.id}`,
        assessment: asmt,
        course: crs,
        attempt: att,
        derivedStatus,
        attemptNumber: att ? att.attemptNumber || 1 : 0,
        startTimeLabel: att?.startedAt || asmt.startTime || '—',
        submitTimeLabel: att && att.submissionStatus !== 'in_progress' ? att.createdAt : '—',
        visibleScore,
      };
    });

    const filteredRows = rows.filter(
      (r) => attemptStatusFilter === 'ALL' || r.derivedStatus === attemptStatusFilter
    );

    const statusCounts = {
      Total: rows.length,
      'In Progress': rows.filter((r) => r.derivedStatus === 'In Progress').length,
      Submitted: rows.filter((r) => r.derivedStatus === 'Submitted').length,
      'Pending Review': rows.filter((r) => r.derivedStatus === 'Pending Review').length,
      Graded: rows.filter((r) => r.derivedStatus === 'Graded').length,
      Terminated: rows.filter((r) => r.derivedStatus === 'Terminated').length,
    };

    const inspectedRow = rows.find((r) => r.key === attemptDetailId) || null;
    const inspectedEvents = inspectedRow?.attempt
      ? proctoringEvents.filter((e) => e.attemptId === inspectedRow.attempt!.id)
      : [];

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Official Attempt Status</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Track official exam &amp; quiz submission lifecycle separately from ungraded Course Study Hub practice.
            </p>
          </div>
          <select
            value={attemptStatusFilter}
            onChange={(e) => setAttemptStatusFilter(e.target.value)}
            className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
          >
            <option value="ALL">All Statuses</option>
            {(
              [
                'Not Started',
                'In Progress',
                'Submitted',
                'Pending Review',
                'Graded',
                'Returned',
                'Terminated',
                'Expired',
                'Abandoned',
              ] as DerivedAttemptStatus[]
            ).map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        {/* Summary Counts */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {Object.entries(statusCounts).map(([label, count]) => (
            <div key={label} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">{label}</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-1">{count}</div>
            </div>
          ))}
        </div>

        {/* Status Table */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">Assessment</th>
                  <th className="py-3 px-4 font-semibold">Course</th>
                  <th className="py-3 px-4 font-semibold text-right">Attempt #</th>
                  <th className="py-3 px-4 font-semibold">Start / Submit Time</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Integrity / Warnings</th>
                  <th className="py-3 px-4 font-semibold">Visible Score</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {filteredRows.map((row) => {
                  const canStartOrResume =
                    (row.derivedStatus === 'Not Started' ||
                      row.derivedStatus === 'In Progress' ||
                      row.derivedStatus === 'Returned') &&
                    (row.assessment.status === 'live' || row.assessment.status === 'published');
                  const rowWarnCount = row.attempt
                    ? Math.max(
                        row.attempt.warningCount ?? 0,
                        proctoringEvents.filter(
                          (e) => e.attemptId === row.attempt!.id && e.policyAction !== 'logged'
                        ).length
                      )
                    : 0;
                  const rowTerminated =
                    row.derivedStatus === 'Terminated' ||
                    Boolean(row.attempt?.terminatedByProctoring);

                  return (
                    <tr key={row.key}>
                      <td className="py-3 px-4 font-semibold text-[#0F172A] dark:text-slate-100">{row.assessment.title}</td>
                      <td className="py-3 px-4 font-mono text-[#64748B] dark:text-slate-400">{row.course?.code}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {row.attemptNumber > 0 ? `#${row.attemptNumber}` : '0 / 1'}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#64748B] dark:text-slate-400">
                        <div>Start: {row.startTimeLabel}</div>
                        {row.submitTimeLabel !== '—' && <div>Submit: {row.submitTimeLabel}</div>}
                      </td>
                      <td className="py-3 px-4 font-semibold">
                        <span
                          className={
                            row.derivedStatus === 'Terminated'
                              ? 'text-red-700 dark:text-red-400'
                              : row.derivedStatus === 'Graded'
                              ? 'text-emerald-700'
                              : row.derivedStatus === 'In Progress' || row.derivedStatus === 'Returned'
                              ? 'text-[#4F46E5]'
                              : row.derivedStatus === 'Pending Review'
                              ? 'text-amber-700'
                              : 'text-[#64748B] dark:text-slate-400'
                          }
                        >
                          {row.derivedStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-semibold">
                        {!row.attempt ? (
                          <span className="text-[#64748B] dark:text-slate-400">—</span>
                        ) : rowTerminated ? (
                          <span className="text-red-700 dark:text-red-400">Flagged ({rowWarnCount}/3)</span>
                        ) : rowWarnCount > 0 ? (
                          <span className="text-amber-700 dark:text-amber-400">Warnings ({rowWarnCount}/3)</span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400">Clean (0/3)</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[#0F172A] dark:text-slate-100">{row.visibleScore}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        {canStartOrResume && (
                          <button
                            onClick={() => onOpenOfficialAssessment(row.assessment, true)}
                            className="px-3 py-1.5 font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                          >
                            {row.derivedStatus === 'In Progress' || row.derivedStatus === 'Returned'
                              ? 'Resume'
                              : 'Start'}
                          </button>
                        )}
                        <button
                          onClick={() => setAttemptDetailId(row.key)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Details</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-[#64748B] dark:text-slate-400">
                      No attempts match this status filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Attempt Details Modal */}
        {inspectedRow && (
          <div
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                (e.currentTarget as HTMLDivElement).dataset.backdropDown = '1';
              } else {
                delete (e.currentTarget as HTMLDivElement).dataset.backdropDown;
              }
            }}
            onClick={(e) => {
              if ((e.currentTarget as HTMLDivElement).dataset.backdropDown === '1') {
                handleOverlayBackdropClick(e, () => setAttemptDetailId(null));
              }
              delete (e.currentTarget as HTMLDivElement).dataset.backdropDown;
            }}
            className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 max-w-2xl w-full max-h-[85vh] overflow-y-auto space-y-4 text-xs">
              <div className="flex items-start justify-between border-b border-[#E2E8F0] dark:border-slate-800 pb-3">
                <div>
                  <div className="font-mono text-[#4F46E5] dark:text-indigo-400 font-bold">
                    {inspectedRow.course?.code} · OFFICIAL ATTEMPT DETAILS
                  </div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">
                    {inspectedRow.assessment.title}
                  </h3>
                </div>
                <button onClick={() => setAttemptDetailId(null)} className="text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-3">
                <div>
                  <div className="text-[#64748B] dark:text-slate-400">Status</div>
                  <div className="font-semibold text-[#0F172A] dark:text-slate-100">{inspectedRow.derivedStatus}</div>
                </div>
                <div>
                  <div className="text-[#64748B] dark:text-slate-400">Attempt #</div>
                  <div className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">{inspectedRow.attemptNumber || 'Not started'}</div>
                </div>
                <div>
                  <div className="text-[#64748B] dark:text-slate-400">Time Spent</div>
                  <div className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">
                    {formatDurationSeconds(inspectedRow.attempt?.timeSpentSeconds)}
                  </div>
                </div>
                <div>
                  <div className="text-[#64748B] dark:text-slate-400">Focus Warnings</div>
                  <div className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">
                    {inspectedEvents.filter((e) => e.policyAction !== 'logged').length} / 3
                  </div>
                </div>
              </div>

              {inspectedRow.attempt?.submissionReceipt && (
                <div className="font-mono text-[11px] text-[#64748B] dark:text-slate-400">
                  Submission Receipt: <strong className="text-[#0F172A] dark:text-slate-100">{inspectedRow.attempt.submissionReceipt}</strong> ·
                  Submitted: {formatUtcToLocal(inspectedRow.attempt.createdAt)}
                </div>
              )}

              {inspectedRow.attempt && (() => {
                const warnCount = Math.max(
                  inspectedRow.attempt.warningCount ?? 0,
                  inspectedEvents.filter((e) => e.policyAction !== 'logged').length
                );
                const isTerminated =
                  Boolean(inspectedRow.attempt.terminatedByProctoring) ||
                  inspectedRow.attempt.submissionStatus === 'terminated';
                return (
                  <div
                    className={`p-3.5 rounded-lg border text-xs space-y-2 ${
                      isTerminated
                        ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/70 text-red-900 dark:text-red-200'
                        : warnCount > 0
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
                        : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                    }`}
                  >
                    <div className="font-bold">
                      Integrity Status:{' '}
                      {isTerminated
                        ? 'Terminated & Locked (3 Critical Warnings)'
                        : warnCount > 0
                        ? `Warnings Recorded (${warnCount} / 3)`
                        : 'Clean Submission (0 Critical Warnings)'}
                    </div>
                    {inspectedRow.attempt.autoSubmittedReason && (
                      <div>
                        <strong>Reason:</strong> {inspectedRow.attempt.autoSubmittedReason}
                      </div>
                    )}
                    {isTerminated && (
                      <div>
                        This attempt is permanently closed and cannot be retried or submitted unless your instructor grants another attempt.
                      </div>
                    )}
                    {inspectedEvents.length > 0 && (
                      <div className="pt-1 space-y-1 font-mono text-[11px] max-h-28 overflow-y-auto">
                        {inspectedEvents.map((ev) => (
                          <div key={ev.id}>
                            [{ev.timestamp}] {ev.eventType.replace(/_/g, ' ')} ({ev.policyAction}) — {ev.details}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {inspectedRow.attempt?.answers ? (
                <div className="space-y-2">
                  <div className="font-bold text-[#0F172A] dark:text-slate-100">Submitted Responses</div>
                  {(inspectedRow.assessment.questionIds || []).map((qid, idx) => {
                    const q = questions.find((x) => x.id === qid);
                    if (!q) return null;
                    const ans = inspectedRow.attempt?.answers?.[qid] || 'No answer recorded';
                    const canShowKey =
                      inspectedRow.assessment.resultsReleased &&
                      inspectedRow.assessment.showAnswerKeyOnRelease !== false;

                    return (
                      <div key={qid} className="p-3 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 space-y-1">
                        <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                          Q{idx + 1}. {q.prompt}
                        </div>
                        <div>
                          <span className="text-[#64748B] dark:text-slate-400">Your Response: </span>
                          <span className="font-semibold text-[#0F172A] dark:text-slate-100">{ans}</span>
                        </div>
                        {canShowKey && (
                          <div className="text-emerald-700 dark:text-emerald-400">
                            <span className="font-semibold">Correct Answer:</span> {q.correctAnswer}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-4 rounded-lg border border-dashed border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                  No attempt responses recorded yet for this assessment.
                </div>
              )}

              {(inspectedRow.attempt?.terminatedByProctoring ||
                inspectedRow.attempt?.submissionStatus === 'terminated' ||
                (inspectedRow.assessment.resultsReleased &&
                  inspectedRow.assessment.showFeedbackOnRelease !== false)) &&
                inspectedRow.attempt?.teacherFeedback && (
                  <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200">
                    <strong>Instructor Feedback:</strong> {inspectedRow.attempt.teacherFeedback}
                  </div>
                )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // 5. FINAL RESULTS (OFFICIAL RELEASED GRADES ONLY)
  // ============================================================================
  if (activeTab === 'results') {
    const releasedRows = myOfficial
      .map((att) => {
        const asmt = assessments.find((a) => a.id === att.assessmentId);
        const crs = courses.find((c) => c.id === att.courseId);
        return asmt && asmt.resultsReleased ? { att, asmt, crs } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const gradedCount = releasedRows.length;
    const avgPct =
      gradedCount > 0
        ? Math.round(releasedRows.reduce((s, r) => s + r.att.scorePercent, 0) / gradedCount)
        : 0;
    const highPct = gradedCount > 0 ? Math.max(...releasedRows.map((r) => r.att.scorePercent)) : 0;
    const lowPct = gradedCount > 0 ? Math.min(...releasedRows.map((r) => r.att.scorePercent)) : 0;
    const totalObtained = releasedRows.reduce(
      (s, r) => s + (r.att.awardedMarks ?? Math.round((r.att.scorePercent / 100) * (r.asmt.totalMarks ?? 20))),
      0
    );
    const totalPossible = releasedRows.reduce(
      (s, r) => s + (r.att.totalMarks ?? r.asmt.totalMarks ?? 20),
      0
    );

    const gradeScaleUploaded = hasUniversityGradeScale(university.gradeScale);
    const avgGrade = gradedCount > 0 ? resolveGradeLabel(avgPct, university.gradeScale) : null;
    const inspectedResult = releasedRows.find((r) => r.att.id === resultDetailAttemptId) || null;
    const inspectedGrade = inspectedResult
      ? resolveGradeLabel(inspectedResult.att.scorePercent, university.gradeScale)
      : null;

    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Final Official Results</h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Published official assessment marks, faculty feedback, and authorized answer keys released by instructors.
          </p>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Graded Released Assessments</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-1">{gradedCount}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Official Average</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-1">
              {gradedCount > 0 ? `${avgPct}%` : '—'}
            </div>
            {gradeScaleUploaded && avgGrade && (
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                Grade: {avgGrade}
              </div>
            )}
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">High / Low Score</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-1">
              {gradedCount > 0 ? `${highPct}% / ${lowPct}%` : '—'}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Cumulative Marks</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
              {totalPossible > 0 ? `${totalObtained} / ${totalPossible}` : '—'}
            </div>
          </div>
        </div>

        {/* Results Table */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">Assessment</th>
                  <th className="py-3 px-4 font-semibold">Course</th>
                  <th className="py-3 px-4 font-semibold">Type</th>
                  <th className="py-3 px-4 font-semibold text-right">Marks</th>
                  <th className="py-3 px-4 font-semibold text-right">%</th>
                  {gradeScaleUploaded && <th className="py-3 px-4 font-semibold text-center">Grade</th>}
                  <th className="py-3 px-4 font-semibold">Release Date</th>
                  <th className="py-3 px-4 font-semibold text-right">Breakdown</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {releasedRows.map(({ att, asmt, crs }) => {
                  const maxM = att.totalMarks ?? asmt.totalMarks ?? 20;
                  const gotM = att.awardedMarks ?? Math.round((att.scorePercent / 100) * maxM);
                  const grade = resolveGradeLabel(att.scorePercent, university.gradeScale);
                  return (
                    <tr key={att.id}>
                      <td className="py-3 px-4 font-semibold text-[#0F172A] dark:text-slate-100">{asmt.title}</td>
                      <td className="py-3 px-4 font-mono text-[#64748B] dark:text-slate-400">{crs?.code}</td>
                      <td className="py-3 px-4 uppercase font-mono text-[#64748B] dark:text-slate-400">
                        {asmt.assessmentType || 'quiz'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#0F172A] dark:text-slate-100">
                        {gotM} / {maxM}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#4F46E5] dark:text-indigo-400">
                        {att.scorePercent}%
                      </td>
                      {gradeScaleUploaded && (
                        <td className="py-3 px-4 text-center font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {grade || '—'}
                        </td>
                      )}
                      <td className="py-3 px-4 font-mono text-[#64748B] dark:text-slate-400">
                        {formatUtcToLocal(att.gradedAt || att.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => setResultDetailAttemptId(att.id)}
                          className="px-3 py-1.5 font-semibold text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg cursor-pointer"
                        >
                          View Details
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {releasedRows.length === 0 && (
                  <tr>
                    <td colSpan={gradeScaleUploaded ? 8 : 7} className="py-10 text-center text-[#64748B] dark:text-slate-400">
                      No official results have been released by your instructors yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Course-wise Results & Score Trend */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6">
            <BarChartCard
              title="Course-wise Official Assessment Average"
              subtitle="Computed strictly from faculty-released official grades"
              color="#4F46E5"
              unit="%"
              emptyLabel="No enrolled courses available yet."
              data={courses.map((c) => {
                const cRows = releasedRows.filter((r) => r.crs?.id === c.id);
                const cAvg =
                  cRows.length > 0
                    ? Math.round(cRows.reduce((s, r) => s + r.att.scorePercent, 0) / cRows.length)
                    : 0;
                return { label: c.code, value: cAvg, secondary: `${cRows.length} released` };
              })}
            />
          </div>
          <div className="lg:col-span-6">
            <AreaTrendChart
              title="Released Official Score Trend"
              subtitle="Chronological official exam performance"
              color="#10B981"
              points={
                releasedRows.length > 0
                  ? releasedRows.slice().reverse().map((r, i) => ({
                      label: `${r.crs?.code || 'Exam'} #${i + 1}`,
                      value: r.att.scorePercent,
                    }))
                  : [{ label: 'Pending', value: 0 }]
              }
            />
          </div>
        </div>

        {/* Result Detail Modal */}
        {inspectedResult && (
          <div
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                (e.currentTarget as HTMLDivElement).dataset.backdropDown = '1';
              } else {
                delete (e.currentTarget as HTMLDivElement).dataset.backdropDown;
              }
            }}
            onClick={(e) => {
              if ((e.currentTarget as HTMLDivElement).dataset.backdropDown === '1') {
                handleOverlayBackdropClick(e, () => setResultDetailAttemptId(null));
              }
              delete (e.currentTarget as HTMLDivElement).dataset.backdropDown;
            }}
            className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 max-w-2xl w-full max-h-[85vh] overflow-y-auto space-y-4 text-xs">
              <div className="flex items-start justify-between border-b border-[#E2E8F0] dark:border-slate-800 pb-3">
                <div>
                  <div className="font-mono text-[#4F46E5] dark:text-indigo-400 font-bold">
                    {inspectedResult.crs?.code} · OFFICIAL RELEASED RESULT
                  </div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">
                    {inspectedResult.asmt.title}
                  </h3>
                </div>
                <button
                  onClick={() => setResultDetailAttemptId(null)}
                  className="text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className={`grid ${gradeScaleUploaded ? 'grid-cols-3' : 'grid-cols-2'} gap-3 bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 rounded-lg p-3`}>
                <div>
                  <div className="text-[#64748B] dark:text-slate-400">Obtained Marks</div>
                  <div className="font-mono font-bold text-sm text-[#0F172A] dark:text-slate-100">
                    {inspectedResult.att.awardedMarks ?? inspectedResult.att.scorePercent} /{' '}
                    {inspectedResult.att.totalMarks ?? inspectedResult.asmt.totalMarks ?? 20}
                  </div>
                </div>
                <div>
                  <div className="text-[#64748B] dark:text-slate-400">Percentage</div>
                  <div className="font-mono font-bold text-sm text-[#4F46E5] dark:text-indigo-400">
                    {inspectedResult.att.scorePercent}%
                  </div>
                </div>
                {gradeScaleUploaded && (
                  <div>
                    <div className="text-[#64748B] dark:text-slate-400">Grade</div>
                    <div className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400">
                      {inspectedGrade || '—'}
                    </div>
                  </div>
                )}
              </div>

              {inspectedResult.asmt.showFeedbackOnRelease !== false && inspectedResult.att.teacherFeedback && (
                <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200">
                  <strong>Faculty Feedback:</strong> {inspectedResult.att.teacherFeedback}
                </div>
              )}

              {inspectedResult.asmt.showAnswerKeyOnRelease === false ? (
                <div className="p-4 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-[#64748B] dark:text-slate-400">
                  Correct answer key release is disabled by the course instructor for this assessment.
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="font-bold text-[#0F172A] dark:text-slate-100">Question Breakdown &amp; Answer Key</div>
                  {(inspectedResult.asmt.questionIds || []).map((qid, qi) => {
                    const q = questions.find((x) => x.id === qid);
                    if (!q) return null;
                    const rawUserAns = inspectedResult.att.answers?.[qid] || '';
                    const userAns = rawUserAns.trim() || 'Not answered';
                    const maxPts = q.marks ?? 5;
                    const evalRes = evaluateQuestionAnswer(q, rawUserAns);
                    const savedDetail = inspectedResult.att.questionGradingDetails?.[qid];
                    const effectiveRatio =
                      savedDetail && savedDetail.status === 'graded'
                        ? savedDetail.scoreRatio
                        : evalRes.scoreRatio;
                    const earnedPts = Math.round(effectiveRatio * maxPts * 2) / 2;
                    const band =
                      effectiveRatio >= 0.75 ? 'correct' : effectiveRatio > 0 ? 'partial' : 'incorrect';
                    const answerColorClass =
                      band === 'correct'
                        ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                        : band === 'partial'
                        ? 'font-semibold text-amber-700 dark:text-amber-400'
                        : 'font-semibold text-red-600 dark:text-red-400';
                    const badgeClass =
                      band === 'correct'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300'
                        : band === 'partial'
                        ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/70 text-amber-700 dark:text-amber-300'
                        : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300';
                    const badgeText =
                      q.type === 'mcq'
                        ? band === 'correct'
                          ? `${earnedPts}/${maxPts} · Correct`
                          : `0/${maxPts} · Incorrect`
                        : band === 'correct'
                        ? `${earnedPts}/${maxPts} · Conceptual Match`
                        : band === 'partial'
                        ? `${earnedPts}/${maxPts} · Partial Credit`
                        : `0/${maxPts} · Incorrect`;
                    return (
                      <div key={qid} className="p-3 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                            Q{qi + 1} ({maxPts} marks): {q.prompt}
                          </div>
                          <span className={`font-mono text-[10px] font-bold shrink-0 px-2 py-0.5 rounded border ${badgeClass}`}>
                            {badgeText}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64748B] dark:text-slate-400">Your Answer: </span>
                          <span className={answerColorClass}>
                            {userAns}
                          </span>
                        </div>
                        <div className="text-emerald-800 dark:text-emerald-300">
                          <span className="font-semibold">Answer Key:</span> {q.correctAnswer}
                        </div>
                        {q.type !== 'mcq' && (savedDetail?.note || evalRes.note) && (
                          <div className="text-[11px] text-[#475569] dark:text-slate-300">
                            {savedDetail?.status === 'graded' ? savedDetail.note : evalRes.note}
                          </div>
                        )}
                        {q.explanation && <div className="text-[#64748B] dark:text-slate-400">{q.explanation}</div>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // 6. NOTIFICATIONS
  // ============================================================================
  if (activeTab === 'notifications') {
    const unreadCount = notifications.filter((n) => !n.read).length;
    const filteredNotifs = notifications.filter(
      (n) => notifCategoryFilter === 'ALL' || n.category === notifCategoryFilter
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Student Notifications</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              New assessments, deadline alerts, submission receipts, released results, and instructor feedback.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={notifCategoryFilter}
              onChange={(e) => setNotifCategoryFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Categories</option>
              <option value="new_assessment">New Assessments</option>
              <option value="deadline">Deadlines</option>
              <option value="reminder">Reminders</option>
              <option value="submission_confirm">Submissions</option>
              <option value="result_release">Released Results</option>
              <option value="feedback">Feedback</option>
            </select>
            <button
              onClick={onMarkAllNotificationsRead}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Mark All Read ({unreadCount})</span>
            </button>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl divide-y divide-[#E2E8F0] dark:divide-slate-800">
          {filteredNotifs.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                !n.read ? 'bg-emerald-50/40' : ''
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <Bell className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  <span className="font-bold text-[#0F172A] dark:text-slate-100">{n.title}</span>
                  <span className="text-[#64748B] dark:text-slate-400">· {formatNotificationCategoryLabel(n.category)}</span>
                  <span className="font-mono text-[#64748B] dark:text-slate-400">· {formatUtcToLocal(n.createdAt)}</span>
                </div>
                <p className="text-xs text-[#64748B] dark:text-slate-400 pl-5">{n.message}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0 pl-5 sm:pl-0 text-xs">
                <button
                  onClick={() => onSelectTab(n.relatedTab)}
                  className="px-3 py-1.5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                >
                  Open Section
                </button>
                <button
                  onClick={() => onToggleNotificationRead(n.id)}
                  className="px-3 py-1.5 font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  {n.read ? 'Mark Unread' : 'Mark Read'}
                </button>
              </div>
            </div>
          ))}
          {filteredNotifs.length === 0 && (
            <div className="p-10 text-center text-xs text-[#64748B] dark:text-slate-400">No notifications in this category.</div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // 7. PROFILE & SETTINGS
  // ============================================================================
  const dept = departments.find((d) => d.id === studentProfile.departmentId);
  const prog = programs.find((p) => p.id === studentProfile.programId);
  const safeDisplayName = studentProfile.displayName || 'Student';
  const initials = getStudentInitials(safeDisplayName);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Student Profile &amp; Preferences</h1>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          Academic enrollment identity, institutional authentication status, and notification preferences.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-xl bg-emerald-700 text-white font-bold text-lg flex items-center justify-center shrink-0">
              {initials || <User className="w-6 h-6" />}
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">{safeDisplayName}</h3>
              <div className="text-xs text-[#64748B] dark:text-slate-400">
                {prog?.code || 'BS-CS'} · {studentProfile.semester || 'Semester 5'} ({studentProfile.session || '2024-2028'})
              </div>
              <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">
                {studentProfile.academicId || 'STUDENT-ID'}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B] dark:text-slate-400">Email</span>
              <span className="font-semibold text-[#0F172A] dark:text-slate-100">{studentProfile.email || currentUserEmail || 'Not set'}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B] dark:text-slate-400">University</span>
              <span className="font-semibold text-[#0F172A] dark:text-slate-100">{university.name}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B] dark:text-slate-400">Department</span>
              <span className="font-semibold text-[#0F172A] dark:text-slate-100">{dept?.name || 'Computer Science & AI'}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#64748B] dark:text-slate-400">Program</span>
              <span className="font-semibold text-[#0F172A] dark:text-slate-100">{prog?.name || 'BS Computer Science'}</span>
            </div>
            <div className="flex justify-between items-center pt-1">
              <span className="inline-flex items-center gap-1.5 text-[#64748B] dark:text-slate-400">
                <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Account Security</span>
              </span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">Managed via Google / Institution Auth</span>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={onSignOut}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
            <p className="text-[11px] text-[#64748B] dark:text-slate-400">
              Unlike the top <strong>Log Out</strong> button, <strong>Sign Out</strong> sends a confirmation email
              the next time you sign in (no invitation code or access token required).
            </p>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs">
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Notification Preferences</h3>
          {prefSavedMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200">
              {prefSavedMsg}
            </div>
          )}

          <div className="space-y-3">
            {[
              { key: 'notifyNewAssessments' as const, label: 'Notify me when instructors publish new official assessments' },
              { key: 'notifyDeadlines' as const, label: 'Receive upcoming assessment deadline & schedule reminders' },
              { key: 'notifyResults' as const, label: 'Notify when official assessment grades are released' },
              { key: 'notifyFeedback' as const, label: 'Notify when instructor review feedback is posted' },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 cursor-pointer"
              >
                <span className="font-medium text-[#0F172A] dark:text-slate-100">{item.label}</span>
                <input
                  type="checkbox"
                  checked={prefDraft[item.key]}
                  onChange={(e) => setPrefDraft({ ...prefDraft, [item.key]: e.target.checked })}
                />
              </label>
            ))}
          </div>

          <button
            onClick={() => {
              onSavePreferences(prefDraft);
              setPrefSavedMsg('Saved student notification preferences.');
            }}
            className="px-5 py-2.5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
          >
            Save Preferences
          </button>
        </div>
      </div>

      <div className="max-w-3xl space-y-5">
        <ChangePasswordCard
          userEmail={currentUserEmail || studentProfile.email}
          displayName={studentProfile.displayName}
          role="student"
          universityId={university.id}
          accentButtonClass="bg-emerald-600 hover:bg-emerald-700"
          onRecordEmailLog={onRecordEmailLog}
          onShowToast={onShowToast}
        />
        <DeviceSecurityCard
          userEmail={currentUserEmail || studentProfile.email}
          displayName={studentProfile.displayName}
          onRecordEmailLog={onRecordEmailLog}
          onShowToast={onShowToast}
        />
      </div>
    </div>
  );
}
