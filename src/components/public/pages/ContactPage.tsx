import React, { useState } from 'react';
import { Mail, Send, HelpCircle, Building } from 'lucide-react';
import { ResponsiveContainer, SectionHeading, PrimaryButton } from '../PublicUI';

export function ContactPage() {
  const [form, setForm] = useState({ name: '', email: '', message: '' });
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    id: string;
    email: string;
    emailStatus?: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    const trimmedName = form.name.trim();
    const trimmedEmail = form.email.trim();
    const trimmedMessage = form.message.trim();
    if (trimmedName.length < 2 || !trimmedEmail.includes('@') || trimmedMessage.length < 5) {
      setErrorMsg('Please enter your full name, a valid institutional email, and a message (at least 5 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          message: trimmedMessage,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || 'Could not submit your inquiry. Please verify your entries and try again.');
        return;
      }
      setReceipt({
        id: data.inquiry?.id || `INQ-${Date.now().toString(36).toUpperCase()}`,
        email: trimmedEmail,
        emailStatus: data.emailDispatch?.status,
      });
    } catch {
      setErrorMsg('Network error while sending your message. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const faqs = [
    {
      q: 'How do universities apply for onboarding?',
      a: 'Universities can submit an onboarding request through our Apply for Registration page, specifying their charter details and requested subscription plan.',
    },
    {
      q: 'How are teachers provisioned?',
      a: 'University Admins generate secure one-time invitation codes (1h, 5h, or 24h expiry) sent via email. Teachers redeem these codes to activate their secure accounts.',
    },
    {
      q: 'What is the difference between practice and official assessments?',
      a: 'Practice quizzes provide unlimited retakes for student self-study and mastery unlocking. Official assessments are timed, teacher-assigned exams governed by strict attempt policies.',
    },
  ];

  return (
    <div className="space-y-16 py-12">
      {/* Hero */}
      <ResponsiveContainer>
        <div className="max-w-3xl space-y-4">
          <SectionHeading
            eyebrow="Contact Us"
            title="Let's Connect"
            subtitle="Have questions about university onboarding, platform services, subscriptions or registration? Contact us and let us know how we can assist."
          />
        </div>
      </ResponsiveContainer>

      {/* Form & Info Grid */}
      <ResponsiveContainer>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 shadow-xs space-y-6">
            <h3 className="text-lg font-bold text-[#0F172A] dark:text-slate-100">Send Us a Message</h3>

            {receipt ? (
              <div className="p-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs sm:text-sm text-emerald-900 dark:text-emerald-200 space-y-3">
                <div className="font-bold">Message Received Successfully!</div>
                <p>
                  Reference ID <span className="font-mono font-semibold">{receipt.id}</span> has been logged for{' '}
                  <span className="font-semibold">{receipt.email}</span>
                  {receipt.emailStatus ? ` (${receipt.emailStatus === 'sent' ? 'inbox alert dispatched' : 'queued for support desk review'})` : ''}.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setReceipt(null);
                    setErrorMsg(null);
                    setForm({ name: '', email: '', message: '' });
                  }}
                  className="inline-flex items-center px-3.5 py-2 text-xs font-semibold rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/50 cursor-pointer"
                >
                  Send Another Message
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {errorMsg && (
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-xs text-red-800 dark:text-red-300">
                    {errorMsg}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Your Full Name</label>
                  <input
                    required
                    maxLength={120}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Dr. Registrar / Faculty Member"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Institutional Email</label>
                  <input
                    required
                    type="email"
                    maxLength={160}
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="registrar@university.edu.pk"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Message</label>
                  <textarea
                    required
                    rows={4}
                    maxLength={2500}
                    value={form.message}
                    onChange={(e) => setForm({ ...form, message: e.target.value })}
                    placeholder="Describe your inquiry..."
                    className="w-full p-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
                  />
                </div>
                <PrimaryButton fullWidth type="submit" disabled={submitting}>
                  <Send className="w-4 h-4" />
                  <span>{submitting ? 'Sending Message...' : 'Send Message'}</span>
                </PrimaryButton>
              </form>
            )}
          </div>

          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 flex items-center justify-center text-[#4F46E5] dark:text-indigo-400">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-[#0F172A] dark:text-slate-100">Official Inquiries</h4>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">autoquizproaigenerator2026@gmail.com</p>
                </div>
              </div>
              <div className="flex items-center gap-3 pt-2 border-t border-[#E2E8F0] dark:border-slate-800">
                <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 flex items-center justify-center text-[#4F46E5] dark:text-indigo-400">
                  <Building className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-[#0F172A] dark:text-slate-100">Platform Operations</h4>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">Multi-Tenant SaaS Infrastructure</p>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-4">
              <h4 className="font-bold text-[#0F172A] dark:text-slate-100 flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400" />
                <span>Frequently Asked Questions</span>
              </h4>
              <div className="space-y-3 pt-2">
                {faqs.map((f, idx) => (
                  <div key={idx} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-[#E2E8F0] dark:border-slate-800 space-y-1">
                    <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100">{f.q}</div>
                    <div className="text-[11px] text-[#64748B] dark:text-slate-400 leading-relaxed">{f.a}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </ResponsiveContainer>
    </div>
  );
}
