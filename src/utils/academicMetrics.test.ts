import assert from 'node:assert/strict';
import test from 'node:test';
import { computeRealPerformanceMetrics, formatMetricPercent } from './academicMetrics.ts';

test('returns null percentages (displayed as dash) for a brand-new course with no data', () => {
  const metrics = computeRealPerformanceMetrics({
    attempts: [],
    enrolledCount: 0,
    publishedAssessmentCount: 0,
  });

  assert.equal(metrics.attemptCount, 0);
  assert.equal(metrics.avgScore, null);
  assert.equal(metrics.passRate, null);
  assert.equal(metrics.completionRate, null);
  assert.equal(metrics.highestScore, null);
  assert.equal(metrics.lowestScore, null);
  assert.equal(formatMetricPercent(metrics.passRate), '—');
});

test('returns real 0% completion when students and published assessments exist but no submissions yet', () => {
  const metrics = computeRealPerformanceMetrics({
    attempts: [],
    enrolledCount: 10,
    publishedAssessmentCount: 2,
  });

  assert.equal(metrics.avgScore, null);
  assert.equal(metrics.passRate, null);
  assert.equal(metrics.completionRate, 0);
  assert.equal(formatMetricPercent(metrics.completionRate), '0%');
});

test('computes exact average, pass rate, highest, lowest, and completion from real attempts', () => {
  const metrics = computeRealPerformanceMetrics({
    attempts: [
      { scorePercent: 80, passed: true },
      { scorePercent: 60, passed: true },
      { scorePercent: 40, passed: false },
      { scorePercent: 100, passed: true },
    ],
    enrolledCount: 4,
    publishedAssessmentCount: 2,
  });

  assert.equal(metrics.attemptCount, 4);
  assert.equal(metrics.avgScore, 70);
  assert.equal(metrics.passRate, 75);
  assert.equal(metrics.highestScore, 100);
  assert.equal(metrics.lowestScore, 40);
  assert.equal(metrics.completionRate, 50);
  assert.equal(formatMetricPercent(metrics.passRate), '75%');
});
