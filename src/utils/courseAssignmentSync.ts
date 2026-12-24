import type { Course, UserProfile } from '../types';

export function dedupeStrings(values: Array<string | undefined | null>): string[] {
  return Array.from(
    new Set(
      values
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter(Boolean)
    )
  );
}

export function reconcileCourseStudentCounts(courses: Course[], users: UserProfile[]): Course[] {
  return courses.map((course) => {
    const enrolledCount = users.filter(
      (u) =>
        u.role === 'student' &&
        u.universityId === course.universityId &&
        u.status !== 'suspended' &&
        Array.isArray(u.assignedCourseIds) &&
        u.assignedCourseIds.includes(course.id)
    ).length;

    if (course.studentCount === enrolledCount) {
      return course;
    }
    return { ...course, studentCount: enrolledCount };
  });
}

export function syncCourseAssignmentToUsers(params: {
  users: UserProfile[];
  courses: Course[];
  courseId: string;
  nextTeacherUid: string;
  prevTeacherUid?: string;
  departmentId?: string;
}): { users: UserProfile[]; courses: Course[] } {
  const { users, courses, courseId, nextTeacherUid, prevTeacherUid, departmentId } = params;
  const cleanNextUid = typeof nextTeacherUid === 'string' ? nextTeacherUid.trim() : '';
  const cleanPrevUid = typeof prevTeacherUid === 'string' ? prevTeacherUid.trim() : '';
  const targetCourse = courses.find((c) => c.id === courseId);
  const resolvedDeptId = departmentId || targetCourse?.departmentId || '';

  const nextTeacher = cleanNextUid
    ? users.find((u) => u.uid === cleanNextUid && u.role === 'teacher') ||
      users.find((u) => u.uid === cleanNextUid)
    : undefined;

  const resolvedTeacherUid = nextTeacher ? nextTeacher.uid : '';
  const resolvedTeacherName = nextTeacher ? nextTeacher.displayName : 'Unassigned';

  const nextCourses = courses.map((c) =>
    c.id === courseId
      ? {
          ...c,
          teacherUid: resolvedTeacherUid,
          teacherName: resolvedTeacherName,
        }
      : c
  );

  const nextUsers = users.map((u) => {
    if (u.role !== 'teacher') return u;

    // Remove course from previous teacher (or any other teacher holding it) when reassigned/unassigned
    if (u.uid !== resolvedTeacherUid && (u.uid === cleanPrevUid || u.assignedCourseIds?.includes(courseId))) {
      const remaining = (u.assignedCourseIds || []).filter((id) => id !== courseId);
      return { ...u, assignedCourseIds: remaining };
    }

    // Add course + department access to the assigned teacher
    if (resolvedTeacherUid && u.uid === resolvedTeacherUid) {
      const nextAssignedCourses = dedupeStrings([...(u.assignedCourseIds || []), courseId]);
      const nextAllowedDepts = dedupeStrings([
        u.departmentId,
        ...(u.allowedDepartmentIds || []),
        resolvedDeptId,
      ]);
      return {
        ...u,
        departmentId: u.departmentId || resolvedDeptId || undefined,
        allowedDepartmentIds: nextAllowedDepts.length > 0 ? nextAllowedDepts : u.allowedDepartmentIds,
        assignedCourseIds: nextAssignedCourses,
      };
    }

    return u;
  });

  return { users: nextUsers, courses: nextCourses };
}

export function syncUserCourseAssignments(params: {
  users: UserProfile[];
  courses: Course[];
  uid: string;
  patch: Partial<UserProfile>;
}): { users: UserProfile[]; courses: Course[] } {
  const { users, courses, uid, patch } = params;
  const targetUser = users.find((u) => u.uid === uid);
  if (!targetUser) {
    return { users, courses };
  }

  const nextUser: UserProfile = {
    ...targetUser,
    ...patch,
  };

  let nextUsers = users.map((u) => (u.uid === uid ? nextUser : u));
  let nextCourses = courses;

  if (nextUser.role === 'teacher') {
    const hasAssignedCourseUpdate = Array.isArray(patch.assignedCourseIds);
    const assignedSet = hasAssignedCourseUpdate
      ? new Set(dedupeStrings(patch.assignedCourseIds || []))
      : null;

    if (assignedSet) {
      // Clear checked course IDs from any OTHER teacher in the same tenant to keep single-course ownership consistent
      nextUsers = nextUsers.map((u) => {
        if (u.uid === uid || u.role !== 'teacher' || u.universityId !== nextUser.universityId) return u;
        if (!u.assignedCourseIds?.some((cid) => assignedSet.has(cid))) return u;
        return {
          ...u,
          assignedCourseIds: u.assignedCourseIds.filter((cid) => !assignedSet.has(cid)),
        };
      });
    }

    const addedDeptIds: string[] = [];
    nextCourses = courses.map((c) => {
      if (c.universityId !== nextUser.universityId) return c;

      if (assignedSet) {
        if (assignedSet.has(c.id)) {
          if (c.departmentId) addedDeptIds.push(c.departmentId);
          return {
            ...c,
            teacherUid: nextUser.uid,
            teacherName: nextUser.displayName,
          };
        }
        if (c.teacherUid === nextUser.uid) {
          return {
            ...c,
            teacherUid: '',
            teacherName: 'Unassigned',
          };
        }
      } else if (patch.displayName && c.teacherUid === nextUser.uid) {
        return {
          ...c,
          teacherName: nextUser.displayName,
        };
      }

      return c;
    });

    if (addedDeptIds.length > 0) {
      const mergedAllowed = dedupeStrings([
        nextUser.departmentId,
        ...(nextUser.allowedDepartmentIds || []),
        ...addedDeptIds,
      ]);
      nextUsers = nextUsers.map((u) =>
        u.uid === uid
          ? {
              ...u,
              departmentId: u.departmentId || addedDeptIds[0],
              allowedDepartmentIds: mergedAllowed,
            }
          : u
      );
    }
  }

  if (
    nextUser.role === 'student' &&
    (Array.isArray(patch.assignedCourseIds) || patch.status !== undefined)
  ) {
    nextCourses = reconcileCourseStudentCounts(nextCourses, nextUsers);
  }

  return { users: nextUsers, courses: nextCourses };
}
