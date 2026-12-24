import React, { useRef, useState } from 'react';
import { AlertTriangle, FileText, Search } from 'lucide-react';
import { type PlanId, type PlatformSettings, type University } from '../../../types';
import { ResponsiveContainer, SectionHeading, PrimaryButton } from '../PublicUI';
import { scanUploadedFileBuffer } from '../../../utils/uploadSecurity';

interface ApplyPageProps {
  universities: University[];
  platformSettings?: PlatformSettings;
  onSubmitApplicantIntake: (payload: {
    fullName: string;
    email: string;
    roleRequested: 'student' | 'teacher';
    universityId: string;
    departmentName: string;
    academicCode: string;
    statement: string;
  }) => Promise<{ id: string; status: string }>;
  onSubmitUniversityApplication: (payload: {
    universityName: string;
    officialEmail: string;
    website: string;
    location: string;
    contactName: string;
    proposedDomain: string;
    evidenceSummary: string;
    requestedPlan: PlanId;
    charterPdfUrl?: string;
    charterPdfName?: string;
    charterPdfSize?: number;
  }) => Promise<{ id: string; status: string }>;
}

export function ApplyPage({
  universities,
  platformSettings,
  onSubmitApplicantIntake,
  onSubmitUniversityApplication,
}: ApplyPageProps) {
  const [applyTab, setApplyTab] = useState<'applicant' | 'university' | 'status'>('applicant');
  const [applicantForm, setApplicantForm] = useState({
    fullName: '',
    email: '',
    roleRequested: 'student' as 'student' | 'teacher',
    universityId: universities[0]?.id || '',
    departmentName: 'Computer Science & AI',
    academicCode: '',
    statement: '',
  });
  const [uniForm, setUniForm] = useState({
    universityName: '',
    officialEmail: '',
    website: '',
    location: '',
    contactName: '',
    proposedDomain: '',
    evidenceSummary: '',
    requestedPlan: 'plan_study_hub' as PlanId,
  });
  const [charterFileMeta, setCharterFileMeta] = useState<{
    url?: string;
    name?: string;
    size?: number;
  }>({});

  const handleCharterFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setCharterFileMeta({});
      return;
    }
    if (file.type !== 'application/pdf') {
      setSubmitError('Only PDF files are accepted for charter/verification letter attachments.');
      e.target.value = '';
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setSubmitError('PDF file size exceeds 20MB maximum limit.');
      e.target.value = '';
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const scan = scanUploadedFileBuffer({
      fileName: file.name,
      mimeType: file.type,
      bytes,
      kind: 'pdf',
    });
    if (!scan.ok) {
      setSubmitError(scan.summary);
      setCharterFileMeta({});
      e.target.value = '';
      return;
    }
    setSubmitError(null);
    const reader = new FileReader();
    reader.onload = () => {
      setCharterFileMeta({
        url: reader.result as string,
        name: file.name,
        size: file.size,
      });
    };
    reader.onerror = () => {
      setSubmitError('Could not read uploaded PDF file.');
    };
    reader.readAsDataURL(file);
  };

  const [submitFeedback, setSubmitFeedback] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitRef = useRef(false);

  const [statusEmail, setStatusEmail] = useState('');
  const [statusResults, setStatusResults] = useState<
    { id: string; kind: string; status: string; createdAt: string; universityName?: string; fullName?: string }[]
  >([]);
  const [statusChecked, setStatusChecked] = useState(false);

  const isOnboardingOpen = platformSettings ? Boolean(platformSettings.openUniversityApplications) : true;
  const closedBannerMessage =
    platformSettings?.universityOnboardingClosedMessage?.trim() ||
    'University onboarding is temporarily closed. Applications are not being accepted at this time.';

  const handleApplicantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitRef.current || isSubmitting) return;
    setSubmitError(null);
    setSubmitFeedback(null);
    if (!applicantForm.fullName.trim() || !applicantForm.email.includes('@')) {
      setSubmitError('Please provide your full name and a valid email address.');
      return;
    }
    submitRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await onSubmitApplicantIntake(applicantForm);
      setSubmitFeedback(
        `Application ${res.id} submitted with status "${res.status}". Your University Admin will verify your enrollment or faculty assignment before granting portal access.`
      );
      setApplicantForm((prev) => ({ ...prev, fullName: '', email: '', academicCode: '', statement: '' }));
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit application.');
    } finally {
      submitRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleUniversitySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitRef.current || isSubmitting) return;
    setSubmitError(null);
    setSubmitFeedback(null);
    if (!isOnboardingOpen) {
      setSubmitError(closedBannerMessage);
      return;
    }
    if (!uniForm.universityName.trim() || !uniForm.officialEmail.includes('@') || !uniForm.contactName.trim()) {
      setSubmitError('Please provide university name, official email, and primary contact person.');
      return;
    }
    submitRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await onSubmitUniversityApplication({
        ...uniForm,
        charterPdfUrl: charterFileMeta.url,
        charterPdfName: charterFileMeta.name,
        charterPdfSize: charterFileMeta.size,
      });
      setSubmitFeedback(
        `Institutional application ${res.id} recorded (${res.status}). Super Admin will review your charter documentation and provision the initial University Admin.`
      );
      setUniForm({
        universityName: '',
        officialEmail: '',
        website: '',
        location: '',
        contactName: '',
        proposedDomain: '',
        evidenceSummary: '',
        requestedPlan: 'plan_study_hub',
      });
      setCharterFileMeta({});
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit university application.');
    } finally {
      submitRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleCheckStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusEmail.trim()) return;
    try {
      const res = await fetch(`/api/public/intake?email=${encodeURIComponent(statusEmail.trim())}`);
      const data = await res.json();
      setStatusResults(Array.isArray(data.records) ? data.records : []);
      setStatusChecked(true);
    } catch {
      setStatusResults([]);
      setStatusChecked(true);
    }
  };

  return (
    <div className="space-y-16 py-12">
      <ResponsiveContainer>
        <div className="max-w-3xl mx-auto space-y-8 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-8 shadow-sm">
          <SectionHeading
            eyebrow="Admissions &amp; Onboarding"
            title="Apply for Registration"
            subtitle="Submit an application for student or faculty enrollment, or request institutional charter onboarding."
          />

          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-800 text-xs font-semibold">
            <button
              type="button"
              onClick={() => { setApplyTab('applicant'); setSubmitFeedback(null); setSubmitError(null); }}
              className={`py-2 px-3 rounded-md cursor-pointer transition-colors ${
                applyTab === 'applicant' ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 shadow-xs' : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              Student / Faculty Apply
            </button>
            <button
              type="button"
              onClick={() => { setApplyTab('university'); setSubmitFeedback(null); setSubmitError(null); }}
              className={`py-2 px-3 rounded-md cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                applyTab === 'university' ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 shadow-xs' : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              <span>University Onboarding</span>
              {!isOnboardingOpen && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80">
                  Closed
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => { setApplyTab('status'); setSubmitFeedback(null); setSubmitError(null); }}
              className={`py-2 px-3 rounded-md cursor-pointer transition-colors ${
                applyTab === 'status' ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 border border-[#E2E8F0] dark:border-slate-800 shadow-xs' : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              Check Status
            </button>
          </div>

          {submitError && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-400">{submitError}</div>
          )}
          {submitFeedback && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-800 dark:text-emerald-300">
              {submitFeedback}
            </div>
          )}

          {applyTab === 'applicant' && (
            <form onSubmit={handleApplicantSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Full Name</label>
                  <input
                    required
                    value={applicantForm.fullName}
                    onChange={(e) => setApplicantForm({ ...applicantForm, fullName: e.target.value })}
                    placeholder="Muhammad Ali"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Institutional Email</label>
                  <input
                    required
                    type="email"
                    value={applicantForm.email}
                    onChange={(e) => setApplicantForm({ ...applicantForm, email: e.target.value })}
                    placeholder="student@university.edu.pk"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Applying As</label>
                  <select
                    value={applicantForm.roleRequested}
                    onChange={(e) => setApplicantForm({ ...applicantForm, roleRequested: e.target.value as 'student' | 'teacher' })}
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900"
                  >
                    <option value="student">Student</option>
                    <option value="teacher">Teacher / Faculty</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Target University</label>
                  <select
                    value={applicantForm.universityId}
                    onChange={(e) => setApplicantForm({ ...applicantForm, universityId: e.target.value })}
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900"
                  >
                    {universities.map((u) => (
                      <option key={u.id} value={u.id}>{u.name} ({u.code})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Department</label>
                  <input
                    value={applicantForm.departmentName}
                    onChange={(e) => setApplicantForm({ ...applicantForm, departmentName: e.target.value })}
                    placeholder="Computer Science & AI"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Roll ID / Academic Code</label>
                  <input
                    value={applicantForm.academicCode}
                    onChange={(e) => setApplicantForm({ ...applicantForm, academicCode: e.target.value })}
                    placeholder="BSCS-2026-042"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Statement / Background</label>
                <textarea
                  rows={3}
                  value={applicantForm.statement}
                  onChange={(e) => setApplicantForm({ ...applicantForm, statement: e.target.value })}
                  placeholder="Reason for application or enrollment details..."
                  className="w-full p-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800"
                />
              </div>

              <PrimaryButton disabled={isSubmitting} type="submit">
                {isSubmitting ? 'Submitting Application...' : 'Submit Application'}
              </PrimaryButton>
            </form>
          )}

          {applyTab === 'university' && (
            <div className="space-y-4">
              {!isOnboardingOpen && (
                <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200 shadow-xs space-y-2">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-bold text-sm text-amber-900 dark:text-amber-200 flex items-center gap-2">
                        <span>Institutional Onboarding Notice</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200">
                          Temporarily Closed
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm leading-relaxed text-amber-900 dark:text-amber-200 font-medium">
                        {closedBannerMessage}
                      </p>
                      <p className="text-[11px] text-amber-800 dark:text-amber-300 pt-0.5">
                        New institutional applications are temporarily paused by Platform Administration. You can track previously submitted applications in the <strong>Check Status</strong> tab above.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <form onSubmit={handleUniversitySubmit} className={`space-y-4 ${!isOnboardingOpen ? 'opacity-60 pointer-events-none select-none' : ''}`}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">University Name</label>
                    <input
                      required
                      disabled={!isOnboardingOpen}
                      value={uniForm.universityName}
                      onChange={(e) => setUniForm({ ...uniForm, universityName: e.target.value })}
                      placeholder="National University of Engineering"
                      className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Official Contact Email</label>
                    <input
                      required
                      disabled={!isOnboardingOpen}
                      type="email"
                      value={uniForm.officialEmail}
                      onChange={(e) => setUniForm({ ...uniForm, officialEmail: e.target.value })}
                      placeholder="registrar@nue.edu.pk"
                      className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Primary Contact Person</label>
                    <input
                      required
                      disabled={!isOnboardingOpen}
                      value={uniForm.contactName}
                      onChange={(e) => setUniForm({ ...uniForm, contactName: e.target.value })}
                      placeholder="Prof. Dean of Academics"
                      className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Requested Plan</label>
                    <select
                      disabled={!isOnboardingOpen}
                      value={uniForm.requestedPlan}
                      onChange={(e) => setUniForm({ ...uniForm, requestedPlan: e.target.value as PlanId })}
                      className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900"
                    >
                      <option value="plan_management">Plan 1: University Management ($99 / mo)</option>
                      <option value="plan_study_hub">Plan 2: Management + Study Hub ($199 / sem)</option>
                      <option value="plan_all_inclusive">Plan 3: All-Inclusive Suite ($499 / yr)</option>
                      <option value="plan_custom">Plan 4: Custom Enterprise (Tailored Seats &amp; AI Quota)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Website</label>
                    <input
                      disabled={!isOnboardingOpen}
                      value={uniForm.website}
                      onChange={(e) => setUniForm({ ...uniForm, website: e.target.value })}
                      placeholder="https://university.edu.pk"
                      className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">City / Location</label>
                    <input
                      disabled={!isOnboardingOpen}
                      value={uniForm.location}
                      onChange={(e) => setUniForm({ ...uniForm, location: e.target.value })}
                      placeholder="Lahore, Pakistan"
                      className="w-full h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">Charter &amp; Domain Evidence</label>
                  <textarea
                    disabled={!isOnboardingOpen}
                    rows={2}
                    value={uniForm.evidenceSummary}
                    onChange={(e) => setUniForm({ ...uniForm, evidenceSummary: e.target.value })}
                    placeholder="Accreditation details, domain verification, and authorized signatory summary..."
                    className="w-full p-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800"
                  />
                </div>

                <div className="p-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/45 border border-indigo-200 dark:border-indigo-800/70 text-xs text-indigo-950 dark:text-indigo-200 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-[#4F46E5] dark:text-indigo-400" />
                    <span>Onboarding Guidance &amp; Information Material</span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    Institutional charter documents, accreditation certificates, or verification letters are required for direct charter activation and review (Max 20MB).
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F172A] dark:text-slate-100 mb-1">
                    Attach Charter / Verification Letter (PDF, Max 20MB — Optional if sent via email or face-to-face)
                  </label>
                  <input
                    disabled={!isOnboardingOpen}
                    type="file"
                    accept="application/pdf"
                    onChange={handleCharterFileChange}
                    className="w-full text-xs text-[#64748B] dark:text-slate-400 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-[#4F46E5] dark:file:bg-indigo-950 dark:file:text-indigo-300 hover:file:bg-indigo-100 cursor-pointer"
                  />
                  {charterFileMeta.name && (
                    <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 mt-1">
                      Attached: {charterFileMeta.name} ({(charterFileMeta.size! / (1024 * 1024)).toFixed(2)} MB)
                    </div>
                  )}
                </div>

                <PrimaryButton disabled={!isOnboardingOpen || isSubmitting} type="submit">
                  {!isOnboardingOpen
                    ? 'University Onboarding Temporarily Closed'
                    : isSubmitting
                      ? 'Submitting...'
                      : 'Submit Institutional Onboarding Request'}
                </PrimaryButton>
              </form>
            </div>
          )}

          {applyTab === 'status' && (
            <div className="space-y-4">
              <form onSubmit={handleCheckStatus} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="email"
                  required
                  value={statusEmail}
                  onChange={(e) => setStatusEmail(e.target.value)}
                  placeholder="Enter your application email..."
                  className="flex-1 h-10 px-3 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-800"
                />
                <PrimaryButton type="submit">
                  <Search className="w-4 h-4" />
                  <span>Lookup Status</span>
                </PrimaryButton>
              </form>

              {statusChecked && statusResults.length === 0 && (
                <p className="text-xs text-[#64748B] dark:text-slate-400">No submitted application matched that email in this session.</p>
              )}

              {statusResults.map((item) => (
                <div key={item.id} className="p-3.5 rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-mono font-semibold text-[#0F172A] dark:text-slate-100">
                      {item.id} · {item.universityName || item.fullName}
                    </div>
                    <div className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">Submitted {item.createdAt.slice(0, 10)}</div>
                  </div>
                  <span className="text-xs font-semibold text-[#4F46E5] dark:text-indigo-400">{item.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </ResponsiveContainer>
    </div>
  );
}
