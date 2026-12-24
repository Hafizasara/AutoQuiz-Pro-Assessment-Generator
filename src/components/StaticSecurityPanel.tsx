import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Code2,
  Database,
  Download,
  EyeOff,
  FileCode2,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  TerminalSquare,
} from 'lucide-react';
import { exportRowsToCsv, exportTextToPdf } from '../utils/exporters';
import { getAuthHeaders } from '../utils/authHeader';

export type SecurityCategoryId =
  | 'secrets'
  | 'input_handling'
  | 'auth_patterns'
  | 'database_queries'
  | 'user_content'
  | 'sensitive_exposure'
  | 'security_controls';

export type SecuritySeverity = 'critical' | 'high' | 'medium' | 'low';

interface SecurityFinding {
  id: string;
  ruleId: string;
  category: SecurityCategoryId;
  severity: SecuritySeverity;
  title: string;
  description: string;
  file: string;
  line: number;
  snippet: string;
  recommendation: string;
}

interface SecurityCategorySummary {
  id: SecurityCategoryId;
  label: string;
  description: string;
  checksExecuted: number;
  count: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  status: 'pass' | 'review' | 'fail';
}

interface StaticSecurityReport {
  scannedAt: string;
  durationMs: number;
  filesScanned: number;
  totalFindings: number;
  score: number;
  countsBySeverity: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  categories: SecurityCategorySummary[];
  findings: SecurityFinding[];
}

type ServerEventSeverity = 'info' | 'warning' | 'critical';
type ServerEventOutcome = 'allowed' | 'blocked' | 'failed';

interface ServerSecurityEvent {
  id: string;
  seq: number;
  timestamp: string;
  severity: ServerEventSeverity;
  eventType: string;
  actor: string;
  ip: string;
  path: string;
  outcome: ServerEventOutcome;
  detail: string;
  prevHash: string;
  entryHash: string;
}

interface AuditChainIntegrity {
  intact: boolean;
  verifiedEntries: number;
  brokenAtSeq: number | null;
  headHash: string;
}

interface SecurityEventsSnapshot {
  totalStored: number;
  countsBySeverity: {
    critical: number;
    warning: number;
    info: number;
  };
  countsByOutcome: {
    blocked: number;
    failed: number;
    allowed: number;
  };
  countsByType: Record<string, number>;
  integrity: AuditChainIntegrity;
  events: ServerSecurityEvent[];
}

interface CoreIntegritySnapshot {
  checkedAt: string;
  files: Array<{
    file: string;
    exists: boolean;
    sha256Prefix: string;
    sizeBytes: number;
  }>;
}

const CATEGORY_ICONS: Record<SecurityCategoryId, React.ComponentType<{ className?: string }>> = {
  secrets: KeyRound,
  input_handling: TerminalSquare,
  auth_patterns: Lock,
  database_queries: Database,
  user_content: Code2,
  sensitive_exposure: EyeOff,
  security_controls: ShieldCheck,
};

function severityBadgeClasses(severity: SecuritySeverity): string {
  switch (severity) {
    case 'critical':
      return 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/80';
    case 'high':
      return 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70';
    case 'medium':
      return 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800/70';
    default:
      return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  }
}

export function StaticSecurityPanel({
  onShowToast,
}: {
  onShowToast?: (message: string, type?: 'success' | 'warning' | 'error' | 'info', title?: string) => void;
}) {
  const [report, setReport] = useState<StaticSecurityReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | SecurityCategoryId>('ALL');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | SecuritySeverity>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Server Security Events & Tamper-Evident Audit Chain
  const [eventsSnapshot, setEventsSnapshot] = useState<SecurityEventsSnapshot | null>(null);
  const [coreIntegrity, setCoreIntegrity] = useState<CoreIntegritySnapshot | null>(null);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [eventSeverityFilter, setEventSeverityFilter] = useState<'ALL' | ServerEventSeverity>('ALL');
  const [eventOutcomeFilter, setEventOutcomeFilter] = useState<'ALL' | ServerEventOutcome>('ALL');

  const fetchSecurityEvents = useCallback(async (notify = false) => {
    setLoadingEvents(true);
    try {
      const headers = await getAuthHeaders();
      if (!headers.Authorization) {
        setAuthRequired(true);
        return;
      }
      const res = await fetch('/api/admin/security-events?limit=120', { headers });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403) {
        setAuthRequired(true);
        return;
      }
      if (!res.ok || !data.ok || !data.snapshot) {
        throw new Error(data.error || 'Unable to load server security events.');
      }
      setAuthRequired(false);
      setEventsSnapshot(data.snapshot as SecurityEventsSnapshot);
      setCoreIntegrity((data.coreIntegrity as CoreIntegritySnapshot) || null);
      if (notify) {
        onShowToast?.(
          `Loaded ${data.snapshot.events.length} recent server security event(s).`,
          'info',
          'Security Events Refreshed'
        );
      }
    } catch (err) {
      if (notify) {
        onShowToast?.(
          err instanceof Error ? err.message : 'Unable to load security events.',
          'error',
          'Events Refresh Failed'
        );
      }
    } finally {
      setLoadingEvents(false);
    }
  }, [onShowToast]);

  const handleVerifyChain = useCallback(async () => {
    setVerifyingChain(true);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/admin/verify-audit-chain', {
        method: 'POST',
        headers,
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.integrity) {
        throw new Error(data.error || 'Audit chain verification failed.');
      }
      const integrity = data.integrity as AuditChainIntegrity;
      onShowToast?.(
        integrity.intact
          ? `Audit chain verified intact across ${integrity.verifiedEntries} record(s).`
          : `Integrity break detected at event #${integrity.brokenAtSeq}.`,
        integrity.intact ? 'success' : 'error',
        integrity.intact ? 'Audit Chain Intact' : 'Integrity Warning'
      );
      await fetchSecurityEvents(false);
    } catch (err) {
      onShowToast?.(
        err instanceof Error ? err.message : 'Unable to verify audit chain.',
        'error',
        'Verification Error'
      );
    } finally {
      setVerifyingChain(false);
    }
  }, [fetchSecurityEvents, onShowToast]);

  const runScan = useCallback(
    async (notify = true) => {
      setScanning(true);
      setErrorMsg(null);
      try {
        const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
        if (!headers.Authorization) {
          setAuthRequired(true);
          return;
        }
        const res = await fetch('/api/admin/security-scan', {
          method: 'POST',
          headers,
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 || res.status === 403) {
          setAuthRequired(true);
          return;
        }
        if (!res.ok || !data.ok || !data.report) {
          throw new Error(data.error || 'Static security scan failed.');
        }
        setAuthRequired(false);
        setReport(data.report as StaticSecurityReport);
        if (notify) {
          const total = data.report.totalFindings as number;
          onShowToast?.(
            `Scanned ${data.report.filesScanned} files in ${data.report.durationMs}ms — ${total} finding${total === 1 ? '' : 's'} detected.`,
            total === 0 ? 'success' : 'info',
            'Static Security Scan Complete'
          );
        }
        void fetchSecurityEvents(false);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to execute static security scan.';
        setErrorMsg(message);
        if (notify) {
          onShowToast?.(message, 'error', 'Security Scan Failed');
        }
      } finally {
        setScanning(false);
      }
    },
    [fetchSecurityEvents, onShowToast]
  );

  useEffect(() => {
    void runScan(false);
  }, [runScan]);

  const filteredEvents = useMemo(() => {
    if (!eventsSnapshot) return [];
    return eventsSnapshot.events.filter((ev) => {
      if (eventSeverityFilter !== 'ALL' && ev.severity !== eventSeverityFilter) return false;
      if (eventOutcomeFilter !== 'ALL' && ev.outcome !== eventOutcomeFilter) return false;
      return true;
    });
  }, [eventsSnapshot, eventSeverityFilter, eventOutcomeFilter]);

  const handleExportEventsCsv = () => {
    if (!eventsSnapshot) return;
    exportRowsToCsv(
      `security-events-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Seq', 'Timestamp', 'Severity', 'Event Type', 'Outcome', 'Actor', 'IP', 'Path', 'Detail', 'Entry Hash'],
      filteredEvents.map((ev) => [
        ev.seq,
        ev.timestamp,
        ev.severity.toUpperCase(),
        ev.eventType,
        ev.outcome.toUpperCase(),
        ev.actor,
        ev.ip,
        ev.path,
        ev.detail,
        ev.entryHash.slice(0, 16),
      ]),
      {
        universityName: 'AutoQuiz Pro Platform Security',
        reportTitle: 'Server Security Event Log',
      }
    );
    onShowToast?.('Security event log exported to CSV.', 'success', 'Export Ready');
  };

  const filteredFindings = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    return report.findings.filter((f) => {
      if (selectedCategory !== 'ALL' && f.category !== selectedCategory) return false;
      if (severityFilter !== 'ALL' && f.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.ruleId.toLowerCase().includes(q) ||
        f.file.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.recommendation.toLowerCase().includes(q)
      );
    });
  }, [report, selectedCategory, severityFilter, searchQuery]);

  const handleExportCsv = () => {
    if (!report) return;
    exportRowsToCsv(
      `static-security-report-${report.scannedAt.slice(0, 10)}.csv`,
      ['Rule ID', 'Severity', 'Category', 'Title', 'File', 'Line', 'Masked Snippet', 'Recommendation'],
      filteredFindings.map((f) => [
        f.ruleId,
        f.severity.toUpperCase(),
        f.category,
        f.title,
        f.file,
        f.line,
        f.snippet,
        f.recommendation,
      ]),
      {
        universityName: 'AutoQuiz Pro Platform Security',
        reportTitle: 'Static Security Analysis Report',
      }
    );
    onShowToast?.('Static security findings exported to CSV.', 'success', 'Export Ready');
  };

  const handleExportPdf = () => {
    if (!report) return;
    const summaryLines = [
      `Scan Timestamp: ${report.scannedAt.replace('T', ' ').slice(0, 19)} UTC`,
      `Files Scanned: ${report.filesScanned}  |  Duration: ${report.durationMs}ms  |  Posture Score: ${report.score}/100`,
      `Severity Totals: Critical=${report.countsBySeverity.critical}, High=${report.countsBySeverity.high}, Medium=${report.countsBySeverity.medium}, Low=${report.countsBySeverity.low}`,
      '',
      'Category Results:',
      ...report.categories.map(
        (c) => `- [${c.status.toUpperCase()}] ${c.label}: ${c.count} finding(s) (${c.checksExecuted} checks)`
      ),
      '',
      filteredFindings.length === 0
        ? 'No findings match the active filter.'
        : 'Detailed Findings:',
      ...filteredFindings.map(
        (f) =>
          `[${f.severity.toUpperCase()}] ${f.ruleId} — ${f.title}\nLocation: ${f.file}:${f.line}\nSnippet: ${f.snippet}\nRecommendation: ${f.recommendation}\n`
      ),
    ];
    exportTextToPdf(
      'Static Security Analysis Report',
      `AutoQuiz Pro Source & Rules Audit (${report.filesScanned} files scanned)`,
      summaryLines.join('\n'),
      'AutoQuiz Pro Platform Security'
    );
    onShowToast?.('Static security report exported to PDF.', 'success', 'Export Ready');
  };

  const passingCategories = report ? report.categories.filter((c) => c.status === 'pass').length : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A] dark:text-slate-100">
            Static Security Analysis
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Live workspace scan across API routes, frontend code, exporters, and database security policies for 7 security categories.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!report}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </button>
          <button
            type="button"
            disabled={scanning}
            onClick={() => void runScan(true)}
            className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg cursor-pointer disabled:opacity-60"
          >
            {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>{scanning ? 'Scanning Codebase...' : 'Run Static Scan'}</span>
          </button>
        </div>
      </div>

      {authRequired && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
          <div className="space-y-1">
            <div className="font-bold">Super Admin Sign-In Required</div>
            <p className="leading-relaxed">
              Live security scans and audit logs are protected by verified Super Admin authentication. Sign in via Google as{' '}
              <span className="font-mono font-semibold">autoquizproaigenerator2026@gmail.com</span> to unlock this console.
            </p>
          </div>
        </div>
      )}

      {errorMsg && !authRequired && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-xs text-red-800 dark:text-red-300 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Top KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Security Posture Score</div>
          <div
            className={`text-3xl font-bold font-mono tabular-nums mt-2 ${
              !report
                ? 'text-[#0F172A] dark:text-slate-100'
                : report.score >= 90
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : report.score >= 70
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-red-600 dark:text-red-400'
            }`}
          >
            {report ? `${report.score}/100` : '—'}
          </div>
          <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
            {report ? `Weighted across ${report.totalFindings} finding(s)` : 'Waiting for scan'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Files Analyzed</div>
          <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
            {report ? report.filesScanned : '—'}
          </div>
          <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
            {report ? `Completed in ${report.durationMs}ms` : 'TypeScript, React, HTML & Rules'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Critical / High Findings</div>
          <div className="text-3xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-2">
            {report ? `${report.countsBySeverity.critical} / ${report.countsBySeverity.high}` : '—'}
          </div>
          <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
            {report
              ? `${report.countsBySeverity.medium} medium · ${report.countsBySeverity.low} low`
              : 'Live severity breakdown'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs font-medium text-[#64748B] dark:text-slate-400">Categories Passing</div>
          <div className="text-3xl font-bold font-mono tabular-nums text-[#4F46E5] dark:text-indigo-400 mt-2">
            {report ? `${passingCategories} / ${report.categories.length}` : '—'}
          </div>
          <div className="text-xs text-[#64748B] dark:text-slate-400 mt-1">
            {report ? `Last run ${report.scannedAt.slice(11, 19)} UTC` : '7 security domains'}
          </div>
        </div>
      </div>

      {/* 7 Category Coverage Cards */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-[#0F172A] dark:text-slate-100">
            Security Check Categories
          </h2>
          {selectedCategory !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Show All Categories
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {(report?.categories || []).map((cat) => {
            const Icon = CATEGORY_ICONS[cat.id];
            const isSelected = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(isSelected ? 'ALL' : cat.id)}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-[#4F46E5] dark:border-indigo-500'
                    : 'bg-white dark:bg-slate-900 border-[#E2E8F0] dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        cat.status === 'pass'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                          : cat.status === 'review'
                            ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400'
                            : 'bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100 leading-snug">
                        {cat.label}
                      </div>
                      <div className="text-[11px] font-mono text-[#64748B] dark:text-slate-400 mt-0.5">
                        {cat.checksExecuted} check{cat.checksExecuted === 1 ? '' : 's'} · {cat.count} finding
                        {cat.count === 1 ? '' : 's'}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded border shrink-0 ${
                      cat.status === 'pass'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                        : cat.status === 'review'
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                          : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/70'
                    }`}
                  >
                    {cat.status === 'pass' ? 'Pass' : cat.status === 'review' ? 'Review' : 'Action'}
                  </span>
                </div>
                <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-2.5 leading-relaxed">
                  {cat.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Findings Filter & List */}
      <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#0F172A] dark:text-slate-100">
              Scan Findings ({filteredFindings.length})
            </h2>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              Matched secret values are automatically masked in results and exports.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search file, rule, title..."
                aria-label="Search security findings"
                className="h-9 pl-8 pr-3 text-xs bg-white dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-lg"
              />
            </div>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'ALL' | SecuritySeverity)}
              aria-label="Filter findings by severity"
              className="h-9 px-3 text-xs bg-white dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-lg"
            >
              <option value="ALL">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
        </div>

        {scanning && !report ? (
          <div className="p-10 text-center text-xs text-[#64748B] dark:text-slate-400 flex flex-col items-center gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[#4F46E5]" />
            <span>Running static security analysis across workspace files...</span>
          </div>
        ) : filteredFindings.length === 0 ? (
          <div className="p-10 text-center flex flex-col items-center gap-2">
            <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100">
              No security findings detected
            </div>
            <p className="text-xs text-[#64748B] dark:text-slate-400 max-w-md">
              {selectedCategory === 'ALL' && severityFilter === 'ALL' && !searchQuery
                ? 'All 7 static security check categories passed cleanly on the scanned codebase.'
                : 'No findings match the currently selected category, severity, or search filter.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
            {filteredFindings.map((finding) => (
              <div key={finding.id} className="p-4 space-y-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded border ${severityBadgeClasses(finding.severity)}`}
                    >
                      {finding.severity}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-[#4F46E5] dark:text-indigo-400">
                      {finding.ruleId}
                    </span>
                    <span className="text-xs font-bold text-[#0F172A] dark:text-slate-100">
                      {finding.title}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[#64748B] dark:text-slate-400">
                    {finding.file}:{finding.line}
                  </span>
                </div>

                <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
                  {finding.description}
                </p>

                <pre className="text-[11px] font-mono bg-slate-950 text-slate-100 px-3 py-2 rounded-lg overflow-x-auto border border-slate-800">
                  {finding.snippet}
                </pre>

                <div className="flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/60 rounded-lg px-3 py-2">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>
                    <strong>Fix:</strong> {finding.recommendation}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Security Event Monitoring, Audit Chain & File Integrity */}
      <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-[#4F46E5] dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0F172A] dark:text-slate-100">
                Security Event Monitoring &amp; Tamper-Evident Audit Chain
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Real-time server activity linked by cryptographic checksums to detect unauthorized edits.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!eventsSnapshot}
              onClick={handleExportEventsCsv}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Events</span>
            </button>
            <button
              type="button"
              disabled={loadingEvents}
              onClick={() => void fetchSecurityEvents(true)}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingEvents ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={verifyingChain}
              onClick={() => void handleVerifyChain()}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer disabled:opacity-60"
            >
              {verifyingChain ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>Verify Chain</span>
            </button>
          </div>
        </div>

        {/* Integrity & Summary Strip */}
        <div className="p-4 border-b border-[#E2E8F0] dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50/70 dark:bg-slate-950/40">
          <div className="rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
            <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">Audit Chain Status</div>
            <div className="flex items-center gap-1.5 mt-1">
              {eventsSnapshot?.integrity.intact !== false ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400" />
              )}
              <span
                className={`text-sm font-bold ${
                  eventsSnapshot?.integrity.intact !== false
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {eventsSnapshot ? (eventsSnapshot.integrity.intact ? 'Intact' : 'Broken') : 'Checking...'}
              </span>
            </div>
            <div className="text-[11px] font-mono text-[#64748B] dark:text-slate-400 mt-1">
              {eventsSnapshot
                ? `${eventsSnapshot.integrity.verifiedEntries} verified · #${eventsSnapshot.integrity.headHash.slice(0, 10)}`
                : 'SHA-256 linked log'}
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
            <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">Blocked / Failed Events</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-1">
              {eventsSnapshot ? `${eventsSnapshot.countsByOutcome.blocked} / ${eventsSnapshot.countsByOutcome.failed}` : '—'}
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
              {eventsSnapshot ? `${eventsSnapshot.countsByOutcome.allowed} allowed · ${eventsSnapshot.totalStored} total` : 'Live server feed'}
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
            <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">Critical / Warning Alerts</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-slate-100 mt-1">
              {eventsSnapshot ? `${eventsSnapshot.countsBySeverity.critical} / ${eventsSnapshot.countsBySeverity.warning}` : '—'}
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
              {eventsSnapshot ? `${eventsSnapshot.countsBySeverity.info} informational` : 'Severity totals'}
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
            <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">Core File Fingerprints</div>
            <div className="mt-1 space-y-0.5">
              {(coreIntegrity?.files || []).slice(0, 4).map((f) => (
                <div key={f.file} className="flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="text-[#334155] dark:text-slate-300 truncate">{f.file}</span>
                  <span className={f.exists ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}>
                    {f.sha256Prefix.slice(0, 8)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-4 py-2.5 border-b border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#334155] dark:text-slate-300">
            Recent Events ({filteredEvents.length})
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={eventSeverityFilter}
              onChange={(e) => setEventSeverityFilter(e.target.value as 'ALL' | ServerEventSeverity)}
              aria-label="Filter security events by severity"
              className="h-8 px-2.5 text-xs bg-white dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-lg"
            >
              <option value="ALL">All Severities</option>
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
              <option value="info">Info</option>
            </select>
            <select
              value={eventOutcomeFilter}
              onChange={(e) => setEventOutcomeFilter(e.target.value as 'ALL' | ServerEventOutcome)}
              aria-label="Filter security events by outcome"
              className="h-8 px-2.5 text-xs bg-white dark:bg-slate-950 border border-[#E2E8F0] dark:border-slate-700 rounded-lg"
            >
              <option value="ALL">All Outcomes</option>
              <option value="blocked">Blocked</option>
              <option value="failed">Failed</option>
              <option value="allowed">Allowed</option>
            </select>
          </div>
        </div>

        {/* Event Log Table */}
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          {filteredEvents.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B] dark:text-slate-400">
              {loadingEvents ? 'Loading server security events...' : 'No security events match the selected filters.'}
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-[#E2E8F0] dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-3">Time (UTC)</th>
                  <th className="py-2.5 px-3">Severity</th>
                  <th className="py-2.5 px-3">Event</th>
                  <th className="py-2.5 px-3">Outcome</th>
                  <th className="py-2.5 px-3">Actor / Path</th>
                  <th className="py-2.5 px-3">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-xs">
                {filteredEvents.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-3 font-mono text-[11px] text-[#64748B] dark:text-slate-400 whitespace-nowrap">
                      {ev.timestamp.slice(11, 19)}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold uppercase rounded border ${
                          ev.severity === 'critical'
                            ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/80'
                            : ev.severity === 'warning'
                              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {ev.severity}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] font-semibold text-[#0F172A] dark:text-slate-100 whitespace-nowrap">
                      {ev.eventType}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span
                        className={`text-[11px] font-semibold ${
                          ev.outcome === 'blocked'
                            ? 'text-red-600 dark:text-red-400'
                            : ev.outcome === 'failed'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {ev.outcome}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-[#475569] dark:text-slate-300 whitespace-nowrap max-w-[200px] truncate">
                      {ev.actor} · {ev.path}
                    </td>
                    <td className="py-2 px-3 text-[11px] text-[#64748B] dark:text-slate-400 min-w-[220px]">
                      {ev.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
