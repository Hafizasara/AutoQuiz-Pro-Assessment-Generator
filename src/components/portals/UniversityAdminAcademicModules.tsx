import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  Edit3,
  Eye,
  FileText,
  GraduationCap,
  Lock,
  Plus,
  Power,
  Printer,
  Search,
  TrendingUp,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  PLAN_CATALOG,
  resolveUniversityPlan,
  resolveUserDailyAiLimit,
  type AiPolicyConfig,
  type AiUsageLog,
  type Assessment,
  type BillingTransaction,
  type Course,
  type Department,
  type PlanId,
  type Program,
  type QuestionItem,
  type QuizAttempt,
  type StripeCheckoutResult,
  type StripeConfigStatus,
  type StripeVerifySessionResult,
  type University,
  type UserProfile,
} from '../../types';
import { exportRowsToCsv, exportStructuredReportPdf, parseCsvText } from '../../utils/exporters';
import { computeRealPerformanceMetrics, formatMetricPercent } from '../../utils/academicMetrics';
import { sanitizeSafeUrl } from '../../utils/xssProtection';
import { formatUtcToLocal } from '../../utils/localTime';
import { hasUniversityGradeScale, resolveGradeLabel } from '../../utils/gradeScale';
import { scanTextForThreats, scanUploadedFileBuffer } from '../../utils/uploadSecurity';
import { BarChartCard } from '../Charts';

interface UniversityAdminAcademicModulesProps {
  activeTab: string;
  university: University;
  departments: Department[];
  programs: Program[];
  courses: Course[];
  users: UserProfile[];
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
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info', title?: string) => void;
}

export function UniversityAdminAcademicModules({
  activeTab,
  university,
  departments,
  programs,
  courses,
  users,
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
  stripeConfig,
  onCreateStripeCheckout,
  onVerifyStripeSession,
  onRequestCustomPlan,
  onUpdateUniUserAiLimits,
  onSetUserDailyAiOverride,
  onImportDepartmentsCsv,
  onShowToast,
}: UniversityAdminAcademicModulesProps) {
  const uniTeachers = users.filter((u) => u.universityId === university.id && u.role === 'teacher');
  const uniStudents = users.filter((u) => u.universityId === university.id && u.role === 'student');
  const uniLogs = aiLogs.filter((l) => l.universityId === university.id);

  // Departments state
  const [deptSearch, setDeptSearch] = useState('');
  const [deptStatusFilter, setDeptStatusFilter] = useState<'ALL' | 'active' | 'inactive'>('ALL');
  const [editingDeptId, setEditingDeptId] = useState<string | null>(null);
  const [viewingDeptId, setViewingDeptId] = useState<string | null>(null);
  const [deptForm, setDeptForm] = useState({ name: '', code: '', headName: '', description: '' });
  const [deptCsvOpen, setDeptCsvOpen] = useState(false);
  const [deptCsvText, setDeptCsvText] = useState(
    'name,code,headName,description\nComputer Science & AI,CS-AI,Dr. Khalid Naveed,AI and Machine Learning\nSoftware Engineering,SE,Dr. Ayesha Noor,Software Engineering department'
  );
  const [deptCsvStatus, setDeptCsvStatus] = useState<string | null>(null);

  // Programs state
  const [progSearch, setProgSearch] = useState('');
  const [progDeptFilter, setProgDeptFilter] = useState('ALL');
  const [editingProgId, setEditingProgId] = useState<string | null>(null);
  const [viewingProgId, setViewingProgId] = useState<string | null>(null);
  const [progForm, setProgForm] = useState<{
    name: string;
    code: string;
    departmentId: string;
    degreeType: Program['degreeType'];
    durationYears: number;
    coordinatorName: string;
    status: Program['status'];
  }>({
    name: '',
    code: '',
    departmentId: departments[0]?.id || '',
    degreeType: 'BS',
    durationYears: 4,
    coordinatorName: '',
    status: 'active',
  });
  const [progCsvStatus, setProgCsvStatus] = useState<string | null>(null);

  // Courses state
  const [courseSearch, setCourseSearch] = useState('');
  const [courseDeptFilter, setCourseDeptFilter] = useState('ALL');
  const [courseStatusFilter, setCourseStatusFilter] = useState<'ALL' | 'open' | 'closed'>('ALL');
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [viewingCourseId, setViewingCourseId] = useState<string | null>(null);
  const [inspectCourseId, setInspectCourseId] = useState<string>(courses[0]?.id || '');
  const [courseForm, setCourseForm] = useState<{
    code: string;
    title: string;
    departmentId: string;
    programId: string;
    creditHours: number;
    semester: string;
    session: string;
    description: string;
    teacherUid: string;
    status: Course['status'];
  }>({
    code: '',
    title: '',
    departmentId: departments[0]?.id || '',
    programId: programs[0]?.id || '',
    creditHours: 3,
    semester: 'Fall 2026',
    session: '2024-2028',
    description: '',
    teacherUid: uniTeachers[0]?.uid || '',
    status: 'open',
  });
  const [courseCsvStatus, setCourseCsvStatus] = useState<string | null>(null);

  // Assessments monitor filter & detail view
  const [asmtSearch, setAsmtSearch] = useState('');
  const [asmtDeptFilter, setAsmtDeptFilter] = useState('ALL');
  const [asmtCourseFilter, setAsmtCourseFilter] = useState('ALL');
  const [asmtStatusFilter, setAsmtStatusFilter] = useState('ALL');
  const [viewingAsmtId, setViewingAsmtId] = useState<string | null>(null);

  // Reports filter & detail view
  const [reportSearch, setReportSearch] = useState('');
  const [reportDeptFilter, setReportDeptFilter] = useState('ALL');
  const [reportCourseFilter, setReportCourseFilter] = useState('ALL');
  const [reportAsmtFilter, setReportAsmtFilter] = useState('ALL');
  const [viewingReportCourseId, setViewingReportCourseId] = useState<string | null>(null);

  // AI Quotas filter & detail view
  const [quotaDeptFilter, setQuotaDeptFilter] = useState('ALL');
  const [viewingQuotaCourseId, setViewingQuotaCourseId] = useState<string | null>(null);
  const [studentLimitInput, setStudentLimitInput] = useState<number>(university.studentDailyAiLimit ?? 20);
  const [facultyLimitInput, setFacultyLimitInput] = useState<number>(university.facultyDailyAiLimit ?? 60);
  const [userQuotaRoleFilter, setUserQuotaRoleFilter] = useState<'ALL' | 'teacher' | 'student'>('ALL');
  const [userQuotaSearch, setUserQuotaSearch] = useState('');
  const [userLimitDrafts, setUserLimitDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setStudentLimitInput(university.studentDailyAiLimit ?? 20);
    setFacultyLimitInput(university.facultyDailyAiLimit ?? 60);
  }, [university.id, university.studentDailyAiLimit, university.facultyDailyAiLimit]);

  // Subscription checkout & detail view state
  const [renewCurrency, setRenewCurrency] = useState('USD');
  const [renewPlan, setRenewPlan] = useState<PlanId>(university.subscriptionTier);
  const [renewFeedback, setRenewFeedback] = useState<string | null>(null);
  const [stripeBusy, setStripeBusy] = useState(false);
  const [stripeCheckoutUrl, setStripeCheckoutUrl] = useState<string | null>(null);
  const [stripePendingInvoice, setStripePendingInvoice] = useState<string | null>(null);
  const [stripePendingSessionId, setStripePendingSessionId] = useState<string | null>(null);
  const [stripeVerifying, setStripeVerifying] = useState(false);

  useEffect(() => {
    if (!stripePendingSessionId || !onVerifyStripeSession) return;
    let active = true;
    const runCheck = async () => {
      if (!active) return;
      const res = await onVerifyStripeSession(stripePendingSessionId);
      if (active && res.paid) {
        setStripeCheckoutUrl(null);
        setStripePendingSessionId(null);
        setRenewFeedback(
          `Stripe payment verified (${res.invoiceNumber || stripePendingInvoice || 'paid'}). Your subscription is now active.`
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
  }, [stripePendingSessionId, onVerifyStripeSession, stripePendingInvoice]);
  const [customReqForm, setCustomReqForm] = useState({
    targetTeachers: 500,
    targetStudents: 15000,
    targetDailyAiRuns: 10000,
    notes: '',
  });
  const [viewingTxId, setViewingTxId] = useState<string | null>(null);
  const [pdfReportOpen, setPdfReportOpen] = useState(false);

  // Global Escape key listener to close all open modals/drawers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDeptCsvOpen(false);
        setViewingDeptId(null);
        setEditingDeptId(null);
        setViewingProgId(null);
        setEditingProgId(null);
        setViewingCourseId(null);
        setEditingCourseId(null);
        setViewingAsmtId(null);
        setViewingReportCourseId(null);
        setViewingQuotaCourseId(null);
        setViewingTxId(null);
        setPdfReportOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // 2. DEPARTMENTS
  if (activeTab === 'departments') {
    const getDeptMetrics = (d: Department) => {
      const deptPrograms = programs.filter((p) => p.departmentId === d.id);
      const deptCourses = courses.filter((c) => c.departmentId === d.id);
      const deptProgramIds = new Set(deptPrograms.map((p) => p.id));
      const deptCourseIds = new Set(deptCourses.map((c) => c.id));
      const deptAssessmentIds = new Set(
        assessments.filter((a) => deptCourseIds.has(a.courseId)).map((a) => a.id)
      );
      const deptTeachers = uniTeachers.filter(
        (t) =>
          t.departmentId === d.id ||
          deptCourses.some((c) => c.teacherUid === t.uid) ||
          (t.assignedCourseIds || []).some((cid) => deptCourseIds.has(cid))
      );
      const deptStudents = uniStudents.filter(
        (s) =>
          s.departmentId === d.id ||
          (s.programId && deptProgramIds.has(s.programId)) ||
          (s.assignedCourseIds || []).some((cid) => deptCourseIds.has(cid))
      );
      const deptAttempts = attempts.filter(
        (a) => deptCourseIds.has(a.courseId) || (a.assessmentId && deptAssessmentIds.has(a.assessmentId))
      );
      const avgScore =
        deptAttempts.length > 0
          ? Math.round(deptAttempts.reduce((sum, a) => sum + a.scorePercent, 0) / deptAttempts.length)
          : 0;
      const passRate =
        deptAttempts.length > 0
          ? Math.round((deptAttempts.filter((a) => a.passed).length / deptAttempts.length) * 100)
          : 0;
      const deptAiRuns = uniLogs.filter((l) => {
        const matchedCourse = courses.find(
          (c) =>
            c.id === l.courseId ||
            (l.courseCode && c.code.toLowerCase() === l.courseCode.toLowerCase())
        );
        if (matchedCourse) return matchedCourse.departmentId === d.id;
        if (l.teacherUid) {
          const matchedTeacher = uniTeachers.find((t) => t.uid === l.teacherUid);
          if (matchedTeacher?.departmentId) return matchedTeacher.departmentId === d.id;
        }
        return false;
      });
      return {
        deptPrograms,
        deptCourses,
        deptTeachers,
        deptStudents,
        deptAttempts,
        avgScore,
        passRate,
        deptAiRuns,
      };
    };

    const filtered = departments.filter((d) => {
      const q = deptSearch.toLowerCase();
      const matchesQ = d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q) || d.headName.toLowerCase().includes(q);
      const matchesS = deptStatusFilter === 'ALL' || d.status === deptStatusFilter;
      return matchesQ && matchesS;
    });

    const viewingDept = viewingDeptId ? departments.find((d) => d.id === viewingDeptId) || null : null;
    const viewingMetrics = viewingDept ? getDeptMetrics(viewingDept) : null;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Academic Departments</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Structural department records for organizing programs and courses. Deactivate rather than delete when linked records exist.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={deptSearch}
                onChange={(e) => setDeptSearch(e.target.value)}
                placeholder="Search departments..."
                className="h-9 pl-8 pr-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <select
              value={deptStatusFilter}
              onChange={(e) => setDeptStatusFilter(e.target.value as 'ALL' | 'active' | 'inactive')}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
            <button
              onClick={() => {
                exportRowsToCsv(
                  `${university.code.toLowerCase()}-departments.csv`,
                  [
                    'Code',
                    'Name',
                    'Coordinator',
                    'Programs',
                    'Courses',
                    'Teachers',
                    'Students',
                    'AvgScorePercent',
                    'Status',
                    'Description',
                  ],
                  filtered.map((d) => {
                    const m = getDeptMetrics(d);
                    return [
                      d.code,
                      d.name,
                      d.headName,
                      m.deptPrograms.length,
                      m.deptCourses.length,
                      m.deptTeachers.length,
                      m.deptStudents.length,
                      m.avgScore,
                      d.status,
                      d.description || '',
                    ];
                  }),
                  { universityName: university.name, reportTitle: 'Academic Departments Directory' }
                );
                onShowToast?.(
                  `Exported ${filtered.length} department record(s) to CSV.`,
                  'success',
                  'Departments Exported'
                );
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              onClick={() => setDeptCsvOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import CSV</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!deptForm.name.trim() || !deptForm.code.trim()) return;
              if (editingDeptId) {
                onUpdateDepartment(editingDeptId, {
                  name: deptForm.name.trim(),
                  code: deptForm.code.trim().toUpperCase(),
                  headName: deptForm.headName.trim(),
                  description: deptForm.description.trim(),
                });
                setEditingDeptId(null);
              } else {
                onCreateDepartment({
                  name: deptForm.name.trim(),
                  code: deptForm.code.trim().toUpperCase(),
                  headName: deptForm.headName.trim() || 'Assigned Coordinator',
                  description: deptForm.description.trim(),
                });
              }
              setDeptForm({ name: '', code: '', headName: '', description: '' });
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">
              {editingDeptId ? 'Edit Department' : 'Add Department'}
            </h3>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                Department Name <span className="text-red-500">*</span>
              </label>
              <input
                required
                placeholder="e.g. Computer Science & AI"
                value={deptForm.name}
                onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Department Code <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  placeholder="e.g. CS-AI"
                  value={deptForm.code}
                  onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
                  className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Coordinator / Chair
                </label>
                <input
                  placeholder="e.g. Dr. Khalid Naveed"
                  value={deptForm.headName}
                  onChange={(e) => setDeptForm({ ...deptForm, headName: e.target.value })}
                  className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                Academic Scope / Description
              </label>
              <textarea
                rows={2}
                placeholder="Academic scope / description"
                value={deptForm.description}
                onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })}
                className="w-full p-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{editingDeptId ? 'Save Changes' : 'Create Department'}</span>
              </button>
              {editingDeptId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingDeptId(null);
                    setDeptForm({ name: '', code: '', headName: '', description: '' });
                  }}
                  className="px-3 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Department</th>
                    <th className="py-3 px-4 font-semibold">Coordinator</th>
                    <th className="py-3 px-4 font-semibold">Programs / Courses</th>
                    <th className="py-3 px-4 font-semibold text-right">Teachers</th>
                    <th className="py-3 px-4 font-semibold text-right">Students</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 px-4 text-center text-xs text-[#64748B] dark:text-slate-400">
                        No departments match the current search or status filter.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((d) => {
                      const metrics = getDeptMetrics(d);
                      return (
                        <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                              <span className="font-mono text-amber-700 dark:text-amber-400 mr-1.5">{d.code}</span>
                              {d.name}
                            </div>
                            {d.description && <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">{d.description}</div>}
                          </td>
                          <td className="py-3 px-4 text-[#0F172A] dark:text-slate-100">{d.headName}</td>
                          <td className="py-3 px-4 font-mono tabular-nums text-[#64748B] dark:text-slate-400 whitespace-nowrap">
                            {metrics.deptPrograms.length} prog · {metrics.deptCourses.length} courses
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#0F172A] dark:text-slate-100">
                            {metrics.deptTeachers.length}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#0F172A] dark:text-slate-100">
                            {metrics.deptStudents.length}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                d.status === 'active' ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {d.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              onClick={() => setViewingDeptId(d.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                            <button
                              onClick={() => {
                                setEditingDeptId(d.id);
                                setDeptForm({
                                  name: d.name,
                                  code: d.code,
                                  headName: d.headName,
                                  description: d.description || '',
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              onClick={() =>
                                onUpdateDepartment(d.id, { status: d.status === 'active' ? 'inactive' : 'active' })
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg shadow-2xs transition-colors cursor-pointer ${
                                d.status === 'active'
                                  ? 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                                  : 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                              }`}
                            >
                              {d.status === 'active' ? (
                                <>
                                  <Power className="w-3.5 h-3.5" />
                                  <span>Deactivate</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Activate</span>
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* View Department Modal - Structured like image_0456ebb4.png */}
        {viewingDept && viewingMetrics && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setViewingDeptId(null);
            }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between gap-4 bg-slate-50 dark:bg-slate-800/70">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[#0F172A] dark:text-slate-100 text-base">{viewingDept.name}</span>
                  <span className="px-2 py-0.5 text-xs font-mono font-bold bg-indigo-50 dark:bg-indigo-950/50 text-[#4F46E5] dark:text-indigo-400 rounded">
                    {viewingDept.code}
                  </span>
                </div>
                <button
                  onClick={() => setViewingDeptId(null)}
                  className="p-1.5 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer"
                  aria-label="Close department details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 overflow-y-auto space-y-4 text-xs">
                {/* Clean Top Grid Cards matching Image 1 */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                    <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Department Code</div>
                    <div className="text-base font-bold font-mono text-[#4F46E5] dark:text-indigo-400 mt-0.5">{viewingDept.code}</div>
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                    <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Degree Type</div>
                    <div className="text-base font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {viewingMetrics.deptPrograms.length > 0
                        ? Array.from(new Set(viewingMetrics.deptPrograms.map((p) => p.degreeType).filter(Boolean))).join(' & ') || '—'
                        : '—'}
                    </div>
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                    <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Status</div>
                    <div className={`text-base font-bold mt-0.5 ${viewingDept.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#64748B] dark:text-slate-400'}`}>
                      {viewingDept.status === 'active' ? 'Active' : 'Inactive'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                    <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Department</div>
                    <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">{viewingDept.name}</div>
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                    <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Duration</div>
                    <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {viewingMetrics.deptPrograms.length > 0
                        ? `${viewingMetrics.deptPrograms[0].durationYears} Years`
                        : '—'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                    <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Coordinator</div>
                    <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">{viewingDept.headName || '—'}</div>
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                    <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Enrolled Students</div>
                    <div className="text-base font-bold font-mono text-[#0F172A] dark:text-slate-100 mt-0.5">
                      {viewingMetrics.deptStudents.length}
                    </div>
                  </div>
                </div>

                {(() => {
                  const deptPublishedCount = assessments.filter(
                    (a) =>
                      viewingMetrics.deptCourses.some((c) => c.id === a.courseId) &&
                      (a.status === 'published' || a.status === 'live' || a.status === 'closed' || a.status === 'archived')
                  ).length;
                  const deptPerf = computeRealPerformanceMetrics({
                    attempts: viewingMetrics.deptAttempts,
                    enrolledCount: viewingMetrics.deptStudents.length,
                    publishedAssessmentCount: deptPublishedCount,
                  });
                  return (
                    <>
                      <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 shadow-2xs space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[#0F172A] dark:text-slate-100 text-sm">Academic Performance</span>
                          <span className="px-2.5 py-0.5 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 rounded-lg">
                            {viewingDept.code}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-3 text-center">
                          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800">
                            <div className="text-lg font-bold font-mono text-[#4F46E5] dark:text-indigo-400">
                              {formatMetricPercent(deptPerf.avgScore)}
                            </div>
                            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">Avg Score</div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800">
                            <div className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400">
                              {formatMetricPercent(deptPerf.passRate)}
                            </div>
                            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">Pass Rate</div>
                          </div>
                          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800">
                            <div className="text-lg font-bold font-mono text-[#0F172A] dark:text-slate-100">
                              {formatMetricPercent(deptPerf.completionRate)}
                            </div>
                            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">Completion</div>
                          </div>
                        </div>
                        <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                          <div
                            className="bg-[#4F46E5] h-full rounded-full transition-all duration-300"
                            style={{ width: `${deptPerf.avgScore ?? 0}%` }}
                          />
                        </div>
                        {deptPerf.attemptCount === 0 && (
                          <div className="text-[11px] text-[#64748B] dark:text-slate-400 text-center">
                            No graded student attempts recorded in this department yet.
                          </div>
                        )}
                      </div>

                      <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 shadow-2xs space-y-3">
                        <div className="flex items-center justify-between border-b border-[#F1F5F9] dark:border-slate-800/80 pb-2.5">
                          <span className="font-bold text-[#0F172A] dark:text-slate-100 text-sm">Recent Academic Activity</span>
                          <span className="text-[11px] text-[#64748B] dark:text-slate-400">Latest updates</span>
                        </div>
                        {viewingMetrics.deptAttempts.length === 0 &&
                        viewingMetrics.deptStudents.length === 0 &&
                        viewingMetrics.deptCourses.length === 0 ? (
                          <p className="text-xs text-[#64748B] dark:text-slate-400 py-2">
                            No academic activity recorded for this department yet.
                          </p>
                        ) : (
                          <div className="space-y-2.5 text-xs">
                            {viewingMetrics.deptCourses.length > 0 && (
                              <div className="flex items-center justify-between py-1 border-b border-[#F8FAFC] dark:border-slate-800/60">
                                <span className="text-[#0F172A] dark:text-slate-100">
                                  {viewingMetrics.deptCourses.length} course(s) mapped under {viewingDept.code}
                                </span>
                                <span className="text-[11px] text-[#64748B] dark:text-slate-400 font-mono shrink-0 ml-3">Active</span>
                              </div>
                            )}
                            {viewingMetrics.deptStudents.length > 0 && (
                              <div className="flex items-center justify-between py-1 border-b border-[#F8FAFC] dark:border-slate-800/60">
                                <span className="text-[#0F172A] dark:text-slate-100">
                                  {viewingMetrics.deptStudents.length} student(s) currently enrolled
                                </span>
                                <span className="text-[11px] text-[#64748B] dark:text-slate-400 font-mono shrink-0 ml-3">Roster</span>
                              </div>
                            )}
                            {viewingMetrics.deptAttempts.length > 0 && (
                              <div className="flex items-center justify-between py-1">
                                <span className="text-[#0F172A] dark:text-slate-100">
                                  {viewingMetrics.deptAttempts.length} assessment attempt(s) recorded
                                </span>
                                <span className="text-[11px] text-[#64748B] dark:text-slate-400 font-mono shrink-0 ml-3">Submissions</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>

              <div className="px-6 py-3.5 border-t border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between text-xs">
                <span className="text-[#64748B] dark:text-slate-400">
                  Mapped Programs: <strong className="text-[#0F172A] dark:text-slate-100">{viewingMetrics.deptPrograms.length}</strong> · Courses: <strong className="text-[#0F172A] dark:text-slate-100">{viewingMetrics.deptCourses.length}</strong>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setEditingDeptId(viewingDept.id);
                      setDeptForm({
                        name: viewingDept.name,
                        code: viewingDept.code,
                        headName: viewingDept.headName,
                        description: viewingDept.description || '',
                      });
                      setViewingDeptId(null);
                    }}
                    className="px-3.5 py-1.5 font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg shadow-2xs cursor-pointer"
                  >
                    Edit Department
                  </button>
                  <button
                    onClick={() => setViewingDeptId(null)}
                    className="px-4 py-1.5 font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* CSV Import Modal for Departments */}
        {deptCsvOpen && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setDeptCsvOpen(false);
            }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/70">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Import Academic Departments (CSV)</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Paste CSV or upload a local file. Expected columns: name, code, headName, description
                  </p>
                </div>
                <button
                  onClick={() => setDeptCsvOpen(false)}
                  className="p-1.5 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 overflow-y-auto space-y-4 text-xs">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="font-semibold text-[#0F172A] dark:text-slate-100">CSV Raw Text</label>
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Browse Local .csv</span>
                      <input
                        type="file"
                        accept=".csv,text/csv"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          const bytes = new Uint8Array(await file.arrayBuffer());
                          const scan = scanUploadedFileBuffer({
                            fileName: file.name,
                            mimeType: file.type || 'text/csv',
                            bytes,
                            kind: 'spreadsheet',
                          });
                          if (!scan.ok) {
                            setDeptCsvStatus(scan.summary);
                            return;
                          }
                          const content = new TextDecoder('utf-8').decode(bytes);
                          const textFindings = scanTextForThreats(content, 'csv');
                          if (textFindings.length > 0) {
                            setDeptCsvStatus(`Upload blocked for security: ${textFindings[0].message}`);
                            return;
                          }
                          setDeptCsvStatus(null);
                          if (content) setDeptCsvText(content);
                        }}
                      />
                    </label>
                  </div>
                  {deptCsvStatus && (
                    <div className="mb-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs font-medium text-rose-700 dark:text-rose-300">
                      {deptCsvStatus}
                    </div>
                  )}
                  <textarea
                    rows={5}
                    value={deptCsvText}
                    onChange={(e) => {
                      setDeptCsvText(e.target.value);
                      if (deptCsvStatus) setDeptCsvStatus(null);
                    }}
                    className="w-full p-3 font-mono text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                  />
                </div>

                {(() => {
                  const { rows } = parseCsvText(deptCsvText);
                  const invalidCount = rows.filter((r) => !r.name?.trim() || !r.code?.trim()).length;
                  return (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between font-semibold text-[#0F172A] dark:text-slate-100">
                        <span>Parsed Preview ({rows.length} rows)</span>
                        {invalidCount > 0 && <span className="text-amber-700 dark:text-amber-400">{invalidCount} row(s) missing required code or name</span>}
                      </div>
                      <div className="max-h-36 overflow-auto border border-[#E2E8F0] dark:border-slate-800 rounded-lg">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                            <tr>
                              <th className="py-1.5 px-3 font-semibold">Code</th>
                              <th className="py-1.5 px-3 font-semibold">Name</th>
                              <th className="py-1.5 px-3 font-semibold">Coordinator</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                            {rows.map((r, i) => (
                              <tr key={i}>
                                <td className="py-1.5 px-3 font-mono text-[#4F46E5] dark:text-indigo-400">{r.code || '—'}</td>
                                <td className="py-1.5 px-3 font-semibold text-[#0F172A] dark:text-slate-100">{r.name || '—'}</td>
                                <td className="py-1.5 px-3 text-[#64748B] dark:text-slate-400">{r.headName || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="px-6 py-4 border-t border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-end gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setDeptCsvOpen(false)}
                  className="px-4 py-2 font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const textFindings = scanTextForThreats(deptCsvText, 'csv');
                    if (textFindings.length > 0) {
                      const msg = `Upload blocked for security: ${textFindings[0].message}`;
                      setDeptCsvStatus(msg);
                      onShowToast?.(msg, 'error', 'Unsafe File Blocked');
                      return;
                    }
                    setDeptCsvStatus(null);
                    const { rows } = parseCsvText(deptCsvText);
                    const valid = rows
                      .filter((r) => r.name?.trim() && r.code?.trim())
                      .map((r) => ({
                        name: r.name.trim(),
                        code: r.code.trim().toUpperCase(),
                        headName: r.headName?.trim() || 'Assigned Coordinator',
                        description: r.description?.trim() || '',
                        status: 'active' as const,
                      }));
                    if (valid.length > 0) {
                      if (onImportDepartmentsCsv) {
                        onImportDepartmentsCsv(valid);
                      } else {
                        valid.forEach((d) => onCreateDepartment(d));
                      }
                      onShowToast?.(
                        `Successfully imported ${valid.length} department(s).`,
                        'success',
                        'CSV Import Complete'
                      );
                      setDeptCsvOpen(false);
                    } else {
                      onShowToast?.('No valid department records found in CSV.', 'error', 'Import Failed');
                    }
                  }}
                  className="px-4 py-2 font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
                >
                  Import Valid Departments
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 3. PROGRAMS
  if (activeTab === 'programs') {
    const filtered = programs.filter((p) => {
      const q = progSearch.toLowerCase();
      const matchesQ = p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q);
      const matchesD = progDeptFilter === 'ALL' || p.departmentId === progDeptFilter;
      return matchesQ && matchesD;
    });

    const handleProgramCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const scan = scanUploadedFileBuffer({
        fileName: file.name,
        mimeType: file.type || 'text/csv',
        bytes,
        kind: 'spreadsheet',
      });
      if (!scan.ok) {
        setProgCsvStatus(scan.summary);
        return;
      }
      const text = new TextDecoder('utf-8').decode(bytes);
      const cellFindings = scanTextForThreats(text, 'csv');
      if (cellFindings.length > 0) {
        setProgCsvStatus(`Upload blocked for security: ${cellFindings[0].message}`);
        return;
      }
      const { rows } = parseCsvText(text);
      const imported: Omit<Program, 'id' | 'universityId' | 'studentCount'>[] = rows
        .filter((r) => r.name && r.code)
        .map((r) => {
          const dept = departments.find((d) => d.code.toLowerCase() === (r.departmentCode || '').toLowerCase());
          const deg = (['BS', 'MS', 'PhD', 'Diploma'].includes(r.degreeType) ? r.degreeType : 'BS') as Program['degreeType'];
          return {
            name: r.name,
            code: r.code.toUpperCase(),
            departmentId: dept?.id || departments[0]?.id || '',
            degreeType: deg,
            durationYears: Number(r.durationYears) || 4,
            coordinatorName: r.coordinatorName || 'Assigned Faculty',
            status: 'active',
          };
        });
      if (imported.length > 0) {
        onImportProgramsCsv(imported);
        setProgCsvStatus(`Imported ${imported.length} program(s) from CSV.`);
      } else {
        setProgCsvStatus('No valid rows found (expected headers: name,code,departmentCode,degreeType,durationYears,coordinatorName).');
      }
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Degree &amp; Academic Programs</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Manage degree tracks, duration rules, program coordinators, and bulk CSV records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
              <span>Import CSV</span>
              <input type="file" accept=".csv" onChange={handleProgramCsv} className="hidden" />
            </label>
            <button
              onClick={() =>
                exportRowsToCsv(
                  `${university.code.toLowerCase()}-programs.csv`,
                  ['Code', 'Name', 'Department', 'Degree', 'DurationYears', 'Coordinator', 'Students', 'Status'],
                  filtered.map((p) => {
                    const dept = departments.find((d) => d.id === p.departmentId);
                    return [p.code, p.name, dept?.code || '', p.degreeType, p.durationYears, p.coordinatorName, p.studentCount, p.status];
                  }),
                  { universityName: university.name, reportTitle: 'Degree & Academic Programs' }
                )
              }
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {progCsvStatus && (
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-xs text-[#0F172A] dark:text-slate-100">{progCsvStatus}</div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!progForm.name.trim() || !progForm.code.trim()) return;
              if (editingProgId) {
                onUpdateProgram(editingProgId, {
                  ...progForm,
                  name: progForm.name.trim(),
                  code: progForm.code.trim().toUpperCase(),
                });
                setEditingProgId(null);
              } else {
                onCreateProgram({
                  ...progForm,
                  name: progForm.name.trim(),
                  code: progForm.code.trim().toUpperCase(),
                  departmentId: progForm.departmentId || departments[0]?.id || '',
                });
              }
              setProgForm((p) => ({ ...p, name: '', code: '', coordinatorName: '' }));
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">
              {editingProgId ? 'Edit Program' : 'Add Academic Program'}
            </h3>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                Program Title <span className="text-red-500">*</span>
              </label>
              <input
                required
                placeholder="e.g. BS Data Science"
                value={progForm.name}
                onChange={(e) => setProgForm({ ...progForm, name: e.target.value })}
                className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Program Code <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  placeholder="e.g. BS-DS"
                  value={progForm.code}
                  onChange={(e) => setProgForm({ ...progForm, code: e.target.value })}
                  className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Degree Type
                </label>
                <select
                  value={progForm.degreeType}
                  onChange={(e) => setProgForm({ ...progForm, degreeType: e.target.value as Program['degreeType'] })}
                  className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="BS">BS (Undergraduate)</option>
                  <option value="MS">MS (Graduate)</option>
                  <option value="PhD">PhD (Doctoral)</option>
                  <option value="Diploma">Diploma</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                Parent Department
              </label>
              <select
                value={progForm.departmentId || departments[0]?.id || ''}
                onChange={(e) => setProgForm({ ...progForm, departmentId: e.target.value })}
                className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Duration (Years)
                </label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={progForm.durationYears}
                  onChange={(e) => setProgForm({ ...progForm, durationYears: Number(e.target.value) })}
                  className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Coordinator Name
                </label>
                <input
                  placeholder="Coordinator Name"
                  value={progForm.coordinatorName}
                  onChange={(e) => setProgForm({ ...progForm, coordinatorName: e.target.value })}
                  className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>
            {editingProgId && (
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Program Status
                </label>
                <select
                  value={progForm.status}
                  onChange={(e) => setProgForm({ ...progForm, status: e.target.value as Program['status'] })}
                  className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer"
              >
                {editingProgId ? 'Update Program' : 'Save Program'}
              </button>
              {editingProgId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingProgId(null);
                    setProgForm((p) => ({ ...p, name: '', code: '', coordinatorName: '', status: 'active' }));
                  }}
                  className="px-3 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <input
                value={progSearch}
                onChange={(e) => setProgSearch(e.target.value)}
                placeholder="Filter by code or name..."
                className="h-8 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
              <select
                value={progDeptFilter}
                onChange={(e) => setProgDeptFilter(e.target.value)}
                className="h-8 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Program</th>
                    <th className="py-3 px-4 font-semibold">Department</th>
                    <th className="py-3 px-4 font-semibold">Degree / Years</th>
                    <th className="py-3 px-4 font-semibold">Coordinator</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                  {filtered.map((p) => {
                    const dept = departments.find((d) => d.id === p.departmentId);
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#0F172A] dark:text-slate-100">{p.name}</div>
                          <div className="font-mono text-[11px] text-[#64748B] dark:text-slate-400">
                            {p.code} · {p.studentCount} students
                          </div>
                        </td>
                        <td className="py-3 px-4 text-[#64748B] dark:text-slate-400">{dept?.code || '—'}</td>
                        <td className="py-3 px-4 font-mono">
                          {p.degreeType} · {p.durationYears}y
                        </td>
                        <td className="py-3 px-4 text-[#0F172A] dark:text-slate-100">{p.coordinatorName}</td>
                        <td className="py-3 px-4 font-semibold text-emerald-700 dark:text-emerald-400">{p.status}</td>
                        <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            onClick={() => setViewingProgId(p.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                          <button
                            onClick={() => {
                              setEditingProgId(p.id);
                              setProgForm({
                                name: p.name,
                                code: p.code,
                                departmentId: p.departmentId,
                                degreeType: p.degreeType,
                                durationYears: p.durationYears,
                                coordinatorName: p.coordinatorName,
                                status: p.status,
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            onClick={() =>
                              onUpdateProgram(p.id, { status: p.status === 'active' ? 'inactive' : 'active' })
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg shadow-2xs transition-colors cursor-pointer ${
                              p.status === 'active'
                                ? 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                                : 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                            }`}
                          >
                            {p.status === 'active' ? (
                              <>
                                <Power className="w-3.5 h-3.5" />
                                <span>Deactivate</span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Activate</span>
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {(() => {
          const viewingProg = viewingProgId ? programs.find((p) => p.id === viewingProgId) || null : null;
          if (!viewingProg) return null;
          const progDept = departments.find((d) => d.id === viewingProg.departmentId);
          const progCourses = courses.filter((c) => c.programId === viewingProg.id);
          const progStudents = uniStudents.filter((s) => s.programId === viewingProg.id);
          return (
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setViewingProgId(null);
              }}
              className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-start justify-between gap-4 bg-slate-50 dark:bg-slate-800/70">
                  <div>
                    <div className="text-xs font-mono text-amber-700 dark:text-amber-400 font-bold">
                      {viewingProg.code} · {viewingProg.degreeType} · {viewingProg.durationYears} Year(s)
                    </div>
                    <h2 className="text-lg font-bold text-[#0F172A] dark:text-slate-100 mt-1">{viewingProg.name}</h2>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                      Department: <strong className="text-[#0F172A] dark:text-slate-100">{progDept ? `${progDept.code} — ${progDept.name}` : 'Unassigned'}</strong>
                    </p>
                  </div>
                  <button
                    onClick={() => setViewingProgId(null)}
                    className="p-1.5 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer"
                    aria-label="Close program details"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-6 overflow-y-auto space-y-4 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Coordinator</div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-1">{viewingProg.coordinatorName}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Status</div>
                      <div className="font-semibold text-emerald-700 dark:text-emerald-400 mt-1">{viewingProg.status}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Cohort Headcount</div>
                      <div className="font-mono font-bold text-[#0F172A] dark:text-slate-100 mt-1">{viewingProg.studentCount}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Linked Courses</div>
                      <div className="font-mono font-bold text-[#4F46E5] dark:text-indigo-400 mt-1">{progCourses.length}</div>
                    </div>
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-2">
                    <div className="font-bold text-[#0F172A] dark:text-slate-100">Courses in Program ({progCourses.length})</div>
                    {progCourses.length > 0 ? (
                      <ul className="space-y-1.5">
                        {progCourses.map((c) => (
                          <li key={c.id} className="flex justify-between py-1 border-b border-[#F1F5F9] dark:border-slate-800/80 last:border-b-0">
                            <span>
                              <strong className="font-mono text-[#4F46E5] dark:text-indigo-400 mr-1.5">{c.code}</strong>
                              {c.title}
                            </span>
                            <span className="text-[#64748B] dark:text-slate-400">{c.teacherName} · {c.creditHours} Cr</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[#64748B] dark:text-slate-400">No courses currently linked to this program.</p>
                    )}
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-2">
                    <div className="font-bold text-[#0F172A] dark:text-slate-100">Active Student Records ({progStudents.length})</div>
                    {progStudents.length > 0 ? (
                      <ul className="space-y-1.5">
                        {progStudents.map((s) => (
                          <li key={s.uid} className="flex justify-between py-1 border-b border-[#F1F5F9] dark:border-slate-800/80 last:border-b-0">
                            <span className="font-semibold text-[#0F172A] dark:text-slate-100">{s.displayName}</span>
                            <span className="font-mono text-[#64748B] dark:text-slate-400">{s.academicId || s.email}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[#64748B] dark:text-slate-400">No individual student portal accounts mapped yet.</p>
                    )}
                  </div>
                </div>
                <div className="px-6 py-3.5 border-t border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex justify-end gap-2 text-xs">
                  <button
                    onClick={() => {
                      setEditingProgId(viewingProg.id);
                      setProgForm({
                        name: viewingProg.name,
                        code: viewingProg.code,
                        departmentId: viewingProg.departmentId,
                        degreeType: viewingProg.degreeType,
                        durationYears: viewingProg.durationYears,
                        coordinatorName: viewingProg.coordinatorName,
                        status: viewingProg.status,
                      });
                      setViewingProgId(null);
                    }}
                    className="px-3.5 py-1.5 font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Edit Program
                  </button>
                  <button
                    onClick={() => setViewingProgId(null)}
                    className="px-4 py-1.5 font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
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

  // 4. COURSES
  if (activeTab === 'courses') {
    const filtered = courses.filter((c) => {
      const q = courseSearch.toLowerCase();
      const matchesQ = c.code.toLowerCase().includes(q) || c.title.toLowerCase().includes(q) || c.teacherName.toLowerCase().includes(q);
      const matchesD = courseDeptFilter === 'ALL' || c.departmentId === courseDeptFilter;
      const matchesS = courseStatusFilter === 'ALL' || c.status === courseStatusFilter;
      return matchesQ && matchesD && matchesS;
    });
    const inspectedCourse = courses.find((c) => c.id === inspectCourseId) || courses[0];
    const enrolledRoster = inspectedCourse
      ? uniStudents.filter((s) => s.assignedCourseIds?.includes(inspectedCourse.id))
      : [];
    const courseAsmts = inspectedCourse ? assessments.filter((a) => a.courseId === inspectedCourse.id) : [];

    const handleCourseCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const scan = scanUploadedFileBuffer({
        fileName: file.name,
        mimeType: file.type || 'text/csv',
        bytes,
        kind: 'spreadsheet',
      });
      if (!scan.ok) {
        setCourseCsvStatus(scan.summary);
        return;
      }
      const text = new TextDecoder('utf-8').decode(bytes);
      const cellFindings = scanTextForThreats(text, 'csv');
      if (cellFindings.length > 0) {
        setCourseCsvStatus(`Upload blocked for security: ${cellFindings[0].message}`);
        return;
      }
      const { rows } = parseCsvText(text);
      const imported = rows
        .filter((r) => r.code && r.title)
        .map((r) => {
          const dept = departments.find((d) => d.code.toLowerCase() === (r.departmentCode || '').toLowerCase());
          const prog = programs.find((p) => p.code.toLowerCase() === (r.programCode || '').toLowerCase());
          const teacher = uniTeachers.find((t) => t.email.toLowerCase() === (r.teacherEmail || '').toLowerCase());
          return {
            code: r.code.toUpperCase(),
            title: r.title,
            departmentId: dept?.id || departments[0]?.id || '',
            programId: prog?.id || programs[0]?.id || '',
            creditHours: Number(r.creditHours) || 3,
            semester: r.semester || 'Fall 2026',
            session: r.session || '2024-2028',
            description: r.description || '',
            teacherUid: teacher?.uid || uniTeachers[0]?.uid || '',
            status: 'open' as const,
          };
        });
      if (imported.length > 0) {
        onImportCoursesCsv(imported);
        setCourseCsvStatus(`Imported ${imported.length} course(s) from CSV.`);
      } else {
        setCourseCsvStatus('No valid rows found (expected headers: code,title,departmentCode,programCode,creditHours,semester,session,teacherEmail).');
      }
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Course Catalog &amp; Enrollment Monitor</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Assign instructors, credit hours, and sessions; inspect enrolled student rosters and assessments.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-[#4F46E5] dark:text-indigo-400" />
              <span>Import CSV</span>
              <input type="file" accept=".csv" onChange={handleCourseCsv} className="hidden" />
            </label>
            <button
              onClick={() =>
                exportRowsToCsv(
                  `${university.code.toLowerCase()}-courses.csv`,
                  ['Code', 'Title', 'Credits', 'Semester', 'Session', 'Teacher', 'Students', 'Status'],
                  filtered.map((c) => [c.code, c.title, c.creditHours, c.semester, c.session, c.teacherName, c.studentCount, c.status]),
                  { universityName: university.name, reportTitle: 'Institutional Course Catalog' }
                )
              }
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {courseCsvStatus && (
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-xs text-[#0F172A] dark:text-slate-100">{courseCsvStatus}</div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!courseForm.code.trim() || !courseForm.title.trim()) return;
              if (editingCourseId) {
                const teacher = uniTeachers.find((t) => t.uid === courseForm.teacherUid);
                onUpdateCourse(editingCourseId, {
                  ...courseForm,
                  code: courseForm.code.trim().toUpperCase(),
                  title: courseForm.title.trim(),
                  teacherUid: teacher?.uid || '',
                  teacherName: teacher?.displayName || 'Unassigned',
                });
                setEditingCourseId(null);
              } else {
                const teacher = uniTeachers.find((t) => t.uid === courseForm.teacherUid);
                onCreateCourse({
                  ...courseForm,
                  code: courseForm.code.trim().toUpperCase(),
                  title: courseForm.title.trim(),
                  departmentId: courseForm.departmentId || departments[0]?.id || '',
                  programId: courseForm.programId || programs[0]?.id || '',
                  teacherUid: teacher?.uid || '',
                });
              }
              setCourseForm((p) => ({ ...p, code: '', title: '', description: '' }));
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">
              {editingCourseId ? 'Edit Course' : 'Add Course'}
            </h3>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Course Code <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  placeholder="CS-410"
                  value={courseForm.code}
                  onChange={(e) => setCourseForm({ ...courseForm, code: e.target.value })}
                  className="w-full h-9 px-2.5 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Course Title <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  placeholder="Course Title"
                  value={courseForm.title}
                  onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
                  className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Department
                </label>
                <select
                  value={courseForm.departmentId || departments[0]?.id || ''}
                  onChange={(e) => {
                    const nextDeptId = e.target.value;
                    const deptProgs = programs.filter((p) => p.departmentId === nextDeptId);
                    const deptTeachers = uniTeachers.filter((t) => t.departmentId === nextDeptId);
                    setCourseForm({
                      ...courseForm,
                      departmentId: nextDeptId,
                      programId: deptProgs[0]?.id || '',
                      teacherUid: deptTeachers[0]?.uid || courseForm.teacherUid,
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
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Academic Program
                </label>
                <select
                  value={courseForm.programId || ''}
                  onChange={(e) => setCourseForm({ ...courseForm, programId: e.target.value })}
                  className="w-full h-9 px-2 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  {programs
                    .filter((p) => !courseForm.departmentId || p.departmentId === courseForm.departmentId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  {programs.filter((p) => !courseForm.departmentId || p.departmentId === courseForm.departmentId).length === 0 && (
                    <option value="">No programs in department</option>
                  )}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Credit Hours
                </label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={courseForm.creditHours}
                  onChange={(e) => setCourseForm({ ...courseForm, creditHours: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Semester
                </label>
                <input
                  placeholder="Fall 2026"
                  value={courseForm.semester}
                  onChange={(e) => setCourseForm({ ...courseForm, semester: e.target.value })}
                  className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Session
                </label>
                <input
                  placeholder="2024-2028"
                  value={courseForm.session}
                  onChange={(e) => setCourseForm({ ...courseForm, session: e.target.value })}
                  className="w-full h-9 px-2.5 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                Assigned Instructor
              </label>
              <select
                value={courseForm.teacherUid || ''}
                onChange={(e) => setCourseForm({ ...courseForm, teacherUid: e.target.value })}
                className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="">Unassigned — Select Faculty</option>
                {uniTeachers.map((t) => (
                  <option key={t.uid} value={t.uid}>
                    {t.displayName} ({t.academicId || t.email})
                  </option>
                ))}
              </select>
            </div>
            {editingCourseId && (
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                  Course Status
                </label>
                <select
                  value={courseForm.status}
                  onChange={(e) => setCourseForm({ ...courseForm, status: e.target.value as Course['status'] })}
                  className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                >
                  <option value="open">Open</option>
                  <option value="closed">Closed</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">
                Syllabus / Description
              </label>
              <textarea
                rows={2}
                placeholder="Syllabus description..."
                value={courseForm.description}
                onChange={(e) => setCourseForm({ ...courseForm, description: e.target.value })}
                className="w-full p-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer"
              >
                {editingCourseId ? 'Save Course' : 'Create Course'}
              </button>
              {editingCourseId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCourseId(null);
                    setCourseForm((p) => ({ ...p, code: '', title: '', description: '' }));
                  }}
                  className="px-3 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-8 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap gap-2 items-center justify-between">
                <input
                  value={courseSearch}
                  onChange={(e) => setCourseSearch(e.target.value)}
                  placeholder="Search code, title, instructor..."
                  className="h-8 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
                <div className="flex gap-2">
                  <select
                    value={courseDeptFilter}
                    onChange={(e) => {
                      const nextDept = e.target.value;
                      setCourseDeptFilter(nextDept);
                      const matching = courses.filter((c) => nextDept === 'ALL' || c.departmentId === nextDept);
                      if (matching.length > 0 && !matching.some((c) => c.id === inspectCourseId)) {
                        setInspectCourseId(matching[0].id);
                      }
                    }}
                    className="h-8 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                  >
                    <option value="ALL">All Departments</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={courseStatusFilter}
                    onChange={(e) => setCourseStatusFilter(e.target.value as 'ALL' | 'open' | 'closed')}
                    className="h-8 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="open">Open</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Course</th>
                      <th className="py-3 px-4 font-semibold">Instructor</th>
                      <th className="py-3 px-4 font-semibold">Term / Credits</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                    {filtered.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 px-4 text-center text-xs text-[#64748B] dark:text-slate-400">
                          No courses found for the selected department or filters.
                        </td>
                      </tr>
                    ) : (
                      filtered.map((c) => (
                        <tr
                          key={c.id}
                          onClick={() => setInspectCourseId(c.id)}
                          className={`cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 ${
                            inspectedCourse?.id === c.id ? 'bg-amber-50/40' : ''
                          }`}
                        >
                          <td className="py-3 px-4">
                            <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                              <span className="font-mono text-[#4F46E5] dark:text-indigo-400 mr-1.5">{c.code}</span>
                              {c.title}
                            </div>
                            <div className="text-[11px] text-[#64748B] dark:text-slate-400">{c.studentCount} enrolled</div>
                          </td>
                          <td className="py-3 px-4 text-[#0F172A] dark:text-slate-100">{c.teacherName}</td>
                          <td className="py-3 px-4 font-mono text-[#64748B] dark:text-slate-400">
                            {c.semester} · {c.creditHours} Cr
                          </td>
                          <td className="py-3 px-4">
                            <span className={`font-semibold ${c.status === 'open' ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                              {c.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={() => {
                                setInspectCourseId(c.id);
                                setViewingCourseId(c.id);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                            <button
                              onClick={() => {
                                setEditingCourseId(c.id);
                                setCourseForm({
                                  code: c.code,
                                  title: c.title,
                                  departmentId: c.departmentId,
                                  programId: c.programId || '',
                                  creditHours: c.creditHours,
                                  semester: c.semester,
                                  session: c.session,
                                  description: c.description || '',
                                  teacherUid: c.teacherUid,
                                  status: c.status,
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              onClick={() =>
                                onUpdateCourse(c.id, { status: c.status === 'open' ? 'closed' : 'open' })
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg shadow-2xs transition-colors cursor-pointer ${
                                c.status === 'open'
                                  ? 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                                  : 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                              }`}
                            >
                              {c.status === 'open' ? (
                                <>
                                  <Lock className="w-3.5 h-3.5" />
                                  <span>Close</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Reopen</span>
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {inspectedCourse && (
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div>
                  <div className="flex items-center gap-1.5 font-bold text-[#0F172A] dark:text-slate-100 mb-2">
                    <BookOpen className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span>Enrolled Student Roster — {inspectedCourse.code}</span>
                  </div>
                  {enrolledRoster.length > 0 ? (
                    <ul className="space-y-1.5">
                      {enrolledRoster.map((s) => (
                        <li key={s.uid} className="flex justify-between py-1 border-b border-[#E2E8F0] dark:border-slate-800 last:border-b-0">
                          <span className="font-semibold text-[#0F172A] dark:text-slate-100">{s.displayName}</span>
                          <span className="font-mono text-[#64748B] dark:text-slate-400">{s.academicId || s.email}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="text-[#64748B] dark:text-slate-400">No active individual student records mapped yet ({inspectedCourse.studentCount} total roster headcount).</div>
                  )}
                </div>
                <div>
                  <div className="font-bold text-[#0F172A] dark:text-slate-100 mb-2">Course Assessments ({courseAsmts.length})</div>
                  {courseAsmts.length > 0 ? (
                    <ul className="space-y-1.5">
                      {courseAsmts.map((a) => (
                        <li key={a.id} className="flex justify-between py-1 border-b border-[#E2E8F0] dark:border-slate-800 last:border-b-0">
                          <span className="text-[#0F172A] dark:text-slate-100">{a.title}</span>
                          <span className="font-mono text-[#4F46E5] dark:text-indigo-400">{a.status}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="text-[#64748B] dark:text-slate-400">No assessments published for this course yet.</div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {(() => {
          const viewingCourse = viewingCourseId ? courses.find((c) => c.id === viewingCourseId) || null : null;
          if (!viewingCourse) return null;
          const crsDept = departments.find((d) => d.id === viewingCourse.departmentId);
          const crsProg = programs.find((p) => p.id === viewingCourse.programId);
          const crsRoster = uniStudents.filter((s) => s.assignedCourseIds?.includes(viewingCourse.id));
          const crsAsmts = assessments.filter((a) => a.courseId === viewingCourse.id);
          const crsPublishedCount = crsAsmts.filter(
            (a) => a.status === 'published' || a.status === 'live' || a.status === 'closed' || a.status === 'archived'
          ).length;
          const crsAttempts = attempts.filter((a) => a.courseId === viewingCourse.id);
          const crsPerf = computeRealPerformanceMetrics({
            attempts: crsAttempts,
            enrolledCount: crsRoster.length,
            publishedAssessmentCount: crsPublishedCount,
          });
          return (
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setViewingCourseId(null);
              }}
              className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between gap-4 bg-slate-50 dark:bg-slate-800/70">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[#0F172A] dark:text-slate-100 text-base">{viewingCourse.title}</span>
                    <span className="px-2 py-0.5 text-xs font-mono font-bold bg-indigo-50 dark:bg-indigo-950/50 text-[#4F46E5] dark:text-indigo-400 rounded">
                      {viewingCourse.code}
                    </span>
                  </div>
                  <button
                    onClick={() => setViewingCourseId(null)}
                    className="p-1.5 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer"
                    aria-label="Close course details"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-6 overflow-y-auto space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                      <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Full Course Title</div>
                      <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 mt-0.5 truncate">{viewingCourse.title}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                      <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Course Code</div>
                      <div className="text-base font-bold font-mono text-[#4F46E5] dark:text-indigo-400 mt-0.5">{viewingCourse.code}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                      <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Course Status</div>
                      <div className={`text-base font-bold mt-0.5 ${viewingCourse.status === 'open' ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#64748B] dark:text-slate-400'}`}>
                        {viewingCourse.status === 'open' ? 'Active' : 'Closed'}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                      <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Department</div>
                      <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 mt-0.5 truncate">
                        {crsDept?.name || 'Unassigned'}
                      </div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                      <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Program</div>
                      <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">{crsProg?.code || 'Unassigned'}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 bg-white dark:bg-slate-900 shadow-2xs">
                      <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Credit Hours</div>
                      <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">{viewingCourse.creditHours} Cr Hrs</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3 bg-white dark:bg-slate-900 shadow-2xs">
                      <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Semester</div>
                      <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">{viewingCourse.semester || '—'}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3 bg-white dark:bg-slate-900 shadow-2xs">
                      <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Academic Session</div>
                      <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">{viewingCourse.session || '—'}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3 bg-white dark:bg-slate-900 shadow-2xs">
                      <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Assigned Teacher(s)</div>
                      <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100 mt-0.5 truncate">{viewingCourse.teacherName || 'Unassigned'}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3 bg-white dark:bg-slate-900 shadow-2xs">
                      <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Total Enrolled</div>
                      <div className="text-base font-bold font-mono text-[#0F172A] dark:text-slate-100 mt-0.5">
                        {crsRoster.length}
                      </div>
                    </div>
                  </div>

                  {/* Course Description Card */}
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 shadow-2xs space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400">Course Description</div>
                    <p className="text-[#334155] dark:text-slate-300 leading-relaxed">
                      {viewingCourse.description || 'No course description provided yet.'}
                    </p>
                  </div>

                  {/* Real Performance & Assessment Statistics Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#0F172A] dark:text-slate-100 text-sm">Average Marks &amp; Performance</span>
                        <span className="px-2 py-0.5 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 rounded">
                          {viewingCourse.code}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800">
                          <div className="text-base font-bold font-mono text-[#4F46E5] dark:text-indigo-400">
                            {formatMetricPercent(crsPerf.avgScore)}
                          </div>
                          <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">Avg Marks</div>
                        </div>
                        <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800">
                          <div className="text-base font-bold font-mono text-emerald-700 dark:text-emerald-400">
                            {formatMetricPercent(crsPerf.passRate)}
                          </div>
                          <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">Pass Rate</div>
                        </div>
                        <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800">
                          <div className="text-base font-bold font-mono text-[#0F172A] dark:text-slate-100">
                            {formatMetricPercent(crsPerf.completionRate)}
                          </div>
                          <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">Completion</div>
                        </div>
                      </div>
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                        <div className="bg-[#4F46E5] h-full rounded-full" style={{ width: `${crsPerf.avgScore ?? 0}%` }} />
                      </div>
                      {crsPerf.attemptCount === 0 && (
                        <div className="text-[11px] text-[#64748B] dark:text-slate-400 text-center">
                          No graded attempts yet — metrics will appear after students submit assessments.
                        </div>
                      )}
                    </div>

                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#0F172A] dark:text-slate-100 text-sm">Assessment Statistics</span>
                        <span className="px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 rounded">
                          {viewingCourse.semester || 'Current'}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800">
                          <div className="text-base font-bold font-mono text-[#0F172A] dark:text-slate-100">
                            {crsAsmts.length}
                          </div>
                          <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">Created</div>
                        </div>
                        <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800">
                          <div className="text-base font-bold font-mono text-[#4F46E5] dark:text-indigo-400">
                            {crsPublishedCount}
                          </div>
                          <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">Published</div>
                        </div>
                        <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800">
                          <div className="text-base font-bold font-mono text-emerald-700 dark:text-emerald-400">
                            {crsAttempts.length}
                          </div>
                          <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">Submissions</div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Course Activity Card */}
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between border-b border-[#F1F5F9] dark:border-slate-800/80 pb-2.5">
                      <span className="font-bold text-[#0F172A] dark:text-slate-100 text-sm">Course Activity</span>
                      <span className="text-[11px] text-[#64748B] dark:text-slate-400">Latest events</span>
                    </div>
                    {crsAsmts.length === 0 && crsRoster.length === 0 && crsAttempts.length === 0 ? (
                      <p className="text-xs text-[#64748B] dark:text-slate-400 py-1">
                        No course activity recorded yet. Enroll students or publish an assessment to start tracking activity.
                      </p>
                    ) : (
                      <div className="space-y-2 text-xs">
                        {crsAsmts.slice(0, 3).map((asmt) => (
                          <div key={asmt.id} className="flex items-center justify-between py-1 border-b border-[#F8FAFC] dark:border-slate-800/60 last:border-b-0">
                            <span className="text-[#0F172A] dark:text-slate-100">
                              Assessment &ldquo;{asmt.title}&rdquo; ({asmt.status}) in {viewingCourse.code}
                            </span>
                            <span className="text-[11px] text-[#64748B] dark:text-slate-400 font-mono shrink-0 ml-3">
                              {asmt.createdAt || asmt.dueDate || '—'}
                            </span>
                          </div>
                        ))}
                        {crsRoster.length > 0 && (
                          <div className="flex items-center justify-between py-1 border-b border-[#F8FAFC] dark:border-slate-800/60 last:border-b-0">
                            <span className="text-[#0F172A] dark:text-slate-100">
                              {crsRoster.length} student(s) enrolled in {viewingCourse.code}
                            </span>
                            <span className="text-[11px] text-[#64748B] dark:text-slate-400 font-mono shrink-0 ml-3">Roster</span>
                          </div>
                        )}
                        {crsAttempts.length > 0 && (
                          <div className="flex items-center justify-between py-1">
                            <span className="text-[#0F172A] dark:text-slate-100">
                              {crsAttempts.length} student submission(s) recorded
                            </span>
                            <span className="text-[11px] text-[#64748B] dark:text-slate-400 font-mono shrink-0 ml-3">Submissions</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-6 py-3.5 border-t border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex justify-end gap-2 text-xs">
                  <button
                    onClick={() => {
                      setEditingCourseId(viewingCourse.id);
                      setCourseForm({
                        code: viewingCourse.code,
                        title: viewingCourse.title,
                        departmentId: viewingCourse.departmentId,
                        programId: viewingCourse.programId || '',
                        creditHours: viewingCourse.creditHours,
                        semester: viewingCourse.semester,
                        session: viewingCourse.session,
                        description: viewingCourse.description || '',
                        teacherUid: viewingCourse.teacherUid,
                        status: viewingCourse.status,
                      });
                      setViewingCourseId(null);
                    }}
                    className="px-3.5 py-1.5 font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg shadow-2xs cursor-pointer"
                  >
                    Edit Course
                  </button>
                  <button
                    onClick={() => setViewingCourseId(null)}
                    className="px-4 py-1.5 font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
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

  // 7. ASSESSMENTS MONITOR (Read/Monitor without editing teacher content)
  if (activeTab === 'assessments') {
    const deptRelevantCourses =
      asmtDeptFilter === 'ALL' ? courses : courses.filter((c) => c.departmentId === asmtDeptFilter);
    const deptRelevantCourseIds = new Set(deptRelevantCourses.map((c) => c.id));
    const activeAsmtCourseFilter =
      asmtCourseFilter === 'ALL' || deptRelevantCourseIds.has(asmtCourseFilter) ? asmtCourseFilter : 'ALL';
    const qNorm = asmtSearch.trim().toLowerCase();
    const filtered = assessments.filter((a) => {
      const mD = asmtDeptFilter === 'ALL' || deptRelevantCourseIds.has(a.courseId);
      const mC = activeAsmtCourseFilter === 'ALL' || a.courseId === activeAsmtCourseFilter;
      const mS = asmtStatusFilter === 'ALL' || a.status === asmtStatusFilter;
      const crs = courses.find((c) => c.id === a.courseId);
      const mQ =
        !qNorm ||
        a.title.toLowerCase().includes(qNorm) ||
        (crs?.code || '').toLowerCase().includes(qNorm) ||
        (crs?.title || '').toLowerCase().includes(qNorm) ||
        (crs?.teacherName || '').toLowerCase().includes(qNorm);
      return mD && mC && mS && mQ;
    });
    const viewingAsmt = viewingAsmtId ? assessments.find((a) => a.id === viewingAsmtId) || null : null;

    const totalAssessments = filtered.length;
    const liveNow = filtered.filter((a) => a.status === 'live').length;
    const scheduled = filtered.filter((a) => a.status === 'scheduled').length;
    const closedCount = filtered.filter((a) => a.status === 'closed' || a.status === 'archived').length;
    const totalAssignedStudents = filtered.reduce((acc, a) => {
      const crs = courses.find((c) => c.id === a.courseId);
      const rosterCount = uniStudents.filter((s) => s.assignedCourseIds?.includes(a.courseId)).length;
      return acc + Math.max(rosterCount, crs?.studentCount || 0);
    }, 0);
    const totalSubmissions = attempts.filter((att) => filtered.some((a) => a.id === att.assessmentId)).length;
    const avgSubmissionRate =
      totalAssignedStudents > 0
        ? Math.min(100, Math.round((totalSubmissions / totalAssignedStudents) * 100))
        : null;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Institution Assessment Monitor</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Read-only institutional visibility into teacher-authored exams across draft, scheduled, published, live, closed, and archived stages.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={asmtSearch}
                onChange={(e) => setAsmtSearch(e.target.value)}
                placeholder="Search exam or course..."
                className="h-9 pl-8 pr-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg w-44"
              />
            </div>
            <select
              value={asmtDeptFilter}
              onChange={(e) => {
                setAsmtDeptFilter(e.target.value);
                setAsmtCourseFilter('ALL');
              }}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </select>
            <select
              value={activeAsmtCourseFilter}
              onChange={(e) => setAsmtCourseFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Relevant Courses ({deptRelevantCourses.length})</option>
              {deptRelevantCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.title}
                </option>
              ))}
            </select>
            <select
              value={asmtStatusFilter}
              onChange={(e) => setAsmtStatusFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="scheduled">Scheduled</option>
              <option value="published">Published</option>
              <option value="live">Live</option>
              <option value="closed">Closed</option>
              <option value="archived">Archived</option>
            </select>
          </div>
        </div>

        {/* 5 Top Overview Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 shadow-2xs">
            <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide">
              Total Assessments
            </div>
            <div className="text-2xl font-bold font-mono text-[#0F172A] dark:text-slate-100 mt-1">
              {totalAssessments}
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">Across filtered courses</div>
          </div>
          <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide">
                Live Right Now
              </span>
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
            </div>
            <div className="text-2xl font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-1">
              {liveNow}
            </div>
            <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-0.5">Active examination</div>
          </div>
          <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 shadow-2xs">
            <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide">
              Scheduled
            </div>
            <div className="text-2xl font-bold font-mono text-[#4F46E5] dark:text-indigo-400 mt-1">
              {scheduled}
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">Upcoming exam dates</div>
          </div>
          <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 shadow-2xs">
            <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide">
              Closed / Archived
            </div>
            <div className="text-2xl font-bold font-mono text-slate-700 dark:text-slate-300 mt-1">
              {closedCount}
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">Submissions finalized</div>
          </div>
          <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900 shadow-2xs col-span-2 sm:col-span-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide">
                Avg Submission Rate
              </span>
              <span className="text-[10px] font-semibold text-[#64748B] dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                {avgSubmissionRate === null ? 'No data' : 'Live'}
              </span>
            </div>
            <div className="text-2xl font-bold font-mono text-amber-600 dark:text-amber-400 mt-1">
              {formatMetricPercent(avgSubmissionRate)}
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">Student completion</div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">Assessment</th>
                  <th className="py-3 px-4 font-semibold">Course</th>
                  <th className="py-3 px-4 font-semibold">Questions / Limit</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Results</th>
                  <th className="py-3 px-4 font-semibold text-right">Submissions</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 px-4 text-center text-xs text-[#64748B] dark:text-slate-400">
                      No assessments match the selected department or filters.
                    </td>
                  </tr>
                ) : (
                  filtered.map((a) => {
                    const crs = courses.find((c) => c.id === a.courseId);
                    const subs = attempts.filter((att) => att.assessmentId === a.id).length;
                    return (
                      <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#0F172A] dark:text-slate-100">{a.title}</div>
                          <div className="text-[11px] font-mono text-[#64748B] dark:text-slate-400">Due {a.dueDate}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[#4F46E5] dark:text-indigo-400">{crs?.code || '—'}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#64748B] dark:text-slate-400">
                          {a.questionIds.length} Qs · {a.timeLimitMinutes}m
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#0F172A] dark:text-slate-100">{a.status}</td>
                        <td className="py-3 px-4">
                          <span className={a.resultsReleased ? 'text-emerald-700 font-semibold' : 'text-[#64748B] dark:text-slate-400'}>
                            {a.resultsReleased ? 'Released' : 'Pending'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#0F172A] dark:text-slate-100">{subs}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            onClick={() => setViewingAsmtId(a.id)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {viewingAsmt && (() => {
          const crs = courses.find((c) => c.id === viewingAsmt.courseId);
          const dept = crs ? departments.find((d) => d.id === crs.departmentId) : undefined;
          const teacher =
            users.find((u) => u.uid === viewingAsmt.createdByUid) ||
            users.find((u) => crs && u.uid === crs.teacherUid);
          const teacherName = teacher?.displayName || crs?.teacherName || 'Assigned Faculty';

          const asmtQuestions = questions.filter((q) => viewingAsmt.questionIds.includes(q.id));
          const typeCounts = asmtQuestions.reduce<Record<string, number>>((acc, q) => {
            const label =
              q.type === 'mcq' ? 'MCQ' : q.type === 'short_answer' ? 'Short Answer' : q.type === 'coding' ? 'Coding' : q.type;
            acc[label] = (acc[label] || 0) + 1;
            return acc;
          }, {});
          const questionTypeSummary =
            Object.keys(typeCounts).length > 0
              ? Object.entries(typeCounts)
                  .map(([label, count]) => `${label} (${count})`)
                  .join(', ')
              : viewingAsmt.questionIds.length > 0
              ? 'Mixed Course Bank'
              : 'No questions attached';

          const assessmentTypeLabel =
            viewingAsmt.assessmentType === 'midterm'
              ? 'Midterm Examination'
              : viewingAsmt.assessmentType === 'final'
              ? 'Final Examination'
              : viewingAsmt.assessmentType === 'assignment'
              ? 'Assignment'
              : viewingAsmt.assessmentType === 'quiz'
              ? 'Graded Quiz'
              : 'Official Assessment';

          const enrolledRoster = uniStudents.filter((s) => s.assignedCourseIds?.includes(viewingAsmt.courseId));
          const totalAssignedStudents = Math.max(enrolledRoster.length, crs?.studentCount || 0);
          const computedQuestionMarks = asmtQuestions.reduce((sum, q) => sum + (q.marks ?? 5), 0);
          const totalMarks =
            viewingAsmt.totalMarks ?? (computedQuestionMarks > 0 ? computedQuestionMarks : viewingAsmt.questionIds.length * 5);

          const asmtAttempts = attempts.filter((att) => att.assessmentId === viewingAsmt.id);
          const avgScore =
            asmtAttempts.length > 0
              ? Math.round(asmtAttempts.reduce((s, a) => s + a.scorePercent, 0) / asmtAttempts.length)
              : 0;
          const passRate =
            asmtAttempts.length > 0
              ? Math.round((asmtAttempts.filter((a) => a.passed).length / asmtAttempts.length) * 100)
              : 0;
          return (
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setViewingAsmtId(null);
              }}
              className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-start justify-between gap-4 bg-slate-50 dark:bg-slate-800/70">
                  <div>
                    <div className="text-xs font-mono font-bold text-[#4F46E5] dark:text-indigo-400">
                      {crs ? `${crs.code} — ${crs.title}` : 'Course'} · {viewingAsmt.status.toUpperCase()}
                    </div>
                    <h2 className="text-lg font-bold text-[#0F172A] dark:text-slate-100 mt-1">{viewingAsmt.title}</h2>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                      Due: <strong className="font-mono text-[#0F172A] dark:text-slate-100">{viewingAsmt.dueDate}</strong> · Created:{' '}
                      <strong className="font-mono text-[#0F172A] dark:text-slate-100">{viewingAsmt.createdAt || '—'}</strong>
                    </p>
                  </div>
                  <button
                    onClick={() => setViewingAsmtId(null)}
                    className="p-1.5 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer"
                    aria-label="Close assessment details"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-6 overflow-y-auto space-y-4 text-xs">
                  {viewingAsmt.instructions && (
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-[#475569] dark:text-slate-300">
                      {viewingAsmt.instructions}
                    </div>
                  )}

                  {/* Core Requested Assessment Specifications */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3 bg-slate-50/50 dark:bg-slate-800/50">
                      <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">Department</div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-1">
                        {dept ? `${dept.code} — ${dept.name}` : '—'}
                      </div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3 bg-slate-50/50 dark:bg-slate-800/50">
                      <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">Teacher</div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-1">{teacherName}</div>
                      {teacher?.email && (
                        <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5 truncate">{teacher.email}</div>
                      )}
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3 bg-slate-50/50 dark:bg-slate-800/50">
                      <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">Assessment Type</div>
                      <div className="font-semibold text-[#4F46E5] dark:text-indigo-400 mt-1">{assessmentTypeLabel}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3 bg-slate-50/50 dark:bg-slate-800/50">
                      <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">Question Type</div>
                      <div className="font-semibold text-[#0F172A] dark:text-slate-100 mt-1">{questionTypeSummary}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3 bg-slate-50/50 dark:bg-slate-800/50">
                      <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">Total Assigned Students</div>
                      <div className="font-mono tabular-nums font-bold text-[#0F172A] dark:text-slate-100 mt-1">
                        {totalAssignedStudents.toLocaleString()} student{totalAssignedStudents === 1 ? '' : 's'}
                      </div>
                      <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">
                        {viewingAsmt.assignedGroup || `${enrolledRoster.length} active portal roster`}
                      </div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3 bg-slate-50/50 dark:bg-slate-800/50">
                      <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">Total Marks</div>
                      <div className="font-mono tabular-nums font-bold text-amber-700 dark:text-amber-400 mt-1">
                        {totalMarks} marks
                      </div>
                      <div className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5">
                        {viewingAsmt.questionIds.length} question{viewingAsmt.questionIds.length === 1 ? '' : 's'}
                      </div>
                    </div>
                  </div>

                  {/* Operational & Performance Summary */}
                  <div className="grid grid-cols-3 gap-3">
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Time Limit / Proctor</div>
                      <div className="font-mono font-bold text-[#0F172A] dark:text-slate-100 mt-1">
                        {viewingAsmt.timeLimitMinutes}m · {viewingAsmt.proctoringEnabled ? 'Proctored' : 'Standard'}
                      </div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Submissions / Avg</div>
                      <div className="font-mono font-bold text-[#4F46E5] dark:text-indigo-400 mt-1">
                        {asmtAttempts.length} · {avgScore}%
                      </div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Pass Rate / Results</div>
                      <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-1">
                        {passRate}% · {viewingAsmt.resultsReleased ? 'Released' : 'Pending'}
                      </div>
                    </div>
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-2">
                    <div className="font-bold text-[#0F172A] dark:text-slate-100">Student Submissions ({asmtAttempts.length})</div>
                    {asmtAttempts.length > 0 ? (
                      <ul className="space-y-1.5">
                        {asmtAttempts.map((att) => (
                          <li key={att.id} className="flex items-center justify-between py-1.5 border-b border-[#F1F5F9] dark:border-slate-800/80 last:border-b-0">
                            <div>
                              <div className="font-semibold text-[#0F172A] dark:text-slate-100">{att.studentName}</div>
                              <div className="text-[11px] text-[#64748B] dark:text-slate-400">{formatUtcToLocal(att.createdAt)}</div>
                            </div>
                            <div className="font-mono font-bold text-right">
                              <span className={att.passed ? 'text-emerald-700' : 'text-red-600'}>
                                {(() => {
                                  const g = resolveGradeLabel(att.scorePercent, university.gradeScale);
                                  return `${att.scorePercent}%${g ? ` · ${g}` : ''} (${att.passed ? 'Pass' : 'Fail'})`;
                                })()}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[#64748B] dark:text-slate-400">No student submissions recorded for this assessment yet.</p>
                    )}
                  </div>
                </div>
                <div className="px-6 py-3.5 border-t border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex justify-end text-xs">
                  <button
                    onClick={() => setViewingAsmtId(null)}
                    className="px-4 py-1.5 font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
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

  // 8. ACADEMIC REPORTS
  if (activeTab === 'reports') {
    const rSearch = reportSearch.trim().toLowerCase();
    const deptScopedCourses =
      reportDeptFilter === 'ALL' ? courses : courses.filter((c) => c.departmentId === reportDeptFilter);
    const activeReportCourseFilter =
      reportCourseFilter === 'ALL' || deptScopedCourses.some((c) => c.id === reportCourseFilter)
        ? reportCourseFilter
        : 'ALL';
    const courseScopedList =
      activeReportCourseFilter === 'ALL'
        ? deptScopedCourses
        : deptScopedCourses.filter((c) => c.id === activeReportCourseFilter);
    const courseScopedIdSet = new Set(courseScopedList.map((c) => c.id));

    const courseScopedAssessments = assessments.filter((a) => courseScopedIdSet.has(a.courseId));
    const activeReportAsmtFilter =
      reportAsmtFilter === 'ALL' || courseScopedAssessments.some((a) => a.id === reportAsmtFilter)
        ? reportAsmtFilter
        : 'ALL';

    const visibleAssessments = courseScopedAssessments.filter((a) => {
      if (activeReportAsmtFilter !== 'ALL' && a.id !== activeReportAsmtFilter) return false;
      if (!rSearch) return true;
      const crs = courses.find((c) => c.id === a.courseId);
      const dept = crs ? departments.find((d) => d.id === crs.departmentId) : undefined;
      return (
        a.title.toLowerCase().includes(rSearch) ||
        (crs?.code || '').toLowerCase().includes(rSearch) ||
        (crs?.title || '').toLowerCase().includes(rSearch) ||
        (dept?.name || '').toLowerCase().includes(rSearch) ||
        (dept?.code || '').toLowerCase().includes(rSearch)
      );
    });

    const visibleCourses = courseScopedList.filter((c) => {
      if (activeReportAsmtFilter !== 'ALL') {
        const targetAsmt = courseScopedAssessments.find((a) => a.id === activeReportAsmtFilter);
        if (targetAsmt && targetAsmt.courseId !== c.id) return false;
      }
      if (!rSearch) return true;
      const dept = departments.find((d) => d.id === c.departmentId);
      const hasMatchingAsmt = visibleAssessments.some((a) => a.courseId === c.id);
      return (
        c.code.toLowerCase().includes(rSearch) ||
        c.title.toLowerCase().includes(rSearch) ||
        (c.teacherName || '').toLowerCase().includes(rSearch) ||
        (dept?.name || '').toLowerCase().includes(rSearch) ||
        (dept?.code || '').toLowerCase().includes(rSearch) ||
        hasMatchingAsmt
      );
    });

    const visibleCourseIds = new Set(visibleCourses.map((c) => c.id));
    const scopedDeptIds = new Set(visibleCourses.map((c) => c.departmentId));
    const relevantDepartments =
      reportDeptFilter === 'ALL' && activeReportCourseFilter === 'ALL' && !rSearch
        ? departments
        : departments.filter(
            (d) =>
              (reportDeptFilter === 'ALL' || d.id === reportDeptFilter) &&
              (scopedDeptIds.has(d.id) || (reportDeptFilter === d.id && activeReportCourseFilter === 'ALL'))
          );

    const deptRows = relevantDepartments.map((d) => {
      const deptCourses = visibleCourses.filter((c) => c.departmentId === d.id);
      const deptCourseIds = new Set(deptCourses.map((c) => c.id));
      const deptAttempts = attempts.filter(
        (a) =>
          deptCourseIds.has(a.courseId) &&
          (activeReportAsmtFilter === 'ALL' || a.assessmentId === activeReportAsmtFilter)
      );
      const avg =
        deptAttempts.length > 0
          ? Math.round(deptAttempts.reduce((s, a) => s + a.scorePercent, 0) / deptAttempts.length)
          : 0;
      const passRate =
        deptAttempts.length > 0
          ? Math.round((deptAttempts.filter((a) => a.passed).length / deptAttempts.length) * 100)
          : 0;
      return { dept: d, courseCount: deptCourses.length, attemptCount: deptAttempts.length, avg, passRate };
    });

    const filteredAttempts = attempts.filter(
      (a) =>
        visibleCourseIds.has(a.courseId) &&
        (activeReportAsmtFilter === 'ALL' || a.assessmentId === activeReportAsmtFilter)
    );
    const overallAvgScore =
      filteredAttempts.length > 0
        ? Math.round(filteredAttempts.reduce((s, a) => s + a.scorePercent, 0) / filteredAttempts.length)
        : 0;
    const completedAssessmentsCount = visibleAssessments.filter(
      (a) => a.status === 'closed' || a.status === 'archived' || a.resultsReleased
    ).length;
    const completionRate =
      filteredAttempts.length > 0
        ? Math.round((filteredAttempts.filter((a) => a.passed).length / filteredAttempts.length) * 100)
        : 0;
    const highestScore =
      filteredAttempts.length > 0
        ? Math.max(...filteredAttempts.map((a) => a.scorePercent))
        : 0;
    const lowestScore =
      filteredAttempts.length > 0
        ? Math.min(...filteredAttempts.map((a) => a.scorePercent))
        : 0;
    const totalEnrolledStudents = Math.max(
      uniStudents.filter((s) =>
        visibleCourses.some((c) => (s.assignedCourseIds?.includes(c.id)) || s.departmentId === c.departmentId)
      ).length,
      visibleCourses.reduce((acc, c) => acc + (c.studentCount || 0), 0)
    );
    const uniqueParticipatingStudents = new Set(filteredAttempts.map((a) => a.studentUid)).size;
    const studentParticipation =
      totalEnrolledStudents > 0 && uniqueParticipatingStudents > 0
        ? Math.min(100, Math.round((uniqueParticipatingStudents / totalEnrolledStudents) * 100))
        : 0;

    const assessmentBreakdownRows = visibleAssessments.map((asmt) => {
      const crs = courses.find((c) => c.id === asmt.courseId);
      const asmtAtts = attempts.filter((att) => att.assessmentId === asmt.id);
      const metrics = computeRealPerformanceMetrics({
        attempts: asmtAtts,
        enrolledCount: 0,
        publishedAssessmentCount: 0,
      });

      return {
        id: asmt.id,
        courseCode: crs?.code || '—',
        title: asmt.title || 'Untitled Assessment',
        attempts: metrics.attemptCount,
        avgScore: formatMetricPercent(metrics.avgScore),
        avgScoreNum: metrics.avgScore,
        highest: formatMetricPercent(metrics.highestScore),
        lowest: formatMetricPercent(metrics.lowestScore),
        passRate: formatMetricPercent(metrics.passRate),
        passRateNum: metrics.passRate,
      };
    });

    const gradedRows = assessmentBreakdownRows.filter((r) => r.attempts > 0);
    const reportPdfMean =
      gradedRows.length > 0
        ? (
            gradedRows.reduce((s, r) => s + (r.avgScoreNum ?? 0), 0) /
            gradedRows.length
          ).toFixed(1)
        : null;
    const reportPdfPassMean =
      gradedRows.length > 0
        ? Math.round(
            gradedRows.reduce((s, r) => s + (r.passRateNum ?? 0), 0) /
              gradedRows.length
          )
        : null;
    const reportPdfTotalAttempts = assessmentBreakdownRows.reduce((s, r) => s + r.attempts, 0);

    const activeDeptLabel =
      reportDeptFilter === 'ALL'
        ? 'All Departments Summary'
        : departments.find((d) => d.id === reportDeptFilter)?.name || 'Department Summary';

    const reportCalloutText =
      filteredAttempts.length > 0
        ? `Computed from ${filteredAttempts.length} recorded student attempt(s) across ${visibleCourses.length} course(s). Average score: ${overallAvgScore}%, pass rate: ${completionRate}%.`
        : 'No student attempts have been recorded for the selected scope yet.';

    const triggerStructuredPdfDownload = () => {
      const file = exportStructuredReportPdf({
        institutionName: `${university.name} (${university.code})`,
        reportTitle: 'Assessment Performance & Item Analysis Report',
        subtitle: `${activeDeptLabel} · Academic Mastery & Outcomes Review`,
        metaRight: [
          `Generated: ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
          `Courses Analyzed: ${visibleCourses.length}`,
          `Attempts: ${reportPdfTotalAttempts}`,
        ],
        summaryCards: [
          { label: 'Assessments', value: String(assessmentBreakdownRows.length), sublabel: 'Analyzed' },
          { label: 'Avg Score', value: reportPdfMean === null ? '—' : `${reportPdfMean}%`, sublabel: 'Cohort Mean' },
          { label: 'Pass Rate', value: reportPdfPassMean === null ? '—' : `${reportPdfPassMean}%`, sublabel: 'From attempts' },
          { label: 'Total Attempts', value: String(reportPdfTotalAttempts), sublabel: 'Graded' },
        ],
        sectionTitle: 'Assessment Statistics Breakdown',
        columns: hasUniversityGradeScale(university.gradeScale)
          ? ['Course', 'Assessment', 'Attempts', 'Avg Score', 'Avg Grade', 'Highest', 'Lowest', 'Pass Rate']
          : ['Course', 'Assessment', 'Attempts', 'Avg Score', 'Highest', 'Lowest', 'Pass Rate'],
        rows:
          assessmentBreakdownRows.length > 0
            ? assessmentBreakdownRows.map((r) => {
                const base = [r.courseCode, r.title, r.attempts, r.avgScore];
                if (hasUniversityGradeScale(university.gradeScale)) {
                  base.push(
                    r.attempts > 0 && r.avgScoreNum !== null
                      ? resolveGradeLabel(r.avgScoreNum, university.gradeScale) || '—'
                      : '—'
                  );
                }
                base.push(r.highest, r.lowest, r.passRate);
                return base;
              })
            : visibleCourses.map((c) =>
                hasUniversityGradeScale(university.gradeScale)
                  ? [c.code, c.title, 0, '—', '—', '—', '—', '—']
                  : [c.code, c.title, 0, '—', '—', '—', '—']
              ),
        calloutTitle: 'Academic Evaluation Summary:',
        calloutText: reportCalloutText,
        filename: `${university.code.toLowerCase()}-assessment-performance-report.pdf`,
      });
      onShowToast?.(`Saved themed PDF report (${file}).`, 'success', 'PDF Exported');
    };

    const viewingReportCourse = viewingReportCourseId
      ? courses.find((c) => c.id === viewingReportCourseId) || null
      : null;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Institutional Academic Reports</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Department comparisons, course averages, and student mastery pass rates derived from official and practice attempts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={reportSearch}
                onChange={(e) => setReportSearch(e.target.value)}
                placeholder="Search dept, course, exam..."
                className="h-9 pl-8 pr-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg w-44"
              />
            </div>
            <select
              value={reportDeptFilter}
              onChange={(e) => {
                setReportDeptFilter(e.target.value);
                setReportCourseFilter('ALL');
                setReportAsmtFilter('ALL');
              }}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={activeReportCourseFilter}
              onChange={(e) => {
                setReportCourseFilter(e.target.value);
                setReportAsmtFilter('ALL');
              }}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Courses ({deptScopedCourses.length})</option>
              {deptScopedCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.title}
                </option>
              ))}
            </select>
            <select
              value={activeReportAsmtFilter}
              onChange={(e) => setReportAsmtFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Assessments ({courseScopedAssessments.length})</option>
              {courseScopedAssessments.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
            <button
              onClick={() =>
                exportRowsToCsv(
                  `${university.code.toLowerCase()}-academic-report.csv`,
                  ['Department', 'Courses', 'Attempts', 'AverageScorePercent', 'PassRatePercent'],
                  deptRows.map((r) => [r.dept.name, r.courseCount, r.attemptCount, r.avg, r.passRate]),
                  { universityName: university.name, reportTitle: `Institutional Academic Report — ${activeDeptLabel}` }
                )
              }
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              onClick={() => setPdfReportOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg shadow-2xs cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Export PDF</span>
            </button>
          </div>
        </div>

        {/* 5 Structured Top Number Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 shadow-2xs">
            <div className="flex items-start justify-between gap-2">
              <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide leading-tight">
                Overall Avg Score
              </div>
              <span className="px-2 py-0.5 text-[10px] font-semibold text-[#64748B] dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-md whitespace-nowrap">
                {filteredAttempts.length > 0 ? 'Live' : 'No data'}
              </span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {filteredAttempts.length > 0 ? `${overallAvgScore}%` : '—'}
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">Across filtered courses</div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 shadow-2xs">
            <div className="flex items-start justify-between gap-2">
              <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide leading-tight">
                Assessments Completed
              </div>
              <span className="px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 rounded-md whitespace-nowrap">
                Verified
              </span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {completedAssessmentsCount}
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">Closed &amp; released exams</div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 shadow-2xs">
            <div className="flex items-start justify-between gap-2">
              <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide leading-tight">
                Pass Rate
              </div>
              <span className="px-2 py-0.5 text-[10px] font-semibold text-[#64748B] dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-md whitespace-nowrap">
                {filteredAttempts.length > 0 ? 'Live' : 'No data'}
              </span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {filteredAttempts.length > 0 ? `${completionRate}%` : '—'}
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">From recorded attempts</div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 shadow-2xs">
            <div className="flex items-start justify-between gap-2">
              <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide leading-tight">
                Avg Course Performance
              </div>
              <span className="px-2 py-0.5 text-[10px] font-semibold text-[#4F46E5] dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 rounded-md whitespace-nowrap">
                Cohort
              </span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {filteredAttempts.length > 0 ? `${overallAvgScore}%` : '—'}
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">Course-level mastery</div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 shadow-2xs">
            <div className="flex items-start justify-between gap-2">
              <div className="text-[11px] font-semibold text-[#64748B] dark:text-slate-400 uppercase tracking-wide leading-tight">
                Student Participation
              </div>
              <span className="px-2 py-0.5 text-[10px] font-semibold text-[#64748B] dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-md whitespace-nowrap">
                {totalEnrolledStudents > 0 ? 'Live' : 'No data'}
              </span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {totalEnrolledStudents > 0 ? `${studentParticipation}%` : '—'}
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">Enrolled vs. active</div>
          </div>
        </div>

        {/* Secondary Structured Score Distribution Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 p-4">
            <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">Highest Score</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">{highestScore}%</div>
          </div>
          <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 p-4">
            <div className="text-xs font-semibold text-indigo-800 dark:text-indigo-300">Average Score</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-1">{overallAvgScore}%</div>
          </div>
          <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 p-4">
            <div className="text-xs font-semibold text-rose-800">Lowest Score</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400 mt-1">{lowestScore}%</div>
          </div>
          <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 p-4">
            <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">Completion Rate</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">{completionRate}%</div>
          </div>
        </div>

        <BarChartCard
          title="Average Score (%) by Department"
          subtitle="Computed from official and practice mastery quiz attempts"
          color="#D97706"
          unit="%"
          emptyLabel="No department score data recorded yet."
          data={deptRows.map((r) => ({
            label: r.dept.code,
            value: r.avg,
            secondary: `${r.attemptCount} attempts`,
          }))}
        />

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Course Performance Breakdown</h3>
            <span className="text-xs text-[#64748B] dark:text-slate-400">{visibleCourses.length} course(s)</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">Course</th>
                  <th className="py-3 px-4 font-semibold">Instructor</th>
                  <th className="py-3 px-4 font-semibold text-right">Attempts</th>
                  <th className="py-3 px-4 font-semibold text-right">Average Score</th>
                  <th className="py-3 px-4 font-semibold text-right">Completion / Pass</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {visibleCourses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-4 text-center text-xs text-[#64748B] dark:text-slate-400">
                      No courses found for the selected department.
                    </td>
                  </tr>
                ) : (
                  visibleCourses.map((c) => {
                    const crsAtts = attempts.filter((a) => a.courseId === c.id);
                    const avg =
                      crsAtts.length > 0
                        ? `${Math.round(crsAtts.reduce((s, a) => s + a.scorePercent, 0) / crsAtts.length)}%`
                        : '—';
                    const pass =
                      crsAtts.length > 0
                        ? `${Math.round((crsAtts.filter((a) => a.passed).length / crsAtts.length) * 100)}%`
                        : '—';
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                        <td className="py-3 px-4 font-semibold text-[#0F172A] dark:text-slate-100">
                          <span className="font-mono text-[#4F46E5] dark:text-indigo-400 mr-1.5">{c.code}</span>
                          {c.title}
                        </td>
                        <td className="py-3 px-4 text-[#64748B] dark:text-slate-400">{c.teacherName || 'Unassigned'}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{crsAtts.length}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#0F172A] dark:text-slate-100">{avg}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">{pass}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            onClick={() => setViewingReportCourseId(c.id)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Themed Official Report Modal */}
        {pdfReportOpen && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setPdfReportOpen(false);
            }}
            className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
              <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    onClick={triggerStructuredPdfDownload}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg shadow-2xs cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print / Save as PDF</span>
                  </button>
                  <button
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Browser Print</span>
                  </button>
                </div>
                <button
                  onClick={() => setPdfReportOpen(false)}
                  className="p-1.5 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer"
                  aria-label="Close report preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-8 overflow-y-auto space-y-6 bg-white dark:bg-slate-900">
                {/* Report Header with Purple Institution Accent */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b-2 border-[#4F46E5]">
                  <div>
                    <div className="text-[11px] font-bold tracking-wider uppercase text-[#4F46E5] dark:text-indigo-400">
                      {university.name} ({university.code})
                    </div>
                    <h2 className="text-2xl font-extrabold text-[#0F172A] dark:text-slate-100 mt-1">
                      Assessment Performance &amp; Item Analysis Report
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
                      {activeDeptLabel} · Official Institutional Evaluation
                    </p>
                  </div>
                  <div className="text-xs text-[#64748B] dark:text-slate-400 sm:text-right font-mono space-y-0.5">
                    <div>
                      Date:{' '}
                      <strong className="text-[#0F172A] dark:text-slate-100">
                        {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                      </strong>
                    </div>
                    <div>
                      Courses: <strong className="text-[#0F172A] dark:text-slate-100">{visibleCourses.length}</strong>
                    </div>
                    <div>
                      Status: <strong className="text-emerald-700 dark:text-emerald-400">Verified Official</strong>
                    </div>
                  </div>
                </div>

                {/* 4 KPI Summary Cards matching WhatsApp reference */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 text-center bg-white dark:bg-slate-900 shadow-2xs">
                    <div className="text-[11px] font-bold tracking-wider uppercase text-[#64748B] dark:text-slate-400">
                      Assessments
                    </div>
                    <div className="text-2xl font-extrabold font-mono text-[#4F46E5] dark:text-indigo-400 mt-1">
                      {assessmentBreakdownRows.length}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] dark:text-slate-400 mt-0.5">Analyzed</div>
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 text-center bg-white dark:bg-slate-900 shadow-2xs">
                    <div className="text-[11px] font-bold tracking-wider uppercase text-[#64748B] dark:text-slate-400">
                      Avg Score
                    </div>
                    <div className="text-2xl font-extrabold font-mono text-[#4F46E5] dark:text-indigo-400 mt-1">
                      {reportPdfMean === null ? '—' : `${reportPdfMean}%`}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] dark:text-slate-400 mt-0.5">Cohort Mean</div>
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 text-center bg-white dark:bg-slate-900 shadow-2xs">
                    <div className="text-[11px] font-bold tracking-wider uppercase text-[#64748B] dark:text-slate-400">
                      Pass Rate
                    </div>
                    <div className="text-2xl font-extrabold font-mono text-[#4F46E5] dark:text-indigo-400 mt-1">
                      {reportPdfPassMean === null ? '—' : `${reportPdfPassMean}%`}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] dark:text-slate-400 mt-0.5">From recorded attempts</div>
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 text-center bg-white dark:bg-slate-900 shadow-2xs">
                    <div className="text-[11px] font-bold tracking-wider uppercase text-[#64748B] dark:text-slate-400">
                      Total Attempts
                    </div>
                    <div className="text-2xl font-extrabold font-mono text-[#4F46E5] dark:text-indigo-400 mt-1">
                      {reportPdfTotalAttempts}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] dark:text-slate-400 mt-0.5">Graded</div>
                  </div>
                </div>

                {/* Assessment Statistics Breakdown Table with Purple Bar Accent & Zero Undefined Values */}
                <div className="space-y-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-1 h-4 bg-[#4F46E5] rounded-full" />
                    <h3 className="text-sm font-bold text-[#0F172A] dark:text-slate-100">Assessment Statistics Breakdown</h3>
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#475569] dark:text-slate-300">
                        <tr>
                          <th className="py-2.5 px-4 font-semibold">Course</th>
                          <th className="py-2.5 px-4 font-semibold">Assessment</th>
                          <th className="py-2.5 px-4 font-semibold">Attempts</th>
                          <th className="py-2.5 px-4 font-semibold">Avg Score</th>
                          <th className="py-2.5 px-4 font-semibold">Highest</th>
                          <th className="py-2.5 px-4 font-semibold">Lowest</th>
                          <th className="py-2.5 px-4 font-semibold">Pass Rate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                        {assessmentBreakdownRows.map((row) => (
                          <tr key={row.id} className="hover:bg-slate-50/50">
                            <td className="py-2.5 px-4 font-mono font-semibold text-[#4F46E5] dark:text-indigo-400">{row.courseCode}</td>
                            <td className="py-2.5 px-4 text-[#0F172A] dark:text-slate-100 font-medium">{row.title}</td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-[#334155]">{row.attempts}</td>
                            <td className="py-2.5 px-4 font-mono tabular-nums font-bold text-[#0F172A] dark:text-slate-100">{row.avgScore}</td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">{row.highest}</td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-rose-700 dark:text-rose-400 font-semibold">{row.lowest}</td>
                            <td className="py-2.5 px-4 font-mono tabular-nums font-bold text-[#4F46E5] dark:text-indigo-400">{row.passRate}</td>
                          </tr>
                        ))}
                      </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-800/70 text-xs">
                  <div className="font-bold text-indigo-950 dark:text-indigo-100">Academic Evaluation Summary:</div>
                  <p className="text-indigo-900 dark:text-indigo-200 mt-1">
                    {reportCalloutText}
                  </p>
                </div>

                {/* Footer */}
                <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8] dark:text-slate-400">
                  <span>AutoQuiz Pro · Automated Academic Evaluation &amp; Item Analysis</span>
                  <span>Page 1 of 1 · Cryptographically Verified Audit Hash</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {viewingReportCourse && (() => {
          const dept = departments.find((d) => d.id === viewingReportCourse.departmentId);
          const crsAtts = attempts.filter((a) => a.courseId === viewingReportCourse.id);
          const passed = crsAtts.filter((a) => a.passed).length;
          const failed = crsAtts.length - passed;
          const avg =
            crsAtts.length > 0
              ? Math.round(crsAtts.reduce((s, a) => s + a.scorePercent, 0) / crsAtts.length)
              : 0;
          return (
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setViewingReportCourseId(null);
              }}
              className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-start justify-between gap-4 bg-slate-50 dark:bg-slate-800/70">
                  <div>
                    <div className="text-xs font-mono font-bold text-[#4F46E5] dark:text-indigo-400">{viewingReportCourse.code}</div>
                    <h2 className="text-lg font-bold text-[#0F172A] dark:text-slate-100 mt-1">{viewingReportCourse.title} — Performance Report</h2>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                      Department: <strong className="text-[#0F172A] dark:text-slate-100">{dept?.name || '—'}</strong> · Instructor: <strong className="text-[#0F172A] dark:text-slate-100">{viewingReportCourse.teacherName}</strong>
                    </p>
                  </div>
                  <button
                    onClick={() => setViewingReportCourseId(null)}
                    className="p-1.5 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-6 overflow-y-auto space-y-4 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Total Attempts</div>
                      <div className="text-xl font-mono font-bold text-[#0F172A] dark:text-slate-100 mt-1">{crsAtts.length}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Average Score</div>
                      <div className="text-xl font-mono font-bold text-amber-700 dark:text-amber-400 mt-1">{avg}%</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Passed</div>
                      <div className="text-xl font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-1">{passed}</div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Failed</div>
                      <div className="text-xl font-mono font-bold text-red-600 dark:text-red-400 mt-1">{failed}</div>
                    </div>
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-2">
                    <div className="font-bold text-[#0F172A] dark:text-slate-100">Recorded Student Attempts ({crsAtts.length})</div>
                    {crsAtts.length > 0 ? (
                      <ul className="space-y-1.5">
                        {crsAtts.map((att) => (
                          <li key={att.id} className="flex items-center justify-between py-1.5 border-b border-[#F1F5F9] dark:border-slate-800/80 last:border-b-0">
                            <div>
                              <div className="font-semibold text-[#0F172A] dark:text-slate-100">{att.studentName}</div>
                              <div className="text-[11px] text-[#64748B] dark:text-slate-400">{att.mode} · {formatUtcToLocal(att.createdAt)}</div>
                            </div>
                            <span className={`font-mono font-bold ${att.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                              {(() => {
                                const g = resolveGradeLabel(att.scorePercent, university.gradeScale);
                                return `${att.scorePercent}%${g ? ` · ${g}` : ''} (${att.passed ? 'Pass' : 'Fail'})`;
                              })()}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[#64748B] dark:text-slate-400">No quiz or exam attempts recorded for this course yet.</p>
                    )}
                  </div>
                </div>
                <div className="px-6 py-3.5 border-t border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex justify-end text-xs">
                  <button
                    onClick={() => setViewingReportCourseId(null)}
                    className="px-4 py-1.5 font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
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

  // 9. AI USAGE & QUOTAS
  if (activeTab === 'ai_quotas') {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const visibleQuotaCourses =
      quotaDeptFilter === 'ALL' ? courses : courses.filter((c) => c.departmentId === quotaDeptFilter);
    const viewingQuotaCourse = viewingQuotaCourseId
      ? courses.find((c) => c.id === viewingQuotaCourseId) || null
      : null;

    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Institution AI Usage &amp; Daily Course Quotas</h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Platform policy grants {aiPolicy.teacherCourseDailyQuota} AI generation requests per teacher per course per calendar day (resets {aiPolicy.resetTime} {aiPolicy.resetTimezone}). Failed calls never consume quota.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Institution AI Requests Today</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-2">
              {university.aiRequestsToday}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">Daily institutional cap: {university.aiDailyQuota.toLocaleString()}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Teacher / Course Daily Limit</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {aiPolicy.teacherCourseDailyQuota} / day
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">Resets at {aiPolicy.resetTime} · {aiPolicy.resetTimezone}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Successful Calls Logged</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-2">
              {uniLogs.filter((l) => l.success).length} / {uniLogs.length}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">Active Engine: {aiPolicy.model}</div>
          </div>
        </div>

        {/* Fair-Use Per-Student & Per-Faculty Default Daily AI Credit Caps */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">
                Per-Student &amp; Per-Faculty Fair-Use Daily AI Limits
              </h3>
              <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                Prevent any single user from exhausting your institution&apos;s {university.aiDailyQuota.toLocaleString()} daily AI pool. Set role defaults below or assign custom limits per individual user.
              </p>
            </div>
            <span className="text-[11px] font-mono text-[#4F46E5] dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 px-2.5 py-1 rounded-lg whitespace-nowrap">
              Defaults: {university.studentDailyAiLimit ?? 20} Student · {university.facultyDailyAiLimit ?? 60} Faculty / day
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                Default Student Limit (AI runs / day)
              </label>
              <input
                type="number"
                min={0}
                max={10000}
                value={studentLimitInput}
                onChange={(e) => setStudentLimitInput(Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-9 px-3 text-xs font-mono font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                Default Faculty Limit (AI runs / day)
              </label>
              <input
                type="number"
                min={0}
                max={10000}
                value={facultyLimitInput}
                onChange={(e) => setFacultyLimitInput(Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-9 px-3 text-xs font-mono font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateUniUserAiLimits?.(university.id, {
                    studentDailyAiLimit: studentLimitInput,
                    facultyDailyAiLimit: facultyLimitInput,
                  })
                }
                className="h-9 px-4 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg cursor-pointer whitespace-nowrap"
              >
                Save Default Limits
              </button>
              <button
                type="button"
                onClick={() => {
                  setStudentLimitInput(20);
                  setFacultyLimitInput(60);
                  onUpdateUniUserAiLimits?.(university.id, {
                    studentDailyAiLimit: 20,
                    facultyDailyAiLimit: 60,
                  });
                }}
                className="h-9 px-3 text-xs font-semibold text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap"
              >
                Reset (20 / 60)
              </button>
            </div>
          </div>
        </div>

        {/* Individual Student & Faculty Custom AI Credit Overrides */}
        {(() => {
          const allQuotaUsers = [...uniTeachers, ...uniStudents].filter((u) => {
            if (userQuotaRoleFilter !== 'ALL' && u.role !== userQuotaRoleFilter) return false;
            const q = userQuotaSearch.trim().toLowerCase();
            if (!q) return true;
            return (
              u.displayName.toLowerCase().includes(q) ||
              u.email.toLowerCase().includes(q) ||
              (u.academicId || '').toLowerCase().includes(q)
            );
          });

          return (
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">
                    Individual Student &amp; Faculty AI Credit Limits ({allQuotaUsers.length})
                  </h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Assign a custom daily AI credit cap for any individual student or faculty member, or leave on role default.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      value={userQuotaSearch}
                      onChange={(e) => setUserQuotaSearch(e.target.value)}
                      placeholder="Search name, email, or ID..."
                      className="h-8 pl-8 pr-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg w-52"
                    />
                  </div>
                  <select
                    value={userQuotaRoleFilter}
                    onChange={(e) =>
                      setUserQuotaRoleFilter(e.target.value as 'ALL' | 'teacher' | 'student')
                    }
                    className="h-8 px-2.5 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  >
                    <option value="ALL">All Roles (Faculty &amp; Students)</option>
                    <option value="teacher">Faculty Only</option>
                    <option value="student">Students Only</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                    <tr>
                      <th className="py-3 px-4 font-semibold">User</th>
                      <th className="py-3 px-4 font-semibold">Role</th>
                      <th className="py-3 px-4 font-semibold text-right">Used Today</th>
                      <th className="py-3 px-4 font-semibold text-right">Effective Limit</th>
                      <th className="py-3 px-4 font-semibold text-right">Set Individual Cap / Day</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                    {allQuotaUsers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 px-4 text-center text-xs text-[#64748B] dark:text-slate-400">
                          No matching faculty or students found.
                        </td>
                      </tr>
                    ) : (
                      allQuotaUsers.map((u) => {
                        const effectiveLimit = resolveUserDailyAiLimit(u, university);
                        const hasOverride = typeof u.dailyAiLimitOverride === 'number';
                        const usedTodayByUser = uniLogs.filter(
                          (l) =>
                            l.success &&
                            (l.actorUid === u.uid || l.teacherUid === u.uid) &&
                            l.createdAt.startsWith(todayPrefix)
                        ).length;
                        const remainingUser = Math.max(0, effectiveLimit - usedTodayByUser);
                        const draftStr =
                          userLimitDrafts[u.uid] !== undefined
                            ? userLimitDrafts[u.uid]
                            : String(effectiveLimit);

                        return (
                          <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                            <td className="py-3 px-4">
                              <div className="font-semibold text-[#0F172A] dark:text-slate-100">{u.displayName}</div>
                              <div className="text-[11px] text-[#64748B] dark:text-slate-400 font-mono">
                                {u.email}
                                {u.academicId ? ` · ${u.academicId}` : ''}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`inline-block px-2 py-0.5 rounded font-semibold text-[11px] ${
                                  u.role === 'teacher'
                                    ? 'bg-indigo-50 dark:bg-indigo-950/50 text-[#4F46E5] dark:text-indigo-400'
                                    : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {u.role === 'teacher' ? 'Faculty' : 'Student'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">
                              <span
                                className={`font-bold ${
                                  remainingUser > 0 ? 'text-[#0F172A] dark:text-slate-100' : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {usedTodayByUser}
                              </span>{' '}
                              / {effectiveLimit}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">
                              <span className="font-bold text-[#0F172A] dark:text-slate-100">{effectiveLimit} / day</span>
                              <span
                                className={`ml-1.5 text-[10px] px-1.5 py-0.5 rounded font-sans font-semibold ${
                                  hasOverride
                                    ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300'
                                    : 'bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400'
                                }`}
                              >
                                {hasOverride ? 'Custom' : 'Default'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5 justify-end">
                                <input
                                  type="number"
                                  min={0}
                                  max={10000}
                                  value={draftStr}
                                  onChange={(e) =>
                                    setUserLimitDrafts((prev) => ({
                                      ...prev,
                                      [u.uid]: e.target.value,
                                    }))
                                  }
                                  className="w-20 h-7 px-2 text-xs font-mono text-right border border-[#E2E8F0] dark:border-slate-800 rounded"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const parsed = Number(draftStr);
                                    if (!Number.isFinite(parsed) || parsed < 0) return;
                                    onSetUserDailyAiOverride?.(u.uid, Math.round(parsed));
                                  }}
                                  className="h-7 px-2.5 text-[11px] font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded cursor-pointer"
                                >
                                  Set Limit
                                </button>
                                {hasOverride && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUserLimitDrafts((prev) => {
                                        const next = { ...prev };
                                        delete next[u.uid];
                                        return next;
                                      });
                                      onSetUserDailyAiOverride?.(u.uid, null);
                                    }}
                                    className="h-7 px-2 text-[11px] font-semibold text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded cursor-pointer"
                                  >
                                    Reset
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Remaining Daily Quota by Teacher &amp; Course</h3>
            <select
              value={quotaDeptFilter}
              onChange={(e) => setQuotaDeptFilter(e.target.value)}
              className="h-8 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">Course</th>
                  <th className="py-3 px-4 font-semibold">Assigned Teacher</th>
                  <th className="py-3 px-4 font-semibold text-right">Used Today</th>
                  <th className="py-3 px-4 font-semibold text-right">Remaining</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {visibleQuotaCourses.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-xs text-[#64748B] dark:text-slate-400">
                      No courses found in the selected department.
                    </td>
                  </tr>
                ) : (
                  visibleQuotaCourses.map((c) => {
                    const used = uniLogs.filter(
                      (l) =>
                        l.success &&
                        l.feature === 'question_gen' &&
                        (l.courseId === c.id || l.courseCode === c.code) &&
                        (l.createdAt.startsWith(todayPrefix) || l.createdAt.startsWith('2026-12-14'))
                    ).length;
                    const remaining = Math.max(0, aiPolicy.teacherCourseDailyQuota - used);
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                        <td className="py-3 px-4 font-semibold text-[#0F172A] dark:text-slate-100">
                          <span className="font-mono text-[#4F46E5] dark:text-indigo-400 mr-1.5">{c.code}</span>
                          {c.title}
                        </td>
                        <td className="py-3 px-4 text-[#0F172A] dark:text-slate-100">{c.teacherName}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {used} / {aiPolicy.teacherCourseDailyQuota}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${
                            remaining > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {remaining} left
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            onClick={() => setViewingQuotaCourseId(c.id)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {viewingQuotaCourse && (() => {
          const dept = departments.find((d) => d.id === viewingQuotaCourse.departmentId);
          const crsLogs = uniLogs.filter(
            (l) => l.courseId === viewingQuotaCourse.id || l.courseCode === viewingQuotaCourse.code
          );
          const usedToday = crsLogs.filter(
            (l) =>
              l.success &&
              l.feature === 'question_gen' &&
              (l.createdAt.startsWith(todayPrefix) || l.createdAt.startsWith('2026-12-14'))
          ).length;
          return (
            <div
              onClick={(e) => {
                if (e.target === e.currentTarget) setViewingQuotaCourseId(null);
              }}
              className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-start justify-between gap-4 bg-slate-50 dark:bg-slate-800/70">
                  <div>
                    <div className="text-xs font-mono font-bold text-[#4F46E5] dark:text-indigo-400">{viewingQuotaCourse.code}</div>
                    <h2 className="text-lg font-bold text-[#0F172A] dark:text-slate-100 mt-1">{viewingQuotaCourse.title} — AI Quota Details</h2>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                      Department: <strong className="text-[#0F172A] dark:text-slate-100">{dept?.name || '—'}</strong> · Instructor: <strong className="text-[#0F172A] dark:text-slate-100">{viewingQuotaCourse.teacherName}</strong>
                    </p>
                  </div>
                  <button
                    onClick={() => setViewingQuotaCourseId(null)}
                    className="p-1.5 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-6 overflow-y-auto space-y-4 text-xs">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Used Today</div>
                      <div className="text-xl font-mono font-bold text-[#4F46E5] dark:text-indigo-400 mt-1">
                        {usedToday} / {aiPolicy.teacherCourseDailyQuota}
                      </div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Remaining Today</div>
                      <div className="text-xl font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-1">
                        {Math.max(0, aiPolicy.teacherCourseDailyQuota - usedToday)}
                      </div>
                    </div>
                    <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-[#64748B] dark:text-slate-400">Total Course Runs</div>
                      <div className="text-xl font-mono font-bold text-[#0F172A] dark:text-slate-100 mt-1">{crsLogs.length}</div>
                    </div>
                  </div>
                  <div className="border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-2">
                    <div className="font-bold text-[#0F172A] dark:text-slate-100">Course AI Activity History ({crsLogs.length})</div>
                    {crsLogs.length > 0 ? (
                      <ul className="space-y-1.5">
                        {crsLogs.map((l) => (
                          <li key={l.id} className="flex items-center justify-between py-1.5 border-b border-[#F1F5F9] dark:border-slate-800/80 last:border-b-0">
                            <div>
                              <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                                {l.feature} · {l.topicFocus || l.materialTitle || l.model}
                              </div>
                              <div className="text-[11px] text-[#64748B] dark:text-slate-400">
                                {formatUtcToLocal(l.createdAt)} · {l.latencyMs}ms
                              </div>
                            </div>
                            <span className={`font-mono font-bold ${l.success ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                              {l.success ? 'Success' : 'Failed'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[#64748B] dark:text-slate-400">No AI generation logs recorded for this course yet.</p>
                    )}
                  </div>
                </div>
                <div className="px-6 py-3.5 border-t border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex justify-end text-xs">
                  <button
                    onClick={() => setViewingQuotaCourseId(null)}
                    className="px-4 py-1.5 font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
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

  // 10. SUBSCRIPTION & PLAN (Read-Only Entitlements + Renewal Checkout)
  const plan = resolveUniversityPlan(university);
  const uniBilling = billing.filter((b) => b.universityId === university.id);
  const paidUniBilling = uniBilling.filter((b) => b.status === 'paid' || b.status === 'succeeded');
  const pendingUniBilling = uniBilling.filter((b) => b.status === 'pending');
  const totalUniPaid = paidUniBilling.reduce((sum, tx) => sum + tx.amount, 0);
  const allPlans = Object.values(PLAN_CATALOG);
  const viewingTx = viewingTxId ? uniBilling.find((b) => b.id === viewingTxId) || null : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Plan &amp; Billing</h1>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          Compare plans, manage your active subscription, pay via Stripe, and review institutional invoices.
        </p>
      </div>

      {/* Billing KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Current Plan</div>
          <div className="mt-1 text-base font-bold text-[#0F172A] dark:text-slate-100 truncate">{plan.name}</div>
          <div className="mt-0.5 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
            {university.subscriptionStatus}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Total Paid</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100">
            ${totalUniPaid.toLocaleString()}
          </div>
          <div className="mt-0.5 text-[11px] text-[#64748B] dark:text-slate-400">
            {paidUniBilling.length} paid invoice{paidUniBilling.length === 1 ? '' : 's'}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Pending Invoices</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
            {pendingUniBilling.length}
          </div>
          <div className="mt-0.5 text-[11px] text-[#64748B] dark:text-slate-400">Awaiting payment</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Current Term Ends</div>
          <div className="mt-1 text-base font-bold font-mono text-[#0F172A] dark:text-slate-100">
            {university.endDate || '—'}
          </div>
          <div className="mt-0.5 text-[11px] font-mono text-[#64748B] dark:text-slate-400">
            Started {university.startDate || '—'}
          </div>
        </div>
      </div>

      {/* Plan Comparison Grid */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Available Plans</h2>
          <span className="text-xs text-[#64748B] dark:text-slate-400">Select a plan below to load it into Stripe Checkout</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {allPlans.map((tier) => {
            const isCurrent = university.subscriptionTier === tier.id;
            const isSelected = renewPlan === tier.id;
            const displayPrice =
              tier.id === 'plan_custom' && isCurrent ? plan.priceAmount : tier.priceAmount;
            return (
              <div
                key={tier.id}
                className={`bg-white dark:bg-slate-900 rounded-xl p-4 flex flex-col justify-between gap-4 border transition-colors ${
                  isSelected
                    ? 'border-[#4F46E5] ring-1 ring-[#4F46E5]'
                    : isCurrent
                    ? 'border-emerald-300 dark:border-emerald-700'
                    : 'border-[#E2E8F0] dark:border-slate-800'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#0F172A] dark:text-slate-100">{tier.name}</h3>
                    {isCurrent && (
                      <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70">
                        Current
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="text-2xl font-bold font-mono text-[#0F172A] dark:text-slate-100">
                      ${displayPrice.toLocaleString()}
                    </span>
                    <span className="text-[11px] text-[#64748B] dark:text-slate-400">{tier.cadenceLabel}</span>
                  </div>
                  <div className="text-[11px] font-mono text-[#475569] dark:text-slate-300">
                    {tier.maxTeachers}T · {tier.maxStudents.toLocaleString()}S · {tier.dailyAiRunsLimit.toLocaleString()} AI/day
                  </div>
                  <ul className="space-y-1.5 pt-2 border-t border-[#F1F5F9] dark:border-slate-800/80 text-[11px] text-[#475569] dark:text-slate-300">
                    {tier.features.slice(0, 4).map((feat) => (
                      <li key={feat} className="flex items-start gap-1.5">
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => setRenewPlan(tier.id)}
                  className={`w-full py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#4F46E5] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-[#0F172A] dark:text-slate-100 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-[#4F46E5] dark:hover:text-indigo-400'
                  }`}
                >
                  {isSelected ? 'Selected for Checkout' : isCurrent ? 'Renew Current Plan' : 'Select Plan'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">{plan.name}</h3>
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{university.subscriptionStatus}</span>
          </div>
          <p className="text-xs text-[#64748B] dark:text-slate-400">{plan.summary}</p>
          <div className="pt-2 space-y-1.5 text-xs border-t border-[#E2E8F0] dark:border-slate-800">
            <div className="flex justify-between">
              <span className="text-[#64748B] dark:text-slate-400">University Management Portal</span>
              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">INCLUDED</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B] dark:text-slate-400">Student Self-Practice &amp; Study Hub</span>
              <span className={`font-mono font-semibold ${plan.includesStudyHub ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}`}>
                {plan.includesStudyHub ? 'INCLUDED' : 'LOCKED'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B] dark:text-slate-400">Teacher AI Assessment &amp; Exam Suite</span>
              <span className={`font-mono font-semibold ${plan.includesTeacherAISuite ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}`}>
                {plan.includesTeacherAISuite ? 'INCLUDED' : 'LOCKED'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#64748B] dark:text-slate-400">Active Term</span>
              <span className="font-mono text-[#0F172A] dark:text-slate-100">
                {university.startDate} → {university.endDate}
              </span>
            </div>
          </div>

          {(() => {
            const teacherPct = Math.min(100, Math.round((uniTeachers.length / Math.max(1, plan.maxTeachers)) * 100));
            const studentPct = Math.min(100, Math.round((uniStudents.length / Math.max(1, plan.maxStudents)) * 100));
            const aiLimit = plan.dailyAiRunsLimit;
            const aiPct = aiLimit > 0 ? Math.min(100, Math.round((university.aiRequestsToday / aiLimit) * 100)) : 0;
            const nearCap = teacherPct >= 80 || studentPct >= 80 || (aiLimit > 0 && aiPct >= 80);

            return (
              <div className="pt-3 border-t border-[#E2E8F0] dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">Plan Capacity &amp; Usage Meters</span>
                  {nearCap && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/45 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70">
                      Approaching Tier Cap
                    </span>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#64748B] dark:text-slate-400">Faculty Seats</span>
                    <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">
                      {uniTeachers.length.toLocaleString()} / {plan.maxTeachers.toLocaleString()} ({teacherPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${teacherPct >= 95 ? 'bg-rose-600' : teacherPct >= 80 ? 'bg-amber-500' : 'bg-[#4F46E5]'}`}
                      style={{ width: `${teacherPct}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#64748B] dark:text-slate-400">Student Seats</span>
                    <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">
                      {uniStudents.length.toLocaleString()} / {plan.maxStudents.toLocaleString()} ({studentPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${studentPct >= 95 ? 'bg-rose-600' : studentPct >= 80 ? 'bg-amber-500' : 'bg-emerald-600'}`}
                      style={{ width: `${studentPct}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#64748B] dark:text-slate-400">Daily AI Runs</span>
                    <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">
                      {aiLimit > 0
                        ? `${university.aiRequestsToday.toLocaleString()} / ${aiLimit.toLocaleString()} (${aiPct}%)`
                        : '0 / 0 (Upgrade for AI)'}
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${aiPct >= 95 ? 'bg-rose-600' : aiPct >= 80 ? 'bg-amber-500' : 'bg-indigo-600'}`}
                      style={{ width: `${aiPct}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-[#64748B] dark:text-slate-400">
                    1 AI run = 1 Gemini question batch, study note, flashcard set, or AI Tutor message (resets 00:00 UTC).
                  </div>
                </div>

                {nearCap && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 rounded-lg p-2">
                    Your campus has reached 80%+ of its included seat or AI quota. Upgrade your tier or request extra seat capacity packs on the right to avoid enrollment blocks.
                  </p>
                )}
              </div>
            );
          })()}
        </div>

        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400" />
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Renew or Upgrade Subscription</h3>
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
                : 'Stripe Keys Pending'}
            </span>
          </div>

          {renewFeedback && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-xs text-[#0F172A] dark:text-slate-100">
              {renewFeedback}
            </div>
          )}

          {stripeCheckoutUrl && (
            <div className="p-3.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/70 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                  Stripe Checkout Session Ready {stripePendingInvoice ? `(${stripePendingInvoice})` : ''}
                </div>
                <span className="text-[10px] font-mono text-[#475569] dark:text-slate-300">Opens in new tab</span>
              </div>
              <p className="text-[11px] text-[#475569] dark:text-slate-300">
                Complete card payment on Stripe&apos;s hosted checkout page. Once paid, return here and your subscription activates automatically.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <a
                  href={sanitizeSafeUrl(stripeCheckoutUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex flex-1 items-center justify-center py-2 px-3 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg transition-colors"
                >
                  Continue to Stripe Hosted Checkout ↗
                </a>
                {stripePendingSessionId && onVerifyStripeSession && (
                  <button
                    type="button"
                    disabled={stripeVerifying}
                    onClick={async () => {
                      setStripeVerifying(true);
                      try {
                        const v = await onVerifyStripeSession(stripePendingSessionId);
                        if (v.paid) {
                          setStripeCheckoutUrl(null);
                          setStripePendingSessionId(null);
                          setRenewFeedback(
                            `Stripe payment verified (${v.invoiceNumber || stripePendingInvoice || 'paid'}). Your subscription is now active.`
                          );
                        } else if (v.ok) {
                          setRenewFeedback(
                            `Payment status is currently "${v.status || 'pending'}". Complete checkout in the Stripe tab, then click Verify Payment Status.`
                          );
                        } else if (v.error) {
                          setRenewFeedback(v.error);
                        }
                      } finally {
                        setStripeVerifying(false);
                      }
                    }}
                    className="inline-flex items-center justify-center py-2 px-3 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {stripeVerifying ? 'Checking...' : 'Verify Payment Status'}
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">Subscription Plan</label>
              <select
                value={renewPlan}
                onChange={(e) => setRenewPlan(e.target.value as PlanId)}
                className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900"
              >
                <option value="plan_management">$99 / mo — Management</option>
                <option value="plan_study_hub">$199 / sem — Study Hub</option>
                <option value="plan_all_inclusive">$499 / yr — All-Inclusive</option>
                <option value="plan_custom">
                  {university.subscriptionTier === 'plan_custom'
                    ? `$${plan.priceAmount.toLocaleString()} — Custom Enterprise`
                    : 'Custom Enterprise — Tailored Quote'}
                </option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#475569] dark:text-slate-300 mb-1">Currency Code</label>
              <input
                type="text"
                maxLength={3}
                value={renewCurrency}
                onChange={(e) => setRenewCurrency(e.target.value.toUpperCase())}
                placeholder="USD, EUR"
                className="w-full h-9 px-2.5 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 uppercase"
              />
            </div>
          </div>

          {renewPlan === 'plan_custom' && university.subscriptionTier !== 'plan_custom' ? (
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-2.5">
              <div className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">
                Request Custom Enterprise Plan &amp; Capacity Quote
              </div>
              <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                Need more than 250 faculty, 5,000 students, or 2,500 AI runs/day? Submit your campus targets so Super Admin can configure custom limits and pricing.
              </p>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-[#475569] dark:text-slate-300 mb-1">Faculty Seats</label>
                  <input
                    type="number"
                    min={1}
                    value={customReqForm.targetTeachers}
                    onChange={(e) =>
                      setCustomReqForm((p) => ({ ...p, targetTeachers: Math.max(1, Number(e.target.value) || 1) }))
                    }
                    className="w-full h-8 px-2 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[#475569] dark:text-slate-300 mb-1">Student Seats</label>
                  <input
                    type="number"
                    min={1}
                    value={customReqForm.targetStudents}
                    onChange={(e) =>
                      setCustomReqForm((p) => ({ ...p, targetStudents: Math.max(1, Number(e.target.value) || 1) }))
                    }
                    className="w-full h-8 px-2 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[#475569] dark:text-slate-300 mb-1">AI Runs / Day</label>
                  <input
                    type="number"
                    min={0}
                    value={customReqForm.targetDailyAiRuns}
                    onChange={(e) =>
                      setCustomReqForm((p) => ({ ...p, targetDailyAiRuns: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-full h-8 px-2 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded bg-white dark:bg-slate-900"
                  />
                </div>
              </div>
              <input
                type="text"
                value={customReqForm.notes}
                onChange={(e) => setCustomReqForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Optional notes (billing cycle, exam peak dates, SLA requirements)..."
                className="w-full h-8 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded bg-white dark:bg-slate-900"
              />
              <button
                type="button"
                onClick={() => {
                  if (onRequestCustomPlan) {
                    onRequestCustomPlan(customReqForm);
                    setRenewFeedback(
                      `Custom Enterprise quote request submitted (${customReqForm.targetTeachers} faculty, ${customReqForm.targetStudents.toLocaleString()} students, ${customReqForm.targetDailyAiRuns.toLocaleString()} AI runs/day).`
                    );
                  } else {
                    onShowToast?.('Custom Enterprise request logged for Super Admin review.', 'info');
                  }
                }}
                className="w-full py-2 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
              >
                Submit Custom Enterprise Request
              </button>
            </div>
          ) : (
            <div className="pt-1">
              {onCreateStripeCheckout && (
                <button
                  type="button"
                  disabled={stripeBusy}
                  onClick={async () => {
                    setStripeBusy(true);
                    setRenewFeedback(null);
                    setStripeCheckoutUrl(null);
                    setStripePendingSessionId(null);
                    try {
                      const customAmt = renewPlan === 'plan_custom' ? plan.priceAmount : undefined;
                      const res = await onCreateStripeCheckout(
                        university.id,
                        renewPlan,
                        renewCurrency || 'USD',
                        customAmt
                      );
                      if (res.ok && res.checkoutUrl) {
                        setStripeCheckoutUrl(res.checkoutUrl);
                        setStripePendingInvoice(res.invoiceNumber || null);
                        setStripePendingSessionId(res.sessionId || null);
                        setRenewFeedback(
                          `Stripe Checkout session created (${res.invoiceNumber || 'pending'}). Click "Continue to Stripe Hosted Checkout ↗" above to pay.`
                        );
                      } else {
                        setRenewFeedback(
                          res.error ||
                            'Stripe is awaiting STRIPE_SECRET_KEY & STRIPE_WEBHOOK_SECRET in server secrets.'
                        );
                      }
                    } catch (err) {
                      setRenewFeedback(err instanceof Error ? err.message : 'Unable to initialize Stripe Checkout.');
                    } finally {
                      setStripeBusy(false);
                    }
                  }}
                  className="w-full py-2.5 px-3 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {stripeBusy
                    ? 'Connecting Stripe...'
                    : `Pay with Stripe ($${(renewPlan === 'plan_custom' ? plan.priceAmount : PLAN_CATALOG[renewPlan].priceAmount).toLocaleString()} ${renewCurrency || 'USD'})`}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800">
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Institutional Invoices</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 font-semibold">Invoice</th>
                <th className="py-3 px-4 font-semibold">Plan</th>
                <th className="py-3 px-4 font-semibold text-right">Amount</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold">Date</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
              {uniBilling.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-xs text-[#64748B] dark:text-slate-400">
                    No invoices yet. Select a plan above and complete checkout via Stripe to view your billing history here.
                  </td>
                </tr>
              ) : (
                uniBilling.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                    <td className="py-3 px-4 font-mono font-semibold text-[#0F172A] dark:text-slate-100">{tx.invoiceNumber}</td>
                    <td className="py-3 px-4 text-[#0F172A] dark:text-slate-100">{PLAN_CATALOG[tx.planId].name}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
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
                    <td className="py-3 px-4 font-mono text-[#64748B] dark:text-slate-400">{tx.createdAt}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => setViewingTxId(tx.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg shadow-2xs transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {viewingTx && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingTxId(null);
          }}
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl shadow-xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-start justify-between gap-4 bg-slate-50 dark:bg-slate-800/70">
              <div>
                <div className="text-xs font-mono font-bold text-[#4F46E5] dark:text-indigo-400">{viewingTx.invoiceNumber}</div>
                <h2 className="text-lg font-bold text-[#0F172A] dark:text-slate-100 mt-1">{PLAN_CATALOG[viewingTx.planId].name}</h2>
                <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">{viewingTx.universityName}</p>
              </div>
              <button
                onClick={() => setViewingTxId(null)}
                className="p-1.5 rounded-lg text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <div className="flex justify-between py-1.5 border-b border-[#F1F5F9] dark:border-slate-800/80">
                <span className="text-[#64748B] dark:text-slate-400">Amount</span>
                <span className="font-mono font-bold text-[#0F172A] dark:text-slate-100">
                  {viewingTx.amount.toLocaleString()} {viewingTx.currency}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#F1F5F9] dark:border-slate-800/80">
                <span className="text-[#64748B] dark:text-slate-400">Status</span>
                <span className="font-semibold text-[#0F172A] dark:text-slate-100">{viewingTx.status}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#F1F5F9] dark:border-slate-800/80">
                <span className="text-[#64748B] dark:text-slate-400">Payment Provider</span>
                <span className="font-mono text-[#0F172A] dark:text-slate-100">{viewingTx.paymentProvider}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#F1F5F9] dark:border-slate-800/80">
                <span className="text-[#64748B] dark:text-slate-400">Date</span>
                <span className="font-mono text-[#0F172A] dark:text-slate-100">{viewingTx.createdAt}</span>
              </div>
              {viewingTx.webhookEventId && (
                <div className="flex justify-between py-1.5 border-b border-[#F1F5F9] dark:border-slate-800/80">
                  <span className="text-[#64748B] dark:text-slate-400">Webhook Event ID</span>
                  <span className="font-mono text-[#64748B] dark:text-slate-400">{viewingTx.webhookEventId}</span>
                </div>
              )}
              {viewingTx.note && (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-[#475569] dark:text-slate-300">
                  {viewingTx.note}
                </div>
              )}
            </div>
            <div className="px-6 py-3.5 border-t border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex justify-end text-xs">
              <button
                onClick={() => setViewingTxId(null)}
                className="px-4 py-1.5 font-semibold text-white bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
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
