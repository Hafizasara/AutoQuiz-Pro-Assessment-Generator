import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  LogOut,
  RefreshCw,
  Search,
  Shield,
  User,
  X,
} from 'lucide-react';
import {
  type AiPolicyConfig,
  type AiUsageLog,
  type Assessment,
  type Course,
  type CourseModule,
  type Department,
  type EmailDeliveryLog,
  type ExportRecord,
  type ProctoringEvent,
  type QuestionItem,
  type QuizAttempt,
  type ReassessmentAuthorization,
  type TeacherNotification,
  type TeacherPreferences,
  type University,
  type UserProfile,
} from '../../types';
import {
  exportAssessmentToMoodleXml,
  exportAssessmentToWord,
  exportQuestionsToPdf,
  exportRowsToCsv,
  exportStructuredReportPdf,
  selectRecentBankQuestions,
} from '../../utils/exporters';
import { AreaTrendChart, BarChartCard } from '../Charts';
import { ChangePasswordCard } from '../ChangePasswordCard';
import { formatUtcToLocal } from '../../utils/localTime';
import { hasUniversityGradeScale, resolveGradeLabel } from '../../utils/gradeScale';
import { evaluateQuestionAnswer } from '../../utils/rubricGrader';
import { useEscapeDismiss } from '../../utils/modalDismiss';
import { DeviceSecurityCard } from '../DeviceSecurityCard';

interface TeacherOperationsModulesProps {
  activeTab: 'submissions' | 'reports' | 'history' | 'exports' | 'notifications' | 'profile';
  university: University;
  teacherProfile: UserProfile;
  courses: Course[];
  modules: CourseModule[];
  users: UserProfile[];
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
  onAutoGradeAttempt: (attemptId: string) => void;
  onSaveManualGrade: (attemptId: string, awardedMarks: number, feedback: string, finalizeRelease: boolean) => void;
  onReopenAttempt: (attemptId: string) => void;
  onAuthorizeReassessment?: (
    assessmentId: string,
    studentUid: string,
    studentName: string,
    reason: string
  ) => void;
  onRetryFailedGeneration: (log: AiUsageLog) => void;
  onRecordExport: (rec: Omit<ExportRecord, 'id' | 'createdAt'>) => void;
  onConsumeAssessmentQuota: (asmtId: string, reason: 'live' | 'scheduled' | 'export') => void;
  onToggleNotificationRead: (notId: string) => void;
  onMarkAllNotificationsRead: () => void;
  onSavePreferences: (next: TeacherPreferences) => void;
  onSignOut: () => void;
  onSelectTab: (tab: string) => void;
  currentUserEmail?: string;
  onRecordEmailLog?: (entry: EmailDeliveryLog) => void;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info', title?: string) => void;
  departments?: Department[];
  allowedDepartments?: Department[];
  onRequestDepartmentAccess?: (departmentId: string, reason: string) => Promise<{ ok: boolean; error?: string }>;
  defaultExportTarget?: string | null;
  onClearDefaultExportTarget?: () => void;
}

export function TeacherOperationsModules({
  activeTab,
  university,
  teacherProfile,
  courses,
  modules,
  users,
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
  onAutoGradeAttempt,
  onSaveManualGrade,
  onReopenAttempt,
  onAuthorizeReassessment,
  onRetryFailedGeneration,
  onRecordExport,
  onConsumeAssessmentQuota,
  onToggleNotificationRead,
  onMarkAllNotificationsRead,
  onSavePreferences,
  onSignOut,
  onSelectTab,
  currentUserEmail,
  onRecordEmailLog,
  onShowToast,
  departments = [],
  allowedDepartments,
  onRequestDepartmentAccess,
  defaultExportTarget,
  onClearDefaultExportTarget,
}: TeacherOperationsModulesProps) {
  const deptById = new Map(departments.map((d) => [d.id, d]));
  const inferredAllowedDepts: Department[] =
    allowedDepartments && allowedDepartments.length > 0
      ? allowedDepartments
      : Array.from(
          new Set([
            ...(teacherProfile.departmentId ? [teacherProfile.departmentId] : []),
            ...(teacherProfile.allowedDepartmentIds || []),
            ...courses.map((c) => c.departmentId).filter(Boolean),
          ])
        )
          .map((id) => deptById.get(id))
          .filter((d): d is Department => Boolean(d));
  const allowedDeptIdSet = new Set(inferredAllowedDepts.map((d) => d.id));
  const requestableDepts = departments.filter((d) => !allowedDeptIdSet.has(d.id));

  const [opsDeptFilter, setOpsDeptFilter] = useState('ALL');
  const activeOpsDeptFilter =
    opsDeptFilter === 'ALL' || inferredAllowedDepts.some((d) => d.id === opsDeptFilter)
      ? opsDeptFilter
      : 'ALL';
  const deptScopedCourses =
    activeOpsDeptFilter === 'ALL'
      ? courses
      : courses.filter((c) => c.departmentId === activeOpsDeptFilter);
  const deptScopedCourseIdSet = new Set(deptScopedCourses.map((c) => c.id));
  const [profileDeptReqId, setProfileDeptReqId] = useState('');
  const [profileDeptReqReason, setProfileDeptReqReason] = useState('');
  const [profileDeptReqBusy, setProfileDeptReqBusy] = useState(false);
  const [profileDeptReqMsg, setProfileDeptReqMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // 7. Submissions & Grading state
  const [subFilterCourse, setSubFilterCourse] = useState('ALL');
  const [subFilterAsmt, setSubFilterAsmt] = useState('ALL');
  const [subFilterStatus, setSubFilterStatus] = useState('ALL');
  const [subSearch, setSubSearch] = useState('');
  const [selectedAttemptId, setSelectedAttemptId] = useState<string>(
    attempts.find((a) => a.mode === 'official')?.id || attempts[0]?.id || ''
  );
  const [gradeMarksInput, setGradeMarksInput] = useState<number>(15);
  const [gradeFeedbackInput, setGradeFeedbackInput] = useState<string>('');
  const [gradeStatusMsg, setGradeStatusMsg] = useState<string | null>(null);
  const [reassessReason, setReassessReason] = useState('');

  // 8. Reports & Module Practice Analytics state
  const [reportMode, setReportMode] = useState<'official' | 'practice'>('official');
  const [reportCourseFilter, setReportCourseFilter] = useState('ALL');
  const [reportAsmtFilter, setReportAsmtFilter] = useState('ALL');
  const [reportSearch, setReportSearch] = useState('');
  const [reportGenType, setReportGenType] = useState<'assessment' | 'course' | 'student'>('assessment');
  const [reportGenCourseScope, setReportGenCourseScope] = useState('ALL');
  const [reportGenTargetId, setReportGenTargetId] = useState('ALL');
  const [reportPreviewOpen, setReportPreviewOpen] = useState(false);
  useEscapeDismiss(reportPreviewOpen, () => setReportPreviewOpen(false));
  const [practiceSemesterFilter, setPracticeSemesterFilter] = useState('ALL');
  const [practiceModuleFilter, setPracticeModuleFilter] = useState('ALL');
  const [drillStudentUid, setDrillStudentUid] = useState<string>('');

  // 9. History filter
  const [histCourseFilter, setHistCourseFilter] = useState('ALL');
  const [histStatusFilter, setHistStatusFilter] = useState('ALL');
  const [histSearch, setHistSearch] = useState('');
  const [inspectHistoryLog, setInspectHistoryLog] = useState<AiUsageLog | null>(null);

  // 10. Exports state
  const [exportAsmtId, setExportAsmtId] = useState(
    defaultExportTarget || assessments[0]?.id || 'bank_recent_100'
  );
  const [includeKey, setIncludeKey] = useState(preferences.defaultExportKey);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  useEffect(() => {
    if (defaultExportTarget) {
      setExportAsmtId(defaultExportTarget);
      setExportNotice(null);
      onClearDefaultExportTarget?.();
    }
  }, [defaultExportTarget, onClearDefaultExportTarget]);

  // 12. Profile & Preferences
  const [prefDraft, setPrefDraft] = useState<TeacherPreferences>(preferences);
  const [prefSavedMsg, setPrefSavedMsg] = useState<string | null>(null);

  // ============================================================================
  // 7. SUBMISSIONS & REVIEW / GRADING
  // ============================================================================
  if (activeTab === 'submissions') {
    const officialAttempts = attempts.filter(
      (a) => a.mode === 'official' && deptScopedCourseIdSet.has(a.courseId)
    );
    const activeSubCourseFilter =
      subFilterCourse === 'ALL' || deptScopedCourses.some((c) => c.id === subFilterCourse)
        ? subFilterCourse
        : 'ALL';
    const scopedSubAsmts =
      activeSubCourseFilter === 'ALL'
        ? assessments.filter((a) => deptScopedCourseIdSet.has(a.courseId))
        : assessments.filter((a) => a.courseId === activeSubCourseFilter);
    const activeSubAsmtId =
      subFilterAsmt === 'ALL' || scopedSubAsmts.some((a) => a.id === subFilterAsmt) ? subFilterAsmt : 'ALL';
    const subQuery = subSearch.trim().toLowerCase();

    const baseScopedSubs = officialAttempts.filter((a) => {
      const mCourse = activeSubCourseFilter === 'ALL' || a.courseId === activeSubCourseFilter;
      const mAsmt = activeSubAsmtId === 'ALL' || a.assessmentId === activeSubAsmtId;
      if (!mCourse || !mAsmt) return false;
      if (!subQuery) return true;
      const asmt = assessments.find((x) => x.id === a.assessmentId);
      const crs = courses.find((c) => c.id === a.courseId);
      const cDept = crs ? deptById.get(crs.departmentId) : undefined;
      return (
        a.studentName.toLowerCase().includes(subQuery) ||
        (a.studentEmail || '').toLowerCase().includes(subQuery) ||
        (asmt?.title || '').toLowerCase().includes(subQuery) ||
        (crs?.code || '').toLowerCase().includes(subQuery) ||
        (crs?.title || '').toLowerCase().includes(subQuery) ||
        (cDept?.code || '').toLowerCase().includes(subQuery) ||
        (cDept?.name || '').toLowerCase().includes(subQuery)
      );
    });

    const filteredSubs = baseScopedSubs.filter((a) => {
      const st = a.submissionStatus || 'graded';
      return subFilterStatus === 'ALL' || st === subFilterStatus;
    });

    const pendingCount = baseScopedSubs.filter((a) => a.submissionStatus === 'pending').length;
    const inProgressCount = baseScopedSubs.filter((a) => a.submissionStatus === 'in_progress').length;
    const submittedCount = baseScopedSubs.filter((a) => a.submissionStatus === 'submitted').length;
    const awaitingCount = baseScopedSubs.filter((a) => a.submissionStatus === 'awaiting_review').length;
    const terminatedCount = baseScopedSubs.filter(
      (a) => a.submissionStatus === 'terminated' || Boolean(a.terminatedByProctoring)
    ).length;
    const gradedCount = baseScopedSubs.filter(
      (a) => (a.submissionStatus || 'graded') === 'graded' && !a.terminatedByProctoring
    ).length;

    const selectedAttempt = filteredSubs.find((a) => a.id === selectedAttemptId) || filteredSubs[0] || null;
    const selectedAsmt = selectedAttempt
      ? assessments.find((x) => x.id === selectedAttempt.assessmentId)
      : null;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Submissions &amp; Grading Review</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Auto-grade objective questions, manually score short-answer or coding responses, release results, and reopen when policy allows.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={subSearch}
                onChange={(e) => setSubSearch(e.target.value)}
                placeholder="Search student or assessment..."
                className="h-9 pl-8 pr-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg w-48"
              />
            </div>
            {inferredAllowedDepts.length > 1 && (
              <select
                value={activeOpsDeptFilter}
                onChange={(e) => {
                  setOpsDeptFilter(e.target.value);
                  setSubFilterCourse('ALL');
                  setSubFilterAsmt('ALL');
                }}
                className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              >
                <option value="ALL">All Departments ({inferredAllowedDepts.length})</option>
                {inferredAllowedDepts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            )}
            <select
              value={activeSubCourseFilter}
              onChange={(e) => {
                setSubFilterCourse(e.target.value);
                setSubFilterAsmt('ALL');
              }}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Courses</option>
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
              value={activeSubAsmtId}
              onChange={(e) => setSubFilterAsmt(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Assessments</option>
              {scopedSubAsmts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
            <select
              value={subFilterStatus}
              onChange={(e) => setSubFilterStatus(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="in_progress">In Progress</option>
              <option value="submitted">Submitted</option>
              <option value="awaiting_review">Awaiting Review</option>
              <option value="terminated">Terminated (3 Warnings)</option>
              <option value="graded">Graded</option>
            </select>
          </div>
        </div>

        {/* Pipeline Status Overview */}
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
          {[
            { label: 'Pending', count: pendingCount },
            { label: 'In Progress', count: inProgressCount },
            { label: 'Submitted', count: submittedCount },
            { label: 'Awaiting Review', count: awaitingCount },
            { label: 'Terminated (3W)', count: terminatedCount },
            { label: 'Graded', count: gradedCount },
          ].map((stat) => (
            <div key={stat.label} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">{stat.label}</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-1">{stat.count}</div>
            </div>
          ))}
        </div>

        {gradeStatusMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200">
            {gradeStatusMsg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden h-fit">
            <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Student Submissions ({filteredSubs.length})</h3>
            </div>
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {filteredSubs.map((sub) => {
                const asmt = assessments.find((a) => a.id === sub.assessmentId);
                const subCrs = courses.find((c) => c.id === sub.courseId);
                const subDept = subCrs ? deptById.get(subCrs.departmentId) : undefined;
                return (
                  <div
                    key={sub.id}
                    onClick={() => {
                      setSelectedAttemptId(sub.id);
                      setGradeMarksInput(sub.awardedMarks ?? Math.round((sub.scorePercent / 100) * (asmt?.totalMarks ?? 20)));
                      setGradeFeedbackInput(sub.teacherFeedback || '');
                      setGradeStatusMsg(null);
                    }}
                    className={`p-4 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 text-xs ${
                      selectedAttempt?.id === sub.id ? 'bg-indigo-50/50' : ''
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-[#0F172A] dark:text-slate-100">{sub.studentName}</span>
                        {subDept && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-semibold text-[#475569] dark:text-slate-300">
                            {subDept.code}
                          </span>
                        )}
                      </div>
                      <div className="text-[#64748B] dark:text-slate-400">
                        {asmt?.title || 'Assessment'} · {formatUtcToLocal(sub.createdAt)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-slate-100">
                        {(() => {
                          const g = resolveGradeLabel(sub.scorePercent, university.gradeScale);
                          return g ? `${sub.scorePercent}% (${g})` : `${sub.scorePercent}%`;
                        })()}
                      </div>
                      <div
                        className={`font-semibold ${
                          sub.submissionStatus === 'terminated' || sub.terminatedByProctoring
                            ? 'text-red-700 dark:text-red-400'
                            : sub.submissionStatus === 'awaiting_review'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {sub.submissionStatus === 'terminated' || sub.terminatedByProctoring
                          ? `Terminated (${sub.warningCount ?? 3}/3)`
                          : sub.submissionStatus || 'graded'}
                      </div>
                    </div>
                  </div>
                );
              })}
              {filteredSubs.length === 0 && (
                <div className="p-8 text-center text-xs text-[#64748B] dark:text-slate-400">No submissions match the selected filters.</div>
              )}
            </div>
          </div>

          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4">
            {selectedAttempt ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E2E8F0] dark:border-slate-800 pb-3">
                  <div>
                    <div className="text-xs font-mono text-[#4F46E5] dark:text-indigo-400">
                      {selectedAttempt.submissionStatus || 'graded'} · Submitted {formatUtcToLocal(selectedAttempt.createdAt)}
                    </div>
                    <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {selectedAttempt.studentName} — {selectedAsmt?.title}
                    </h3>
                  </div>
                  <button
                    onClick={() => {
                      onAutoGradeAttempt(selectedAttempt.id);
                      setGradeStatusMsg('Auto-graded MCQs (exact) and Short Answer / Coding (conceptual rubric keywords).');
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg cursor-pointer"
                  >
                    Auto-Grade (MCQ + Rubric)
                  </button>
                </div>

                {/* Student Answers vs Keys */}
                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {(selectedAsmt?.questionIds || []).map((qid, idx) => {
                    const q = questions.find((x) => x.id === qid);
                    if (!q) return null;
                    const rawStudentAns = selectedAttempt.answers?.[qid] || '';
                    const studentAns = rawStudentAns.trim() || 'No recorded answer';
                    const evalRes = evaluateQuestionAnswer(q, rawStudentAns);
                    const savedDetail = selectedAttempt.questionGradingDetails?.[qid];
                    const maxPts = q.marks ?? 5;
                    const ratio = savedDetail ? savedDetail.scoreRatio : evalRes.scoreRatio;
                    const earnedPts = Math.round(ratio * maxPts * 2) / 2;
                    const band = ratio >= 0.75 ? 'correct' : ratio > 0 ? 'partial' : 'incorrect';
                    const answerColorClass =
                      band === 'correct'
                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                        : band === 'partial'
                        ? 'text-amber-700 dark:text-amber-400 font-semibold'
                        : 'text-red-600 dark:text-red-400 font-semibold';
                    const badgeClass =
                      band === 'correct'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300'
                        : band === 'partial'
                        ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/70 text-amber-700 dark:text-amber-300'
                        : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300';
                    return (
                      <div key={qid} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-xs space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                            Q{idx + 1} [{q.type.toUpperCase()} · {maxPts} pts]: {q.prompt}
                          </div>
                          <span className={`font-mono text-[10px] font-bold shrink-0 px-1.5 py-0.5 rounded border ${badgeClass}`}>
                            {earnedPts}/{maxPts} pts
                          </span>
                        </div>
                        <div>
                          <span className="font-semibold text-[#64748B] dark:text-slate-400">Student Answer: </span>
                          <span className={answerColorClass}>
                            {studentAns}
                          </span>
                        </div>
                        <div className="text-[#64748B] dark:text-slate-400">
                          <span className="font-semibold">Key / Rubric:</span> {q.correctAnswer}
                          {q.rubric ? ` · Rubric: ${q.rubric}` : ''}
                        </div>
                        {q.type !== 'mcq' && (
                          <div className="text-[11px] text-[#475569] dark:text-slate-300">
                            {evalRes.note}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Official Focus & Proctoring Event Log */}
                {(() => {
                  const attEvents = proctoringEvents.filter((e) => e.attemptId === selectedAttempt.id);
                  const isTerminated =
                    selectedAttempt.submissionStatus === 'terminated' ||
                    Boolean(selectedAttempt.terminatedByProctoring);
                  if (attEvents.length === 0 && !isTerminated) return null;
                  return (
                    <div
                      className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                        isTerminated
                          ? 'bg-red-50 dark:bg-red-950/45 border-red-200 dark:border-red-800/70 text-red-900 dark:text-red-200'
                          : 'bg-amber-50 dark:bg-amber-950/45 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
                      }`}
                    >
                      <div className="font-bold">
                        {isTerminated
                          ? `Terminated After 3 Critical Warnings — Locked (Use feedback or "Allow Another Attempt" below)`
                          : `Official Focus & Proctoring Log (${attEvents.length} event${attEvents.length === 1 ? '' : 's'})`}
                      </div>
                      {selectedAttempt.autoSubmittedReason && (
                        <div className="text-[11px]">{selectedAttempt.autoSubmittedReason}</div>
                      )}
                      {attEvents.length > 0 && (
                        <div className="space-y-1 max-h-28 overflow-y-auto text-[11px]">
                          {attEvents.map((ev) => (
                            <div key={ev.id} className="font-mono">
                              [{ev.timestamp}] {ev.eventType.replace(/_/g, ' ')} ({ev.policyAction}) — {ev.details}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Manual Grade + Feedback + Policy-Gated Reopen */}
                <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                        Total Marks (out of {selectedAsmt?.totalMarks ?? 20})
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={selectedAsmt?.totalMarks ?? 100}
                        value={gradeMarksInput}
                        onChange={(e) => setGradeMarksInput(Number(e.target.value))}
                        className="w-full h-9 px-3 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        disabled={!selectedAsmt?.allowReopen}
                        onClick={() => {
                          onReopenAttempt(selectedAttempt.id);
                          setGradeStatusMsg('Reopened attempt for student revision per assessment policy.');
                        }}
                        className="w-full h-9 px-3 font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                        title={
                          selectedAsmt?.allowReopen
                            ? 'Return submission to student'
                            : 'Locked by closed-book exam policy'
                        }
                      >
                        {selectedAsmt?.allowReopen ? 'Return / Reopen Attempt' : 'Reopen Disabled by Policy'}
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Instructor grading feedback & comments..."
                    value={gradeFeedbackInput}
                    onChange={(e) => setGradeFeedbackInput(e.target.value)}
                    className="w-full p-2.5 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        onSaveManualGrade(selectedAttempt.id, gradeMarksInput, gradeFeedbackInput, false);
                        setGradeStatusMsg('Saved marks & feedback.');
                      }}
                      className="flex-1 py-2 font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      Save Grade
                    </button>
                    <button
                      onClick={() => {
                        onSaveManualGrade(selectedAttempt.id, gradeMarksInput, gradeFeedbackInput, true);
                        setGradeStatusMsg('Finalized grade & released assessment results to students.');
                      }}
                      className="flex-1 py-2 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                    >
                      Finalize &amp; Release Results
                    </button>
                  </div>

                  {/* Exceptional Official Reassessment Authorization (Section 17) */}
                  {onAuthorizeReassessment &&
                    selectedAsmt &&
                    selectedAttempt.submissionStatus !== 'in_progress' && (
                      <div className="mt-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-2">
                        <div className="font-bold text-[#0F172A] dark:text-slate-100">
                          Exceptional Official Reassessment Authorization
                        </div>
                        <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                          Official assessments permit 1 attempt by default. Only issue an exceptional reassessment grant with a documented reason (e.g. verified outage or medical accommodation).
                        </p>
                        {reassessmentAuthorizations
                          .filter(
                            (r) =>
                              r.assessmentId === selectedAsmt.id &&
                              r.studentUid === selectedAttempt.studentUid
                          )
                          .map((r) => (
                            <div
                              key={r.id}
                              className="p-2 rounded bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 text-[11px] flex items-center justify-between gap-2"
                            >
                              <span>
                                <strong>{r.consumed ? 'Used' : 'Active Grant'}:</strong> {r.reason}
                              </span>
                              <span className="font-mono text-[#64748B] dark:text-slate-400 shrink-0">{formatUtcToLocal(r.createdAt)}</span>
                            </div>
                          ))}
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={reassessReason}
                            onChange={(e) => setReassessReason(e.target.value)}
                            placeholder="Mandatory audit reason (e.g. Verified campus power interruption)"
                            className="flex-1 h-8 px-2.5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                          />
                          <button
                            type="button"
                            disabled={!reassessReason.trim()}
                            onClick={() => {
                              if (!reassessReason.trim()) return;
                              onAuthorizeReassessment(
                                selectedAsmt.id,
                                selectedAttempt.studentUid,
                                selectedAttempt.studentName,
                                reassessReason.trim()
                              );
                              setReassessReason('');
                              setGradeStatusMsg(
                                `Authorized exceptional reassessment for ${selectedAttempt.studentName} (logged in audit trail).`
                              );
                            }}
                            className="h-8 px-3 font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-40 rounded-lg cursor-pointer shrink-0"
                          >
                            Allow Another Attempt
                          </button>
                        </div>
                      </div>
                    )}
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-xs text-[#64748B] dark:text-slate-400">Select a submission to review and grade.</div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 8. RESULTS, REPORTS & MODULE PRACTICE ANALYTICS (STRICT MODE ISOLATION)
  // ============================================================================
  if (activeTab === 'reports') {
    const searchNorm = reportSearch.trim().toLowerCase();

    if (reportMode === 'practice') {
      const assignedCourseIds = new Set(courses.map((c) => c.id));
      const allPracticeAttempts = attempts.filter(
        (a) => a.mode === 'practice' && assignedCourseIds.has(a.courseId)
      );
      const semesters = Array.from(new Set(courses.map((c) => `${c.semester} · ${c.session}`)));
      const semesterScopedCourses = courses.filter(
        (c) => practiceSemesterFilter === 'ALL' || `${c.semester} · ${c.session}` === practiceSemesterFilter
      );
      const validPracticeCourseFilter =
        reportCourseFilter === 'ALL' || semesterScopedCourses.some((c) => c.id === reportCourseFilter)
          ? reportCourseFilter
          : 'ALL';
      const matchingCourses = semesterScopedCourses.filter(
        (c) => validPracticeCourseFilter === 'ALL' || c.id === validPracticeCourseFilter
      );
      const matchingCourseIds = new Set(matchingCourses.map((c) => c.id));
      const courseScopedModules = modules
        .filter((m) => matchingCourseIds.has(m.courseId))
        .sort((a, b) => a.orderIndex - b.orderIndex);
      const validPracticeModuleFilter =
        practiceModuleFilter === 'ALL' || courseScopedModules.some((m) => m.id === practiceModuleFilter)
          ? practiceModuleFilter
          : 'ALL';

      const filteredModules = courseScopedModules.filter((m) => {
        if (validPracticeModuleFilter !== 'ALL' && m.id !== validPracticeModuleFilter) return false;
        if (!searchNorm) return true;
        const crs = courses.find((c) => c.id === m.courseId);
        return (
          m.title.toLowerCase().includes(searchNorm) ||
          m.description.toLowerCase().includes(searchNorm) ||
          (crs?.code || '').toLowerCase().includes(searchNorm) ||
          (crs?.title || '').toLowerCase().includes(searchNorm)
        );
      });
      const filteredModIds = new Set(filteredModules.map((m) => m.id));

      const scopedPracticeAttempts = allPracticeAttempts.filter((a) => {
        if (!matchingCourseIds.has(a.courseId)) return false;
        if (validPracticeModuleFilter !== 'ALL' && a.moduleId !== validPracticeModuleFilter) return false;
        if (searchNorm && a.moduleId && !filteredModIds.has(a.moduleId)) {
          return a.studentName.toLowerCase().includes(searchNorm);
        }
        return true;
      });
      const totalPracticeAttempts = scopedPracticeAttempts.length;
      const uniqueParticipants = new Set(scopedPracticeAttempts.map((a) => a.studentUid)).size;
      const meanPracticeScore =
        totalPracticeAttempts > 0
          ? Math.round(scopedPracticeAttempts.reduce((s, a) => s + a.scorePercent, 0) / totalPracticeAttempts)
          : 0;
      const pendingReviewTotal = scopedPracticeAttempts.reduce(
        (s, a) => s + (a.pendingReviewCount || 0),
        0
      );

      const moduleAnalytics = filteredModules.map((mod) => {
        const crs = courses.find((c) => c.id === mod.courseId);
        const modAtts = scopedPracticeAttempts.filter((a) => a.moduleId === mod.id);
        const participants = Array.from(new Set(modAtts.map((a) => a.studentUid)));
        const byStudent = participants.map((uid) => {
          const sAtts = modAtts.filter((a) => a.studentUid === uid);
          const best = Math.max(...sAtts.map((x) => x.scorePercent));
          const latest = sAtts[0]?.scorePercent ?? 0;
          const name = sAtts[0]?.studentName || uid;
          return { uid, name, best, latest, count: sAtts.length };
        });
        const masteredCount = byStudent.filter((s) => s.best >= mod.passThreshold).length;
        const masteryRate =
          participants.length > 0 ? Math.round((masteredCount / participants.length) * 100) : 0;
        const modAvg =
          modAtts.length > 0
            ? Math.round(modAtts.reduce((s, a) => s + a.scorePercent, 0) / modAtts.length)
            : 0;
        const bestAvg =
          byStudent.length > 0
            ? Math.round(byStudent.reduce((s, x) => s + x.best, 0) / byStudent.length)
            : 0;
        const latestAvg =
          byStudent.length > 0
            ? Math.round(byStudent.reduce((s, x) => s + x.latest, 0) / byStudent.length)
            : 0;
        const needsImprovement = byStudent.filter((s) => s.latest < mod.passThreshold);
        const modPendingReview = modAtts.reduce((s, a) => s + (a.pendingReviewCount || 0), 0);

        return {
          mod,
          crs,
          enrolled: crs?.studentCount ?? 0,
          attemptCount: modAtts.length,
          uniqueCount: participants.length,
          avgScore: modAvg,
          bestAvg,
          latestAvg,
          masteredCount,
          masteryRate,
          needsImprovement,
          modPendingReview,
        };
      });

      const missedPracticeItems = questions
        .filter(
          (q) =>
            matchingCourseIds.has(q.courseId) &&
            (q.poolScope === 'practice' || q.poolScope === 'both' || !q.poolScope) &&
            (validPracticeModuleFilter === 'ALL' || q.moduleId === validPracticeModuleFilter) &&
            (!searchNorm ||
              q.prompt.toLowerCase().includes(searchNorm) ||
              (q.topic || '').toLowerCase().includes(searchNorm))
        )
        .map((q) => {
          const seenIn = scopedPracticeAttempts.filter((a) => a.answers && a.answers[q.id] !== undefined);
          if (seenIn.length === 0) return null;
          const misses = seenIn.filter(
            (a) => (a.answers?.[q.id] || '').trim().toLowerCase() !== q.correctAnswer.trim().toLowerCase()
          ).length;
          return {
            q,
            attempts: seenIn.length,
            missRate: Math.round((misses / seenIn.length) * 100),
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .sort((a, b) => b.missRate - a.missRate);

      const courseStudents = users.filter(
        (u) =>
          u.role === 'student' &&
          u.universityId === university.id &&
          courses.some((c) => matchingCourseIds.has(c.id) && (u.assignedCourseIds?.includes(c.id) ?? true)) &&
          (!searchNorm ||
            u.displayName.toLowerCase().includes(searchNorm) ||
            (u.academicId || '').toLowerCase().includes(searchNorm) ||
            u.email.toLowerCase().includes(searchNorm))
      );
      const selectedStudent = courseStudents.find((s) => s.uid === drillStudentUid) || courseStudents[0];
      const selectedStudentPractice = selectedStudent
        ? scopedPracticeAttempts.filter((a) => a.studentUid === selectedStudent.uid)
        : [];

      return (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Module Practice Analytics</h1>
              <p className="text-sm text-[#64748B] dark:text-slate-400">
                Self-practice mastery tracking isolated strictly from Official Assessments. Every student practice attempt updates module mastery and topic diagnostics here.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs self-start">
              <button
                onClick={() => setReportMode('official')}
                className="px-3 py-1.5 font-semibold rounded-md text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
              >
                Official Assessment Reports
              </button>
              <button
                onClick={() => setReportMode('practice')}
                className="px-3 py-1.5 font-semibold rounded-md bg-white dark:bg-slate-900 text-[#4F46E5] dark:text-indigo-400 shadow-sm cursor-pointer"
              >
                Module Practice Analytics
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={reportSearch}
                onChange={(e) => setReportSearch(e.target.value)}
                placeholder="Search module, topic, or student..."
                className="w-full h-9 pl-8 pr-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <select
              value={practiceSemesterFilter}
              onChange={(e) => {
                setPracticeSemesterFilter(e.target.value);
                setReportCourseFilter('ALL');
                setPracticeModuleFilter('ALL');
              }}
              className="h-9 px-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Semesters / Sessions</option>
              {semesters.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={validPracticeCourseFilter}
              onChange={(e) => {
                setReportCourseFilter(e.target.value);
                setPracticeModuleFilter('ALL');
              }}
              className="h-9 px-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Assigned Courses ({semesterScopedCourses.length})</option>
              {semesterScopedCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.title}
                </option>
              ))}
            </select>
            <select
              value={validPracticeModuleFilter}
              onChange={(e) => setPracticeModuleFilter(e.target.value)}
              className="h-9 px-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Modules ({courseScopedModules.length})</option>
              {courseScopedModules.map((m) => (
                <option key={m.id} value={m.id}>
                  M{m.orderIndex}: {m.title}
                </option>
              ))}
            </select>
            <button
              onClick={() =>
                exportRowsToCsv(
                  'module-practice-analytics.csv',
                  ['Course', 'Module', 'Enrolled', 'Attempts', 'UniqueStudents', 'AvgScore%', 'MasteryCount', 'MasteryRate%'],
                  moduleAnalytics.map((r) => [
                    r.crs?.code || r.mod.courseId,
                    `M${r.mod.orderIndex}: ${r.mod.title}`,
                    r.enrolled,
                    r.attemptCount,
                    r.uniqueCount,
                    r.avgScore,
                    r.masteredCount,
                    r.masteryRate,
                  ]),
                  { universityName: university.name, reportTitle: 'Module Practice Analytics Report' }
                )
              }
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV (.csv)</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Practice Quiz Attempts</div>
              <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
                {totalPracticeAttempts}
              </div>
              <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-1">SELF_PRACTICE records only</div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Unique Students Attempting</div>
              <div className="text-3xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-2">
                {uniqueParticipants}
              </div>
              <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-1">Across {filteredModules.length} module(s)</div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Mean Practice Score</div>
              <div className="text-3xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-2">
                {meanPracticeScore}%
              </div>
              <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-1">n = {totalPracticeAttempts} attempt(s)</div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
              <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Pending Instructor Review</div>
              <div className="text-3xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-2">
                {pendingReviewTotal}
              </div>
              <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-1">Uncertain subjective responses</div>
            </div>
          </div>

          {/* Per-Module Mastery & Score Distribution Table */}
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">
                Per-Module Practice Mastery &amp; Engagement
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Module</th>
                    <th className="py-3 px-4 font-semibold text-right">Enrolled</th>
                    <th className="py-3 px-4 font-semibold text-right">Attempts (n)</th>
                    <th className="py-3 px-4 font-semibold text-right">Unique Students</th>
                    <th className="py-3 px-4 font-semibold text-right">Mean / Latest / Best</th>
                    <th className="py-3 px-4 font-semibold text-right">&ge; 75% Mastery</th>
                    <th className="py-3 px-4 font-semibold">Needs Improvement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                  {moduleAnalytics.map((r) => (
                    <tr key={r.mod.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                          {r.crs?.code} · M{r.mod.orderIndex}: {r.mod.title}
                        </div>
                        <div className="text-[11px] text-[#64748B] dark:text-slate-400">
                          Threshold {r.mod.passThreshold}% · {r.modPendingReview} pending review
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{r.enrolled}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{r.attemptCount}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{r.uniqueCount}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {r.avgScore}% / {r.latestAvg}% / {r.bestAvg}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                        {r.masteredCount} ({r.masteryRate}%)
                      </td>
                      <td className="py-3 px-4 text-xs text-[#64748B] dark:text-slate-400">
                        {r.needsImprovement.length > 0
                          ? r.needsImprovement.map((s) => `${s.name} (${s.latest}%)`).join(', ')
                          : 'None'}
                      </td>
                    </tr>
                  ))}
                  {moduleAnalytics.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-[#64748B] dark:text-slate-400">
                        No modules match the selected filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Frequently Missed Practice Questions */}
            <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800">
                <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">
                  Frequently Missed Practice Topics &amp; Items
                </h3>
              </div>
              <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-xs">
                {missedPracticeItems.map(({ q, attempts: cnt, missRate }) => (
                  <div key={q.id} className="p-4 flex items-start justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100">{q.prompt}</div>
                      <div className="text-[#64748B] dark:text-slate-400 mt-0.5">
                        Topic: {q.topic || 'General'} · {cnt} practice response(s)
                      </div>
                    </div>
                    <span
                      className={`font-mono font-bold tabular-nums shrink-0 ${
                        missRate >= 50 ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {missRate}% missed
                    </span>
                  </div>
                ))}
                {missedPracticeItems.length === 0 && (
                  <div className="p-6 text-center text-[#64748B] dark:text-slate-400">
                    Topic miss diagnostics populate automatically as students attempt module practice quizzes.
                  </div>
                )}
              </div>
            </div>

            {/* Scoped Student Practice Drilldown (SELF_PRACTICE ONLY) */}
            <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">
                    Student Practice Drilldown (Course-Scoped)
                  </h3>
                  <div className="text-xs text-[#64748B] dark:text-slate-400">
                    Shows Self-Practice module attempts only — Official assessment marks are strictly excluded.
                  </div>
                </div>
                <select
                  value={selectedStudent?.uid || ''}
                  onChange={(e) => setDrillStudentUid(e.target.value)}
                  className="h-9 px-2.5 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                >
                  {courseStudents.map((st) => (
                    <option key={st.uid} value={st.uid}>
                      {st.displayName} ({st.academicId || st.email})
                    </option>
                  ))}
                </select>
              </div>

              <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-xs">
                {selectedStudentPractice.map((att) => {
                  const mod = modules.find((m) => m.id === att.moduleId);
                  return (
                    <div key={att.id} className="p-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                          {mod ? `M${mod.orderIndex}: ${mod.title}` : att.moduleId} · Attempt #{att.attemptNumber || 1}
                        </div>
                        <div className="text-[#64748B] dark:text-slate-400 font-mono">
                          {formatUtcToLocal(att.createdAt)} · {att.correctCount}/{att.totalQuestions} objective matches
                          {att.pendingReviewCount ? ` · ${att.pendingReviewCount} pending review` : ''}
                        </div>
                      </div>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          att.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {att.scorePercent}%
                      </span>
                    </div>
                  );
                })}
                {selectedStudentPractice.length === 0 && (
                  <div className="p-6 text-center text-[#64748B] dark:text-slate-400">
                    No Self-Practice attempts recorded for {selectedStudent?.displayName || 'this student'} under current filters.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      );
    }

    // STRICTLY OFFICIAL ASSESSMENT REPORTS (excludes mode === 'practice')
    const activeReportCourseFilter =
      reportCourseFilter === 'ALL' || deptScopedCourses.some((c) => c.id === reportCourseFilter)
        ? reportCourseFilter
        : 'ALL';
    const scopedCourses =
      activeReportCourseFilter === 'ALL'
        ? deptScopedCourses
        : deptScopedCourses.filter((c) => c.id === activeReportCourseFilter);
    const scopedCourseIdSet = new Set(scopedCourses.map((c) => c.id));
    const courseFilteredAssessments = assessments.filter((a) => scopedCourseIdSet.has(a.courseId));
    const activeReportAsmtFilter =
      reportAsmtFilter === 'ALL' || courseFilteredAssessments.some((a) => a.id === reportAsmtFilter)
        ? reportAsmtFilter
        : 'ALL';

    const officialAttemptsAll = attempts.filter((a) => a.mode === 'official');
    const visibleAssessments = courseFilteredAssessments.filter((a) => {
      if (activeReportAsmtFilter !== 'ALL' && a.id !== activeReportAsmtFilter) return false;
      if (!searchNorm) return true;
      const crs = courses.find((c) => c.id === a.courseId);
      const cDept = crs ? deptById.get(crs.departmentId) : undefined;
      const hasMatchingStudent = officialAttemptsAll.some(
        (att) => att.assessmentId === a.id && att.studentName.toLowerCase().includes(searchNorm)
      );
      return (
        a.title.toLowerCase().includes(searchNorm) ||
        (crs?.code || '').toLowerCase().includes(searchNorm) ||
        (crs?.title || '').toLowerCase().includes(searchNorm) ||
        (cDept?.code || '').toLowerCase().includes(searchNorm) ||
        (cDept?.name || '').toLowerCase().includes(searchNorm) ||
        hasMatchingStudent
      );
    });

    const visibleAttempts = officialAttemptsAll.filter((a) => {
      if (!scopedCourseIdSet.has(a.courseId)) return false;
      if (activeReportAsmtFilter !== 'ALL' && a.assessmentId !== activeReportAsmtFilter) return false;
      if (!searchNorm) return true;
      const crs = courses.find((c) => c.id === a.courseId);
      const cDept = crs ? deptById.get(crs.departmentId) : undefined;
      const asmt = assessments.find((x) => x.id === a.assessmentId);
      return (
        a.studentName.toLowerCase().includes(searchNorm) ||
        (a.studentEmail || '').toLowerCase().includes(searchNorm) ||
        (crs?.code || '').toLowerCase().includes(searchNorm) ||
        (crs?.title || '').toLowerCase().includes(searchNorm) ||
        (cDept?.code || '').toLowerCase().includes(searchNorm) ||
        (cDept?.name || '').toLowerCase().includes(searchNorm) ||
        (asmt?.title || '').toLowerCase().includes(searchNorm)
      );
    });

    const avgScore =
      visibleAttempts.length > 0
        ? Math.round(visibleAttempts.reduce((s, a) => s + a.scorePercent, 0) / visibleAttempts.length)
        : 0;
    const passRate =
      visibleAttempts.length > 0
        ? Math.round((visibleAttempts.filter((a) => a.passed).length / visibleAttempts.length) * 100)
        : 0;

    // Statistics for Each Assessment (Per-Assessment Table matching Image 2)
    const formatAssessmentTypeLabel = (a: Assessment) => {
      if (a.assessmentType) {
        return a.assessmentType.charAt(0).toUpperCase() + a.assessmentType.slice(1);
      }
      const lower = a.title.toLowerCase();
      if (lower.includes('midterm')) return 'Midterm';
      if (lower.includes('final')) return 'Final';
      if (lower.includes('assignment')) return 'Assignment';
      return 'Quiz';
    };

    const assessmentStatsRows = visibleAssessments.map((asmt) => {
      const crs = courses.find((c) => c.id === asmt.courseId);
      const asmtAttempts = visibleAttempts.filter((a) => a.assessmentId === asmt.id);
      const enrolledStudentsCount = users.filter(
        (u) =>
          u.role === 'student' &&
          u.universityId === university.id &&
          (u.assignedCourseIds?.includes(asmt.courseId) ?? true)
      ).length;
      const totalExpected = Math.max(enrolledStudentsCount, crs?.studentCount || 0, asmtAttempts.length);
      const scores = asmtAttempts.map((a) => a.scorePercent);
      const avgVal =
        scores.length > 0 ? Number((scores.reduce((s, v) => s + v, 0) / scores.length).toFixed(1)) : 0;
      const highestVal = scores.length > 0 ? Math.max(...scores) : 0;
      const lowestVal = scores.length > 0 ? Math.min(...scores) : 0;
      const passVal =
        asmtAttempts.length > 0
          ? Number(((asmtAttempts.filter((a) => a.passed).length / asmtAttempts.length) * 100).toFixed(1))
          : 0;

      return {
        asmt,
        courseCode: crs?.code || asmt.courseId,
        courseTitle: crs?.title || '',
        deptCode: (crs ? deptById.get(crs.departmentId)?.code : undefined) || '',
        typeLabel: formatAssessmentTypeLabel(asmt),
        submissionCount: asmtAttempts.length,
        totalExpected,
        avgVal,
        highestVal,
        lowestVal,
        passVal,
        attempts: asmtAttempts,
      };
    });

    const resolveRollNo = (studentUid: string, studentEmail?: string) => {
      const stu = users.find((u) => u.uid === studentUid || (studentEmail && u.email === studentEmail));
      return stu?.academicId || '—';
    };

    const exportSingleAssessmentCsv = (row: (typeof assessmentStatsRows)[number]) => {
      const file = `${row.courseCode.toLowerCase()}-${row.asmt.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-stats.csv`;
      exportRowsToCsv(
        file,
        ['Assessment', 'Course', 'Type', 'Student Name', 'Roll No', 'Email', 'ScorePercent', 'AwardedMarks', 'TotalMarks', 'Passed', 'Status', 'Date'],
        row.attempts.length > 0
          ? row.attempts.map((a) => [
              row.asmt.title,
              row.courseCode,
              row.typeLabel,
              a.studentName,
              resolveRollNo(a.studentUid, a.studentEmail),
              a.studentEmail || '',
              a.scorePercent,
              a.awardedMarks ?? '',
              a.totalMarks ?? row.asmt.totalMarks ?? 20,
              a.passed ? 'Pass' : 'Fail',
              a.submissionStatus || 'graded',
              a.createdAt,
            ])
          : [[row.asmt.title, row.courseCode, row.typeLabel, 'No submissions yet', '—', '', row.avgVal, '', row.asmt.totalMarks ?? 20, `${row.passVal}%`, row.asmt.status, row.asmt.dueDate]],
        {
          universityName: university.name,
          reportTitle: `${row.asmt.title} (${row.courseCode}) — Assessment Statistics`,
          includeStudentFields: true,
        }
      );
      onShowToast?.(`Exported CSV report for "${row.asmt.title}".`, 'success', 'CSV Exported');
    };

    const exportSingleAssessmentPdf = (row: (typeof assessmentStatsRows)[number]) => {
      const file = exportStructuredReportPdf({
        institutionName: `${university.name} (${university.code})`,
        reportTitle: `${row.asmt.title} — Assessment Report`,
        subtitle: `${row.courseCode} ${row.courseTitle} · Type: ${row.typeLabel}`,
        metaRight: [
          `Generated: ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
          `Submissions: ${row.submissionCount} / ${row.totalExpected}`,
          `Due Date: ${row.asmt.dueDate}`,
        ],
        summaryCards: [
          { label: 'Average Score', value: `${row.avgVal}%`, sublabel: `${row.submissionCount} submission(s)` },
          { label: 'Highest Score', value: `${row.highestVal}%`, sublabel: 'Top cohort score' },
          { label: 'Lowest Score', value: `${row.lowestVal}%`, sublabel: 'Floor score' },
          { label: 'Pass Rate', value: `${row.passVal}%`, sublabel: 'Official threshold' },
        ],
        sectionTitle: 'Student Submission Breakdown (Student Name & Roll No)',
        columns: hasUniversityGradeScale(university.gradeScale)
          ? ['Student Name', 'Roll No', 'Status', 'Marks', 'Score %', 'Grade', 'Outcome', 'Submitted At']
          : ['Student Name', 'Roll No', 'Status', 'Marks', 'Score %', 'Outcome', 'Submitted At'],
        rows:
          row.attempts.length > 0
            ? row.attempts.map((a) => {
                const base = [
                  a.studentName,
                  resolveRollNo(a.studentUid, a.studentEmail),
                  a.submissionStatus || 'graded',
                  `${a.awardedMarks ?? Math.round((a.scorePercent / 100) * (a.totalMarks ?? row.asmt.totalMarks ?? 20))}/${a.totalMarks ?? row.asmt.totalMarks ?? 20}`,
                  `${a.scorePercent}%`,
                ];
                if (hasUniversityGradeScale(university.gradeScale)) {
                  base.push(resolveGradeLabel(a.scorePercent, university.gradeScale) || '—');
                }
                base.push(a.passed ? 'Passed' : 'Below Pass', a.createdAt);
                return base;
              })
            : [
                hasUniversityGradeScale(university.gradeScale)
                  ? ['No official submissions recorded yet', '—', row.asmt.status, '0/0', '0%', '—', 'Pending', row.asmt.dueDate]
                  : ['No official submissions recorded yet', '—', row.asmt.status, '0/0', '0%', 'Pending', row.asmt.dueDate],
              ],
        calloutTitle: 'Faculty Assessment Summary:',
        calloutText: `${row.submissionCount} of ${row.totalExpected} enrolled students submitted with an average score of ${row.avgVal}% and ${row.passVal}% pass rate.`,
        filename: `${row.courseCode.toLowerCase()}-${row.asmt.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-report.pdf`,
      });
      onShowToast?.(`Saved PDF report (${file}).`, 'success', 'PDF Exported');
    };

    // Results & Academic Report Generator (Cascading Course Scope -> Target Item)
    const genScopeCourses =
      reportGenCourseScope === 'ALL' ? courses : courses.filter((c) => c.id === reportGenCourseScope);
    const genScopeCourseIds = new Set(genScopeCourses.map((c) => c.id));
    const genScopedAssessments = assessments.filter((a) => genScopeCourseIds.has(a.courseId));
    const genScopedStudents = users.filter(
      (u) =>
        u.role === 'student' &&
        u.universityId === university.id &&
        genScopeCourses.some((c) => u.assignedCourseIds?.includes(c.id) ?? true)
    );

    const activeGenTargetId =
      reportGenTargetId === 'ALL'
        ? 'ALL'
        : reportGenType === 'assessment'
          ? genScopedAssessments.some((a) => a.id === reportGenTargetId)
            ? reportGenTargetId
            : 'ALL'
          : reportGenType === 'course'
            ? genScopeCourses.some((c) => c.id === reportGenTargetId)
              ? reportGenTargetId
              : 'ALL'
            : genScopedStudents.some((s) => s.uid === reportGenTargetId)
              ? reportGenTargetId
              : 'ALL';

    const buildGeneratorReport = () => {
      const genAttempts = officialAttemptsAll.filter((a) => {
        if (!genScopeCourseIds.has(a.courseId)) return false;
        if (reportGenType === 'assessment' && activeGenTargetId !== 'ALL' && a.assessmentId !== activeGenTargetId) return false;
        if (reportGenType === 'course' && activeGenTargetId !== 'ALL' && a.courseId !== activeGenTargetId) return false;
        if (reportGenType === 'student' && activeGenTargetId !== 'ALL' && a.studentUid !== activeGenTargetId) return false;
        return true;
      });
      const genAvg =
        genAttempts.length > 0
          ? Number((genAttempts.reduce((s, a) => s + a.scorePercent, 0) / genAttempts.length).toFixed(1))
          : 0;
      const genHighest = genAttempts.length > 0 ? Math.max(...genAttempts.map((a) => a.scorePercent)) : 0;
      const genLowest = genAttempts.length > 0 ? Math.min(...genAttempts.map((a) => a.scorePercent)) : 0;
      const genPass =
        genAttempts.length > 0
          ? Number(((genAttempts.filter((a) => a.passed).length / genAttempts.length) * 100).toFixed(1))
          : 0;

      if (reportGenType === 'course') {
        const showGradeCol = hasUniversityGradeScale(university.gradeScale);
        const targetCourses =
          activeGenTargetId === 'ALL' ? genScopeCourses : genScopeCourses.filter((c) => c.id === activeGenTargetId);
        const rows = targetCourses.map((c) => {
          const cAtts = genAttempts.filter((a) => a.courseId === c.id);
          const cAvg =
            cAtts.length > 0 ? Number((cAtts.reduce((s, a) => s + a.scorePercent, 0) / cAtts.length).toFixed(1)) : 0;
          const cHigh = cAtts.length > 0 ? Math.max(...cAtts.map((a) => a.scorePercent)) : 0;
          const cLow = cAtts.length > 0 ? Math.min(...cAtts.map((a) => a.scorePercent)) : 0;
          const cPass =
            cAtts.length > 0 ? Number(((cAtts.filter((a) => a.passed).length / cAtts.length) * 100).toFixed(1)) : 0;
          const base = [c.code, c.title, c.semester, cAtts.length, `${cAvg}%`];
          if (showGradeCol) {
            base.push(cAtts.length > 0 ? resolveGradeLabel(cAvg, university.gradeScale) || '—' : '—');
          }
          base.push(`${cHigh}%`, `${cLow}%`, `${cPass}%`);
          return base;
        });
        return {
          title:
            activeGenTargetId === 'ALL'
              ? 'Comprehensive Course Performance Report'
              : `${targetCourses[0]?.code || 'Course'} — Course Performance Report`,
          subtitle: `Faculty Course Report · ${targetCourses.length} course(s) analyzed`,
          typeLabel: 'Course Report',
          summaryCards: [
            { label: 'Courses', value: String(targetCourses.length), sublabel: 'In Scope' },
            { label: 'Avg Score', value: `${genAvg}%`, sublabel: `${genAttempts.length} submissions` },
            { label: 'Highest / Lowest', value: `${genHighest}% / ${genLowest}%`, sublabel: 'Score Range' },
            { label: 'Pass Rate', value: `${genPass}%`, sublabel: 'Official cohort' },
          ],
          columns: showGradeCol
            ? ['Code', 'Course Title', 'Term', 'Submissions', 'Avg Score', 'Avg Grade', 'Highest', 'Lowest', 'Pass Rate']
            : ['Code', 'Course Title', 'Term', 'Submissions', 'Avg Score', 'Highest', 'Lowest', 'Pass Rate'],
          rows,
          filenameBase: 'faculty-course-report',
        };
      }

      if (reportGenType === 'student') {
        const showGradeCol = hasUniversityGradeScale(university.gradeScale);
        const targetStudents =
          activeGenTargetId === 'ALL' ? genScopedStudents : genScopedStudents.filter((s) => s.uid === activeGenTargetId);
        const rows = targetStudents.map((st) => {
          const sAtts = genAttempts.filter((a) => a.studentUid === st.uid);
          const sAvg =
            sAtts.length > 0 ? Number((sAtts.reduce((s, a) => s + a.scorePercent, 0) / sAtts.length).toFixed(1)) : 0;
          const sHigh = sAtts.length > 0 ? Math.max(...sAtts.map((a) => a.scorePercent)) : 0;
          const sPass =
            sAtts.length > 0 ? Number(((sAtts.filter((a) => a.passed).length / sAtts.length) * 100).toFixed(1)) : 0;
          const base = [
            st.displayName,
            st.academicId || '—',
            st.email,
            sAtts.length,
            `${sAvg}%`,
          ];
          if (showGradeCol) {
            base.push(sAtts.length > 0 ? resolveGradeLabel(sAvg, university.gradeScale) || '—' : '—');
          }
          base.push(`${sHigh}%`, `${sPass}%`, sAtts[0]?.createdAt || '—');
          return base;
        });
        return {
          title:
            activeGenTargetId === 'ALL'
              ? 'Individual Student Cohort Report'
              : `${targetStudents[0]?.displayName || 'Student'} — Individual Academic Report`,
          subtitle: `Faculty Student Attainment Report · ${targetStudents.length} student(s)`,
          typeLabel: 'Individual Student Report',
          summaryCards: [
            { label: 'Students', value: String(targetStudents.length), sublabel: 'In Scope' },
            { label: 'Mean Score', value: `${genAvg}%`, sublabel: `${genAttempts.length} attempt(s)` },
            { label: 'Highest Score', value: `${genHighest}%`, sublabel: 'Peak result' },
            { label: 'Pass Rate', value: `${genPass}%`, sublabel: 'Threshold >= 75%' },
          ],
          columns: showGradeCol
            ? ['Student Name', 'Roll No', 'Email', 'Taken', 'Average', 'Grade', 'Best Score', 'Pass Rate', 'Latest']
            : ['Student Name', 'Roll No', 'Email', 'Taken', 'Average', 'Best Score', 'Pass Rate', 'Latest'],
          rows,
          filenameBase: 'faculty-individual-student-report',
        };
      }

      // Assessment Report (Default)
      const showAsmtGradeCol = hasUniversityGradeScale(university.gradeScale);
      const targetAsmts =
        activeGenTargetId === 'ALL'
          ? genScopedAssessments
          : genScopedAssessments.filter((a) => a.id === activeGenTargetId);
      const rows = targetAsmts.map((asmt) => {
        const crs = courses.find((c) => c.id === asmt.courseId);
        const aAtts = genAttempts.filter((a) => a.assessmentId === asmt.id);
        const aAvg =
          aAtts.length > 0 ? Number((aAtts.reduce((s, a) => s + a.scorePercent, 0) / aAtts.length).toFixed(1)) : 0;
        const aHigh = aAtts.length > 0 ? Math.max(...aAtts.map((a) => a.scorePercent)) : 0;
        const aLow = aAtts.length > 0 ? Math.min(...aAtts.map((a) => a.scorePercent)) : 0;
        const aPass =
          aAtts.length > 0 ? Number(((aAtts.filter((a) => a.passed).length / aAtts.length) * 100).toFixed(1)) : 0;
        const base = [
          asmt.title,
          crs?.code || asmt.courseId,
          formatAssessmentTypeLabel(asmt),
          aAtts.length,
          `${aAvg}%`,
        ];
        if (showAsmtGradeCol) {
          base.push(aAtts.length > 0 ? resolveGradeLabel(aAvg, university.gradeScale) || '—' : '—');
        }
        base.push(`${aHigh}%`, `${aLow}%`, `${aPass}%`);
        return base;
      });
      return {
        title:
          activeGenTargetId === 'ALL'
            ? 'Comprehensive Assessment Statistics Report'
            : `${targetAsmts[0]?.title || 'Assessment'} — Official Assessment Report`,
        subtitle: `Faculty Assessment Report · ${targetAsmts.length} assessment(s) in scope`,
        typeLabel: 'Assessment Report',
        summaryCards: [
          { label: 'Assessments', value: String(targetAsmts.length), sublabel: 'Analyzed' },
          { label: 'Avg Score', value: `${genAvg}%`, sublabel: `${genAttempts.length} submissions` },
          { label: 'Highest / Lowest', value: `${genHighest}% / ${genLowest}%`, sublabel: 'Score Range' },
          { label: 'Pass Rate', value: `${genPass}%`, sublabel: 'Official cohort' },
        ],
        columns: showAsmtGradeCol
          ? ['Assessment Title', 'Course', 'Type', 'Submissions', 'Avg Score', 'Avg Grade', 'Highest', 'Lowest', 'Pass Rate']
          : ['Assessment Title', 'Course', 'Type', 'Submissions', 'Avg Score', 'Highest', 'Lowest', 'Pass Rate'],
        rows,
        filenameBase: 'faculty-assessment-report',
      };
    };

    const activeGeneratorReport = buildGeneratorReport();

    // Question / Item Analysis scoped strictly to visibleAttempts & searchNorm
    const itemStats = questions
      .filter(
        (q) =>
          scopedCourseIdSet.has(q.courseId) &&
          (!searchNorm ||
            q.prompt.toLowerCase().includes(searchNorm) ||
            (q.topic || '').toLowerCase().includes(searchNorm))
      )
      .map((q) => {
        const answeredAttempts = visibleAttempts.filter((a) => a.answers && a.answers[q.id] !== undefined);
        if (answeredAttempts.length === 0) return null;
        const correct = answeredAttempts.filter(
          (a) => (a.answers?.[q.id] || '').trim() === q.correctAnswer.trim()
        ).length;
        return {
          q,
          responses: answeredAttempts.length,
          correctRate: Math.round((correct / answeredAttempts.length) * 100),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Official Results &amp; Item Analysis Reports</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Official course averages, pass rates, and item accuracy (strictly isolated from Student Self-Practice quizzes).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              <button
                onClick={() => setReportMode('official')}
                className="px-3 py-1.5 font-semibold rounded-md bg-white dark:bg-slate-900 text-[#4F46E5] dark:text-indigo-400 shadow-sm cursor-pointer"
              >
                Official Assessment Reports
              </button>
              <button
                onClick={() => setReportMode('practice')}
                className="px-3 py-1.5 font-semibold rounded-md text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
              >
                Module Practice Analytics
              </button>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={reportSearch}
                onChange={(e) => setReportSearch(e.target.value)}
                placeholder="Search assessment, student, or topic..."
                className="h-9 pl-8 pr-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg w-56"
              />
            </div>
            {inferredAllowedDepts.length > 1 && (
              <select
                value={activeOpsDeptFilter}
                onChange={(e) => {
                  setOpsDeptFilter(e.target.value);
                  setReportCourseFilter('ALL');
                  setReportAsmtFilter('ALL');
                  setReportGenCourseScope('ALL');
                  setReportGenTargetId('ALL');
                }}
                className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              >
                <option value="ALL">All Departments ({inferredAllowedDepts.length})</option>
                {inferredAllowedDepts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            )}
            <select
              value={activeReportCourseFilter}
              onChange={(e) => {
                const nextCourse = e.target.value;
                setReportCourseFilter(nextCourse);
                setReportAsmtFilter('ALL');
                setReportGenCourseScope(nextCourse);
                setReportGenTargetId('ALL');
              }}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Courses</option>
              {deptScopedCourses.map((c) => {
                const cDept = deptById.get(c.departmentId);
                return (
                  <option key={c.id} value={c.id}>
                    {cDept ? `[${cDept.code}] ` : ''}{c.code} — {c.title}
                  </option>
                );
              })}
            </select>
            <select
              value={activeReportAsmtFilter}
              onChange={(e) => setReportAsmtFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Assessments ({courseFilteredAssessments.length})</option>
              {courseFilteredAssessments.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
            <button
              onClick={() => {
                const showGradeCol = hasUniversityGradeScale(university.gradeScale);
                exportRowsToCsv(
                  'teacher-official-results-report.csv',
                  showGradeCol
                    ? ['Student Name', 'Roll No', 'Course', 'Assessment', 'Mode', 'ScorePercent', 'Grade', 'Passed', 'Status', 'Date']
                    : ['Student Name', 'Roll No', 'Course', 'Assessment', 'Mode', 'ScorePercent', 'Passed', 'Status', 'Date'],
                  visibleAttempts.map((a) => {
                    const crs = courses.find((c) => c.id === a.courseId);
                    const asmt = assessments.find((x) => x.id === a.assessmentId);
                    const base: (string | number)[] = [
                      a.studentName,
                      resolveRollNo(a.studentUid, a.studentEmail),
                      crs?.code || a.courseId,
                      asmt?.title || a.assessmentId || 'Assessment',
                      a.mode,
                      a.scorePercent,
                    ];
                    if (showGradeCol) {
                      base.push(resolveGradeLabel(a.scorePercent, university.gradeScale) || '—');
                    }
                    base.push(a.passed ? 'Pass' : 'Fail', a.submissionStatus || 'graded', a.createdAt);
                    return base;
                  }),
                  { universityName: university.name, reportTitle: 'Official Results & Item Analysis Report' }
                );
                onShowToast?.(`Exported ${visibleAttempts.length} filtered result(s) to CSV.`, 'success', 'CSV Exported');
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV (.csv)</span>
            </button>
            <button
              onClick={() => {
                exportStructuredReportPdf({
                  institutionName: `${university.name} (${university.code})`,
                  reportTitle: 'Official Results & Item Analysis Report',
                  subtitle: `Faculty Analytics · ${scopedCourses.map((c) => c.code).join(', ')}`,
                  metaRight: [
                    `Generated: ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
                    `Submissions: ${visibleAttempts.length}`,
                    `Assessments: ${assessmentStatsRows.length}`,
                  ],
                  summaryCards: [
                    { label: 'Average Score', value: `${avgScore}%`, sublabel: 'Cohort Mean' },
                    { label: 'Pass Rate', value: `${passRate}%`, sublabel: '>= 75% Threshold' },
                    { label: 'Assessments', value: String(assessmentStatsRows.length), sublabel: 'In Scope' },
                    { label: 'Submissions', value: String(visibleAttempts.length), sublabel: 'Official' },
                  ],
                  sectionTitle: 'Assessment Statistics Breakdown',
                  columns: hasUniversityGradeScale(university.gradeScale)
                    ? ['Assessment', 'Course', 'Type', 'Submissions', 'Avg Score', 'Avg Grade', 'Highest', 'Lowest', 'Pass Rate']
                    : ['Assessment', 'Course', 'Type', 'Submissions', 'Avg Score', 'Highest', 'Lowest', 'Pass Rate'],
                  rows: assessmentStatsRows.map((r) => {
                    const base = [
                      r.asmt.title,
                      r.courseCode,
                      r.typeLabel,
                      `${r.submissionCount} / ${r.totalExpected}`,
                      `${r.avgVal}%`,
                    ];
                    if (hasUniversityGradeScale(university.gradeScale)) {
                      base.push(r.submissionCount > 0 ? resolveGradeLabel(r.avgVal, university.gradeScale) || '—' : '—');
                    }
                    base.push(`${r.highestVal}%`, `${r.lowestVal}%`, `${r.passVal}%`);
                    return base;
                  }),
                  filename: `${university.code.toLowerCase()}-faculty-official-results.pdf`,
                });
                onShowToast?.('Downloaded Official Results PDF report.', 'success', 'PDF Exported');
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Export PDF (.pdf)</span>
            </button>
          </div>
        </div>

        {/* Results & Academic Report Generator Card (PDF & CSV only — NO Excel) */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4 shadow-2xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 text-[#4F46E5] dark:text-indigo-400 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                REP
              </div>
              <div>
                <h2 className="text-base font-bold text-[#0F172A] dark:text-slate-100">
                  Results &amp; Academic Report Generator
                </h2>
                <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                  Generate and export formal <strong>Assessment Reports</strong>, <strong>Course Reports</strong>, and <strong>Individual Student Reports</strong> in <strong>PDF</strong> and <strong>CSV</strong> formats.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs shrink-0">
              <span className="text-[#64748B] dark:text-slate-400 font-medium">Course Scope:</span>
              <select
                value={reportGenCourseScope}
                onChange={(e) => {
                  setReportGenCourseScope(e.target.value);
                  setReportGenTargetId('ALL');
                }}
                className="h-9 px-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg font-medium min-w-[170px]"
              >
                <option value="ALL">All Courses</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 bg-slate-50/50 dark:bg-slate-800/30 space-y-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg text-xs">
                {[
                  { id: 'assessment' as const, label: 'Assessment Report' },
                  { id: 'course' as const, label: 'Course Report' },
                  { id: 'student' as const, label: 'Individual Student Report' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setReportGenType(tab.id);
                      setReportGenTargetId('ALL');
                    }}
                    className={`px-3 py-1.5 font-semibold rounded-md transition-colors cursor-pointer ${
                      reportGenType === tab.id
                        ? 'bg-[#4F46E5] text-white shadow-xs'
                        : 'text-[#475569] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <select
                value={activeGenTargetId}
                onChange={(e) => setReportGenTargetId(e.target.value)}
                className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg font-medium min-w-[260px]"
              >
                {reportGenType === 'assessment' && (
                  <>
                    <option value="ALL">All Assessments (Comprehensive)</option>
                    {genScopedAssessments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title}
                      </option>
                    ))}
                  </>
                )}
                {reportGenType === 'course' && (
                  <>
                    <option value="ALL">All Assigned Courses (Comprehensive)</option>
                    {genScopeCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.title}
                      </option>
                    ))}
                  </>
                )}
                {reportGenType === 'student' && (
                  <>
                    <option value="ALL">All Enrolled Students (Comprehensive)</option>
                    {genScopedStudents.map((st) => (
                      <option key={st.uid} value={st.uid}>
                        {st.displayName} ({st.academicId || st.email})
                      </option>
                    ))}
                  </>
                )}
              </select>
            </div>

            <div className="text-xs text-[#64748B] dark:text-slate-400">
              Ready to export: <strong className="text-[#0F172A] dark:text-slate-100">{activeGeneratorReport.typeLabel}</strong> • Format includes summary metrics, outcome attainment, and full data tables.
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setReportPreviewOpen(true)}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview Report</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const file = exportStructuredReportPdf({
                    institutionName: `${university.name} (${university.code})`,
                    reportTitle: activeGeneratorReport.title,
                    subtitle: activeGeneratorReport.subtitle,
                    metaRight: [
                      `Generated: ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
                      `Course Scope: ${reportGenCourseScope === 'ALL' ? 'All Assigned Courses' : genScopeCourses.map((c) => c.code).join(', ')}`,
                      `Report Type: ${activeGeneratorReport.typeLabel}`,
                    ],
                    summaryCards: activeGeneratorReport.summaryCards,
                    sectionTitle: `${activeGeneratorReport.typeLabel} Breakdown`,
                    columns: activeGeneratorReport.columns,
                    rows: activeGeneratorReport.rows.length > 0 ? activeGeneratorReport.rows : [['No matching records', '', '', '0', '0%', '0%', '0%']],
                    filename: `${activeGeneratorReport.filenameBase}.pdf`,
                  });
                  onShowToast?.(`Saved ${activeGeneratorReport.typeLabel} PDF (${file}).`, 'success', 'PDF Exported');
                }}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export PDF (.pdf)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  exportRowsToCsv(
                    `${activeGeneratorReport.filenameBase}.csv`,
                    activeGeneratorReport.columns,
                    activeGeneratorReport.rows,
                    {
                      universityName: university.name,
                      reportTitle: activeGeneratorReport.title,
                      includeStudentFields: reportGenType === 'assessment',
                    }
                  );
                  onShowToast?.(`Exported ${activeGeneratorReport.typeLabel} CSV.`, 'success', 'CSV Exported');
                }}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV (.csv)</span>
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Official Average Score</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">{avgScore}%</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Official Pass Rate (≥ 75% Threshold)</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-2">{passRate}%</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Official Submissions</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-2">{visibleAttempts.length}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6">
            <BarChartCard
              title="Official Course Performance (%)"
              subtitle="Average student percentage across filtered official assessments"
              color="#4F46E5"
              unit="%"
              emptyLabel="No assigned courses available yet."
              data={scopedCourses.map((c) => {
                const cAtts = visibleAttempts.filter((a) => a.courseId === c.id);
                const cAvg = cAtts.length > 0 ? Math.round(cAtts.reduce((s, a) => s + a.scorePercent, 0) / cAtts.length) : 0;
                return { label: c.code, value: cAvg, secondary: `${cAtts.length} official attempts` };
              })}
            />
          </div>
          <div className="lg:col-span-6">
            <AreaTrendChart
              title="Recent Official Score Trend"
              subtitle="Chronological official assessment progression"
              color="#10B981"
              points={
                visibleAttempts.length > 0
                  ? visibleAttempts.slice(0, 6).reverse().map((a, idx) => ({ label: `Sub ${idx + 1}`, value: a.scorePercent }))
                  : [{ label: 'No data', value: 0 }]
              }
            />
          </div>
        </div>

        {/* Statistics for Each Assessment Table (PDF & CSV only — NO XLSX) */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden shadow-2xs">
          <div className="p-5 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Statistics for Each Assessment</h3>
              <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                Per-assessment average score, highest, lowest, pass rate, and submission completion
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-[#64748B] dark:text-slate-400 shrink-0">
              {assessmentStatsRows.length} Assessment{assessmentStatsRows.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[11px] uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">Assessment Title</th>
                  <th className="py-3 px-4 font-semibold">Course</th>
                  <th className="py-3 px-4 font-semibold">Type</th>
                  <th className="py-3 px-4 font-semibold text-center">Submissions</th>
                  <th className="py-3 px-4 font-semibold text-center">Avg Score</th>
                  <th className="py-3 px-4 font-semibold text-center">Highest</th>
                  <th className="py-3 px-4 font-semibold text-center">Lowest</th>
                  <th className="py-3 px-4 font-semibold text-center">Pass Rate</th>
                  <th className="py-3 px-4 font-semibold text-right">Export Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {assessmentStatsRows.map((row) => (
                  <tr key={row.asmt.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/60 transition-colors">
                    <td className="py-3.5 px-4 font-semibold text-[#0F172A] dark:text-slate-100 max-w-xs">
                      {row.asmt.title}
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold text-[#4F46E5] dark:text-indigo-400 whitespace-nowrap">
                      <span>{row.courseCode}</span>
                      {row.deptCode && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-[#475569] dark:text-slate-300">
                          {row.deptCode}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-[#475569] dark:text-slate-300 whitespace-nowrap">
                      {row.typeLabel}
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono tabular-nums text-[#334155] dark:text-slate-300 whitespace-nowrap">
                      {row.submissionCount} / {row.totalExpected}
                    </td>
                    <td className="py-3.5 px-4 text-center whitespace-nowrap">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full font-mono font-bold text-[11px] bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 text-[#4F46E5] dark:text-indigo-300 tabular-nums">
                        {row.submissionCount > 0 ? `${row.avgVal}%` : '—'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                      {row.submissionCount > 0 ? `${row.highestVal}%` : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono font-bold text-amber-700 dark:text-amber-400 tabular-nums whitespace-nowrap">
                      {row.submissionCount > 0 ? `${row.lowestVal}%` : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono font-bold text-[#0F172A] dark:text-slate-100 tabular-nums whitespace-nowrap">
                      {row.submissionCount > 0 ? `${row.passVal}%` : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => exportSingleAssessmentPdf(row)}
                          className="px-2.5 py-1 text-[11px] font-bold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-md cursor-pointer"
                        >
                          PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => exportSingleAssessmentCsv(row)}
                          className="px-2.5 py-1 text-[11px] font-bold text-[#0F172A] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-[#E2E8F0] dark:border-slate-700 rounded-md cursor-pointer"
                        >
                          CSV
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {assessmentStatsRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-[#64748B] dark:text-slate-400">
                      No assessments match your selected filters or search query.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Question / Item Analysis */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Official Question / Item Analysis</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">Question Stem</th>
                  <th className="py-3 px-4 font-semibold">Topic / Bloom</th>
                  <th className="py-3 px-4 font-semibold text-right">Responses</th>
                  <th className="py-3 px-4 font-semibold text-right">Accuracy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {itemStats.map(({ q, responses, correctRate }) => (
                  <tr key={q.id}>
                    <td className="py-3 px-4 font-medium text-[#0F172A] dark:text-slate-100">{q.prompt}</td>
                    <td className="py-3 px-4 text-[#64748B] dark:text-slate-400">
                      {q.topic || 'General'} · {q.bloomLevel}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{responses}</td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${
                        correctRate >= 70 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {correctRate}%
                    </td>
                  </tr>
                ))}
                {itemStats.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-[#64748B] dark:text-slate-400">
                      Item-level response statistics appear here once students complete matching official assessments.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Report Preview Modal */}
        {reportPreviewOpen && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setReportPreviewOpen(false);
            }}
            className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
              <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      exportStructuredReportPdf({
                        institutionName: `${university.name} (${university.code})`,
                        reportTitle: activeGeneratorReport.title,
                        subtitle: activeGeneratorReport.subtitle,
                        metaRight: [
                          `Generated: ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
                          `Report Type: ${activeGeneratorReport.typeLabel}`,
                        ],
                        summaryCards: activeGeneratorReport.summaryCards,
                        sectionTitle: `${activeGeneratorReport.typeLabel} Breakdown`,
                        columns: activeGeneratorReport.columns,
                        rows: activeGeneratorReport.rows,
                        filename: `${activeGeneratorReport.filenameBase}.pdf`,
                      });
                      onShowToast?.('Saved PDF report.', 'success', 'PDF Exported');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export PDF (.pdf)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      exportRowsToCsv(
                        `${activeGeneratorReport.filenameBase}.csv`,
                        activeGeneratorReport.columns,
                        activeGeneratorReport.rows,
                        {
                          universityName: university.name,
                          reportTitle: activeGeneratorReport.title,
                          includeStudentFields: reportGenType === 'assessment',
                        }
                      );
                      onShowToast?.('Saved CSV report.', 'success', 'CSV Exported');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV (.csv)</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setReportPreviewOpen(false)}
                  className="p-1.5 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                  aria-label="Close report preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-6 overflow-y-auto space-y-5">
                <div className="border-b-2 border-[#4F46E5] pb-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#4F46E5] dark:text-indigo-400">
                    {university.name} ({university.code})
                  </div>
                  <h2 className="text-xl font-bold text-[#0F172A] dark:text-slate-100 mt-1">
                    {activeGeneratorReport.title}
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                    {activeGeneratorReport.subtitle}
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {activeGeneratorReport.summaryCards.map((card) => (
                    <div key={card.label} className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 text-center bg-slate-50/50 dark:bg-slate-800/40">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400">{card.label}</div>
                      <div className="text-xl font-extrabold font-mono text-[#4F46E5] dark:text-indigo-400 mt-1">{card.value}</div>
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">{card.sublabel}</div>
                    </div>
                  ))}
                </div>

                <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                        <tr>
                          {activeGeneratorReport.columns.map((col) => (
                            <th key={col} className="py-2.5 px-3 font-semibold whitespace-nowrap">{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                        {activeGeneratorReport.rows.map((r, rIdx) => (
                          <tr key={rIdx}>
                            {r.map((cell, cIdx) => (
                              <td key={cIdx} className="py-2.5 px-3 text-[#0F172A] dark:text-slate-100 font-medium">
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                        {activeGeneratorReport.rows.length === 0 && (
                          <tr>
                            <td colSpan={activeGeneratorReport.columns.length} className="py-8 text-center text-[#64748B] dark:text-slate-400">
                              No matching records in the selected report scope.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // 9. GENERATION HISTORY
  // ============================================================================
  if (activeTab === 'history') {
    const teacherLogs = aiLogs.filter((l) => l.feature === 'question_gen' && l.universityId === university.id);
    const hSearch = histSearch.trim().toLowerCase();
    const filtered = teacherLogs.filter((l) => {
      const mDept = activeOpsDeptFilter === 'ALL' || !l.courseId || deptScopedCourseIdSet.has(l.courseId);
      const mC = histCourseFilter === 'ALL' || l.courseId === histCourseFilter || l.courseCode === histCourseFilter;
      const mS = histStatusFilter === 'ALL' || (histStatusFilter === 'success' ? l.success : !l.success);
      const crs = courses.find((c) => c.id === l.courseId);
      const cDept = crs ? deptById.get(crs.departmentId) : undefined;
      const mQ =
        !hSearch ||
        (l.courseCode || '').toLowerCase().includes(hSearch) ||
        (l.topicFocus || '').toLowerCase().includes(hSearch) ||
        (l.materialTitle || '').toLowerCase().includes(hSearch) ||
        (cDept?.code || '').toLowerCase().includes(hSearch) ||
        (cDept?.name || '').toLowerCase().includes(hSearch);
      return mDept && mC && mS && mQ;
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">AI Generation History</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Inspect Gemini generation requests across allowed departments, open saved output, and retry eligible failures within quota.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={histSearch}
                onChange={(e) => setHistSearch(e.target.value)}
                placeholder="Search topic, dept, or material..."
                className="h-9 pl-8 pr-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg w-44"
              />
            </div>
            {inferredAllowedDepts.length > 1 && (
              <select
                value={activeOpsDeptFilter}
                onChange={(e) => {
                  setOpsDeptFilter(e.target.value);
                  setHistCourseFilter('ALL');
                }}
                className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              >
                <option value="ALL">All Departments</option>
                {inferredAllowedDepts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            )}
            <select
              value={histCourseFilter}
              onChange={(e) => setHistCourseFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Courses</option>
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
              value={histStatusFilter}
              onChange={(e) => setHistStatusFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Statuses</option>
              <option value="success">Success</option>
              <option value="failed">Failed</option>
            </select>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">Course &amp; Source Material</th>
                  <th className="py-3 px-4 font-semibold">Parameters</th>
                  <th className="py-3 px-4 font-semibold text-right">Count</th>
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {filtered.map((l) => (
                  <tr key={l.id}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                        {l.courseCode || 'Course'} · {l.topicFocus || 'Topic Generation'}
                      </div>
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">{l.materialTitle || 'Prompt input'}</div>
                    </td>
                    <td className="py-3 px-4 text-[#64748B] dark:text-slate-400">
                      {(l.questionTypes || ['mcq']).join(', ').toUpperCase()} · {l.difficulty || 'medium'} ·{' '}
                      {l.bloomLevel || 'Apply'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{l.generatedCount ?? (l.success ? 4 : 0)}</td>
                    <td className="py-3 px-4 font-mono text-[#64748B] dark:text-slate-400">{formatUtcToLocal(l.createdAt)}</td>
                    <td className="py-3 px-4">
                      {l.success ? (
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">Completed</span>
                      ) : (
                        <span className="font-semibold text-red-600 dark:text-red-400">Failed (0 quota used)</span>
                      )}
                      {l.safeError && <div className="text-[11px] text-red-600 dark:text-red-400 mt-0.5">{l.safeError}</div>}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                      {l.success ? (
                        <button
                          onClick={() => setInspectHistoryLog(l)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Open Output</span>
                        </button>
                      ) : (
                        <button
                          onClick={() => onRetryFailedGeneration(l)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry in Studio</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {inspectHistoryLog && (
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-slate-100">
                Saved Questions from {inspectHistoryLog.courseCode} ({formatUtcToLocal(inspectHistoryLog.createdAt)})
              </h3>
              <button
                onClick={() => setInspectHistoryLog(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close</span>
              </button>
            </div>
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-xs">
              {questions
                .filter((q) => inspectHistoryLog.savedQuestionIds?.includes(q.id) || q.courseId === inspectHistoryLog.courseId)
                .slice(0, 5)
                .map((q) => (
                  <div key={q.id} className="py-2">
                    <span className="font-semibold text-[#0F172A] dark:text-slate-100">{q.prompt}</span>
                    <span className="text-[#64748B] dark:text-slate-400 ml-2">({q.correctAnswer})</span>
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // 10. EXPORTS & INTEGRATIONS (.DOCX, .PDF, MOODLE .XML + HISTORY)
  // ============================================================================
  if (activeTab === 'exports') {
    const BANK_RECENT_50 = 'bank_recent_50';
    const BANK_RECENT_100 = 'bank_recent_100';
    const isBankExport = exportAsmtId === BANK_RECENT_50 || exportAsmtId === BANK_RECENT_100;
    const bankLimit = exportAsmtId === BANK_RECENT_50 ? 50 : 100;

    const selectedAsmt = !isBankExport
      ? assessments.find((a) => a.id === exportAsmtId) || assessments[0]
      : undefined;

    const bankQuestions50 = selectRecentBankQuestions(questions, 50);
    const bankQuestions100 = selectRecentBankQuestions(questions, 100);
    const exportQuestions = isBankExport
      ? exportAsmtId === BANK_RECENT_50
        ? bankQuestions50
        : bankQuestions100
      : selectedAsmt
        ? questions.filter((q) => selectedAsmt.questionIds.includes(q.id))
        : [];

    const uniqueBankCourseIds = Array.from(new Set(exportQuestions.map((q) => q.courseId).filter(Boolean)));
    const crs = isBankExport
      ? uniqueBankCourseIds.length === 1
        ? courses.find((c) => c.id === uniqueBankCourseIds[0])
        : undefined
      : selectedAsmt
        ? courses.find((c) => c.id === selectedAsmt.courseId)
        : courses[0];

    const mcqCount = exportQuestions.filter((q) => q.type === 'mcq').length;
    const shortCount = exportQuestions.filter((q) => q.type === 'short_answer').length;
    const codingCount = exportQuestions.filter((q) => q.type === 'coding').length;

    const selectedDropdownValue = isBankExport
      ? exportAsmtId
      : selectedAsmt?.id || BANK_RECENT_100;
    const canExport = !exportBusy && exportQuestions.length > 0 && (isBankExport || Boolean(selectedAsmt));

    const runExport = async (format: 'docx' | 'pdf' | 'moodle_xml') => {
      if (exportQuestions.length === 0 || (!isBankExport && !selectedAsmt)) return;
      setExportBusy(true);
      setExportNotice(null);
      try {
        let fileName = '';
        const exportTitle = isBankExport
          ? `Question Bank — Recent ${exportQuestions.length < bankLimit ? exportQuestions.length : bankLimit} Questions`
          : selectedAsmt!.title;
        const courseLabel = isBankExport
          ? crs
            ? `${crs.code} ${crs.title}`
            : `All Assigned Courses (${uniqueBankCourseIds.length || courses.length})`
          : `${crs?.code || 'Course'} ${crs?.title || ''}`;
        const moodleCourseCode = isBankExport ? crs?.code || 'BANK' : crs?.code || 'COURSE';

        const exportMeta = {
          universityName: university.name,
          assessmentType: isBankExport ? 'Question Bank' : selectedAsmt!.assessmentType,
          timeLimitMinutes: isBankExport ? undefined : selectedAsmt!.timeLimitMinutes,
          totalMarks: isBankExport
            ? exportQuestions.reduce((sum, q) => sum + (q.marks ?? 5), 0)
            : selectedAsmt!.totalMarks ?? exportQuestions.reduce((sum, q) => sum + (q.marks ?? 5), 0),
          dueDate: isBankExport ? undefined : selectedAsmt!.dueDate,
          instructions: isBankExport
            ? 'Compiled from the Question Bank in clean order: Multiple Choice Questions, Short Answer Questions, and Coding Questions.'
            : selectedAsmt!.instructions,
          groupByTypeSections: isBankExport,
        };

        if (format === 'docx') {
          fileName = await exportAssessmentToWord(
            exportTitle,
            courseLabel,
            exportQuestions,
            includeKey,
            exportMeta
          );
        } else if (format === 'pdf') {
          fileName = exportQuestionsToPdf(
            exportTitle,
            courseLabel,
            exportQuestions,
            includeKey,
            exportMeta
          );
        } else {
          fileName = exportAssessmentToMoodleXml(
            exportTitle,
            moodleCourseCode,
            exportQuestions,
            university.name
          );
        }

        if (!isBankExport && selectedAsmt) {
          onConsumeAssessmentQuota(selectedAsmt.id, 'export');
        }
        onRecordExport({
          universityId: university.id,
          courseId: crs?.id || selectedAsmt?.courseId || courses[0]?.id || '',
          courseCode: moodleCourseCode,
          fileName,
          format,
          includeAnswerKey: includeKey,
          questionCount: exportQuestions.length,
          status: 'completed',
        });
        setExportNotice(
          isBankExport
            ? `Downloaded ${fileName} locally (${exportQuestions.length} questions: ${mcqCount} MCQ, ${shortCount} Short, ${codingCount} Coding).`
            : `Downloaded ${fileName} locally.`
        );
      } finally {
        setExportBusy(false);
      }
    };

    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Exports &amp; LMS Integrations</h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Download assessments or recent Question Bank sets locally as formatted Word (.docx), PDF (.pdf), or Moodle XML (.xml).
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4">
          {exportNotice && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200">
              {exportNotice}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Select Assessment</label>
              <select
                value={selectedDropdownValue}
                onChange={(e) => {
                  setExportAsmtId(e.target.value);
                  setExportNotice(null);
                }}
                className="w-full h-10 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <optgroup label="Question Bank (MCQ → Short → Coding)">
                  <option value={BANK_RECENT_50}>
                    Question Bank — Recent 50 Questions ({bankQuestions50.length} available)
                  </option>
                  <option value={BANK_RECENT_100}>
                    Question Bank — Recent 100 Questions ({bankQuestions100.length} available)
                  </option>
                </optgroup>
                {assessments.length > 0 && (
                  <optgroup label="Assessments">
                    {assessments.map((a) => {
                      const aCrs = courses.find((c) => c.id === a.courseId);
                      const aDept = aCrs ? deptById.get(aCrs.departmentId) : undefined;
                      return (
                        <option key={a.id} value={a.id}>
                          {aDept ? `[${aDept.code}] ` : ''}{aCrs ? `${aCrs.code} — ` : ''}{a.title} ({a.questionIds.length} questions · {a.status})
                        </option>
                      );
                    })}
                  </optgroup>
                )}
              </select>
            </div>
            <label className="flex items-center gap-2 h-10 text-xs font-medium text-[#0F172A] dark:text-slate-100">
              <input
                type="checkbox"
                checked={includeKey}
                onChange={(e) => setIncludeKey(e.target.checked)}
              />
              <span>Include Faculty Answer Key &amp; Explanations in Word / PDF export</span>
            </label>
          </div>

          {exportQuestions.length > 0 && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-[#E2E8F0] dark:border-slate-700 text-xs text-[#475569] dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong className="text-[#0F172A] dark:text-slate-100">
                  {isBankExport ? 'Bank Selection:' : 'Assessment Breakdown:'}
                </strong>{' '}
                {exportQuestions.length} questions ({mcqCount} MCQs · {shortCount} Short Answer · {codingCount} Coding)
              </span>
              {isBankExport && (
                <span className="font-medium text-[#4F46E5] dark:text-indigo-400">
                  Ordered cleanly: MCQs → Short Questions → Coding Questions
                </span>
              )}
            </div>
          )}

          {exportQuestions.length === 0 && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200">
              No questions are available in the selected source yet. Add or generate questions first to export.
            </div>
          )}

          <div className="flex flex-wrap gap-3 pt-1">
            <button
              disabled={!canExport}
              onClick={() => runExport('docx')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export Word (.docx)</span>
            </button>
            <button
              disabled={!canExport}
              onClick={() => runExport('pdf')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export PDF (.pdf)</span>
            </button>
            <button
              disabled={!canExport}
              onClick={() => runExport('moodle_xml')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export Moodle (.xml)</span>
            </button>
          </div>
        </div>

        {/* Export History */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Export History</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">File Name</th>
                  <th className="py-3 px-4 font-semibold">Course &amp; Format</th>
                  <th className="py-3 px-4 font-semibold">Options</th>
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {exportHistory.map((ex) => (
                  <tr key={ex.id}>
                    <td className="py-3 px-4 font-mono font-semibold text-[#0F172A] dark:text-slate-100">{ex.fileName}</td>
                    <td className="py-3 px-4 text-[#64748B] dark:text-slate-400">
                      {ex.courseCode} · {ex.format.toUpperCase()} ({ex.questionCount} Qs)
                    </td>
                    <td className="py-3 px-4 text-[#64748B] dark:text-slate-400">
                      {ex.includeAnswerKey ? 'With Answer Key' : 'Student Copy'}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#64748B] dark:text-slate-400">{formatUtcToLocal(ex.createdAt)}</td>
                    <td className="py-3 px-4 font-semibold text-emerald-700 dark:text-emerald-400">{ex.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 11. NOTIFICATIONS
  // ============================================================================
  if (activeTab === 'notifications') {
    const unreadCount = notifications.filter((n) => !n.read).length;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Faculty Notifications</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              New submissions, grading reminders, upcoming deadlines, AI job updates, and result releases.
            </p>
          </div>
          <button
            onClick={onMarkAllNotificationsRead}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer self-start"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Mark All Read ({unreadCount})</span>
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl divide-y divide-[#E2E8F0] dark:divide-slate-800">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                !n.read ? 'bg-indigo-50/40 dark:bg-indigo-950/40' : ''
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <Bell className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
                  <span className="font-bold text-[#0F172A] dark:text-slate-100">{n.title}</span>
                  <span className="text-[#64748B] dark:text-slate-400">· {n.category.replace('_', ' ')}</span>
                  <span className="font-mono text-[#64748B] dark:text-slate-400">· {formatUtcToLocal(n.createdAt)}</span>
                </div>
                <p className="text-xs text-[#64748B] dark:text-slate-400 pl-5">{n.message}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0 pl-5 sm:pl-0 text-xs">
                <button
                  onClick={() => onSelectTab(n.relatedTab)}
                  className="px-3 py-1.5 font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                >
                  Open Record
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
        </div>
      </div>
    );
  }

  // ============================================================================
  // 12. PROFILE & SETTINGS
  // ============================================================================
  const initials = teacherProfile.displayName
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Faculty Profile &amp; Preferences</h1>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          Account identity, authentication-managed security, notification preferences, and display settings.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-xl bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white font-bold text-lg flex items-center justify-center shrink-0">
              {initials || <User className="w-6 h-6" />}
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">{teacherProfile.displayName}</h3>
              <div className="text-xs text-[#64748B] dark:text-slate-400">
                {teacherProfile.designation || 'Faculty Member'} · {university.code}
              </div>
              <div className="text-xs font-mono text-[#4F46E5] dark:text-indigo-400 mt-0.5">{teacherProfile.academicId || 'FAC-ASSIGNED'}</div>
            </div>
          </div>

          <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-[#64748B] dark:text-slate-400">Institutional Email</span>
              <span className="font-semibold text-[#0F172A] dark:text-slate-100">{teacherProfile.email}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B] dark:text-slate-400">Assigned Courses</span>
              <span className="font-mono text-[#0F172A] dark:text-slate-100">{courses.map((c) => c.code).join(', ')}</span>
            </div>
            <div className="flex justify-between items-center pt-1">
              <span className="inline-flex items-center gap-1.5 text-[#64748B] dark:text-slate-400">
                <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Authentication Security</span>
              </span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">Managed via Google / Institution SSO</span>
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
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Notification &amp; Workspace Preferences</h3>
          {prefSavedMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200">
              {prefSavedMsg}
            </div>
          )}

          <div className="space-y-3">
            {[
              { key: 'notifySubmissions' as const, label: 'Notify me when students submit official assessments' },
              { key: 'notifyDeadlines' as const, label: 'Send grading & assessment deadline reminders' },
              { key: 'notifyAiJobs' as const, label: 'Notify upon AI question generation completion or error' },
              { key: 'defaultExportKey' as const, label: 'Include answer key by default on Word / PDF exports' },
              { key: 'compactTables' as const, label: 'Use compact row spacing in grading and bank tables' },
            ].map((item) => (
              <label key={item.key} className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 cursor-pointer">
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
              setPrefSavedMsg('Saved faculty workspace preferences.');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Save Preferences</span>
          </button>
        </div>
      </div>

      <div className="max-w-3xl space-y-6">
        <ChangePasswordCard
          userEmail={currentUserEmail || teacherProfile.email}
          displayName={teacherProfile.displayName}
          role="teacher"
          universityId={university.id}
          accentButtonClass="bg-[#4F46E5] hover:bg-[#3730A3]"
          onRecordEmailLog={onRecordEmailLog}
          onShowToast={onShowToast}
        />

        {departments.length > 0 && (
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs">
            <div>
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">
                Authorized Departments &amp; Cross-Department Access
              </h3>
              <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                Courses, modules, lecture materials, submissions, and analytics across all approved departments appear in your portal.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {inferredAllowedDepts.map((d) => {
                const isPrimary = d.id === teacherProfile.departmentId;
                return (
                  <span
                    key={d.id}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-semibold ${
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
            </div>
            {teacherProfile.pendingDepartmentRequests && teacherProfile.pendingDepartmentRequests.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                <div className="font-semibold text-[#64748B] dark:text-slate-400">Request History</div>
                {teacherProfile.pendingDepartmentRequests.map((r) => {
                  const rDept = deptById.get(r.departmentId);
                  return (
                    <div key={r.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                      <div>
                        <span className="font-mono font-bold text-[#0F172A] dark:text-slate-100">{rDept?.code || r.departmentId}</span>
                        <span className="text-[#64748B] dark:text-slate-400"> · {r.reason}</span>
                      </div>
                      <span
                        className={`font-semibold capitalize ${
                          r.status === 'approved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : r.status === 'rejected'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {r.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
            {onRequestDepartmentAccess && requestableDepts.length > 0 && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const target = profileDeptReqId || requestableDepts[0]?.id;
                  if (!target || !profileDeptReqReason.trim()) return;
                  setProfileDeptReqBusy(true);
                  setProfileDeptReqMsg(null);
                  try {
                    const res = await onRequestDepartmentAccess(target, profileDeptReqReason.trim());
                    if (res.ok) {
                      setProfileDeptReqMsg({ type: 'ok', text: 'Request sent to University Admin for approval.' });
                      setProfileDeptReqReason('');
                    } else {
                      setProfileDeptReqMsg({ type: 'err', text: res.error || 'Could not submit request.' });
                    }
                  } finally {
                    setProfileDeptReqBusy(false);
                  }
                }}
                className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 space-y-2.5"
              >
                <div className="font-semibold text-[#0F172A] dark:text-slate-100">Request Additional Department</div>
                {profileDeptReqMsg && (
                  <div
                    className={`p-2 rounded-lg border ${
                      profileDeptReqMsg.type === 'ok'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 text-emerald-800 dark:text-emerald-200'
                        : 'bg-red-50 dark:bg-red-950/45 border-red-200 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {profileDeptReqMsg.text}
                  </div>
                )}
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={profileDeptReqId || requestableDepts[0]?.id || ''}
                    onChange={(e) => setProfileDeptReqId(e.target.value)}
                    className="h-9 px-2.5 bg-white dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-800 rounded-lg sm:w-52"
                  >
                    {requestableDepts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={profileDeptReqReason}
                    onChange={(e) => setProfileDeptReqReason(e.target.value)}
                    placeholder="Reason for cross-department access..."
                    required
                    className="flex-1 h-9 px-3 bg-white dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={profileDeptReqBusy || !profileDeptReqReason.trim()}
                    className="h-9 px-4 font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-50 rounded-lg cursor-pointer shrink-0"
                  >
                    {profileDeptReqBusy ? 'Sending...' : 'Request Access'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        <DeviceSecurityCard
          userEmail={currentUserEmail || teacherProfile.email}
          displayName={teacherProfile.displayName}
          onRecordEmailLog={onRecordEmailLog}
          onShowToast={onShowToast}
        />
      </div>
    </div>
  );
}
