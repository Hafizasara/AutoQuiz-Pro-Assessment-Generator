export interface MetricAttempt {
  scorePercent: number;
  passed: boolean;
}

export interface ComputedPerformanceMetrics {
  attemptCount: number;
  avgScore: number | null;
  passRate: number | null;
  completionRate: number | null;
  highestScore: number | null;
  lowestScore: number | null;
}

export function computeRealPerformanceMetrics(params: {
  attempts: MetricAttempt[];
  enrolledCount: number;
  publishedAssessmentCount: number;
}): ComputedPerformanceMetrics {
  const { attempts, enrolledCount, publishedAssessmentCount } = params;
  const attemptCount = attempts.length;

  const avgScore =
    attemptCount > 0
      ? Math.round(attempts.reduce((sum, a) => sum + a.scorePercent, 0) / attemptCount)
      : null;

  const passRate =
    attemptCount > 0
      ? Math.round((attempts.filter((a) => a.passed).length / attemptCount) * 100)
      : null;

  const highestScore =
    attemptCount > 0 ? Math.max(...attempts.map((a) => a.scorePercent)) : null;

  const lowestScore =
    attemptCount > 0 ? Math.min(...attempts.map((a) => a.scorePercent)) : null;

  const expectedSubmissions = enrolledCount * publishedAssessmentCount;
  const completionRate =
    expectedSubmissions > 0
      ? Math.min(100, Math.round((attemptCount / expectedSubmissions) * 100))
      : null;

  return {
    attemptCount,
    avgScore,
    passRate,
    completionRate,
    highestScore,
    lowestScore,
  };
}

export function formatMetricPercent(value: number | null): string {
  return value === null ? '—' : `${value}%`;
}
