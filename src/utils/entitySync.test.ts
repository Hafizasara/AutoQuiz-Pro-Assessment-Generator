import assert from 'node:assert/strict';
import test from 'node:test';
import {
  propagateCourseCodeEdit,
  propagateDepartmentNameEdit,
  propagateUniversityNameEdit,
  propagateUserProfileEdit,
} from './entitySync.ts';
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
} from '../types.ts';

test('propagateUserProfileEdit updates student name and email across attempts, proctoring, reassessments, aiLogs, and intakes', () => {
  const prevUser: UserProfile = {
    uid: 'stu_1',
    email: 'old@uni.edu',
    displayName: 'Old Name',
    role: 'student',
    universityId: 'uni_1',
    status: 'active',
    assignedCourseIds: ['c_1'],
    createdAt: '2026-01-01',
  };

  const attempts: QuizAttempt[] = [
    {
      id: 'att_1',
      universityId: 'uni_1',
      courseId: 'c_1',
      mode: 'official',
      studentUid: 'stu_1',
      studentName: 'Old Name',
      studentEmail: 'old@uni.edu',
      scorePercent: 80,
      passed: true,
      totalQuestions: 10,
      correctCount: 8,
      createdAt: '2026-01-02',
    },
  ];
  const proctoringEvents: ProctoringEvent[] = [
    {
      id: 'pe_1',
      attemptId: 'att_1',
      assessmentId: 'asmt_1',
      universityId: 'uni_1',
      courseId: 'c_1',
      studentUid: 'stu_1',
      studentName: 'Old Name',
      eventType: 'tab_switch',
      policyAction: 'warning_1',
      timestamp: '2026-01-02',
    },
  ];
  const reassessmentAuthorizations: ReassessmentAuthorization[] = [
    {
      id: 're_1',
      universityId: 'uni_1',
      assessmentId: 'asmt_1',
      studentUid: 'stu_1',
      studentName: 'Old Name',
      authorizedByUid: 'tch_1',
      authorizedByName: 'Dr. Khan',
      reason: 'Medical',
      consumed: false,
      createdAt: '2026-01-02',
    },
  ];
  const aiLogs: AiUsageLog[] = [
    {
      id: 'ai_1',
      universityId: 'uni_1',
      universityName: 'UNI',
      actorUid: 'stu_1',
      actorName: 'Old Name',
      actorRole: 'student',
      feature: 'ai_tutor',
      model: 'gemini',
      latencyMs: 120,
      success: true,
      createdAt: '2026-01-02',
    },
  ];
  const applicantIntakes: ApplicantIntake[] = [
    {
      id: 'int_1',
      universityId: 'uni_1',
      fullName: 'Old Name',
      email: 'old@uni.edu',
      roleRequested: 'student',
      departmentName: 'CS',
      academicCode: 'S-1',
      statement: '',
      status: 'approved',
      submittedByUid: 'usr_1',
      createdAt: '2026-01-01',
    },
  ];

  const out = propagateUserProfileEdit({
    uid: 'stu_1',
    prevUser,
    nextName: 'New Student Name',
    nextEmail: 'new@uni.edu',
    universityId: 'uni_1',
    courses: [],
    attempts,
    proctoringEvents,
    reassessmentAuthorizations,
    aiLogs,
    teacherInvitations: [],
    applicantIntakes,
  });

  assert.equal(out.changed, true);
  assert.equal(out.attempts[0].studentName, 'New Student Name');
  assert.equal(out.attempts[0].studentEmail, 'new@uni.edu');
  assert.equal(out.proctoringEvents[0].studentName, 'New Student Name');
  assert.equal(out.reassessmentAuthorizations[0].studentName, 'New Student Name');
  assert.equal(out.aiLogs[0].actorName, 'New Student Name');
  assert.equal(out.applicantIntakes[0].fullName, 'New Student Name');
  assert.equal(out.applicantIntakes[0].email, 'new@uni.edu');
});

test('propagateUserProfileEdit updates teacher name across courses, invitations, reassessments, and aiLogs', () => {
  const prevUser: UserProfile = {
    uid: 'tch_1',
    email: 't@uni.edu',
    displayName: 'Old Teacher',
    role: 'teacher',
    universityId: 'uni_1',
    status: 'active',
    assignedCourseIds: ['c_1'],
    createdAt: '2026-01-01',
  };
  const courses: Course[] = [
    {
      id: 'c_1',
      universityId: 'uni_1',
      departmentId: 'd_1',
      programId: 'p_1',
      code: 'CS101',
      title: 'Intro',
      creditHours: 3,
      semester: 'Fall',
      session: '2026',
      teacherUid: 'tch_1',
      teacherName: 'Old Teacher',
      studentCount: 1,
      status: 'open',
    },
  ];
  const teacherInvitations: TeacherInvitation[] = [
    {
      id: 'inv_1',
      universityId: 'uni_1',
      teacherName: 'Old Teacher',
      email: 't@uni.edu',
      facultyCode: 'F1',
      departmentId: 'd_1',
      designation: 'Lecturer',
      assignedCourseIds: ['c_1'],
      status: 'accepted',
      expiryHours: 24,
      expiresAt: '2026-12-31',
      createdAt: '2026-01-01',
    },
  ];
  const aiLogs: AiUsageLog[] = [
    {
      id: 'ai_2',
      universityId: 'uni_1',
      universityName: 'UNI',
      teacherUid: 'tch_1',
      teacherName: 'Old Teacher',
      actorUid: 'tch_1',
      actorName: 'Old Teacher',
      actorRole: 'teacher',
      feature: 'question_gen',
      model: 'gemini',
      latencyMs: 200,
      success: true,
      createdAt: '2026-01-02',
    },
  ];
  const reassessments: ReassessmentAuthorization[] = [
    {
      id: 're_2',
      universityId: 'uni_1',
      assessmentId: 'asmt_1',
      studentUid: 'stu_1',
      studentName: 'Ali',
      authorizedByUid: 'tch_1',
      authorizedByName: 'Old Teacher',
      reason: 'Retake',
      consumed: false,
      createdAt: '2026-01-02',
    },
  ];

  const materials: LectureMaterial[] = [
    {
      id: 'mat_1',
      universityId: 'uni_1',
      courseId: 'c_1',
      moduleId: 'm_1',
      title: 'Week 1 Slides',
      fileType: 'SLIDES',
      contentText: 'Content',
      visibility: 'shared',
      version: 1,
      uploadedByUid: 'tch_1',
      uploaderName: 'Old Teacher',
      updatedAt: '2026-01-01',
    },
  ];

  const out = propagateUserProfileEdit({
    uid: 'tch_1',
    prevUser,
    nextName: 'Dr. Updated',
    universityId: 'uni_1',
    courses,
    materials,
    attempts: [],
    proctoringEvents: [],
    reassessmentAuthorizations: reassessments,
    aiLogs,
    teacherInvitations,
    applicantIntakes: [],
  });

  assert.equal(out.changed, true);
  assert.equal(out.courses[0].teacherName, 'Dr. Updated');
  assert.equal(out.materials[0].uploaderName, 'Dr. Updated');
  assert.equal(out.teacherInvitations[0].teacherName, 'Dr. Updated');
  assert.equal(out.aiLogs[0].teacherName, 'Dr. Updated');
  assert.equal(out.aiLogs[0].actorName, 'Dr. Updated');
  assert.equal(out.reassessmentAuthorizations[0].authorizedByName, 'Dr. Updated');
});

test('propagateUniversityNameEdit, propagateCourseCodeEdit, and propagateDepartmentNameEdit cascade cleanly', () => {
  const billing: BillingTransaction[] = [
    {
      id: 'b_1',
      universityId: 'uni_1',
      universityName: 'Old Uni',
      planId: 'plan_all_inclusive',
      amount: 499,
      currency: 'USD',
      status: 'paid',
      invoiceNumber: 'INV-1',
      paymentProvider: 'Stripe',
      createdAt: '2026-01-01',
    },
  ];
  const tickets: SupportTicket[] = [
    {
      id: 'tk_1',
      universityId: 'uni_1',
      universityName: 'Old Uni',
      submitterName: 'Admin',
      submitterEmail: 'a@uni.edu',
      subject: 'Help',
      category: 'subscription',
      priority: 'medium',
      status: 'open',
      assignee: 'Support',
      createdAt: '2026-01-01',
      messages: [],
    },
  ];
  const jobs: BackgroundJob[] = [
    { id: 'j_1', type: 'export', universityName: 'Old Uni', submittedAt: '2026-01-01', status: 'completed', retries: 0 },
  ];
  const uniApplications: UniversityApplication[] = [
    {
      id: 'app_1',
      universityName: 'Old Uni',
      officialEmail: 'a@uni.edu',
      website: 'https://uni.edu',
      location: 'City',
      contactName: 'Admin',
      proposedDomain: 'uni.edu',
      evidenceSummary: 'Docs',
      requestedPlan: 'plan_management',
      status: 'Approved',
      reviewNotes: '',
      submittedByUid: 'usr_1',
      createdAt: '2026-01-01',
    },
  ];
  const aiLogs: AiUsageLog[] = [
    {
      id: 'ai_3',
      universityId: 'uni_1',
      universityName: 'Old Uni',
      courseId: 'c_1',
      courseCode: 'CS101',
      feature: 'question_gen',
      model: 'gemini',
      latencyMs: 100,
      success: true,
      createdAt: '2026-01-01',
    },
  ];
  const exportHistory: ExportRecord[] = [
    {
      id: 'exp_1',
      universityId: 'uni_1',
      courseId: 'c_1',
      courseCode: 'CS101',
      fileName: 'quiz.pdf',
      format: 'pdf',
      includeAnswerKey: false,
      questionCount: 5,
      status: 'completed',
      createdAt: '2026-01-01',
    },
  ];
  const applicantIntakes: ApplicantIntake[] = [
    {
      id: 'int_2',
      universityId: 'uni_1',
      fullName: 'Sara',
      email: 's@uni.edu',
      roleRequested: 'student',
      departmentName: 'Old Dept',
      academicCode: 'S-2',
      statement: '',
      status: 'pending',
      submittedByUid: 'usr_2',
      createdAt: '2026-01-01',
    },
  ];

  const uniOut = propagateUniversityNameEdit({
    uniId: 'uni_1',
    prevName: 'Old Uni',
    nextName: 'New Uni',
    billing,
    tickets,
    aiLogs,
    jobs,
    uniApplications,
  });
  assert.equal(uniOut.changed, true);
  assert.equal(uniOut.billing[0].universityName, 'New Uni');
  assert.equal(uniOut.tickets[0].universityName, 'New Uni');
  assert.equal(uniOut.jobs[0].universityName, 'New Uni');
  assert.equal(uniOut.uniApplications[0].universityName, 'New Uni');
  assert.equal(uniOut.aiLogs[0].universityName, 'New Uni');

  const crsOut = propagateCourseCodeEdit({
    courseId: 'c_1',
    nextCode: 'SE201',
    aiLogs: uniOut.aiLogs,
    exportHistory,
  });
  assert.equal(crsOut.changed, true);
  assert.equal(crsOut.aiLogs[0].courseCode, 'SE201');
  assert.equal(crsOut.exportHistory[0].courseCode, 'SE201');

  const deptOut = propagateDepartmentNameEdit({
    universityId: 'uni_1',
    prevName: 'Old Dept',
    nextName: 'Software Engineering',
    applicantIntakes,
  });
  assert.equal(deptOut.changed, true);
  assert.equal(deptOut.applicantIntakes[0].departmentName, 'Software Engineering');
});
