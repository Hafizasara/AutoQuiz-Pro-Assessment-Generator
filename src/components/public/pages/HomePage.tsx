import React from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  Layers,
   ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { PLAN_CATALOG, type SubscriptionPlan, type University, type UserRole } from '../../../types';
import { ResponsiveContainer, SectionHeading, PrimaryButton, SecondaryButton } from '../PublicUI';

interface HomePageProps {
  universities: University[];
  activeRole?: UserRole | null;
  onNavigate: (route: string) => void;
  onSignInClick: () => void;
  onEnterWorkspace?: (role: UserRole, uniId?: string) => void;
}

export function HomePage({ universities, activeRole, onNavigate, onSignInClick, onEnterWorkspace }: HomePageProps) {
  const activeUnis = universities.filter((u) => u.status === 'active');
  const plans = Object.values(PLAN_CATALOG) as SubscriptionPlan[];

  return (
    <div className="space-y-24 py-8">
      {/* 1. HERO SECTION */}
      <ResponsiveContainer>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-100 dark:border-indigo-900/60 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400">
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI-Powered University Platform</span>
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[#0F172A] dark:text-slate-100 leading-[1.12] [text-wrap:balance]">
              Smarter University Management. Better Assessments. Powerful Learning.
            </h1>
            <p className="text-base sm:text-lg text-[#64748B] dark:text-slate-400 leading-relaxed max-w-2xl">
              AutoQuiz Pro is an integrated AI-powered university platform that brings academic management, intelligent assessment generation, and student learning together in one connected environment.
            </p>
            <p className="text-sm text-[#64748B] dark:text-slate-400 leading-relaxed max-w-2xl">
              Help universities simplify academic operations, empower teachers with intelligent tools and provide students with a smarter way to learn and prepare.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              {activeRole && onEnterWorkspace ? (
                <PrimaryButton onClick={() => onEnterWorkspace(activeRole)}>
                  <span>Open Workspace</span>
                  <ArrowRight className="w-4 h-4" />
                </PrimaryButton>
              ) : (
                <PrimaryButton onClick={onSignInClick}>
                  <span>Sign In</span>
                  <ArrowRight className="w-4 h-4" />
                </PrimaryButton>
              )}
              <SecondaryButton onClick={() => onNavigate('services')}>Explore Our Services</SecondaryButton>
              <SecondaryButton onClick={() => onNavigate('apply')}>Apply for Registration</SecondaryButton>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-[#E2E8F0] dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Platform Tenancy</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">Active Verified Institutions</p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 text-xs font-semibold">
                  Live &amp; Secure
                </span>
              </div>
              <div className="space-y-3">
                {activeUnis.length > 0 ? (
                  activeUnis.slice(0, 3).map((uni) => (
                    <div key={uni.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100">{uni.name}</div>
                        <div className="text-[11px] font-mono text-[#64748B] dark:text-slate-400">{uni.code} · {uni.location || 'Pakistan'}</div>
                      </div>
                      <span className="text-xs font-mono font-bold text-[#4F46E5] dark:text-indigo-400">{PLAN_CATALOG[uni.subscriptionTier].name}</span>
                    </div>
                  ))
                ) : (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-dashed border-[#CBD5E1] dark:border-slate-700 text-center space-y-1">
                    <div className="text-xs font-semibold text-[#0F172A] dark:text-slate-100">Ready for First Institution</div>
                    <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                      No universities are onboarded yet. Submit an application to register your institution.
                    </p>
                  </div>
                )}
              </div>
              <div className={activeRole && onEnterWorkspace ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5' : ''}>
                <button
                  type="button"
                  onClick={onSignInClick}
                  className="w-full py-2.5 text-xs font-semibold text-[#4F46E5] dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg transition-colors cursor-pointer"
                >
                  Sign In to Portal →
                </button>
                {activeRole && onEnterWorkspace && (
                  <button
                    type="button"
                    onClick={() => onEnterWorkspace(activeRole)}
                    className="w-full py-2.5 text-xs font-semibold text-white bg-[#4F46E5] hover:bg-[#3730A3] rounded-lg transition-colors cursor-pointer"
                  >
                    Open Workspace →
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </ResponsiveContainer>

      {/* 2. WHAT IS AUTOQUIZ PRO? */}
      <ResponsiveContainer>
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 sm:p-12 space-y-8 shadow-xs">
          <SectionHeading
            eyebrow="Platform Overview"
            title="What Is AutoQuiz Pro?"
            subtitle="AutoQuiz Pro is a multi-tenant university management, AI assessment-generation, and student learning platform."
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-4">
            <div className="space-y-3 p-6 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
              <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-900/60 flex items-center justify-center text-[#4F46E5] dark:text-indigo-400 font-bold text-sm">1</div>
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">University Management</h3>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
                Centralized academic structure for onboarding, departments, faculty delegations, and student roster administration.
              </p>
            </div>
            <div className="space-y-3 p-6 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
              <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-900/60 flex items-center justify-center text-emerald-700 dark:text-emerald-400 font-bold text-sm">2</div>
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Teacher Assessment Tools</h3>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
                Gemini-powered question authoring, multi-format assessment creation, and document exports for rigorous evaluations.
              </p>
            </div>
            <div className="space-y-3 p-6 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
              <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-900/60 flex items-center justify-center text-amber-700 dark:text-amber-400 font-bold text-sm">3</div>
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Student Learning Hub</h3>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
                Sequential 75% mastery progression, AI study notes, flashcards, Ask AI Tutor, and retakeable practice modules.
              </p>
            </div>
          </div>
        </div>
      </ResponsiveContainer>

      {/* 3. THE PROBLEMS WE ADDRESS */}
      <ResponsiveContainer>
        <div className="space-y-12">
          <SectionHeading
            centered
            eyebrow="Challenges &amp; Solutions"
            title="The Problems We Address"
            subtitle="Higher education institutions often struggle with fragmented tools and administrative friction."
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-2">
              <div className="text-xs font-bold text-red-600 dark:text-red-400">Disconnected Operations</div>
              <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">Fragmented academic management processes across different departments and files.</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-2">
              <div className="text-xs font-bold text-red-600 dark:text-red-400">Assessment Bottlenecks</div>
              <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">Time-consuming assessment and question preparation for faculty members.</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-2">
              <div className="text-xs font-bold text-red-600 dark:text-red-400">Scattered Resources</div>
              <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">Scattered lecture materials and learning resources without clear version control.</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-5 space-y-2">
              <div className="text-xs font-bold text-red-600 dark:text-red-400">Limited Visibility</div>
              <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">Lack of structured self-practice and transparent student mastery tracking.</p>
            </div>
          </div>
        </div>
      </ResponsiveContainer>

      {/* 4. OUR CORE SOLUTIONS */}
      <ResponsiveContainer>
        <div className="space-y-12">
          <SectionHeading
            centered
            eyebrow="Core Offerings"
            title="Our Core Solutions"
            subtitle="Connected workflows delivering administrative clarity and academic engagement."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-3">
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">University Management</h3>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
                Onboarding, departments, courses, faculty delegation, and student roster provisioning.
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-3">
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">AI Assessment Generation</h3>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
                Gemini-powered MCQ, short-answer, and coding question generation with difficulty levels.
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-3">
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Student Learning Hub</h3>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
                Shared materials, AI summaries, flashcards, Ask AI Tutor, and practice quizzes.
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-3">
              <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">Official Assessments</h3>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
                Timed official exams, attempt limits, submission tracking, and controlled feedback release.
              </p>
            </div>
          </div>
        </div>
      </ResponsiveContainer>

      {/* 5. HOW AUTOQUIZ PRO WORKS */}
      <ResponsiveContainer>
        <div className="bg-indigo-900 text-white rounded-2xl p-8 sm:p-12 space-y-8">
          <SectionHeading
            eyebrow="Workflow Sequence"
            title="How AutoQuiz Pro Works"
            subtitle="A seamless journey from institutional onboarding to campus-wide AI teaching."
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-indigo-100 text-xs sm:text-sm">
            <div className="p-4 rounded-xl bg-indigo-800/60 border border-indigo-700/50 space-y-2">
              <div className="font-bold text-white">1. Onboarding &amp; Approval</div>
              <p>University submits application; Super Admin reviews and provisions institutional tenant.</p>
            </div>
            <div className="p-4 rounded-xl bg-indigo-800/60 border border-indigo-700/50 space-y-2">
              <div className="font-bold text-white">2. Faculty &amp; Modules</div>
              <p>University Admin sets up departments and invites teachers via secure codes. Teachers organize materials.</p>
            </div>
            <div className="p-4 rounded-xl bg-indigo-800/60 border border-indigo-700/50 space-y-2">
              <div className="font-bold text-white">3. Learning &amp; Exams</div>
              <p>Students practice through mastery modules and complete timed official assessments.</p>
            </div>
          </div>
        </div>
      </ResponsiveContainer>

      {/* 6. BUILT FOR EVERY ACADEMIC ROLE */}
      <ResponsiveContainer>
        <div className="space-y-12">
          <SectionHeading
            centered
            eyebrow="Role-Based Portals"
            title="Built for Every Academic Role"
            subtitle="Dedicated workspaces tailored to the exact responsibilities of each user."
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                role: 'super_admin' as UserRole,
                title: 'Super Admin',
                desc: 'Platform governance, university approvals, subscription tiers, and global AI settings.',
              },
              {
                role: 'university_admin' as UserRole,
                title: 'University Admin',
                desc: 'Departments, programs, courses, faculty invitations, and student roster management.',
              },
              {
                role: 'teacher' as UserRole,
                title: 'Teacher / Faculty',
                desc: 'Course materials, AI question generation, module management, and grading.',
              },
              {
                role: 'student' as UserRole,
                title: 'Student',
                desc: 'Study Hub, AI Tutor, flashcards, practice quizzes, and official exams.',
              },
            ].map((item) => (
              <div key={item.role} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-slate-100">{item.title}</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </ResponsiveContainer>

      {/* 7. AI-POWERED LEARNING EXPERIENCE */}
      <ResponsiveContainer>
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 sm:p-12 space-y-8">
          <SectionHeading
            eyebrow="Intelligent Assistance"
            title="AI-Powered Learning Experience"
            subtitle="Leverage Gemini models to accelerate assessment creation and deepen student comprehension."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-3">
              <h4 className="font-bold text-[#0F172A] dark:text-slate-100">For Teachers</h4>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
                Generate rigorous question sets tailored to course learning outcomes, configure difficulty and Bloom's taxonomy levels, and edit items prior to publishing.
              </p>
            </div>
            <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-3">
              <h4 className="font-bold text-[#0F172A] dark:text-slate-100">For Students</h4>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
                Instantly generate grounded study notes from shared materials, query the Ask AI Tutor for step-by-step guidance, and revise with flashcards.
              </p>
            </div>
          </div>
        </div>
      </ResponsiveContainer>

      {/* 8. SUBSCRIPTION PLANS PREVIEW */}
      <ResponsiveContainer>
        <div className="space-y-12">
          <SectionHeading
            centered
            eyebrow="Subscription Tiers"
            title="Subscription Plans Preview"
            subtitle="Scalable pricing options designed for every institutional requirement."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
            {plans.map((plan) => (
              <div key={plan.id} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-6 sm:p-7 flex flex-col justify-between space-y-6 shadow-xs">
                <div className="space-y-4">
                  <h3 className="text-lg font-bold text-[#0F172A] dark:text-slate-100">{plan.name}</h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">{plan.summary}</p>
                  <div className="text-2xl font-extrabold text-[#0F172A] dark:text-slate-100">
                    {plan.isCustom ? (
                      <>
                        Custom <span className="text-xs font-normal text-[#64748B] dark:text-slate-400">USD / tailored quote</span>
                      </>
                    ) : (
                      <>
                        ${plan.priceAmount.toLocaleString()} <span className="text-xs font-normal text-[#64748B] dark:text-slate-400">USD {plan.cadenceLabel}</span>
                      </>
                    )}
                  </div>
                  <p className="text-[11px] font-mono text-[#475569] dark:text-slate-300">
                    {plan.isCustom
                      ? `${plan.maxTeachers}+ faculty · ${plan.maxStudents.toLocaleString()}+ students · ${plan.dailyAiRunsLimit.toLocaleString()}+ AI runs/day`
                      : `Up to ${plan.maxTeachers} faculty · ${plan.maxStudents.toLocaleString()} students · ${
                          plan.dailyAiRunsLimit > 0 ? `${plan.dailyAiRunsLimit.toLocaleString()} AI runs/day` : 'No AI tools'
                        }`}
                  </p>
                </div>
                <PrimaryButton fullWidth onClick={() => onNavigate('apply')}>
                  {plan.isCustom ? 'Request Custom Plan' : 'Apply for Plan'}
                </PrimaryButton>
              </div>
            ))}
          </div>
        </div>
      </ResponsiveContainer>

      {/* 9. FINAL CTA */}
      <ResponsiveContainer>
        <div className="bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white rounded-2xl p-10 sm:p-16 text-center space-y-6">
          <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight [text-wrap:balance]">
            Bring Your University's Academic Experience Together.
          </h2>
          <p className="text-sm sm:text-base text-slate-300 max-w-2xl mx-auto leading-relaxed">
            Explore a connected platform for university administration, AI-assisted assessment creation and student learning.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
            <PrimaryButton onClick={() => onNavigate('apply')}>Apply for Registration</PrimaryButton>
            <SecondaryButton onClick={() => onNavigate('contact')}>Contact Us</SecondaryButton>
          </div>
        </div>
      </ResponsiveContainer>
    </div>
  );
}
