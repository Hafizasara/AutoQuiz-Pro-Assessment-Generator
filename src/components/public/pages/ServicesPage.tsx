import React from 'react';
import { ResponsiveContainer, SectionHeading, PrimaryButton } from '../PublicUI';

interface ServicesPageProps {
  onNavigate: (route: string) => void;
}

export function ServicesPage({ onNavigate }: ServicesPageProps) {
  const services = [
    {
      title: '1. University Management',
      subtitle: 'Institutional Governance & Tenancy',
      description: 'University onboarding and approval, institutional profiles, departments and programs, course and academic session management, teacher invitations with hashed secure codes, student applications and account provisioning, CSV student imports, institutional reports, and subscription monitoring.',
    },
    {
      title: '2. AI Assessment Generation',
      subtitle: 'Intelligent Faculty Authoring',
      description: 'Gemini-powered question generation workflow: teacher selects an assigned course and requirements, Gemini assists in generating items, teacher reviews and edits the output, saves questions, creates assessments, and exports documents with MCQ, short-answer, and coding formats.',
    },
    {
      title: '3. Lecture Materials and Module Management',
      subtitle: 'Organized Educational Repositories',
      description: 'Central lecture materials repository supporting PDF, Word, text, and PowerPoint files with private vs shared visibility settings, course/module associations, ordered module creation, publishing controls, and secure downloads.',
    },
    {
      title: '4. Student Learning Hub',
      subtitle: 'Comprehensive Study Workspace',
      description: 'Course and module workspace featuring structured lecture content, AI-generated summaries, personal study notes, downloadable PDF content, Ask AI Tutor, teacher-approved flashcards, private student flashcards, and module learning history.',
    },
    {
      title: '5. Self-Practice and Mastery Learning',
      subtitle: '75% Mastery Progression',
      description: 'Module-specific practice quizzes with unlimited retakes, exposure tracking, score and explanation feedback, default 75% mastery threshold, sequential module unlocking, and sticky unlocks once mastery has been achieved.',
    },
    {
      title: '6. Official Assessment Management',
      subtitle: 'Secure Graded Examinations',
      description: 'Teacher-created official assessments with configurable duration and availability, attempt policies, timed assessment interface, autosave and connection recovery, focus mode proctoring deterrents, submission handling, and controlled results release.',
    },
    {
      title: '7. Academic Analytics and Reporting',
      subtitle: 'Data-Driven Insights',
      description: 'Institutional activity monitoring, course and assessment statistics, teacher AI usage tracking, student learning progress, module mastery analytics, practice quiz performance, and exportable reports.',
    },
    {
      title: '8. Subscription and Platform Administration',
      subtitle: 'Flexible Commercial Tiers',
      description: 'Three distinct paid subscription tiers (University Management, Management + Study Hub, and All-Inclusive Suite), feature entitlements, payment-backed subscription activation, invoice ledgers, and Super Admin oversight.',
    },
  ];

  return (
    <div className="space-y-16 py-12">
      <ResponsiveContainer>
        <div className="space-y-12">
          <SectionHeading
            centered
            eyebrow="Platform Capabilities"
            title="Comprehensive Services &amp; Features"
            subtitle="Explore the eight core service pillars powering AutoQuiz Pro."
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {services.map((s, idx) => (
              <div key={idx} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 space-y-3 shadow-xs">
                <div className="text-xs font-bold text-[#4F46E5] dark:text-indigo-400 uppercase tracking-wider">{s.subtitle}</div>
                <h3 className="text-lg font-extrabold text-[#0F172A] dark:text-slate-100">{s.title}</h3>
                <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">{s.description}</p>
              </div>
            ))}
          </div>

          <div className="bg-[#0F172A] dark:bg-slate-800 dark:border dark:border-slate-700 text-white rounded-2xl p-10 text-center space-y-4">
            <h3 className="text-xl sm:text-2xl font-bold">Ready to Explore AutoQuiz Pro?</h3>
            <p className="text-xs sm:text-sm text-slate-300 max-w-xl mx-auto">
              Get started by applying for registration or contacting our team for institutional demonstrations.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <PrimaryButton onClick={() => onNavigate('apply')}>Apply for Registration</PrimaryButton>
            </div>
          </div>
        </div>
      </ResponsiveContainer>
    </div>
  );
}
