import React from 'react';
import { CheckCircle2, XCircle, HelpCircle, ArrowRight } from 'lucide-react';
import { ResponsiveContainer, SectionHeading, PrimaryButton, SecondaryButton } from '../PublicUI';

interface PricingPageProps {
  onNavigate: (route: string) => void;
}

export function PricingPage({ onNavigate }: PricingPageProps) {
  const comparisonRows: Array<{
    feature: string;
    p1: boolean | string;
    p2: boolean | string;
    p3: boolean | string;
    p4: boolean | string;
  }> = [
    { feature: 'Included Faculty & Student Seats', p1: '25 / 500', p2: '75 / 2,000', p3: '250 / 5,000', p4: '500+ / 15,000+' },
    { feature: 'Daily AI Generation & Tutor Allowance', p1: '—', p2: '1,200 / day', p3: '2,500 / day', p4: '10,000+ / day' },
    { feature: 'University Onboarding & Administration', p1: true, p2: true, p3: true, p4: true },
    { feature: 'Departments, Programs & Courses', p1: true, p2: true, p3: true, p4: true },
    { feature: 'Teacher & Student Roster Management', p1: true, p2: true, p3: true, p4: true },
    { feature: 'Institutional Dashboards & Reports', p1: true, p2: true, p3: true, p4: true },
    { feature: 'Central Shared Lecture Materials Repository', p1: false, p2: true, p3: true, p4: true },
    { feature: 'Student Course & Module Learning Workspace', p1: false, p2: true, p3: true, p4: true },
    { feature: 'Sequential 75% Mastery Module Unlocking', p1: false, p2: true, p3: true, p4: true },
    { feature: 'AI-Generated Summaries & Study Notes', p1: false, p2: true, p3: true, p4: true },
    { feature: 'Study Note PDF Downloads', p1: false, p2: true, p3: true, p4: true },
    { feature: 'Module-Wise Flashcards & Ask AI Tutor', p1: false, p2: true, p3: true, p4: true },
    { feature: 'Unlimited Retakeable Self-Practice Quizzes', p1: false, p2: true, p3: true, p4: true },
    { feature: 'Teacher AI Assessment & Question Generation', p1: false, p2: false, p3: true, p4: true },
    { feature: 'Gemini-Powered MCQ, Short-Answer & Coding', p1: false, p2: false, p3: true, p4: true },
    { feature: 'Question Bank & Assessment Authoring Suite', p1: false, p2: false, p3: true, p4: true },
    { feature: 'Custom Seat Limits, AI Quotas & SLA', p1: false, p2: false, p3: false, p4: true },
  ];

  const faqs = [
    {
      q: 'What does "AI runs per day" mean?',
      a: '1 AI run equals 1 successful Gemini API generation across your university per day (UTC): generating a batch of teacher exam questions, student study notes, flashcards, or an Ask AI Tutor reply. Reading saved notes, downloading PDFs/Word docs, and taking manual quizzes use 0 AI runs.',
    },
    {
      q: 'What happens if our faculty, students, or AI usage grow beyond our plan?',
      a: 'Each tier enforces fair seat caps and daily AI allowances. At 80% capacity your University Admin sees an upgrade prompt, and you can upgrade tiers or request a Custom Enterprise plan with tailored seat and AI quotas.',
    },
    {
      q: 'How do standard plans and Custom Enterprise billing work?',
      a: 'Standard institutional plans are priced in USD ($99/mo, $199/sem, $499/yr). Larger campuses can choose Custom Enterprise for negotiated seat limits, higher daily AI runs, and custom Stripe or invoice settlement.',
    },
    {
      q: 'What is the difference between practice and official assessments?',
      a: 'Self-practice quizzes in the Student Study Hub support unlimited retakes and mastery unlocking. Official assessments are teacher-assigned, timed exams governed by strict attempt and grading policies.',
    },
  ];

  return (
    <div className="space-y-20 py-12">
      {/* Hero Section */}
      <ResponsiveContainer>
        <div className="max-w-3xl space-y-6">
          <SectionHeading
            eyebrow="Institutional Pricing"
            title="Flexible Subscription Plans for Higher Education"
            subtitle="Choose the tier that matches your university scale. All plans provide dedicated multi-tenant isolation and role-based academic administration."
          />
          <p className="text-xs sm:text-sm text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/45 border border-amber-200 dark:border-amber-800/70 p-3 rounded-lg">
            <strong>Important Notice:</strong> Subscriptions are billed in USD ($) to approved universities as institutional licenses with included seat and AI usage caps—not individual student accounts.
          </p>
        </div>
      </ResponsiveContainer>

      {/* Pricing Cards */}
      <ResponsiveContainer>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
          {/* Plan 1 */}
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 flex flex-col justify-between space-y-6 shadow-xs">
            <div className="space-y-4">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400">Plan 1</span>
                <h3 className="text-xl font-extrabold text-[#0F172A] dark:text-slate-100 mt-1">University Management</h3>
                <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">For institutions digitizing core academic structures and administrative records.</p>
              </div>
              <div className="pt-2 pb-4 border-b border-[#E2E8F0] dark:border-slate-800">
                <span className="text-3xl font-extrabold text-[#0F172A] dark:text-slate-100">$99</span>
                <span className="text-xs text-[#64748B] dark:text-slate-400 ml-1.5">USD / month</span>
              </div>
              <div className="space-y-2.5 text-xs text-[#64748B] dark:text-slate-400">
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>Up to 25 faculty &amp; 500 student seats</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>University onboarding &amp; administration</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>Department &amp; program management</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>Course management</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>Teacher &amp; student management</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>Academic structure &amp; dashboards</span></div>
                <div className="flex items-center gap-2 text-slate-400"><XCircle className="w-4 h-4 shrink-0" /><span className="line-through">Student Self-Practice &amp; Study Hub</span></div>
                <div className="flex items-center gap-2 text-slate-400"><XCircle className="w-4 h-4 shrink-0" /><span className="line-through">Teacher AI Assessment &amp; Exam Suite</span></div>
              </div>
            </div>
            <PrimaryButton fullWidth onClick={() => onNavigate('apply')}>Apply for Registration</PrimaryButton>
          </div>

          {/* Plan 2 */}
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 flex flex-col justify-between space-y-6 shadow-xs">
            <div className="space-y-4">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#4F46E5] dark:text-indigo-400">Plan 2</span>
                <h3 className="text-xl font-extrabold text-[#0F172A] dark:text-slate-100 mt-1">University + Student Study Hub</h3>
                <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">For institutions boosting student mastery, revision resources, and study engagement.</p>
              </div>
              <div className="pt-2 pb-4 border-b border-[#E2E8F0] dark:border-slate-800">
                <span className="text-3xl font-extrabold text-[#0F172A] dark:text-slate-100">$199</span>
                <span className="text-xs text-[#64748B] dark:text-slate-400 ml-1.5">USD / semester</span>
              </div>
              <div className="space-y-2.5 text-xs text-[#64748B] dark:text-slate-400">
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>Up to 75 faculty, 2,000 students · 1,200 AI runs/day</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>Everything in University Management</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>Central shared Lecture Materials</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>Student Course &amp; Module Learning</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>Sequential 75% mastery unlocking</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>AI summaries, notes &amp; PDF downloads</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>Flashcards &amp; Ask AI Tutor</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" /><span>Unlimited retakeable practice quizzes</span></div>
                <div className="flex items-center gap-2 text-slate-400"><XCircle className="w-4 h-4 shrink-0" /><span className="line-through">Teacher AI Assessment &amp; Exam Suite</span></div>
              </div>
            </div>
            <PrimaryButton fullWidth onClick={() => onNavigate('apply')}>Apply for Registration</PrimaryButton>
          </div>

          {/* Plan 3 (Highlighted) */}
          <div className="bg-indigo-900 text-white border-2 border-[#4F46E5] rounded-2xl p-8 flex flex-col justify-between space-y-6 shadow-md relative">
            <div className="absolute -top-3 right-6 bg-[#4F46E5] text-white text-[10px] font-bold uppercase tracking-wider px-3 py-1 rounded-full">
              Most Comprehensive
            </div>
            <div className="space-y-4">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-indigo-300">Plan 3</span>
                <h3 className="text-xl font-extrabold text-white mt-1">All-Inclusive University</h3>
                <p className="text-xs text-indigo-200 mt-1">For universities deploying campus-wide AI teaching, assessment authoring, and learning.</p>
              </div>
              <div className="pt-2 pb-4 border-b border-indigo-800">
                <span className="text-3xl font-extrabold text-white">$499</span>
                <span className="text-xs text-indigo-200 ml-1.5">USD / year</span>
              </div>
              <div className="space-y-2.5 text-xs text-indigo-100">
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /><span>Up to 250 faculty, 5,000 students · 2,500 AI runs/day</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /><span>Everything in University Management</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /><span>Complete Student Self-Practice &amp; Study Hub</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /><span>Teacher AI Assessment &amp; Exam Suite</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /><span>Gemini-powered question generation</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /><span>Question Bank &amp; assessment authoring workflow</span></div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('apply')}
              className="w-full py-2.5 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            >
              Apply for Registration
            </button>
          </div>

          {/* Plan 4 (Custom Enterprise) */}
          <div className="bg-slate-900 text-white border border-slate-700 rounded-2xl p-8 flex flex-col justify-between space-y-6 shadow-xs">
            <div className="space-y-4">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">Custom Plan</span>
                <h3 className="text-xl font-extrabold text-white mt-1">Custom Enterprise</h3>
                <p className="text-xs text-slate-300 mt-1">Tailored faculty/student seat pools, custom daily AI allowances, and dedicated SLA.</p>
              </div>
              <div className="pt-2 pb-4 border-b border-slate-700">
                <span className="text-3xl font-extrabold text-white">Custom</span>
                <span className="text-xs text-slate-300 ml-1.5">USD / tailored quote</span>
              </div>
              <div className="space-y-2.5 text-xs text-slate-200">
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /><span>500+ faculty &amp; 15,000+ student seats</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /><span>10,000+ daily AI runs (configurable)</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /><span>Full Management, Study Hub &amp; AI Exam Suite</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /><span>Custom Stripe billing &amp; SLA guarantees</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /><span>Priority institutional onboarding</span></div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('apply')}
              className="w-full py-2.5 text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors cursor-pointer"
            >
              Request Custom Plan
            </button>
          </div>
        </div>
      </ResponsiveContainer>

      {/* Feature Comparison Table */}
      <ResponsiveContainer>
        <div className="space-y-8 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 shadow-xs">
          <SectionHeading
            eyebrow="Detailed Breakdown"
            title="Feature Comparison Matrix"
            subtitle="Compare included capabilities across all three institutional subscription tiers."
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-[#E2E8F0] dark:border-slate-800 text-[#0F172A] dark:text-slate-100">
                <tr>
                  <th className="py-3 px-4 font-semibold">Capability / Feature</th>
                  <th className="py-3 px-4 font-semibold text-center">Plan 1: Management</th>
                  <th className="py-3 px-4 font-semibold text-center">Plan 2: Study Hub</th>
                  <th className="py-3 px-4 font-semibold text-center text-[#4F46E5] dark:text-indigo-400">Plan 3: All-Inclusive</th>
                  <th className="py-3 px-4 font-semibold text-center text-emerald-700 dark:text-emerald-400">Plan 4: Custom</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {comparisonRows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/50">
                    <td className="py-3 px-4 font-medium text-[#0F172A] dark:text-slate-100">{row.feature}</td>
                    <td className="py-3 px-4 text-center font-mono text-xs text-[#0F172A] dark:text-slate-100">
                      {typeof row.p1 === 'boolean' ? (
                        row.p1 ? <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mx-auto" /> : <XCircle className="w-4 h-4 text-slate-300 mx-auto" />
                      ) : (
                        row.p1
                      )}
                    </td>
                    <td className="py-3 px-4 text-center font-mono text-xs text-[#0F172A] dark:text-slate-100">
                      {typeof row.p2 === 'boolean' ? (
                        row.p2 ? <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mx-auto" /> : <XCircle className="w-4 h-4 text-slate-300 mx-auto" />
                      ) : (
                        row.p2
                      )}
                    </td>
                    <td className="py-3 px-4 text-center font-mono text-xs font-semibold text-[#4F46E5] dark:text-indigo-400">
                      {typeof row.p3 === 'boolean' ? (
                        row.p3 ? <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mx-auto" /> : <XCircle className="w-4 h-4 text-slate-300 mx-auto" />
                      ) : (
                        row.p3
                      )}
                    </td>
                    <td className="py-3 px-4 text-center font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      {typeof row.p4 === 'boolean' ? (
                        row.p4 ? <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mx-auto" /> : <XCircle className="w-4 h-4 text-slate-300 mx-auto" />
                      ) : (
                        row.p4
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </ResponsiveContainer>

      {/* FAQs */}
      <ResponsiveContainer>
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 sm:p-12 space-y-6 shadow-xs">
          <SectionHeading
            eyebrow="Help &amp; Guidance"
            title="Frequently Asked Questions"
            subtitle="Answers to common institutional inquiries regarding pricing, billing, and tier entitlements."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4">
            {faqs.map((f, idx) => (
              <div key={idx} className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-2">
                <div className="font-bold text-[#0F172A] dark:text-slate-100 flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400 shrink-0" />
                  <span>{f.q}</span>
                </div>
                <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">{f.a}</p>
              </div>
            ))}
          </div>
        </div>
      </ResponsiveContainer>
    </div>
  );
}
