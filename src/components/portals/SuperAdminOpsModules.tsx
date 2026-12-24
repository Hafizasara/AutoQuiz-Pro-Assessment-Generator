import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  LifeBuoy,
  Loader2,
  LogOut,
  Mail,
  Plug,
  RefreshCw,
  ScrollText,
  Send,
  Settings,
  Trash2,
} from 'lucide-react';
import type {
  AiPolicyConfig,
  AiUsageLog,
  Assessment,
  AuditLog,
  BackgroundJob,
  Course,
  EmailDeliveryLog,
  IntegrationStatus,
  LectureMaterial,
  PlatformSettings,
  QuestionItem,
  QuizAttempt,
  StripeConfigStatus,
  SupportCategory,
  SupportPriority,
  SupportStatus,
  SupportTicket,
  University,
  UserProfile,
} from '../../types';
import { exportRowsToCsv, exportTextToPdf } from '../../utils/exporters';
import { BarChartCard } from '../Charts';
import { ChangePasswordCard } from '../ChangePasswordCard';
import { DeviceSecurityCard } from '../DeviceSecurityCard';
import { StaticSecurityPanel } from '../StaticSecurityPanel';
import { getAuthHeaders } from '../../utils/authHeader';
import { formatUtcToLocal } from '../../utils/localTime';
import {
  clearAllAutoQuizLocalStorage,
  deleteAllFirestoreDataForSuperAdmin,
  FRESH_START_MIGRATION_KEY,
} from '../../utils/freshStartReset';

interface SuperAdminOpsProps {
  activeTab: string;
  universities: University[];
  users: UserProfile[];
  courses: Course[];
  materials: LectureMaterial[];
  questions: QuestionItem[];
  assessments: Assessment[];
  attempts: QuizAttempt[];
  aiLogs: AiUsageLog[];
  aiPolicy: AiPolicyConfig;
  onUpdateAiPolicy: (policy: AiPolicyConfig) => void;
  tickets: SupportTicket[];
  onUpdateTicket: (ticketId: string, patch: Partial<SupportTicket>, replyText?: string) => void;
  auditLogs: AuditLog[];
  integrations: IntegrationStatus[];
  emailLogs: EmailDeliveryLog[];
  onSendTestEmail: (recipient: string, subject: string, body: string) => Promise<void>;
  onTestIntegration: (
    integrationId: string
  ) => Promise<{ ok: boolean; message: string; status?: IntegrationStatus['status'] }>;
  jobs: BackgroundJob[];
  onRetryJob: (jobId: string) => void;
  platformSettings: PlatformSettings;
  onSavePlatformSettings: (next: PlatformSettings) => void;
  currentUserEmail?: string;
  stripeConfig?: StripeConfigStatus;
  onRecordEmailLog?: (entry: EmailDeliveryLog) => void;
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info', title?: string) => void;
  onSignOut?: () => void;
}

interface LiveHealthSnapshot {
  ok: boolean;
  model?: string;
  geminiConfigured?: boolean;
  dbMode?: string;
  supabaseAuthConfigured?: boolean;
  checkedAt: string;
}

export function SuperAdminOpsModules({
  activeTab,
  universities,
  users,
  courses,
  materials,
  questions,
  assessments,
  attempts,
  aiLogs,
  aiPolicy,
  onUpdateAiPolicy,
  tickets,
  onUpdateTicket,
  auditLogs,
  integrations,
  emailLogs,
  onSendTestEmail,
  onTestIntegration,
  jobs,
  onRetryJob,
  platformSettings,
  onSavePlatformSettings,
  currentUserEmail,
  stripeConfig,
  onRecordEmailLog,
  onShowToast,
  onSignOut,
}: SuperAdminOpsProps) {
  const [liveHealth, setLiveHealth] = useState<LiveHealthSnapshot | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);

  const fetchLiveHealth = async () => {
    setHealthLoading(true);
    try {
      const res = await fetch('/api/health');
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        setLiveHealth({
          ok: Boolean(data.ok),
          model: data.model,
          geminiConfigured: Boolean(data.geminiConfigured),
          dbMode: data.dbMode,
          supabaseAuthConfigured: Boolean(data.supabaseAuthConfigured),
          checkedAt: new Date().toLocaleTimeString(),
        });
      } else {
        setLiveHealth({ ok: false, checkedAt: new Date().toLocaleTimeString() });
      }
    } catch {
      setLiveHealth({ ok: false, checkedAt: new Date().toLocaleTimeString() });
    } finally {
      setHealthLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'health') {
      void fetchLiveHealth();
    }
  }, [activeTab]);
  // 7. AI & Gemini state
  const [policyDraft, setPolicyDraft] = useState<AiPolicyConfig>(aiPolicy);
  const [policySavedNotice, setPolicySavedNotice] = useState<string | null>(null);
  const [geminiTestResult, setGeminiTestResult] = useState<{ ok: boolean; detail: string } | null>(null);
  const [testingGemini, setTestingGemini] = useState(false);
  const geminiTestInFlightRef = useRef(false);
  const [testingIntgId, setTestingIntgId] = useState<string | null>(null);
  const intgInFlightRef = useRef<string | null>(null);
  const [intgFeedback, setIntgFeedback] = useState<{ id: string; ok: boolean; message: string } | null>(null);

  // 8. Usage & Analytics filter
  const [analyticsUniFilter, setAnalyticsUniFilter] = useState('ALL');
  const [analyticsFeatureFilter, setAnalyticsFeatureFilter] = useState('ALL');

  // 9. Integrations & Email test state
  const [testEmailTo, setTestEmailTo] = useState('');
  const [testEmailSubject, setTestEmailSubject] = useState('AutoQuiz Pro System Verification');
  const [emailBusy, setEmailBusy] = useState(false);
  const emailInFlightRef = useRef(false);

  // 10. Support Tickets state
  const [ticketStatusFilter, setTicketStatusFilter] = useState('ALL');
  const [ticketCatFilter, setTicketCatFilter] = useState('ALL');
  const [selectedTicketId, setSelectedTicketId] = useState(tickets[0]?.id || '');
  const [replyDraft, setReplyDraft] = useState('');

  // 11. Audit Logs filter
  const [auditSearch, setAuditSearch] = useState('');
  const [auditUniFilter, setAuditUniFilter] = useState('ALL');

  // 13. Platform Settings draft
  const [settingsDraft, setSettingsDraft] = useState<PlatformSettings>(platformSettings);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleFreshStartReset = async () => {
    if (resetConfirmText.trim() !== 'RESET ALL DATA') {
      setResetFeedback({ type: 'error', message: 'Type RESET ALL DATA exactly to confirm.' });
      return;
    }
    setResetBusy(true);
    setResetFeedback(null);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/super-admin/reset-all-data', {
        method: 'POST',
        headers,
        body: JSON.stringify({ confirmation: 'RESET ALL DATA' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Server reset failed.');
      }
      const fsResult = await deleteAllFirestoreDataForSuperAdmin();
      clearAllAutoQuizLocalStorage();
      try {
        localStorage.setItem(FRESH_START_MIGRATION_KEY, '1');
      } catch {
        // ignore storage errors
      }
      const detail =
        fsResult.errors.length > 0
          ? `Server & local data wiped (Supabase PostgreSQL cleared, ${fsResult.errors.length} client key(s) skipped).`
          : `All previous institutional data removed from Supabase PostgreSQL and this browser. Reloading fresh workspace…`;
      setResetFeedback({ type: 'success', message: detail });
      onShowToast?.(detail, 'success', 'Database Reset Complete');
      setResetConfirmText('');
      window.setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Database reset failed.';
      setResetFeedback({ type: 'error', message: msg });
      onShowToast?.(msg, 'error', 'Reset Failed');
    } finally {
      setResetBusy(false);
    }
  };

  // 7. AI & GEMINI MANAGEMENT
  if (activeTab === 'ai_management') {
    const successCount = aiLogs.filter((l) => l.success).length;
    const avgLatency =
      aiLogs.length > 0 ? Math.round(aiLogs.reduce((s, l) => s + l.latencyMs, 0) / aiLogs.length) : 0;

    // Group teacher-course quota consumption today (successful question_gen only)
    const teachers = users.filter((u) => u.role === 'teacher');

    // Compute exact numeric count of distinct active users using AI right now across AI logs
    const activeTeacherActors = new Set(
      aiLogs
        .filter((l) => l.feature === 'question_gen' && (l.teacherUid || l.teacherName))
        .map((l) => l.teacherUid || l.teacherName || '')
    );
    const activeStudentActors = new Set(
      aiLogs
        .filter((l) => l.feature === 'study_notes' || l.feature === 'flashcards' || l.feature === 'ai_tutor')
        .map((l) => `${l.universityId}:${l.courseCode || l.feature}`)
    );
    const activeAiUsersRightNow = activeTeacherActors.size + activeStudentActors.size;

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">AI &amp; Gemini Management</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Backend-managed Gemini credentials, configurable daily teacher-course quotas (3/day default), and request telemetry.
            </p>
          </div>
          <button
            disabled={testingGemini}
            onClick={async () => {
              if (geminiTestInFlightRef.current || testingGemini) return;
              geminiTestInFlightRef.current = true;
              setTestingGemini(true);
              setGeminiTestResult(null);
              try {
                const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
                const res = await fetch('/api/admin/test-gemini', {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({ model: policyDraft.model }),
                });
                const data = await res.json();
                if (res.ok && data.ok) {
                  setGeminiTestResult({
                    ok: true,
                    detail: `Connected to ${data.model} in ${data.latencyMs}ms (Response: ${data.reply})`,
                  });
                } else {
                  setGeminiTestResult({
                    ok: false,
                    detail: data.error || 'Connection check failed.',
                  });
                }
              } catch (err) {
                setGeminiTestResult({
                  ok: false,
                  detail: err instanceof Error ? err.message : 'Network error',
                });
              } finally {
                geminiTestInFlightRef.current = false;
                setTestingGemini(false);
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg cursor-pointer"
          >
            {testingGemini ? <Loader2 className="w-4 h-4 animate-spin" /> : <Cpu className="w-4 h-4" />}
            <span>{testingGemini ? 'Testing Gemini...' : 'Test Gemini Connection'}</span>
          </button>
        </div>

        {geminiTestResult && (
          <div
            className={`p-3.5 rounded-xl border text-xs ${
              geminiTestResult.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/45 border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-300'
            }`}
          >
            {geminiTestResult.detail}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/70 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Active Users Using AI Right Now</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-2">
              {activeAiUsersRightNow}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              {activeTeacherActors.size} Faculty · {activeStudentActors.size} Study Hub sessions
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Credential Status</div>
            <div className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-2">SERVER-MANAGED</div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">Key masked (AI Studio Secrets)</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">AI Success Rate</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
              {successCount} / {aiLogs.length}
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">Failed calls do not consume quota</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Avg Response Time</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">{avgLatency} ms</div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">Model: {aiPolicy.model}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Teacher Course Quota</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-2">
              {aiPolicy.teacherCourseDailyQuota} / day
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
              Resets {aiPolicy.resetTime} ({aiPolicy.resetTimezone})
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const boundedMaxQuestions = Math.min(Math.max(Number(policyDraft.maxQuestionsPerGen) || 1, 1), 60);
              const updatedPolicy: AiPolicyConfig = {
                ...policyDraft,
                maxQuestionsPerGen: boundedMaxQuestions,
              };
              setPolicyDraft(updatedPolicy);
              onUpdateAiPolicy(updatedPolicy);
              setPolicySavedNotice(
                `AI Policy saved successfully: Maximum questions per generation set to ${boundedMaxQuestions} (configured ≤ 60).`
              );
              setTimeout(() => setPolicySavedNotice(null), 6000);
            }}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Model &amp; Quota Policy</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Gemini Model</label>
                <select
                  value={policyDraft.model}
                  onChange={(e) => setPolicyDraft({ ...policyDraft, model: e.target.value })}
                  className="w-full h-9 px-2.5 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 font-mono"
                >
                  <option value="gemini-4-hydrogen">gemini-4-hydrogen (Flash)</option>
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                  Teacher / Course Daily Limit
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={policyDraft.teacherCourseDailyQuota}
                  onChange={(e) =>
                    setPolicyDraft({ ...policyDraft, teacherCourseDailyQuota: Number(e.target.value) })
                  }
                  className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Timeout (ms)</label>
                <input
                  type="number"
                  value={policyDraft.timeoutMs}
                  onChange={(e) => setPolicyDraft({ ...policyDraft, timeoutMs: Number(e.target.value) })}
                  className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                  Max Questions / Gen <span className="text-[#4F46E5] dark:text-indigo-400 font-bold">(≤ 60)</span>
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={policyDraft.maxQuestionsPerGen}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    setPolicyDraft({
                      ...policyDraft,
                      maxQuestionsPerGen: isNaN(parsed) ? 1 : Math.min(Math.max(parsed, 1), 60),
                    });
                  }}
                  className="w-full h-9 px-3 text-xs font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#4F46E5]"
                />
                <span className="text-[10px] text-[#64748B] dark:text-slate-400 mt-0.5 block">Configurable limit: 1 to 60 questions</span>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">Reset Timezone &amp; Hour</label>
              <input
                value={`${policyDraft.resetTimezone}`}
                onChange={(e) => setPolicyDraft({ ...policyDraft, resetTimezone: e.target.value })}
                className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
              />
            </div>
            {policySavedNotice && (
              <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{policySavedNotice}</span>
              </div>
            )}
            <button
              type="submit"
              className="w-full py-2.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer transition-colors"
            >
              Save AI Policy Configuration
            </button>
          </form>

          {/* Teacher Course Quota Breakdown */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100 mb-3">
              Teacher &amp; Course Quota Consumption (Successful Generations Only)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">Teacher</th>
                    <th className="py-2.5 px-3 font-semibold">Course</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Used Today</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Remaining</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                  {courses.map((c) => {
                    const teacher = teachers.find((t) => t.uid === c.teacherUid);
                    const used = aiLogs.filter(
                      (l) =>
                        l.success &&
                        l.feature === 'question_gen' &&
                        l.courseId === c.id &&
                        l.teacherUid === c.teacherUid
                    ).length;
                    const rem = Math.max(0, aiPolicy.teacherCourseDailyQuota - used);
                    return (
                      <tr key={c.id}>
                        <td className="py-2.5 px-3 font-semibold text-[#0F172A] dark:text-slate-100">
                          {teacher?.displayName || c.teacherName}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[#4F46E5] dark:text-indigo-400">
                          {c.code} — {c.title}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">{used}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-emerald-700 dark:text-emerald-400">
                          {rem} / {aiPolicy.teacherCourseDailyQuota}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* AI Request Logs */}
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Recent AI Request Logs</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Request ID</th>
                  <th className="py-2.5 px-4 font-semibold">University / Course</th>
                  <th className="py-2.5 px-4 font-semibold">Feature</th>
                  <th className="py-2.5 px-4 font-semibold">Model</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Duration</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {aiLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono text-[#0F172A] dark:text-slate-100">{log.id}</td>
                    <td className="py-2.5 px-4">
                      {log.universityName} {log.courseCode ? `· ${log.courseCode}` : ''}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#4F46E5] dark:text-indigo-400">{log.feature}</td>
                    <td className="py-2.5 px-4 font-mono text-[#64748B] dark:text-slate-400">{log.model}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-right">{log.latencyMs} ms</td>
                    <td className="py-2.5 px-4">
                      <span className={log.success ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
                        {log.success ? 'Success' : log.safeError || 'Failed (No quota used)'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 8. USAGE & ANALYTICS
  if (activeTab === 'analytics') {
    const filteredAi = aiLogs.filter(
      (l) =>
        (analyticsUniFilter === 'ALL' || l.universityId === analyticsUniFilter) &&
        (analyticsFeatureFilter === 'ALL' || l.feature === analyticsFeatureFilter)
    );
    const scopedUniversities =
      analyticsUniFilter === 'ALL'
        ? universities
        : universities.filter((u) => u.id === analyticsUniFilter);
    const scopedMaterials =
      analyticsUniFilter === 'ALL'
        ? materials
        : materials.filter((m) => m.universityId === analyticsUniFilter);
    const scopedQuestions =
      analyticsUniFilter === 'ALL'
        ? questions
        : questions.filter((q) => q.universityId === analyticsUniFilter);
    const scopedAssessments =
      analyticsUniFilter === 'ALL'
        ? assessments
        : assessments.filter((a) => a.universityId === analyticsUniFilter);
    const scopedAttempts =
      analyticsUniFilter === 'ALL'
        ? attempts
        : attempts.filter((a) => a.universityId === analyticsUniFilter);
    const selectedUniObj =
      analyticsUniFilter === 'ALL' ? null : universities.find((u) => u.id === analyticsUniFilter) || null;
    const headerUniLabel = selectedUniObj ? selectedUniObj.name : 'AutoQuiz Pro Platform (All Universities)';

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Platform Usage &amp; Analytics</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Cross-university activity comparison, feature adoption, and report exports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={analyticsUniFilter}
              onChange={(e) => setAnalyticsUniFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Universities</option>
              {universities.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code}
                </option>
              ))}
            </select>
            <select
              value={analyticsFeatureFilter}
              onChange={(e) => setAnalyticsFeatureFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Features</option>
              <option value="question_gen">AI Question Gen</option>
              <option value="study_notes">AI Study Notes</option>
              <option value="flashcards">AI Flashcards</option>
              <option value="ai_tutor">AI Tutor</option>
            </select>
            <button
              onClick={() =>
                exportRowsToCsv(
                  'autoquiz-platform-usage.csv',
                  ['University', 'Code', 'Plan', 'Teachers', 'Students', 'AI Today'],
                  scopedUniversities.map((u) => [
                    u.name,
                    u.code,
                    u.subscriptionTier,
                    u.teacherCount || 0,
                    u.studentCount || 0,
                    u.aiRequestsToday,
                  ]),
                  { universityName: headerUniLabel, reportTitle: 'Platform Usage & Analytics Report' }
                )
              }
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#4F46E5] rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              onClick={() =>
                exportTextToPdf(
                  'AutoQuiz Pro Platform Analytics',
                  `Generated ${new Date().toISOString().slice(0, 10)} · Scope: ${headerUniLabel}`,
                  scopedUniversities
                    .map(
                      (u) =>
                        `${u.name} (${u.code}) — Plan: ${u.subscriptionTier} | Teachers: ${
                          u.teacherCount || 0
                        } | Students: ${u.studentCount || 0} | AI Today: ${u.aiRequestsToday}`
                    )
                    .join('\n'),
                  headerUniLabel
                )
              }
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export PDF</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs text-[#64748B] dark:text-slate-400">Active Institutions</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1">
              {scopedUniversities.filter((u) => u.status === 'active').length}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs text-[#64748B] dark:text-slate-400">Materials &amp; Questions</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1">
              {scopedMaterials.length} / {scopedQuestions.length}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs text-[#64748B] dark:text-slate-400">Assessments &amp; Attempts</div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1">
              {scopedAssessments.length} / {scopedAttempts.length}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
            <div className="text-xs text-[#64748B] dark:text-slate-400">Filtered AI Events</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-1">{filteredAi.length}</div>
          </div>
        </div>

        <BarChartCard
          title="Feature Usage Distribution"
          subtitle="Recorded AI & learning actions across filtered scope"
          color="#4F46E5"
          emptyLabel="No feature usage events recorded yet."
          data={[
            { label: 'Question Gen', value: filteredAi.filter((l) => l.feature === 'question_gen').length },
            { label: 'Study Notes', value: filteredAi.filter((l) => l.feature === 'study_notes').length },
            { label: 'Flashcards', value: filteredAi.filter((l) => l.feature === 'flashcards').length },
            { label: 'AI Tutor', value: filteredAi.filter((l) => l.feature === 'ai_tutor').length },
            { label: 'Materials', value: scopedMaterials.length },
            { label: 'Attempts', value: scopedAttempts.length },
          ]}
        />
      </div>
    );
  }

  // 9. INTEGRATIONS & APIs
  if (activeTab === 'integrations') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Integrations &amp; APIs</h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Server-side credentials, configured application sender (autoquizproaigenerator2026@gmail.com), LMS connectors, and payment gateway status.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {integrations.map((intg) => (
            <div key={intg.id} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between shadow-xs">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Plug className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400" />
                    <h3 className="text-sm font-bold text-[#0F172A] dark:text-slate-100">{intg.name}</h3>
                  </div>
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded-full capitalize ${
                      intg.status === 'connected'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70'
                        : intg.status === 'configured'
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70'
                        : intg.status === 'error'
                        ? 'bg-red-50 dark:bg-red-950/45 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800/70'
                        : 'bg-slate-100 dark:bg-slate-800 text-[#64748B] dark:text-slate-400 border border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {intg.status.replace('_', ' ')}
                  </span>
                </div>
                <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">{intg.provider}</div>
                <div className="mt-3 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 font-mono text-[11px] text-[#0F172A] dark:text-slate-100 break-all">
                  {intg.endpointOrAccount}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-2 flex items-center justify-between">
                  <span>Last status:</span>
                  <span className="font-medium text-[#0F172A] dark:text-slate-100">{intg.lastSuccess}</span>
                </div>
                {intg.lastError && (
                  <div className="mt-2 text-[11px] text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/45 p-2 rounded-lg border border-red-200 dark:border-red-800/70">
                    {intg.lastError}
                  </div>
                )}
                {intgFeedback && intgFeedback.id === intg.id && (
                  <div
                    className={`mt-2.5 p-2 rounded-lg text-xs flex items-start gap-1.5 border ${
                      intgFeedback.ok
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                        : 'bg-red-50 dark:bg-red-950/45 border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-300'
                    }`}
                  >
                    {intgFeedback.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                    )}
                    <span className="leading-snug">{intgFeedback.message}</span>
                  </div>
                )}
              </div>
              <button
                disabled={testingIntgId === intg.id}
                onClick={async () => {
                  if (intgInFlightRef.current === intg.id || testingIntgId === intg.id) return;
                  intgInFlightRef.current = intg.id;
                  setTestingIntgId(intg.id);
                  try {
                    const res = await onTestIntegration(intg.id);
                    setIntgFeedback({ id: intg.id, ok: res.ok, message: res.message });
                  } catch (err: unknown) {
                    setIntgFeedback({
                      id: intg.id,
                      ok: false,
                      message: err instanceof Error ? err.message : 'Connection check failed',
                    });
                  } finally {
                    intgInFlightRef.current = null;
                    setTestingIntgId(null);
                  }
                }}
                className={`mt-4 w-full py-2.5 px-3 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer border ${
                  testingIntgId === intg.id
                    ? 'bg-indigo-50 dark:bg-indigo-950/50 text-[#4F46E5] dark:text-indigo-400 border-indigo-200 dark:border-indigo-800/70 cursor-not-allowed opacity-80'
                    : 'border-[#E2E8F0] dark:border-slate-800 text-[#0F172A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-[#CBD5E1]'
                }`}
              >
                {testingIntgId === intg.id ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#4F46E5] dark:text-indigo-400" />
                    <span>Running Connection Check...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400" />
                    <span>Run Connection Check</span>
                  </>
                )}
              </button>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (emailInFlightRef.current || emailBusy) return;
              emailInFlightRef.current = true;
              setEmailBusy(true);
              try {
                await onSendTestEmail(
                  testEmailTo,
                  testEmailSubject,
                  'Automated verification message from AutoQuiz Pro.'
                );
              } finally {
                emailInFlightRef.current = false;
                setEmailBusy(false);
              }
            }}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400" />
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Email Provider &amp; Test Dispatch</h3>
            </div>
            <div className="text-xs text-[#64748B] dark:text-slate-400">
              Configured Sender Identity:{' '}
              <span className="font-mono font-semibold text-[#0F172A] dark:text-slate-100">autoquizproaigenerator2026@gmail.com</span>
            </div>
            <input
              type="email"
              required
              value={testEmailTo}
              onChange={(e) => setTestEmailTo(e.target.value)}
              placeholder="Recipient email"
              className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
            <input
              required
              value={testEmailSubject}
              onChange={(e) => setTestEmailSubject(e.target.value)}
              placeholder="Subject"
              className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
            <button
              type="submit"
              disabled={emailBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg cursor-pointer"
            >
              {emailBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>{emailBusy ? 'Dispatching...' : 'Send Verification Email'}</span>
            </button>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Email Delivery Logs</h3>
            <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-xs">
              {emailLogs.map((em) => (
                <div key={em.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                      {em.subject} → <span className="font-mono">{em.recipient}</span>
                    </div>
                    <div className="text-[#64748B] dark:text-slate-400 mt-0.5">{em.detail}</div>
                  </div>
                  <span
                    className={`font-mono font-semibold shrink-0 ${
                      em.status === 'sent'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : em.status === 'queued'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {em.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 10. SUPPORT & ISSUES
  if (activeTab === 'support') {
    const filteredTickets = tickets.filter(
      (t) =>
        (ticketStatusFilter === 'ALL' || t.status === ticketStatusFilter) &&
        (ticketCatFilter === 'ALL' || t.category === ticketCatFilter)
    );
    const activeTicket = filteredTickets.find((t) => t.id === selectedTicketId) || filteredTickets[0];

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Support &amp; Issues</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Institutional support tickets across billing, AI generation, uploads, and account approvals.
            </p>
          </div>
          <div className="flex gap-2">
            <select
              value={ticketStatusFilter}
              onChange={(e) => setTicketStatusFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Statuses</option>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </select>
            <select
              value={ticketCatFilter}
              onChange={(e) => setTicketCatFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Categories</option>
              {(['account', 'subscription', 'AI', 'assessment', 'upload', 'integration', 'general'] as SupportCategory[]).map(
                (cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                )
              )}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl divide-y divide-[#E2E8F0] dark:divide-slate-800">
            {filteredTickets.map((t) => (
              <button
                key={t.id}
                onClick={() => setSelectedTicketId(t.id)}
                className={`w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer ${
                  activeTicket?.id === t.id ? 'bg-indigo-50/50' : ''
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-[#4F46E5] dark:text-indigo-400 font-bold">
                    {t.id} · {t.universityName}
                  </span>
                  <span className="text-[#64748B] dark:text-slate-400">{t.status}</span>
                </div>
                <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100 mt-1">{t.subject}</div>
                <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-1">
                  {t.submitterName} · {t.category} · Priority: {t.priority}
                </div>
              </button>
            ))}
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-4">
            {activeTicket ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0] dark:border-slate-800">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-mono text-[#4F46E5] dark:text-indigo-400">
                      <LifeBuoy className="w-3.5 h-3.5" />
                      <span>
                        {activeTicket.id} · {activeTicket.category}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100 mt-1">{activeTicket.subject}</h3>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={activeTicket.priority}
                      onChange={(e) =>
                        onUpdateTicket(activeTicket.id, { priority: e.target.value as SupportPriority })
                      }
                      className="h-8 px-2 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-md bg-white dark:bg-slate-900"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                    <select
                      value={activeTicket.status}
                      onChange={(e) =>
                        onUpdateTicket(activeTicket.id, { status: e.target.value as SupportStatus })
                      }
                      className="h-8 px-2 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-md bg-white dark:bg-slate-900"
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In Progress</option>
                      <option value="resolved">Resolved</option>
                      <option value="closed">Closed</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2.5 max-h-60 overflow-y-auto">
                  {activeTicket.messages.map((m) => (
                    <div key={m.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-xs">
                      <div className="flex justify-between font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                        <span>
                          {m.sender} ({m.role})
                        </span>
                        <span className="font-mono text-[11px] text-[#64748B] dark:text-slate-400">{m.timestamp}</span>
                      </div>
                      <p className="text-[#64748B] dark:text-slate-400">{m.text}</p>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!replyDraft.trim()) return;
                    onUpdateTicket(activeTicket.id, { status: 'in_progress' }, replyDraft.trim());
                    setReplyDraft('');
                  }}
                  className="flex gap-2"
                >
                  <input
                    value={replyDraft}
                    onChange={(e) => setReplyDraft(e.target.value)}
                    placeholder="Write support reply..."
                    className="flex-1 h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="px-4 h-9 text-xs font-semibold text-white bg-[#4F46E5] rounded-lg cursor-pointer"
                  >
                    Send Reply
                  </button>
                </form>
              </>
            ) : (
              <div className="text-xs text-[#64748B] dark:text-slate-400 py-10 text-center">Select a ticket to respond.</div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 11. AUDIT LOGS (Append-Only)
  if (activeTab === 'audit') {
    const filteredAudit = auditLogs.filter((l) => {
      const matchesSearch =
        l.action.toLowerCase().includes(auditSearch.toLowerCase()) ||
        l.actorEmail.toLowerCase().includes(auditSearch.toLowerCase()) ||
        l.details.toLowerCase().includes(auditSearch.toLowerCase());
      const matchesUni = auditUniFilter === 'ALL' || l.universityId === auditUniFilter;
      return matchesSearch && matchesUni;
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Append-Only Audit Logs</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Immutable governance trail recording approvals, suspensions, plan changes, and security actions.
            </p>
          </div>
          <div className="flex gap-2">
            <input
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Search actor, action..."
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
            <select
              value={auditUniFilter}
              onChange={(e) => setAuditUniFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            >
              <option value="ALL">All Scopes</option>
              <option value="platform">Platform</option>
              {universities.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">Timestamp</th>
                  <th className="py-3 px-4 font-semibold">Actor</th>
                  <th className="py-3 px-4 font-semibold">Action</th>
                  <th className="py-3 px-4 font-semibold">Details</th>
                  <th className="py-3 px-4 font-semibold">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {filteredAudit.map((log) => (
                  <tr key={log.id}>
                    <td className="py-3 px-4 font-mono text-[#64748B] dark:text-slate-400 whitespace-nowrap">{formatUtcToLocal(log.createdAt)}</td>
                    <td className="py-3 px-4 text-[#0F172A] dark:text-slate-100">{log.actorEmail}</td>
                    <td className="py-3 px-4 font-mono font-semibold text-[#4F46E5] dark:text-indigo-400">{log.action}</td>
                    <td className="py-3 px-4 text-[#0F172A] dark:text-slate-100">{log.details}</td>
                    <td className="py-3 px-4 font-semibold text-emerald-700 dark:text-emerald-400">{log.result || 'success'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 12. SYSTEM HEALTH & BACKGROUND JOBS
  if (activeTab === 'health') {
    const emailIntg = integrations.find((i) => i.id === 'int_email');
    const failedJobs = jobs.filter((j) => j.status === 'failed').length;
    const queuedJobs = jobs.filter((j) => j.status === 'queued' || j.status === 'running').length;

    const services: Array<{ name: string; state: string; detail: string; tone: 'ok' | 'warn' | 'err' }> = [
      {
        name: 'Frontend SPA (Vite / React)',
        state: 'Operational',
        detail: `${window.location.host || 'Port 3000'} active`,
        tone: 'ok',
      },
      {
        name: 'Express API Server',
        state: healthLoading && !liveHealth ? 'Checking…' : liveHealth?.ok ? 'Operational' : 'Degraded',
        detail: liveHealth?.checkedAt ? `/api/health checked at ${liveHealth.checkedAt}` : 'Polling /api/health',
        tone: liveHealth?.ok === false ? 'err' : 'ok',
      },
      {
        name: 'Supabase PostgreSQL & Auth',
        state: liveHealth
          ? liveHealth.dbMode === 'postgres' && liveHealth.supabaseAuthConfigured
            ? 'Operational'
            : 'Partial'
          : 'Checking…',
        detail: liveHealth
          ? `DB: ${liveHealth.dbMode || 'unknown'} · Auth: ${liveHealth.supabaseAuthConfigured ? 'Configured' : 'Not Configured'}`
          : 'Verifying database & auth config',
        tone: liveHealth?.dbMode === 'postgres' && liveHealth?.supabaseAuthConfigured ? 'ok' : 'warn',
      },
      {
        name: 'Gemini AI Gateway',
        state: liveHealth ? (liveHealth.geminiConfigured ? 'Operational' : 'Key Missing') : 'Checking…',
        detail: liveHealth?.model || aiPolicy.model,
        tone: liveHealth && !liveHealth.geminiConfigured ? 'err' : 'ok',
      },
      {
        name: 'Stripe Payment Gateway',
        state: stripeConfig?.stripeConfigured
          ? stripeConfig.mode === 'live'
            ? 'Live Mode'
            : 'Test Mode'
          : 'Not Configured',
        detail: stripeConfig?.webhookConfigured ? 'Webhook signing enabled' : 'Webhook secret not set',
        tone: stripeConfig?.stripeConfigured ? 'ok' : 'warn',
      },
      {
        name: 'Email Relay Service',
        state:
          emailIntg?.status === 'connected' || emailIntg?.status === 'configured'
            ? 'Configured'
            : emailIntg?.status === 'error'
              ? 'Error'
              : 'Not Configured',
        detail: `${emailIntg?.endpointOrAccount || platformSettings.senderEmail}`,
        tone:
          emailIntg?.status === 'connected' || emailIntg?.status === 'configured'
            ? 'ok'
            : emailIntg?.status === 'error'
              ? 'err'
              : 'warn',
      },
      {
        name: 'Background Job Processor',
        state: failedJobs > 0 ? `${failedJobs} Failed` : queuedJobs > 0 ? `${queuedJobs} Active` : 'Healthy',
        detail: `${jobs.length} tracked jobs · ${failedJobs} failed`,
        tone: failedJobs > 0 ? 'warn' : 'ok',
      },
    ];
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">System Health &amp; Background Jobs</h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              Live server diagnostics and safe retry handling for eligible failed background jobs.
            </p>
          </div>
          <button
            type="button"
            disabled={healthLoading}
            onClick={() => void fetchLiveHealth()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50 self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
            <span>{healthLoading ? 'Checking…' : 'Refresh Health'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {services.map((svc) => (
            <div key={svc.name} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Activity
                    className={`w-4 h-4 shrink-0 ${
                      svc.tone === 'err'
                        ? 'text-red-600 dark:text-red-400'
                        : svc.tone === 'warn'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  />
                  <span className="text-xs font-bold text-[#0F172A] dark:text-slate-100 truncate">{svc.name}</span>
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-1 truncate">{svc.detail}</div>
              </div>
              <span
                className={`text-xs font-semibold shrink-0 ${
                  svc.tone === 'err'
                    ? 'text-red-600 dark:text-red-400'
                    : svc.tone === 'warn'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {svc.state}
              </span>
            </div>
          ))}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800">
            <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Background Jobs</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-semibold">Job ID</th>
                  <th className="py-3 px-4 font-semibold">Type</th>
                  <th className="py-3 px-4 font-semibold">Institution</th>
                  <th className="py-3 px-4 font-semibold">Submitted</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td className="py-3 px-4 font-mono font-semibold text-[#0F172A] dark:text-slate-100">{job.id}</td>
                    <td className="py-3 px-4 font-mono text-[#4F46E5] dark:text-indigo-400">{job.type}</td>
                    <td className="py-3 px-4">{job.universityName}</td>
                    <td className="py-3 px-4 font-mono text-[#64748B] dark:text-slate-400">{job.submittedAt}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-semibold ${
                          job.status === 'completed'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : job.status === 'failed'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {job.status} (retries: {job.retries})
                      </span>
                      {job.safeError && <div className="text-[11px] text-[#64748B] dark:text-slate-400">{job.safeError}</div>}
                    </td>
                    <td className="py-3 px-4">
                      {job.status === 'failed' && (
                        <button
                          type="button"
                          onClick={() => onRetryJob(job.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Retry Safe Job</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 12B. STATIC SECURITY ANALYSIS
  if (activeTab === 'security_scan') {
    return <StaticSecurityPanel onShowToast={onShowToast} />;
  }

  // 13. PLATFORM SETTINGS
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">Platform Settings</h1>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          Global profile, registration gates, grace-period rules, security policy, and maintenance announcements.
        </p>
      </div>

      {settingsSavedMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>{settingsSavedMsg}</span>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSavePlatformSettings(settingsDraft);
          setSettingsSavedMsg('Platform settings saved and recorded in audit log.');
        }}
        className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-5 max-w-3xl"
      >
        <div className="flex items-center gap-2 pb-3 border-b border-[#E2E8F0] dark:border-slate-800">
          <Settings className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400" />
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-slate-100">Platform Identity &amp; Policies</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Platform Name</label>
            <input
              value={settingsDraft.platformName}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, platformName: e.target.value })}
              className="w-full h-9 px-3 border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Configured System Sender Email</label>
            <input
              value={settingsDraft.senderEmail}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, senderEmail: e.target.value })}
              className="w-full h-9 px-3 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Grace Period Days</label>
            <input
              type="number"
              min={0}
              max={60}
              value={settingsDraft.gracePeriodDays}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, gracePeriodDays: Number(e.target.value) })}
              className="w-full h-9 px-3 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Expiry Reminder Schedule (days)</label>
            <input
              value={settingsDraft.expiryReminderDays}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, expiryReminderDays: e.target.value })}
              className="w-full h-9 px-3 font-mono border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
            />
          </div>
        </div>

        <div className="space-y-2.5 text-xs pt-2">
          <label className="flex items-center gap-2.5">
            <input
              type="checkbox"
              checked={settingsDraft.openUniversityApplications}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, openUniversityApplications: e.target.checked })
              }
            />
            <span className="font-semibold text-[#0F172A] dark:text-slate-100">
              Allow public university onboarding applications
            </span>
          </label>

          {!settingsDraft.openUniversityApplications && (
            <div className="ml-6 p-3 rounded-lg border border-amber-300 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-xs">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>University Onboarding is Currently Closed</span>
              </div>
              <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                When unchecked, the public University Onboarding registration page will display your custom banner message below (or a default notice if blank) and block new institutional submissions.
              </p>
            </div>
          )}

          <div className="pt-1">
            <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
              University Onboarding Closed Banner Message
            </label>
            <textarea
              rows={2}
              value={settingsDraft.universityOnboardingClosedMessage || ''}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, universityOnboardingClosedMessage: e.target.value })
              }
              placeholder="e.g. Institutional onboarding is temporarily closed while our verification committee reviews the current cohort. Please contact administration for priority enrollment."
              className="w-full p-2.5 text-xs rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 font-normal"
            />
            <span className="text-[10px] text-[#64748B] dark:text-slate-400">
              When university onboarding is unchecked, this message is prominently displayed on the registration page. If left blank, it defaults to: &ldquo;University onboarding is temporarily closed. Applications are not being accepted at this time.&rdquo;
            </span>
          </div>

          <label className="flex items-center gap-2.5">
            <input
              type="checkbox"
              checked={settingsDraft.requireCharterEvidence}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, requireCharterEvidence: e.target.checked })
              }
            />
            <span>Require charter/accreditation evidence before Super Admin approval</span>
          </label>
          <label className="flex items-center gap-2.5">
            <input
              type="checkbox"
              checked={settingsDraft.maintenanceMode}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, maintenanceMode: e.target.checked })}
            />
            <span className="font-semibold text-amber-700 dark:text-amber-400">Enable Maintenance Banner Mode</span>
          </label>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Platform Announcement Banner</label>
          <input
            value={settingsDraft.announcementBanner}
            onChange={(e) => setSettingsDraft({ ...settingsDraft, announcementBanner: e.target.value })}
            placeholder="Optional notice displayed across workspaces..."
            className="w-full h-9 px-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg"
          />
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            className="px-5 py-2 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer"
          >
            Save Platform Settings
          </button>
          <button
            type="button"
            onClick={() => {
              setSettingsDraft(platformSettings);
              setSettingsSavedMsg(null);
            }}
            className="px-4 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
          >
            Reset Changes
          </button>
        </div>
      </form>

      <div className="max-w-3xl space-y-5">
        <ChangePasswordCard
          userEmail={currentUserEmail || users.find((u) => u.role === 'super_admin')?.email || 'autoquizproaigenerator2026@gmail.com'}
          displayName="Platform Owner"
          role="super_admin"
          universityId="platform"
          accentButtonClass="bg-[#4F46E5] hover:bg-[#3730A3]"
          onRecordEmailLog={onRecordEmailLog}
          onShowToast={onShowToast}
        />
        <DeviceSecurityCard
          userEmail={currentUserEmail || users.find((u) => u.role === 'super_admin')?.email || 'autoquizproaigenerator2026@gmail.com'}
          displayName="Platform Owner"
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

        <div className="bg-white dark:bg-slate-900 border border-red-300 dark:border-red-900/80 rounded-xl p-5 space-y-3">
          <div className="flex items-start gap-2.5">
            <Trash2 className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
                Clean Database Reset (Start From Scratch)
              </h3>
              <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
                Permanently deletes all previous universities, departments, programs, courses, assessments, attempts,
                invitations, users, and logs from Supabase PostgreSQL, the server, and this browser so you can create
                everything clean from scratch. Only the primary Super Admin login remains active.
              </p>
            </div>
          </div>

          {resetFeedback && (
            <div
              className={`p-3 rounded-lg text-xs border ${
                resetFeedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-200'
              }`}
            >
              {resetFeedback.message}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <input
              type="text"
              value={resetConfirmText}
              onChange={(e) => setResetConfirmText(e.target.value)}
              placeholder="Type RESET ALL DATA to confirm"
              className="flex-1 h-9 px-3 text-xs font-mono border border-red-200 dark:border-red-900/70 rounded-lg bg-white dark:bg-slate-950 text-[#0F172A] dark:text-slate-100"
            />
            <button
              type="button"
              disabled={resetBusy || resetConfirmText.trim() !== 'RESET ALL DATA'}
              onClick={() => void handleFreshStartReset()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {resetBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              <span>{resetBusy ? 'Wiping Data…' : 'Wipe All Data & Start Fresh'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
