import React from 'react';
import { ResponsiveContainer, SectionHeading, PrimaryButton } from '../PublicUI';
import { AstcPartnerLogo, PtutPartnerLogo } from '../../BrandAssets';

interface AboutPageProps {
  onNavigate: (route: string) => void;
}

export function AboutPage({ onNavigate }: AboutPageProps) {
  return (
    <div className="space-y-20 py-12">
      {/* Hero */}
      <ResponsiveContainer>
        <div className="max-w-3xl space-y-6">
          <SectionHeading
            eyebrow="About AutoQuiz Pro"
            title="Transforming Academic Management and Learning Through Technology"
            subtitle="AutoQuiz Pro brings university administration, AI-assisted assessment workflows, and student learning tools together in one integrated digital platform."
          />
          <div className="pt-2">
            <PrimaryButton onClick={() => onNavigate('contact')}>Contact Our Team</PrimaryButton>
          </div>
        </div>
      </ResponsiveContainer>

      {/* Who We Are */}
      <ResponsiveContainer>
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 sm:p-12 space-y-6">
          <SectionHeading
            eyebrow="Identity &amp; Purpose"
            title="Who We Are"
            subtitle="AutoQuiz Pro is a multi-tenant university management and AI-powered education platform designed to support institutions, teachers, and students through connected digital workflows."
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 text-xs sm:text-sm text-[#64748B] dark:text-slate-400">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
              <strong className="text-[#0F172A] dark:text-slate-100 block mb-1">Academic Administration</strong>
              Streamlining department creation, faculty assignments, and enrollment records.
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
              <strong className="text-[#0F172A] dark:text-slate-100 block mb-1">AI-Assisted Assessment</strong>
              Empowering educators with intelligent question generation and structured banks.
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800">
              <strong className="text-[#0F172A] dark:text-slate-100 block mb-1">Student Mastery Hub</strong>
              Guiding learners with sequential mastery progression and practice tools.
            </div>
          </div>
        </div>
      </ResponsiveContainer>

      {/* Mission & Vision */}
      <ResponsiveContainer>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 space-y-4">
            <SectionHeading eyebrow="Our Purpose" title="Our Mission" />
            <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
              To make academic management and learning more organized, accessible, and technology-enabled for higher education institutions worldwide.
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 space-y-4">
            <SectionHeading eyebrow="Future Outlook" title="Our Vision" />
            <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400 leading-relaxed">
              A connected academic ecosystem where university operations, teaching workflows, assessments, and student learning operate seamlessly through a unified digital platform.
            </p>
          </div>
        </div>
      </ResponsiveContainer>

      {/* What Makes Our Approach Different */}
      <ResponsiveContainer>
        <div className="space-y-8">
          <SectionHeading
            centered
            eyebrow="Distinction"
            title="What Makes Our Approach Different?"
            subtitle="Engineered specifically for the rigorous demands of higher education."
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-2">
              <h4 className="font-bold text-[#0F172A] dark:text-slate-100">Tenant Isolation</h4>
              <p className="text-xs text-[#64748B] dark:text-slate-400">Strict data boundaries and role-based access control across all institutions.</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-2">
              <h4 className="font-bold text-[#0F172A] dark:text-slate-100">Practice vs Official Separation</h4>
              <p className="text-xs text-[#64748B] dark:text-slate-400">Distinct workflows for unlimited self-practice and official graded exams.</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-6 space-y-2">
              <h4 className="font-bold text-[#0F172A] dark:text-slate-100">Subscription Entitlements</h4>
              <p className="text-xs text-[#64748B] dark:text-slate-400">Feature sets automatically adjust according to the active institutional tier.</p>
            </div>
          </div>
        </div>
      </ResponsiveContainer>

      {/* Who We Serve */}
      <ResponsiveContainer>
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 sm:p-12 space-y-8">
          <SectionHeading
            eyebrow="Audience"
            title="Who We Serve"
            subtitle="Tailored value for every participant in the academic community."
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-2">
              <h4 className="font-bold text-[#0F172A] dark:text-slate-100">Universities</h4>
              <p className="text-xs text-[#64748B] dark:text-slate-400">Scalable multi-tenant SaaS infrastructure with audit logs and reporting.</p>
            </div>
            <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-2">
              <h4 className="font-bold text-[#0F172A] dark:text-slate-100">Administrators</h4>
              <p className="text-xs text-[#64748B] dark:text-slate-400">Effortless roster management, department structures, and faculty provisioning.</p>
            </div>
            <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-2">
              <h4 className="font-bold text-[#0F172A] dark:text-slate-100">Teachers</h4>
              <p className="text-xs text-[#64748B] dark:text-slate-400">AI-assisted question authoring, lecture material repository, and grading tools.</p>
            </div>
            <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-2">
              <h4 className="font-bold text-[#0F172A] dark:text-slate-100">Students</h4>
              <p className="text-xs text-[#64748B] dark:text-slate-400">Structured study materials, AI summaries, flashcards, and mastery quizzes.</p>
            </div>
          </div>
        </div>
      </ResponsiveContainer>

      {/* Academic Technology Approach & Partners */}
      <ResponsiveContainer>
        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 sm:p-12 flex flex-col lg:flex-row items-center justify-between gap-8">
          <div className="space-y-3 max-w-xl">
            <SectionHeading
              eyebrow="Institutional Collaboration"
              title="Academic Support and Institutional Branding"
              subtitle="Developed with foundational academic engineering leadership to ensure alignment with real-world university standards."
            />
          </div>
          <div className="flex flex-wrap items-center gap-6 shrink-0">
            <AstcPartnerLogo />
            <PtutPartnerLogo />
          </div>
        </div>
      </ResponsiveContainer>
    </div>
  );
}
