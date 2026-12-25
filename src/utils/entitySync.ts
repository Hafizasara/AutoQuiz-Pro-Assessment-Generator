import type {
  AiUsageLog,
  ApplicantIntake,
  BackgroundJob,
  BillingTransaction,
  Course,
  ExportRecord,
  LectureMaterial,
  ProctoringEvent,
  QuizAttempt,
  ReassessmentAuthorization,
  SupportTicket,
  TeacherInvitation,
  UniversityApplication,
  UserProfile,
} from '../types';

function norm(value: string | undefined | null): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function propagateUserProfileEdit(params: {
  uid: string;
  prevUser?: UserProfile;
  nextName?: string;
  nextEmail?: string;
  universityId: string;
  courses: Course[];
  materials?: LectureMaterial[];
  attempts: QuizAttempt[];
  proctoringEvents: ProctoringEvent[];
  reassessmentAuthorizations: ReassessmentAuthorization[];
  aiLogs: AiUsageLog[];
  teacherInvitations: TeacherInvitation[];
  applicantIntakes: ApplicantIntake[];
}): {
  changed: boolean;
  courses: Course[];
  materials: LectureMaterial[];
  attempts: QuizAttempt[];
  proctoringEvents: ProctoringEvent[];
  reassessmentAuthorizations: ReassessmentAuthorization[];
  aiLogs: AiUsageLog[];
  teacherInvitations: TeacherInvitation[];
  applicantIntakes: ApplicantIntake[];
} {
  const cleanNextName = typeof params.nextName === 'string' ? params.nextName.trim() : '';
  const cleanNextEmail = typeof params.nextEmail === 'string' ? params.nextEmail.trim() : '';
  const prevName = params.prevUser?.displayName?.trim() || '';
  const prevEmailNorm = norm(params.prevUser?.email);
  const nameChanged = Boolean(cleanNextName) && cleanNextName !== prevName;
  const emailChanged = Boolean(cleanNextEmail) && norm(cleanNextEmail) !== prevEmailNorm;

  if (!nameChanged && !emailChanged) {
    return {
      changed: false,
      courses: params.courses,
      materials: params.materials || [],
      attempts: params.attempts,
      proctoringEvents: params.proctoringEvents,
      reassessmentAuthorizations: params.reassessmentAuthorizations,
      aiLogs: params.aiLogs,
      teacherInvitations: params.teacherInvitations,
      applicantIntakes: params.applicantIntakes,
    };
  }

  let changed = false;

  const courses = nameChanged
    ? params.courses.map((c) => {
        if (c.teacherUid === params.uid && c.teacherName !== cleanNextName) {
          changed = true;
          return { ...c, teacherName: cleanNextName };
        }
        return c;
      })
    : params.courses;

  const materials =
    nameChanged && params.materials
      ? params.materials.map((m) => {
          if (m.uploadedByUid === params.uid && m.uploaderName !== cleanNextName) {
            changed = true;
            return { ...m, uploaderName: cleanNextName };
          }
          return m;
        })
      : params.materials || [];

  const attempts = params.attempts.map((a) => {
    const matches =
      a.studentUid === params.uid ||
      (Boolean(prevEmailNorm) &&
        a.universityId === params.universityId &&
        norm(a.studentEmail) === prevEmailNorm);
    if (!matches) return a;
    let next = a;
    if (nameChanged && a.studentName !== cleanNextName) {
      next = { ...next, studentName: cleanNextName };
      changed = true;
    }
    if (emailChanged && a.studentEmail !== cleanNextEmail) {
      next = { ...next, studentEmail: cleanNextEmail };
      changed = true;
    }
    return next;
  });

  const proctoringEvents = nameChanged
    ? params.proctoringEvents.map((evt) => {
        if (evt.studentUid === params.uid && evt.studentName !== cleanNextName) {
          changed = true;
          return { ...evt, studentName: cleanNextName };
        }
        return evt;
      })
    : params.proctoringEvents;

  const reassessmentAuthorizations = nameChanged
    ? params.reassessmentAuthorizations.map((r) => {
        let next = r;
        if (r.studentUid === params.uid && r.studentName !== cleanNextName) {
          next = { ...next, studentName: cleanNextName };
          changed = true;
        }
        if (r.authorizedByUid === params.uid && r.authorizedByName !== cleanNextName) {
          next = { ...next, authorizedByName: cleanNextName };
          changed = true;
        }
        return next;
      })
    : params.reassessmentAuthorizations;

  const aiLogs = nameChanged
    ? params.aiLogs.map((log) => {
        let next = log;
        if (log.teacherUid === params.uid && log.teacherName !== cleanNextName) {
          next = { ...next, teacherName: cleanNextName };
          changed = true;
        }
        if (log.actorUid === params.uid && log.actorName !== cleanNextName) {
          next = { ...next, actorName: cleanNextName };
          changed = true;
        }
        return next;
      })
    : params.aiLogs;

  const teacherInvitations = params.teacherInvitations.map((inv) => {
    const matches =
      inv.universityId === params.universityId &&
      Boolean(prevEmailNorm) &&
      norm(inv.email) === prevEmailNorm;
    if (!matches) return inv;
    let next = inv;
    if (nameChanged && inv.teacherName !== cleanNextName) {
      next = { ...next, teacherName: cleanNextName };
      changed = true;
    }
    if (emailChanged && inv.email !== cleanNextEmail) {
      next = { ...next, email: cleanNextEmail };
      changed = true;
    }
    return next;
  });

  const applicantIntakes = params.applicantIntakes.map((intake) => {
    const matches =
      intake.universityId === params.universityId &&
      Boolean(prevEmailNorm) &&
      norm(intake.email) === prevEmailNorm;
    if (!matches) return intake;
    let next = intake;
    if (nameChanged && intake.fullName !== cleanNextName) {
      next = { ...next, fullName: cleanNextName };
      changed = true;
    }
    if (emailChanged && intake.email !== cleanNextEmail) {
      next = { ...next, email: cleanNextEmail };
      changed = true;
    }
    return next;
  });

  return {
    changed,
    courses,
    materials,
    attempts,
    proctoringEvents,
    reassessmentAuthorizations,
    aiLogs,
    teacherInvitations,
    applicantIntakes,
  };
}

export function propagateUniversityNameEdit(params: {
  uniId: string;
  prevName: string;
  nextName: string;
  billing: BillingTransaction[];
  tickets: SupportTicket[];
  aiLogs: AiUsageLog[];
  jobs: BackgroundJob[];
  uniApplications: UniversityApplication[];
}): {
  changed: boolean;
  billing: BillingTransaction[];
  tickets: SupportTicket[];
  aiLogs: AiUsageLog[];
  jobs: BackgroundJob[];
  uniApplications: UniversityApplication[];
} {
  const prevNorm = norm(params.prevName);
  const nextName = params.nextName.trim();
  if (!nextName || norm(nextName) === prevNorm && nextName === params.prevName.trim()) {
    return {
      changed: false,
      billing: params.billing,
      tickets: params.tickets,
      aiLogs: params.aiLogs,
      jobs: params.jobs,
      uniApplications: params.uniApplications,
    };
  }

  let changed = false;

  const billing = params.billing.map((tx) => {
    if (tx.universityId === params.uniId && tx.universityName !== nextName) {
      changed = true;
      return { ...tx, universityName: nextName };
    }
    return tx;
  });

  const tickets = params.tickets.map((t) => {
    if (t.universityId === params.uniId && t.universityName !== nextName) {
      changed = true;
      return { ...t, universityName: nextName };
    }
    return t;
  });

  const aiLogs = params.aiLogs.map((log) => {
    if (log.universityId === params.uniId && prevNorm && norm(log.universityName) === prevNorm && log.universityName !== nextName) {
      changed = true;
      return { ...log, universityName: nextName };
    }
    return log;
  });

  const jobs = prevNorm
    ? params.jobs.map((job) => {
        if (norm(job.universityName) === prevNorm && job.universityName !== nextName) {
          changed = true;
          return { ...job, universityName: nextName };
        }
        return job;
      })
    : params.jobs;

  const uniApplications = prevNorm
    ? params.uniApplications.map((app) => {
        if (norm(app.universityName) === prevNorm && app.universityName !== nextName) {
          changed = true;
          return { ...app, universityName: nextName };
        }
        return app;
      })
    : params.uniApplications;

  return { changed, billing, tickets, aiLogs, jobs, uniApplications };
}

export function propagateCourseCodeEdit(params: {
  courseId: string;
  nextCode: string;
  aiLogs: AiUsageLog[];
  exportHistory: ExportRecord[];
}): {
  changed: boolean;
  aiLogs: AiUsageLog[];
  exportHistory: ExportRecord[];
} {
  const cleanCode = params.nextCode.trim();
  if (!cleanCode) {
    return { changed: false, aiLogs: params.aiLogs, exportHistory: params.exportHistory };
  }
  let changed = false;
  const aiLogs = params.aiLogs.map((log) => {
    if (log.courseId === params.courseId && log.courseCode !== cleanCode) {
      changed = true;
      return { ...log, courseCode: cleanCode };
    }
    return log;
  });
  const exportHistory = params.exportHistory.map((exp) => {
    if (exp.courseId === params.courseId && exp.courseCode !== cleanCode) {
      changed = true;
      return { ...exp, courseCode: cleanCode };
    }
    return exp;
  });
  return { changed, aiLogs, exportHistory };
}

export function propagateDepartmentNameEdit(params: {
  universityId: string;
  prevName: string;
  nextName: string;
  applicantIntakes: ApplicantIntake[];
}): {
  changed: boolean;
  applicantIntakes: ApplicantIntake[];
} {
  const prevNorm = norm(params.prevName);
  const nextName = params.nextName.trim();
  if (!prevNorm || !nextName || nextName === params.prevName.trim()) {
    return { changed: false, applicantIntakes: params.applicantIntakes };
  }
  let changed = false;
  const applicantIntakes = params.applicantIntakes.map((intake) => {
    if (intake.universityId === params.universityId && norm(intake.departmentName) === prevNorm) {
      changed = true;
      return { ...intake, departmentName: nextName };
    }
    return intake;
  });
  return { changed, applicantIntakes };
}

