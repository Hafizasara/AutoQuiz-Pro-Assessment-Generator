import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatScoreWithOptionalGrade,
  hasUniversityGradeScale,
  parseGradeScaleCsv,
  parseGradeScaleMatrix,
  resolveGradeForScore,
  resolveGradeLabel,
} from './gradeScale.js';

test('parseGradeScaleCsv parses standard Grade, Min Marks, Max Marks, GPA, Remarks CSV', () => {
  const csv = [
    'Grade,Min Marks,Max Marks,GPA,Remarks',
    'A,85,100,4.0,Excellent',
    'B,70,84,3.0,Good',
    'C,50,69,2.0,Pass',
    'F,0,49,0.0,Fail',
  ].join('\n');

  const res = parseGradeScaleCsv(csv);
  assert.equal(res.ok, true);
  assert.equal(res.bands.length, 4);
  assert.equal(res.bands[0].grade, 'A');
  assert.equal(res.bands[0].minPercent, 85);
  assert.equal(res.bands[0].gpa, 4.0);
  assert.equal(res.bands[3].grade, 'F');
});

test('parseGradeScaleMatrix parses single Marks Range column with % and dashes', () => {
  const matrix = [
    ['University Grading Scale'],
    ['Letter Grade', 'Marks Range (%)', 'Grade Points', 'Standing'],
    ['A+', '90-100%', 4.0, 'Distinction'],
    ['B', '75 - 89%', 3.2, 'Merit'],
    ['F', '< 50%', 0, 'Fail'],
  ];

  const res = parseGradeScaleMatrix(matrix);
  assert.equal(res.ok, true);
  assert.equal(res.bands.length, 3);
  assert.equal(res.bands[0].grade, 'A+');
  assert.equal(res.bands[0].minPercent, 90);
  assert.equal(res.bands[0].maxPercent, 100);
  assert.equal(res.bands[2].minPercent, 0);
  assert.equal(res.bands[2].maxPercent, 49.99);
});

test('resolveGradeForScore returns null when no university grade scale is uploaded', () => {
  assert.equal(hasUniversityGradeScale(undefined), false);
  assert.equal(hasUniversityGradeScale([]), false);
  assert.equal(resolveGradeForScore(92, undefined), null);
  assert.equal(resolveGradeLabel(92, []), null);
  assert.equal(formatScoreWithOptionalGrade(92, undefined), '92%');
});

test('resolveGradeForScore resolves exact bands and decimal gaps accurately', () => {
  const scale = [
    { grade: 'A', minPercent: 85, maxPercent: 100, gpa: 4.0 },
    { grade: 'B', minPercent: 70, maxPercent: 84, gpa: 3.0 },
    { grade: 'F', minPercent: 0, maxPercent: 69, gpa: 0.0 },
  ];

  assert.equal(resolveGradeLabel(91, scale), 'A');
  assert.equal(resolveGradeLabel(84.6, scale), 'A');
  assert.equal(resolveGradeLabel(84.2, scale), 'B');
  assert.equal(resolveGradeLabel(40, scale), 'F');
  assert.equal(formatScoreWithOptionalGrade(91, scale), '91% (A)');
});

test('parseGradeScaleCsv rejects invalid headers gracefully', () => {
  const res = parseGradeScaleCsv('Name,Email,Role\nAlice,a@u.edu,Student');
  assert.equal(res.ok, false);
  assert.ok(res.error && res.error.length > 0);
});

test('parseGradeScaleMatrix parses PTUT-style grading sheet with GPA, Grade point, decimals, and distinct ranges sharing a label', () => {
  const matrix = [
    ['Grade', 'Min Marks', 'Max Marks', 'GPA', 'Grade point'],
    ['F', 0, 49.99, 0, 0],
    ['D', 50, 54.99, 1, 1],
    ['C-', 55, 59.99, 1.7, 1.7],
    ['C-', 60, 64.99, 2, 2],
    ['C+', 65, 69.99, 2.3, 2.3],
    ['B-', 70, 74.99, 2.7, 2.7],
    ['B', 75, 79.99, 3, 3],
    ['B+', 80, 84.99, 3.3, 3.3],
    ['A-', 85, 89.99, 3.7, 3.7],
    ['A', 90, 100.0, 4, 4],
  ];

  const res = parseGradeScaleMatrix(matrix);
  assert.equal(res.ok, true);
  assert.equal(res.bands.length, 10);
  assert.equal(res.bands[0].grade, 'A');
  assert.equal(res.bands[0].gpa, 4);
  assert.equal(res.bands[0].gradePoint, 4);
  assert.equal(res.bands[0].remarks, undefined);
  assert.equal(resolveGradeLabel(62.5, res.bands), 'C-');
  assert.equal(resolveGradeLabel(87, res.bands), 'A-');
  assert.equal(resolveGradeLabel(49.5, res.bands), 'F');
});

test('parseGradeScaleCsv works cleanly with only Grade, Min Marks, and Max Marks (no GPA, CGPA, or Remarks)', () => {
  const csv = [
    'Grade,Min Marks,Max Marks',
    'Distinction,80,100',
    'Pass,50,79.99',
    'Fail,0,49.99',
  ].join('\n');

  const res = parseGradeScaleCsv(csv);
  assert.equal(res.ok, true);
  assert.equal(res.bands.length, 3);
  assert.equal(res.bands[0].gpa, undefined);
  assert.equal(res.bands[0].gradePoint, undefined);
  assert.equal(res.bands[0].remarks, undefined);
  assert.equal(resolveGradeLabel(85, res.bands), 'Distinction');
  assert.equal(resolveGradeLabel(65, res.bands), 'Pass');
});

