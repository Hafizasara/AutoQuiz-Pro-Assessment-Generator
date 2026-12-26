import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Maximize2,
  ShieldAlert,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { ProctoringEvent, QuestionItem } from '../../types';
import { evaluateQuestionAnswer } from '../../utils/rubricGrader';
import { useBackdropDismiss, useEscapeDismiss } from '../../utils/modalDismiss';

export type AttemptModePolicy = 'OFFICIAL_ASSESSMENT' | 'SELF_PRACTICE';

export interface SharedQuizSubmitPayload {
  attemptId: string;
  attemptMode: AttemptModePolicy;
  answers: Record<string, string>;
  questionIds: string[];
  timeSpentSeconds: number;
  correctCount: number;
  totalQuestions: number;
  awardedMarks: number;
  totalMarks: number;
  scorePercent: number;
  passed: boolean;
  pendingReviewCount?: number;
  questionGradingDetails?: Record<
    string,
    { scoreRatio: number; status: 'graded' | 'pending_review'; note: string }
  >;
  submissionReceipt: string;
  autoSubmittedReason?: string;
  warningCount?: number;
  terminatedByProctoring?: boolean;
}

interface SharedQuizAttemptScreenProps {
  attemptId: string;
  attemptMode: AttemptModePolicy;
  title: string;
  courseLabel: string;
  instructions: string;
  questions: QuestionItem[];
  passThreshold?: number;
  timeLimitMinutes?: number; // Defined for OFFICIAL_ASSESSMENT
  startedAtMs?: number;
  initialWarningCount?: number;
  proctoringEnabled?: boolean;
  allowQuestionNavigation?: boolean;
  initialAnswers?: Record<string, string>;
  studentUid: string;
  studentName: string;
  universityId: string;
  courseId: string;
  assessmentId?: string;
  onSaveDraftAnswers?: (attemptId: string, answers: Record<string, string>, elapsedSec: number) => void;
  onRecordProctoringEvent?: (event: Omit<ProctoringEvent, 'id' | 'timestamp'>) => void;
  onSubmitAttempt: (payload: SharedQuizSubmitPayload) => void;
  onExitAttempt: () => void;
}

export function SharedQuizAttemptScreen({
  attemptId,
  attemptMode,
  title,
  courseLabel,
  instructions,
  questions,
  passThreshold = 75,
  timeLimitMinutes = 30,
  startedAtMs,
  initialWarningCount = 0,
  proctoringEnabled = true,
  allowQuestionNavigation = true,
  initialAnswers = {},
  studentUid,
  studentName,
  universityId,
  courseId,
  assessmentId,
  onSaveDraftAnswers,
  onRecordProctoringEvent,
  onSubmitAttempt,
  onExitAttempt,
}: SharedQuizAttemptScreenProps) {
  const isOfficial = attemptMode === 'OFFICIAL_ASSESSMENT';
  const draftStorageKey = `autoquiz_draft_${attemptId}`;
  const anchorStartMs = startedAtMs || Date.now();

  const [answers, setAnswers] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(draftStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed.answers === 'object') return parsed.answers;
      }
    } catch {
      // ignore storage errors
    }
    return initialAnswers;
  });

  const [currentIdx, setCurrentIdx] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(() =>
    isOfficial && startedAtMs ? Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)) : 0
  );
  const [secondsLeft, setSecondsLeft] = useState(() => {
    if (isOfficial && startedAtMs) {
      const totalSec = timeLimitMinutes * 60;
      const elapsed = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
      return Math.max(0, totalSec - elapsed);
    }
    return timeLimitMinutes * 60;
  });
  const [lastSavedText, setLastSavedText] = useState<string>('Ready');
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  useEscapeDismiss(confirmSubmitOpen, () => setConfirmSubmitOpen(false));
  const confirmSubmitBackdrop = useBackdropDismiss(() => setConfirmSubmitOpen(false));
  const [copyReminder, setCopyReminder] = useState<string | null>(null);

  // OFFICIAL_ASSESSMENT monitoring state ONLY (never populated or rendered in SELF_PRACTICE)
  const [warningCount, setWarningCount] = useState(initialWarningCount);
  const [warningBanner, setWarningBanner] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const [isFullViewport, setIsFullViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.screen === 'undefined') return true;
    const availW = window.screen.availWidth || window.innerWidth;
    const availH = window.screen.availHeight || window.innerHeight;
    return window.innerWidth >= availW * 0.85 && window.innerHeight >= availH * 0.8;
  });

  // Receipt after final submission or 3-warning termination
  const [receipt, setReceipt] = useState<SharedQuizSubmitPayload | null>(null);

  const submittedRef = useRef(false);
  const mountedAtRef = useRef(Date.now());
  const lastViolationTsRef = useRef(0);
  const warningCountRef = useRef(initialWarningCount);
  const answersRef = useRef(answers);
  const elapsedRef = useRef(elapsedSeconds);
  answersRef.current = answers;
  elapsedRef.current = elapsedSeconds;
  warningCountRef.current = warningCount;

  const finalizeSubmission = useCallback(
    (
      autoReason?: string,
      opts?: { terminatedByProctoring?: boolean; warningCountOverride?: number }
    ) => {
      if (submittedRef.current) return;
      const isTerminated = Boolean(opts?.terminatedByProctoring);
      if (isOfficial && !autoReason && !isTerminated) {
        const currentAnswers = answersRef.current;
        const missingCount = questions.filter((q) => !(currentAnswers[q.id] || '').trim()).length;
        if (missingCount > 0) {
          setConfirmSubmitOpen(false);
          setCopyReminder(
            `Please answer all ${questions.length} questions before submitting your official assessment (${missingCount} remaining).`
          );
          return;
        }
      }
      submittedRef.current = true;
      setConfirmSubmitOpen(false);

      const finalAnswers = answersRef.current;
      let correctCount = 0;
      let awardedMarks = 0;
      let totalMarks = 0;
      let pendingReviewCount = 0;
      const questionGradingDetails: Record<
        string,
        { scoreRatio: number; status: 'graded' | 'pending_review'; note: string }
      > = {};

      questions.forEach((q) => {
        const pts = q.marks ?? 5;
        totalMarks += pts;
        const rawAns = (finalAnswers[q.id] || '').trim();
        const userAns = rawAns.toLowerCase();
        const keyAns = q.correctAnswer.trim().toLowerCase();

        if (q.type === 'mcq') {
          if (userAns && userAns === keyAns) {
            correctCount += 1;
            awardedMarks += pts;
            questionGradingDetails[q.id] = {
              scoreRatio: 1,
              status: 'graded',
              note: 'Auto-graded exact MCQ match.',
            };
          } else {
            questionGradingDetails[q.id] = {
              scoreRatio: 0,
              status: 'graded',
              note: userAns ? 'Incorrect option selected.' : 'No option selected.',
            };
          }
          return;
        }

        // Short Answer / Coding conceptual rubric & keyword evaluation
        const evaluated = evaluateQuestionAnswer(q, rawAns, {
          isOfficialSubmission: isOfficial,
        });

        if (!isOfficial) {
          awardedMarks += evaluated.awardedMarks;
          if (evaluated.scoreRatio >= 0.65) correctCount += 1;
          questionGradingDetails[q.id] = {
            scoreRatio: evaluated.scoreRatio,
            status: 'graded',
            note: evaluated.note,
          };
        } else {
          // Official subjective responses store a provisional rubric pre-score and await faculty review
          if (rawAns) {
            pendingReviewCount += 1;
            questionGradingDetails[q.id] = {
              scoreRatio: evaluated.scoreRatio,
              status: 'pending_review',
              note: evaluated.awardedMarks > 0
                ? `Awaiting faculty review · Rubric pre-score: ${evaluated.awardedMarks}/${evaluated.maxMarks} marks (${evaluated.matchedKeywords.slice(0, 4).join(', ')}).`
                : 'Awaiting faculty manual grading.',
            };
          } else {
            questionGradingDetails[q.id] = {
              scoreRatio: 0,
              status: 'graded',
              note: 'No response submitted.',
            };
          }
        }
      });

      const safeTotalMarks = Math.max(totalMarks, 1);
      const scorePercent = Math.round((awardedMarks / safeTotalMarks) * 100);
      const passed = scorePercent >= passThreshold;
      const receiptCode = `RCPT-${attemptId.slice(-6).toUpperCase()}-${1000 + (window.crypto.getRandomValues(new Uint32Array(1))[0] % 9000)}`;

      try {
        localStorage.removeItem(draftStorageKey);
      } catch {
        // ignore
      }

      if (isOfficial && document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }

      const finalWarningCount =
        typeof opts?.warningCountOverride === 'number'
          ? opts.warningCountOverride
          : warningCountRef.current;

      const payload: SharedQuizSubmitPayload = {
        attemptId,
        attemptMode,
        answers: finalAnswers,
        questionIds: questions.map((q) => q.id),
        timeSpentSeconds: elapsedRef.current,
        correctCount,
        totalQuestions: questions.length,
        awardedMarks,
        totalMarks: safeTotalMarks,
        scorePercent,
        passed: isTerminated ? false : passed,
        pendingReviewCount,
        questionGradingDetails,
        submissionReceipt: receiptCode,
        autoSubmittedReason: autoReason,
        warningCount: isOfficial ? finalWarningCount : 0,
        terminatedByProctoring: isOfficial ? isTerminated : false,
      };
      setReceipt(payload);
      onSubmitAttempt(payload);
    },
    [attemptId, attemptMode, draftStorageKey, isOfficial, onSubmitAttempt, passThreshold, questions]
  );

  // Autosave to localStorage + notify parent draft state
  useEffect(() => {
    if (receipt) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(draftStorageKey, JSON.stringify({ answers, updatedAt: Date.now() }));
      } catch {
        // ignore
      }
      setLastSavedText(`Saved at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`);
      if (isOfficial && onSaveDraftAnswers) {
        onSaveDraftAnswers(attemptId, answers, elapsedRef.current);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [answers, attemptId, draftStorageKey, isOfficial, onSaveDraftAnswers, receipt]);

  // Network online/offline listeners
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Lock body scroll while official focus mode overlay is active
  useEffect(() => {
    if (!isOfficial) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOfficial]);

  // Elapsed time & Official countdown timer anchored to startedAtMs (auto-submits at 00:00 even if unanswered)
  useEffect(() => {
    if (receipt) return;
    const totalSec = timeLimitMinutes * 60;
    const tick = () => {
      const nextElapsed = Math.max(0, Math.floor((Date.now() - anchorStartMs) / 1000));
      setElapsedSeconds(nextElapsed);
      if (isOfficial) {
        const remaining = Math.max(0, totalSec - nextElapsed);
        setSecondsLeft(remaining);
        if (remaining <= 0 && !submittedRef.current) {
          finalizeSubmission('Official time limit elapsed — assessment auto-submitted automatically.');
        }
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [anchorStartMs, finalizeSubmission, isOfficial, receipt, timeLimitMinutes]);

  // OFFICIAL ASSESSMENT ONLY: Full-screen focus + tab-switch / window-blur / Esc-exit 3-warning policy
  useEffect(() => {
    if (!isOfficial || !proctoringEnabled || receipt) return;
    if (warningCountRef.current >= 3 && !submittedRef.current) {
      finalizeSubmission(
        'Terminated after 3 critical focus/proctoring warnings (screen closed and locked).',
        { terminatedByProctoring: true, warningCountOverride: 3 }
      );
      return;
    }

    const checkViewportCoverage = () => {
      if (typeof window === 'undefined' || typeof window.screen === 'undefined') return true;
      const availW = window.screen.availWidth || window.innerWidth;
      const availH = window.screen.availHeight || window.innerHeight;
      return window.innerWidth >= availW * 0.85 && window.innerHeight >= availH * 0.8;
    };
    setIsFullscreen(Boolean(document.fullscreenElement));
    setIsFullViewport(checkViewportCoverage());

    const triggerViolation = (
      eventType: ProctoringEvent['eventType'],
      reasonLabel: string
    ) => {
      if (submittedRef.current) return;
      const now = Date.now();
      // Ignore spurious blur events triggered during initial fullscreen transition
      if (eventType === 'window_blur' && now - mountedAtRef.current < 1200) return;
      if (now - lastViolationTsRef.current < 1200) return;
      lastViolationTsRef.current = now;

      const next = warningCountRef.current + 1;
      warningCountRef.current = next;
      setWarningCount(next);

      const policyAction: ProctoringEvent['policyAction'] =
        next === 1
          ? 'warning_1'
          : next === 2
          ? 'warning_2'
          : 'warning_3_auto_submit';

      onRecordProctoringEvent?.({
        attemptId,
        assessmentId: assessmentId || '',
        universityId,
        courseId,
        studentUid,
        studentName,
        eventType,
        policyAction,
        details: `${reasonLabel} (Warning ${next} of 3).`,
      });

      if (next >= 3) {
        setWarningBanner(
          'Warning 3 of 3 reached. Official assessment closed, locked, and reported to your instructor.'
        );
        finalizeSubmission(
          'Terminated after 3 critical focus/proctoring warnings (screen closed and locked).',
          { terminatedByProctoring: true, warningCountOverride: next }
        );
      } else {
        setWarningBanner(
          `Warning ${next} of 3: ${reasonLabel}. On the 3rd warning, this assessment will close and lock immediately.`
        );
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        triggerViolation('tab_switch', 'Tab switch or minimized browser detected');
      }
    };
    const onWindowBlur = () => {
      triggerViolation('window_blur', 'Browser window lost focus');
    };
    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      setIsFullViewport(checkViewportCoverage());
      if (!active && !submittedRef.current) {
        triggerViolation('fullscreen_exit', 'Exited full-screen exam mode (Esc or window exit)');
      }
    };
    const onWindowResize = () => {
      setIsFullViewport(checkViewportCoverage());
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('resize', onWindowResize);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('resize', onWindowResize);
    };
  }, [
    assessmentId,
    attemptId,
    courseId,
    finalizeSubmission,
    isOfficial,
    onRecordProctoringEvent,
    proctoringEnabled,
    receipt,
    studentName,
    studentUid,
    universityId,
  ]);

  const handleAnswerCopyPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    setCopyReminder(
      isOfficial
        ? 'Copy/paste is disabled during Official Assessments.'
        : 'Copy/paste is disabled inside answers to encourage active recall.'
    );
    if (isOfficial && proctoringEnabled) {
      onRecordProctoringEvent?.({
        attemptId,
        assessmentId: assessmentId || '',
        universityId,
        courseId,
        studentUid,
        studentName,
        eventType: 'copy_paste_blocked',
        policyAction: 'logged',
        details: `Blocked ${e.type} action inside answer field.`,
      });
    }
  };

  const handleOfficialContextMenu = (e: React.MouseEvent) => {
    if (!isOfficial || !proctoringEnabled) return;
    e.preventDefault();
    setCopyReminder('Context menu is restricted during Official Assessments.');
    onRecordProctoringEvent?.({
      attemptId,
      assessmentId: assessmentId || '',
      universityId,
      courseId,
      studentUid,
      studentName,
      eventType: 'context_menu_blocked',
      policyAction: 'logged',
      details: 'Right-click context menu prevented during official attempt.',
    });
  };

  // RECEIPT / TERMINATION SCREEN AFTER SUBMISSION OR 3-WARNING LOCKOUT
  if (receipt) {
    const wasTerminated = Boolean(receipt.terminatedByProctoring);
    const wrapClass = isOfficial
      ? 'fixed inset-0 z-[9999] bg-[#0B0B10] text-[#F8FAFC] overflow-y-auto flex items-center justify-center p-6'
      : 'max-w-3xl mx-auto space-y-6';
    return (
      <div className={wrapClass}>
        <div
          className={`${
            isOfficial
              ? 'max-w-xl w-full bg-[#14141C] border border-[#272735] rounded-2xl p-8 shadow-2xl space-y-5'
              : 'bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 space-y-5'
          }`}
        >
          <div
            className={`flex items-center gap-2.5 text-xs font-mono font-bold ${
              wasTerminated
                ? isOfficial
                  ? 'text-red-400'
                  : 'text-red-700'
                : isOfficial
                ? 'text-emerald-400'
                : 'text-emerald-700'
            }`}
          >
            {wasTerminated ? (
              <ShieldAlert className={`w-5 h-5 shrink-0 ${isOfficial ? 'text-red-400' : 'text-red-600'}`} />
            ) : (
              <CheckCircle2 className={`w-5 h-5 shrink-0 ${isOfficial ? 'text-emerald-400' : 'text-emerald-600'}`} />
            )}
            <span>
              {wasTerminated
                ? 'ASSESSMENT CLOSED & LOCKED (3 WARNINGS)'
                : isOfficial
                ? 'OFFICIAL ASSESSMENT SUBMITTED'
                : 'PRACTICE QUIZ COMPLETED'}{' '}
              · RECEIPT {receipt.submissionReceipt}
            </span>
          </div>
          <h1 className={`text-2xl font-bold ${isOfficial ? 'text-white' : 'text-[#0F172A] dark:text-slate-100'}`}>
            {title}
          </h1>
          <p className={`text-sm ${isOfficial ? 'text-[#9CA3AF]' : 'text-[#475569] dark:text-slate-400'}`}>
            {courseLabel} · Time spent: {Math.floor(receipt.timeSpentSeconds / 60)}m {receipt.timeSpentSeconds % 60}s ·{' '}
            {receipt.autoSubmittedReason || 'Submitted manually by student'}
          </p>

          {wasTerminated ? (
            <div className="p-4 rounded-xl bg-[#2A1418] border border-red-800/70 text-xs text-red-200 space-y-2 leading-relaxed">
              <div className="font-bold text-sm text-red-300">
                Attempt Locked — Cannot Retry or Submit
              </div>
              <p>
                This official assessment was closed and locked after reaching <strong className="text-white">3 critical focus/proctoring warnings</strong>. You cannot resume, retry, or submit this attempt again.
              </p>
              <p>
                Your instructor has been notified with the full warning log and may leave feedback or authorize another attempt. This record is saved under your finished assessments in <strong className="text-white">Attempt Status</strong>.
              </p>
            </div>
          ) : isOfficial ? (
            <div className="p-4 rounded-xl bg-[#1A1A24] border border-[#2E2E40] text-xs space-y-2">
              <div className="font-semibold text-white">
                Submission Recorded ({(receipt.warningCount ?? 0) === 0 ? 'Clean — 0 Warnings' : `${receipt.warningCount} Warning(s) Logged`})
              </div>
              <p className="text-[#9CA3AF] leading-relaxed">
                Your responses have been locked and recorded for faculty grading &amp; verification. Official marks and answer keys remain hidden until your instructor releases results in <strong className="text-white">Final Results</strong>.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-emerald-900 dark:text-emerald-200">
                    Practice Score: {receipt.scorePercent}% ({receipt.correctCount}/{receipt.totalQuestions} verified matches)
                  </span>
                  <div className="text-emerald-800 dark:text-emerald-300 mt-0.5">
                    {receipt.passed
                      ? `Mastery threshold (${passThreshold}%) achieved — sequential module progress updated.`
                      : `Below ${passThreshold}% threshold — review explanations below and retake with fresh questions anytime.`}
                    {Boolean(receipt.pendingReviewCount) &&
                      ` · ${receipt.pendingReviewCount} subjective item(s) marked Pending Instructor Review.`}
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                {questions.map((q, qi) => {
                  const detail = receipt.questionGradingDetails?.[q.id];
                  const userAns = receipt.answers[q.id] || '';
                  const maxPts = q.marks ?? 5;
                  const evalPreview = evaluateQuestionAnswer(q, userAns);
                  const ratio = detail ? detail.scoreRatio : evalPreview.scoreRatio;
                  const earnedPts = Math.round(ratio * maxPts * 2) / 2;
                  const isPending = detail?.status === 'pending_review';
                  const band =
                    ratio >= 0.75 ? 'correct' : ratio > 0 ? 'partial' : 'incorrect';
                  const answerColorClass =
                    isPending && band === 'incorrect'
                      ? 'font-semibold text-amber-700 dark:text-amber-400'
                      : band === 'correct'
                      ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                      : band === 'partial'
                      ? 'font-semibold text-amber-700 dark:text-amber-400'
                      : 'font-semibold text-red-600 dark:text-red-400';
                  const badgeColorClass =
                    band === 'correct'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300'
                      : band === 'partial' || isPending
                      ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/70 text-amber-700 dark:text-amber-300'
                      : 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300';
                  return (
                    <div key={q.id} className="p-4 rounded-xl border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-xs space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-[#0F172A] dark:text-slate-100">
                          Q{qi + 1} ({maxPts} marks). {q.prompt}
                        </div>
                        <span className={`font-mono text-[11px] font-bold shrink-0 px-2 py-0.5 rounded border ${badgeColorClass}`}>
                          {isPending
                            ? earnedPts > 0
                              ? `Pending · ~${earnedPts}/${maxPts}`
                              : 'Pending Review'
                            : band === 'correct'
                            ? `${earnedPts}/${maxPts} · Correct`
                            : band === 'partial'
                            ? `${earnedPts}/${maxPts} · Partial`
                            : `0/${maxPts} · Incorrect`}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#64748B] dark:text-slate-400">Your Answer: </span>
                        <span className={answerColorClass}>
                          {userAns || 'Not answered'}
                        </span>
                      </div>
                      <div className="text-emerald-800 dark:text-emerald-300">
                        <span className="font-semibold">Model Key:</span> {q.correctAnswer}
                      </div>
                      {detail?.note && <div className="text-[#475569] dark:text-slate-300">{detail.note}</div>}
                      {q.explanation && <div className="text-[#64748B] dark:text-slate-400">{q.explanation}</div>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <button
            onClick={onExitAttempt}
            className={`px-5 py-2.5 text-xs font-semibold text-white rounded-xl cursor-pointer transition-colors ${
              isOfficial
                ? 'bg-[#6246EA] hover:bg-[#5438DC]'
                : 'bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 hover:bg-slate-800'
            }`}
          >
            {isOfficial ? 'Return to Attempt Status & Assessments' : 'Return to Module Workspace'}
          </button>
        </div>
      </div>
    );
  }

  if (questions.length === 0) {
    return (
      <div
        className={
          isOfficial
            ? 'fixed inset-0 z-[9999] bg-[#0B0B10] flex items-center justify-center p-6'
            : 'max-w-2xl mx-auto'
        }
      >
        <div
          className={
            isOfficial
              ? 'max-w-md w-full bg-[#14141C] border border-[#272735] rounded-2xl p-8 text-center space-y-4 shadow-2xl'
              : 'bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-8 text-center space-y-4'
          }
        >
          <div className={`text-base font-bold ${isOfficial ? 'text-white' : 'text-[#0F172A] dark:text-slate-100'}`}>
            No questions configured for {title}
          </div>
          <p className={`text-xs ${isOfficial ? 'text-[#9CA3AF]' : 'text-[#64748B] dark:text-slate-400'}`}>
            Please return and contact your instructor to publish questions for this assessment.
          </p>
          <button
            onClick={onExitAttempt}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#6246EA] hover:bg-[#5438DC] rounded-xl cursor-pointer"
          >
            Return to Assessments
          </button>
        </div>
      </div>
    );
  }

  const currentQuestion = questions[currentIdx] || questions[0];
  const answeredCount = questions.filter((q) => Boolean((answers[q.id] || '').trim())).length;
  const unansweredIndices = questions
    .map((q, idx) => ((answers[q.id] || '').trim() ? -1 : idx))
    .filter((idx) => idx >= 0);
  const allQuestionsAnswered = unansweredIndices.length === 0;
  const manualSubmitBlocked = isOfficial && !allQuestionsAnswered;
  const nextUnansweredIdx =
    unansweredIndices.find((idx) => idx > currentIdx) ?? unansweredIndices[0] ?? -1;
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;

  const isLowTime = isOfficial && secondsLeft <= 60;
  const isWarningTime = isOfficial && secondsLeft <= 300 && secondsLeft > 60;
  const requiresFullscreenGate =
    isOfficial &&
    proctoringEnabled &&
    !receipt &&
    (!isFullViewport || (Boolean(document.documentElement.requestFullscreen) && !isFullscreen));

  // DEDICATED FULL-VIEWPORT OFFICIAL EXAM FOCUS MODE (CENTERED DARK OBSIDIAN-VIOLET LAYOUT)
  if (isOfficial) {
    return (
      <div
        className="fixed inset-0 z-[9999] bg-[#0B0B10] text-[#F8FAFC] overflow-y-auto select-none"
        onCopy={handleAnswerCopyPaste}
        onPaste={handleAnswerCopyPaste}
        onCut={handleAnswerCopyPaste}
        onContextMenu={handleOfficialContextMenu}
      >
        {requiresFullscreenGate && (
          <div className="fixed inset-0 z-[10000] bg-[#0B0B10]/98 backdrop-blur-sm flex items-center justify-center p-6">
            <div className="max-w-md w-full bg-[#14141C] border border-[#2E2E40] rounded-2xl p-6 text-center space-y-4 shadow-2xl">
              <div className="mx-auto w-12 h-12 rounded-xl bg-[#221B46] border border-[#4E3C96] flex items-center justify-center">
                <Maximize2 className="w-6 h-6 text-[#A78BFA]" />
              </div>
              <h2 className="text-lg font-bold text-white">
                {!isFullViewport
                  ? 'Full-Display Browser Required'
                  : 'Enter Full Screen to Continue Exam'}
              </h2>
              <p className="text-xs sm:text-sm text-[#B4B8C8] leading-relaxed">
                {!isFullViewport
                  ? 'Split-screen, half-screen windows, grouped side-by-side tabs, and docked browser panels are not permitted during an Official Assessment. Maximize your browser window across your entire screen to continue.'
                  : 'Official Exam Focus Mode requires full-screen mode. Click below to enter full screen and unlock your assessment.'}
              </p>
              {document.documentElement.requestFullscreen && (
                <button
                  type="button"
                  onClick={() => {
                    document.documentElement
                      .requestFullscreen()
                      .then(() => {
                        setIsFullscreen(true);
                        const availW = window.screen.availWidth || window.innerWidth;
                        const availH = window.screen.availHeight || window.innerHeight;
                        setIsFullViewport(window.innerWidth >= availW * 0.85 && window.innerHeight >= availH * 0.8);
                      })
                      .catch(() => {});
                  }}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#6246EA] hover:bg-[#5438DC] rounded-xl cursor-pointer inline-flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(98,70,234,0.3)]"
                >
                  <Maximize2 className="w-4 h-4" />
                  <span>Enter Full Screen Assessment</span>
                </button>
              )}
            </div>
          </div>
        )}
        <div className="min-h-full w-full flex flex-col items-center justify-center px-4 sm:px-6 py-8">
          <div className="w-full max-w-[780px] space-y-5">
            {/* Card 1: Compact Centered Header Card */}
            <header className="bg-[#14141C] border border-[#272735] rounded-2xl px-6 py-4 flex flex-wrap items-center justify-between gap-4 shadow-lg">
              <div className="min-w-0">
                <div className="text-[11px] font-mono tracking-wider text-[#8B8FA3] uppercase truncate">
                  Official Exam Focus Mode · {courseLabel}
                </div>
                <h1 className="text-base sm:text-lg font-bold text-white mt-0.5 truncate">{title}</h1>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                    warningCount === 0
                      ? 'bg-[#1A1A24] border-[#323244] text-[#F5C563]'
                      : warningCount === 1
                      ? 'bg-[#2B2214] border-amber-500/60 text-amber-300'
                      : 'bg-[#2D151A] border-red-500/70 text-red-300'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Warnings: {warningCount} / 3</span>
                </span>

                <div
                  className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-lg font-mono text-base font-bold tabular-nums border ${
                    isLowTime
                      ? 'bg-red-600/90 border-red-400 text-white animate-pulse'
                      : isWarningTime
                      ? 'bg-amber-600/90 border-amber-400 text-white'
                      : 'bg-[#221B46] border-[#4E3C96] text-white'
                  }`}
                >
                  <Clock className={`w-4 h-4 ${isLowTime || isWarningTime ? 'text-white' : 'text-[#A78BFA]'}`} />
                  <span>
                    {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
                  </span>
                </div>
              </div>
            </header>

            {/* Alerts (only visible when triggered) */}
            {warningBanner && (
              <div className="p-4 rounded-2xl bg-[#2A1418] border border-red-500/60 text-xs sm:text-sm text-red-200 flex flex-wrap items-center justify-between gap-3 font-semibold shadow-lg">
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
                  <span>{warningBanner}</span>
                </div>
                {proctoringEnabled && !isFullscreen && document.documentElement.requestFullscreen && (
                  <button
                    type="button"
                    onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer shrink-0"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Return to Full Screen</span>
                  </button>
                )}
              </div>
            )}

            {!warningBanner && proctoringEnabled && !isFullscreen && document.documentElement.requestFullscreen && (
              <div className="px-4 py-3 rounded-2xl bg-[#18162B] border border-[#3B3170] text-xs text-[#C7C2F5] flex flex-wrap items-center justify-between gap-3">
                <span>
                  Focus mode is active. Stay on this exam screen — switching tabs, losing focus, or exiting full screen logs warnings (3 warnings close &amp; lock this exam).
                </span>
                <button
                  type="button"
                  onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-[#6246EA] hover:bg-[#5438DC] rounded-lg cursor-pointer shrink-0"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Enter Full Screen</span>
                </button>
              </div>
            )}

            {!isOnline && (
              <div className="px-4 py-3 rounded-2xl bg-[#2B2214] border border-amber-500/50 text-xs text-amber-200 flex items-center gap-2">
                <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Connection lost — answers are autosaved locally. Timer continues uninterrupted and will auto-submit at 00:00.</span>
              </div>
            )}

            {copyReminder && (
              <div className="px-4 py-3 rounded-2xl bg-[#2B2214] border border-amber-500/50 text-xs text-amber-200 flex items-center justify-between gap-3">
                <span>{copyReminder}</span>
                <button
                  type="button"
                  onClick={() => setCopyReminder(null)}
                  className="font-bold text-amber-300 underline cursor-pointer shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Card 2: Main Question Card */}
            <section className="bg-[#14141C] border border-[#272735] rounded-2xl p-6 sm:p-8 space-y-6 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#232332]">
                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-[#5B41E8] text-white text-[11px] font-mono font-bold tracking-wide uppercase">
                  Question {currentIdx + 1} of {questions.length} ·{' '}
                  {currentQuestion.type === 'short_answer' ? 'Short Answer' : currentQuestion.type.toUpperCase()}
                </span>
                <div className="flex items-center gap-3 text-xs font-mono text-[#8B8FA3]">
                  <span>{currentQuestion.marks ?? 5} marks</span>
                  <span className="inline-flex items-center gap-1.5">
                    {isOnline ? <Wifi className="w-3.5 h-3.5 text-[#8B8FA3]" /> : <WifiOff className="w-3.5 h-3.5 text-red-400" />}
                    <span>{isOnline ? lastSavedText : 'Local'}</span>
                  </span>
                </div>
              </div>

              <div className="text-lg sm:text-[21px] font-semibold text-white leading-relaxed">
                {currentQuestion.prompt}
              </div>

              {currentQuestion.type === 'mcq' && currentQuestion.options.length > 0 && (
                <div className="space-y-3">
                  {currentQuestion.options.map((opt, oi) => {
                    const selected = answers[currentQuestion.id] === opt;
                    return (
                      <label
                        key={opt}
                        className={`flex items-center gap-3.5 px-4 py-3.5 rounded-xl border text-sm sm:text-[15px] cursor-pointer transition-all ${
                          selected
                            ? 'bg-[#1F183E] border-[#6C4EF6] text-white font-medium shadow-[0_0_0_1px_rgba(108,78,246,0.35)]'
                            : 'bg-[#1B1B26] border-[#2C2C3C] hover:bg-[#222230] hover:border-[#424258] text-[#E5E7EB]'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`attempt_q_${currentQuestion.id}`}
                          checked={selected}
                          onChange={() => setAnswers((prev) => ({ ...prev, [currentQuestion.id]: opt }))}
                          className="sr-only"
                        />
                        <span
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                            selected
                              ? 'border-[#8B6FFF] bg-[#6246EA]/25 shadow-[0_0_8px_rgba(124,92,255,0.65)]'
                              : 'border-[#52526B] bg-transparent'
                          }`}
                        >
                          {selected && <span className="w-2 h-2 rounded-full bg-white" />}
                        </span>
                        <span className={`font-mono font-semibold shrink-0 ${selected ? 'text-[#C4B5FD]' : 'text-[#8B8FA3]'}`}>
                          {String.fromCharCode(65 + oi)}.
                        </span>
                        <span className="leading-snug">{opt}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {currentQuestion.type === 'short_answer' && (
                <textarea
                  rows={6}
                  value={answers[currentQuestion.id] || ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))}
                  placeholder="Write your response here (copy/paste is disabled during the official exam)..."
                  className="w-full p-4 text-sm sm:text-base text-white placeholder-[#6B7280] bg-[#101018] border border-[#2E2E40] rounded-xl focus:outline-none focus:border-[#6C4EF6] focus:ring-2 focus:ring-[#6C4EF6]/30 select-text"
                />
              )}

              {currentQuestion.type === 'coding' && (
                <div className="space-y-3">
                  {currentQuestion.codeTestCases && (
                    <div className="p-3.5 rounded-xl bg-[#1A1A24] border border-[#2E2E40] font-mono text-xs text-[#E5E7EB]">
                      Sample I/O: {currentQuestion.codeTestCases}
                    </div>
                  )}
                  <textarea
                    rows={8}
                    value={answers[currentQuestion.id] || ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))}
                    placeholder="// Write your solution code or pseudocode here (copy/paste disabled)..."
                    className="w-full p-4 font-mono text-sm bg-[#0D0D14] text-slate-100 placeholder-[#6B7280] border border-[#2E2E40] rounded-xl focus:outline-none focus:border-[#6C4EF6] focus:ring-2 focus:ring-[#6C4EF6]/30 select-text"
                  />
                </div>
              )}
            </section>

            {/* Card 3: Centered Progress & Navigation Card */}
            <footer className="bg-[#14141C] border border-[#272735] rounded-2xl px-6 py-5 space-y-4 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#9CA3AF]">
                  Progress: <span className="text-white font-semibold">{answeredCount}</span> of {questions.length} answered
                </span>
                {manualSubmitBlocked ? (
                  <div className="flex items-center gap-2.5">
                    <span className="text-[#9CA3AF]">
                      {unansweredIndices.length} unanswered remaining
                    </span>
                    {nextUnansweredIdx >= 0 && nextUnansweredIdx !== currentIdx && (
                      <button
                        type="button"
                        onClick={() => setCurrentIdx(nextUnansweredIdx)}
                        className="px-2.5 py-1 rounded-md border border-[#323244] bg-[#1E1E2A] text-[#E5E7EB] font-semibold hover:bg-[#282838] cursor-pointer transition-colors"
                      >
                        Go to Q{nextUnansweredIdx + 1}
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="text-emerald-400 font-semibold">All questions answered — ready to submit</span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {questions.map((q, qi) => {
                  const isAnswered = Boolean((answers[q.id] || '').trim());
                  const isActive = qi === currentIdx;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentIdx(qi)}
                      className={`w-9 h-9 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#6246EA] border-[#7B61FF] text-white shadow-[0_0_12px_rgba(98,70,234,0.45)]'
                          : isAnswered
                          ? 'bg-[#1D2824] border-emerald-500/50 text-emerald-300'
                          : 'bg-[#1E1E2B] border-[#2E2E40] text-[#9CA3AF] hover:border-[#6C4EF6] hover:text-white'
                      }`}
                      title={isAnswered ? `Q${qi + 1} (Answered)` : `Q${qi + 1} (Unanswered)`}
                    >
                      {qi + 1}
                    </button>
                  );
                })}
              </div>

              <div className="pt-4 border-t border-[#232332] flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-2.5">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-[#E5E7EB] bg-[#1A1A24] border border-[#2E2E40] hover:bg-[#242433] rounded-lg disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Previous</span>
                  </button>
                  <button
                    type="button"
                    disabled={currentIdx >= questions.length - 1}
                    onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-[#E5E7EB] bg-[#1A1A24] border border-[#2E2E40] hover:bg-[#242433] rounded-lg disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!isOnline || manualSubmitBlocked}
                  title={
                    manualSubmitBlocked
                      ? `Answer all ${questions.length} questions before submitting (${unansweredIndices.length} remaining)`
                      : undefined
                  }
                  onClick={() => setConfirmSubmitOpen(true)}
                  className="px-6 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#6246EA] hover:bg-[#5438DC] rounded-lg disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer shadow-[0_0_20px_rgba(98,70,234,0.3)] transition-colors"
                >
                  Submit Official Assessment
                </button>
              </div>
            </footer>
          </div>
        </div>

        {/* Confirmation Modal */}
        {confirmSubmitOpen && (
          <div
            {...confirmSubmitBackdrop}
            className="fixed inset-0 z-[10000] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div className="bg-[#14141C] border border-[#272735] rounded-2xl p-6 max-w-md w-full space-y-5 shadow-2xl">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 font-bold text-base text-white">
                  <span className="w-9 h-9 rounded-full bg-[#211A42] border border-[#3E317A] flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-4.5 h-4.5 text-[#7C65F7]" />
                  </span>
                  <span>Confirm Final Submission</span>
                </div>
                <button
                  onClick={() => setConfirmSubmitOpen(false)}
                  className="text-[#8B8FA3] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[#B4B8C8] leading-relaxed">
                You have answered <strong className="text-white">{answeredCount}</strong> of{' '}
                <strong className="text-white">{questions.length}</strong> questions.{' '}
                {manualSubmitBlocked
                  ? 'You must answer every question before submitting your official assessment.'
                  : 'Once submitted, your official attempt is locked and cannot be edited.'}
              </p>
              <div className="flex gap-3 pt-1">
                <button
                  onClick={() => setConfirmSubmitOpen(false)}
                  className="flex-1 py-2.5 text-sm font-semibold text-[#E5E7EB] bg-[#1A1A24] border border-[#2E2E40] rounded-xl hover:bg-[#242433] cursor-pointer transition-colors"
                >
                  Continue Reviewing
                </button>
                <button
                  disabled={manualSubmitBlocked}
                  onClick={() => finalizeSubmission()}
                  className="flex-1 py-2.5 text-sm font-semibold text-white bg-[#6246EA] hover:bg-[#5438DC] rounded-xl disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  Confirm &amp; Submit
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // PRACTICE MODE (no focus lock, no proctoring warnings)
  return (
    <div className="max-w-4xl mx-auto space-y-5" onContextMenu={handleOfficialContextMenu}>
      {/* Top Mode & Policy Header */}
      <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div
              className={`text-xs font-mono font-bold ${
                isOfficial ? 'text-[#4F46E5] dark:text-indigo-400' : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {isOfficial ? 'OFFICIAL ASSESSMENT' : 'PRACTICE QUIZ'} · {courseLabel}
            </div>
            <h1 className="text-xl font-bold text-[#0F172A] dark:text-slate-100 mt-0.5">{title}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <span className="inline-flex items-center gap-1 text-xs font-mono text-[#64748B] dark:text-slate-400">
              {isOnline ? <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <WifiOff className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />}
              <span>{isOnline ? lastSavedText : 'Offline (draft saved locally)'}</span>
            </span>

            {isOfficial && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white font-mono text-sm font-bold tabular-nums">
                <Clock className="w-4 h-4 text-amber-400" />
                <span>
                  {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Mode-Specific Policy Notice */}
        {isOfficial ? (
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 text-xs text-[#64748B] dark:text-slate-400 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <strong className="text-[#0F172A] dark:text-slate-100">Official Policy:</strong> 1 attempt default · Do not leave quiz mid-attempt ·
              Timer never pauses on connection loss and auto-submits at 00:00 ·{' '}
              {allowQuestionNavigation ? 'Question navigation allowed' : 'Forward-only (previous questions locked)'} ·{' '}
              Tab-switching &amp; focus exits logged ({warningCount}/3 warnings before auto-submit).
            </div>
            {proctoringEnabled && !isFullscreen && document.documentElement.requestFullscreen && (
              <button
                type="button"
                onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-[#4F46E5] dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70 bg-white dark:bg-slate-900 rounded-lg cursor-pointer shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Enter Full Screen</span>
              </button>
            )}
          </div>
        ) : (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200">
            <strong>Practice Policy:</strong> Unlimited retakes using unseen questions · Tab switching is freely allowed with no focus monitoring or violation logs · Copy/paste disabled inside answers for active recall.
          </div>
        )}

        {instructions && <div className="text-xs text-[#64748B] dark:text-slate-400">{instructions}</div>}
      </div>

      {/* Warning Banner (OFFICIAL_ASSESSMENT ONLY) */}
      {isOfficial && warningBanner && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-xs text-red-900 dark:text-red-200 flex items-center gap-2.5 font-semibold">
          <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
          <span>{warningBanner}</span>
        </div>
      )}

      {!isOnline && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200">
          Connection lost — your quiz screen remains active and responses are autosaved locally. Keep this tab open; the official timer continues uninterrupted and will auto-submit at 00:00 once reconnected.
        </div>
      )}

      {copyReminder && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between">
          <span>{copyReminder}</span>
          <button onClick={() => setCopyReminder(null)} className="font-semibold underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Question Navigator & Progress */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#0F172A] dark:text-slate-100">Progress</span>
            <span className="font-mono tabular-nums text-[#64748B] dark:text-slate-400">
              {answeredCount} / {questions.length} answered
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
            <div
              className={`h-full ${isOfficial ? 'bg-[#4F46E5]' : 'bg-emerald-600'}`}
              style={{ width: `${Math.round((answeredCount / Math.max(1, questions.length)) * 100)}%` }}
            />
          </div>

          <div className="grid grid-cols-5 gap-2">
            {questions.map((q, qi) => {
              const isAnswered = Boolean((answers[q.id] || '').trim());
              const isActive = qi === currentIdx;
              const disabledJump =
                isOfficial && !allowQuestionNavigation && (qi < currentIdx || qi > currentIdx + 1);
              return (
                <button
                  key={q.id}
                  disabled={disabledJump}
                  onClick={() => setCurrentIdx(qi)}
                  className={`h-9 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer disabled:opacity-40 ${
                    isActive
                      ? isOfficial
                        ? 'bg-[#4F46E5] border-[#4F46E5] text-white'
                        : 'bg-emerald-600 border-emerald-600 text-white'
                      : isAnswered
                      ? 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-100'
                      : 'bg-white dark:bg-slate-900 border-[#E2E8F0] dark:border-slate-800 text-[#64748B] dark:text-slate-400'
                  }`}
                >
                  {qi + 1}
                </button>
              );
            })}
          </div>

          {isOfficial && !allowQuestionNavigation && (
            <div className="text-[11px] text-[#64748B] dark:text-slate-400">
              Forward-only mode: returning to previous questions is locked by instructor policy.
            </div>
          )}

          {manualSubmitBlocked && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] text-amber-900 dark:text-amber-200 space-y-2">
              <div>
                <strong>{unansweredIndices.length}</strong> question{unansweredIndices.length === 1 ? '' : 's'} remaining. Answer all questions before submitting.
              </div>
              {nextUnansweredIdx >= 0 && nextUnansweredIdx !== currentIdx && (
                <button
                  type="button"
                  onClick={() => setCurrentIdx(nextUnansweredIdx)}
                  className="px-2.5 py-1 font-semibold bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-md text-amber-900 dark:text-amber-200 hover:bg-amber-100/60 cursor-pointer"
                >
                  Jump to Unanswered Q{nextUnansweredIdx + 1}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Active Question Card (Answer Interface blocks copy/paste in both modes) */}
        {currentQuestion && (
          <div
            onCopy={handleAnswerCopyPaste}
            onPaste={handleAnswerCopyPaste}
            onCut={handleAnswerCopyPaste}
            className="lg:col-span-8 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between text-xs font-mono text-[#64748B] dark:text-slate-400">
              <span>
                Question {currentIdx + 1} of {questions.length} ·{' '}
                {currentQuestion.type === 'short_answer' ? 'SHORT ANSWER' : currentQuestion.type.toUpperCase()}
              </span>
              <span>{currentQuestion.marks ?? 5} marks · {currentQuestion.bloomLevel}</span>
            </div>

            <div className="text-base font-semibold text-[#0F172A] dark:text-slate-100 leading-relaxed">
              {currentQuestion.prompt}
            </div>

            {currentQuestion.type === 'mcq' && currentQuestion.options.length > 0 && (
              <div className="space-y-2">
                {currentQuestion.options.map((opt, oi) => (
                  <label
                    key={opt}
                    className={`flex items-center gap-3 p-3.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                      answers[currentQuestion.id] === opt
                        ? isOfficial
                          ? 'border-[#4F46E5] bg-indigo-50/50 font-semibold text-[#0F172A] dark:text-slate-100'
                          : 'border-emerald-600 bg-emerald-50/70 font-semibold text-[#0F172A] dark:text-slate-100'
                        : 'border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#0F172A] dark:text-slate-100'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`attempt_q_${currentQuestion.id}`}
                      checked={answers[currentQuestion.id] === opt}
                      onChange={() => setAnswers((prev) => ({ ...prev, [currentQuestion.id]: opt }))}
                    />
                    <span className="font-mono text-[#64748B] dark:text-slate-400">{String.fromCharCode(65 + oi)})</span>
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            )}

            {currentQuestion.type === 'short_answer' && (
              <textarea
                rows={4}
                value={answers[currentQuestion.id] || ''}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))}
                placeholder="Write a concise, clear response in your own words (copy/paste disabled)..."
                className="w-full p-3 text-xs border border-[#E2E8F0] dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
              />
            )}

            {currentQuestion.type === 'coding' && (
              <div className="space-y-2">
                {currentQuestion.codeTestCases && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 font-mono text-[11px] text-[#0F172A] dark:text-slate-100">
                    Sample I/O: {currentQuestion.codeTestCases}
                  </div>
                )}
                <textarea
                  rows={7}
                  value={answers[currentQuestion.id] || ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))}
                  placeholder="// Write your solution code or pseudocode here..."
                  className="w-full p-3 font-mono text-xs bg-slate-900 text-slate-100 border border-slate-700 rounded-lg focus:outline-none"
                />
              </div>
            )}

            <div className="pt-4 border-t border-[#E2E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                <button
                  disabled={currentIdx === 0 || (isOfficial && !allowQuestionNavigation)}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </button>
                <button
                  disabled={currentIdx >= questions.length - 1}
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isOfficial && (
                  <button
                    onClick={onExitAttempt}
                    className="px-3.5 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Exit Practice
                  </button>
                )}
                {manualSubmitBlocked && (
                  <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                    Answer all {questions.length} questions to submit ({answeredCount}/{questions.length})
                  </span>
                )}
                <button
                  disabled={!isOnline || manualSubmitBlocked}
                  title={
                    manualSubmitBlocked
                      ? `Answer all ${questions.length} questions before submitting (${unansweredIndices.length} remaining)`
                      : undefined
                  }
                  onClick={() => setConfirmSubmitOpen(true)}
                  className={`px-5 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    isOfficial ? 'bg-[#4F46E5] hover:bg-[#3730A3]' : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {isOfficial ? 'Submit Official Assessment' : 'Submit Practice Quiz'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      {confirmSubmitOpen && (
        <div
          {...confirmSubmitBackdrop}
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 max-w-md w-full space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm text-[#0F172A] dark:text-slate-100">
                <ShieldAlert className={`w-4 h-4 ${isOfficial ? 'text-[#4F46E5] dark:text-indigo-400' : 'text-emerald-600 dark:text-emerald-400'}`} />
                <span>Confirm Final Submission</span>
              </div>
              <button onClick={() => setConfirmSubmitOpen(false)} className="text-[#64748B] dark:text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[#64748B] dark:text-slate-400 leading-relaxed">
              You have answered <strong className="text-[#0F172A] dark:text-slate-100">{answeredCount}</strong> of{' '}
              <strong className="text-[#0F172A] dark:text-slate-100">{questions.length}</strong> questions.
              {isOfficial
                ? manualSubmitBlocked
                  ? ' You must answer every question before submitting your official assessment.'
                  : ' Once submitted, your single official attempt is locked and cannot be edited.'
                : ' Submitting will grade your responses immediately and update your module mastery progress.'}
            </p>
            <div className="flex gap-2 pt-1">
              <button
                onClick={() => setConfirmSubmitOpen(false)}
                className="flex-1 py-2 font-semibold border border-[#E2E8F0] dark:border-slate-800 rounded-lg cursor-pointer"
              >
                Continue Reviewing
              </button>
              <button
                disabled={manualSubmitBlocked}
                onClick={() => finalizeSubmission()}
                className={`flex-1 py-2 font-semibold text-white rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isOfficial ? 'bg-[#4F46E5] hover:bg-[#3730A3]' : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                Confirm &amp; Submit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
