import test from 'node:test';
import assert from 'node:assert/strict';
import type { Course, UserProfile } from '../types';
import {
  reconcileCourseStudentCounts,
  syncCourseAssignmentToUsers,
  syncUserCourseAssignments,
} from './courseAssignmentSync';

const makeTeacher = (uid: string, name: string, assignedCourseIds: string[] = []): UserProfile => ({
  uid,
  email: `${uid}@ptut.edu.pk`,
  displayName: name,
  role: 'teacher',
  universityId: 'uni_1',
  status: 'active',
  activationStatus: 'active',
  assignedCourseIds,
  createdAt: '2026-12-20',
});

const makeStudent = (uid: string, assignedCourseIds: string[] = [], status: UserProfile['status'] = 'active'): UserProfile => ({
  uid,
  email: `${uid}@students.ptut.edu.pk`,
  displayName: uid,
  role: 'student',
  universityId: 'uni_1',
  status,
  activationStatus: 'active',
  assignedCourseIds,
  createdAt: '2026-12-20',
});

const makeCourse = (id: string, teacherUid = '', teacherName = 'Unassigned', studentCount = 0): Course => ({
  id,
  universityId: 'uni_1',
  departmentId: 'dept_se',
  programId: 'prog_bsse',
  code: `C-${id}`,
  title: `Course ${id}`,
  creditHours: 3,
  semester: 'Fall 2026',
  session: '2024-2028',
  teacherUid,
  teacherName,
  studentCount,
  status: 'open',
});

test('syncCourseAssignmentToUsers assigns course to new teacher, updates department, and removes from previous teacher', () => {
  const t1 = makeTeacher('t1', 'Dr. Ayesha', ['crs_1', 'crs_2']);
  const t2 = makeTeacher('t2', 'Dr. Sara', []);
  const courses = [makeCourse('crs_1', 't1', 'Dr. Ayesha'), makeCourse('crs_2', 't1', 'Dr. Ayesha')];

  const res = syncCourseAssignmentToUsers({
    users: [t1, t2],
    courses,
    courseId: 'crs_1',
    nextTeacherUid: 't2',
    prevTeacherUid: 't1',
    departmentId: 'dept_se',
  });

  const updatedCourse = res.courses.find((c) => c.id === 'crs_1');
  const updatedT1 = res.users.find((u) => u.uid === 't1');
  const updatedT2 = res.users.find((u) => u.uid === 't2');

  assert.equal(updatedCourse?.teacherUid, 't2');
  assert.equal(updatedCourse?.teacherName, 'Dr. Sara');
  assert.deepEqual(updatedT1?.assignedCourseIds, ['crs_2']);
  assert.deepEqual(updatedT2?.assignedCourseIds, ['crs_1']);
  assert.equal(updatedT2?.departmentId, 'dept_se');
  assert.deepEqual(updatedT2?.allowedDepartmentIds, ['dept_se']);
});

test('syncCourseAssignmentToUsers cleanly handles unassigning a course', () => {
  const t1 = makeTeacher('t1', 'Dr. Sara', ['crs_1']);
  const courses = [makeCourse('crs_1', 't1', 'Dr. Sara')];

  const res = syncCourseAssignmentToUsers({
    users: [t1],
    courses,
    courseId: 'crs_1',
    nextTeacherUid: '',
    prevTeacherUid: 't1',
  });

  assert.equal(res.courses[0].teacherUid, '');
  assert.equal(res.courses[0].teacherName, 'Unassigned');
  assert.deepEqual(res.users[0].assignedCourseIds, []);
});

test('syncUserCourseAssignments updates courses when editing teacher and unchecks previous ownership', () => {
  const t1 = makeTeacher('t1', 'Dr. Ali', ['crs_1']);
  const t2 = makeTeacher('t2', 'D. Sara', ['crs_2']);
  const courses = [makeCourse('crs_1', 't1', 'Dr. Ali'), makeCourse('crs_2', 't2', 'D. Sara')];

  const res = syncUserCourseAssignments({
    users: [t1, t2],
    courses,
    uid: 't2',
    patch: { assignedCourseIds: ['crs_1'] },
  });

  assert.equal(res.courses.find((c) => c.id === 'crs_1')?.teacherUid, 't2');
  assert.equal(res.courses.find((c) => c.id === 'crs_1')?.teacherName, 'D. Sara');
  assert.equal(res.courses.find((c) => c.id === 'crs_2')?.teacherUid, '');
  assert.equal(res.courses.find((c) => c.id === 'crs_2')?.teacherName, 'Unassigned');
  assert.deepEqual(res.users.find((u) => u.uid === 't1')?.assignedCourseIds, []);
});

test('reconcileCourseStudentCounts & syncUserCourseAssignments recalculate student counts accurately', () => {
  const s1 = makeStudent('s1', ['crs_1']);
  const s2 = makeStudent('s2', []);
  const sSuspended = makeStudent('s3', ['crs_1'], 'suspended');
  const courses = [makeCourse('crs_1', 't1', 'D. Sara', 0)];

  assert.equal(reconcileCourseStudentCounts(courses, [s1, s2, sSuspended])[0].studentCount, 1);

  const enrolled = syncUserCourseAssignments({
    users: [s1, s2, sSuspended],
    courses,
    uid: 's2',
    patch: { assignedCourseIds: ['crs_1'] },
  });
  assert.equal(enrolled.courses[0].studentCount, 2);
});
