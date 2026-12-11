'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, ClipboardCheck, FileText, Search, ShieldCheck, X, Ban, Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CertificationReview } from '@/components/verification/CertificationReview';
import { MentorInterviewAdminPanel } from '@/components/verification/MentorInterviewAdminPanel';
import type { MentorApplicationWithDetails, MentorProfile } from '@/types';
import {
  adminListApplications,
  adminReviewMentorCertification,
  adminApproveMentor,
  adminSetIdentity,
  adminRejectApplication,
  adminSuspendMentor,
  adminReviewSkill,
} from '@/services/mentorVerificationService';
import { getMyMentorProfile } from '@/services/mentorProfileService';
import { GraduationCap, Award, Briefcase } from 'lucide-react';

export function AdminVerificationPage() {
  const { user } = useAuth();
  const { show } = useToast();
  const [loading, setLoading] = useState(true);
  const [applications, setApplications] = useState<MentorApplicationWithDetails[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  const loadApplications = async () => {
    try {
      setApplications(await adminListApplications());
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not load mentor applications.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    let active = true;
    void adminListApplications().then((data) => {
      if (active) setApplications(data);
    }).catch((error: unknown) => {
      if (active) show(error instanceof Error ? error.message : 'Could not load mentor applications.', 'error');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [user, show]);

  const filtered = useMemo(() => applications.filter((app) => {
    const matchesQuery = !query || app.applicantName?.toLowerCase().includes(query.toLowerCase());
    const matchesStatus = statusFilter === 'all' || app.status === statusFilter;
    return matchesQuery && matchesStatus;
  }), [applications, query, statusFilter]);

  const selected = applications.find((a) => a.id === selectedId) ?? filtered[0];
  const canApproveSelected = Boolean(selected
    && selected.status === 'pending_admin_approval'
    && selected.identityVerified
    && selected.competencyVerified);

  const selectedUserId = selected?.userId;
  const [mentorProfile, setMentorProfile] = useState<MentorProfile | null>(null);
  useEffect(() => {
    let active = true;
    if (selectedUserId) {
      getMyMentorProfile(selectedUserId)
        .then((profile) => { if (active) setMentorProfile(profile); })
        .catch(() => {
          if (active) show('Could not load this mentor profile. Please refresh and try again.', 'error');
        });
    }
    return () => { active = false; };
  }, [selectedUserId, show]);

  if (!user) return null;

  const handleAction = async (fn: () => Promise<{ success: boolean; error?: string }>, successMsg: string) => {
    if (!selected) return;
    setActionLoading(true);
    try {
      const result = await fn();
      if (result.success) {
        show(successMsg, 'success');
        setFeedback('');
        setLoading(true);
        await loadApplications();
      } else {
        show(result.error || 'Action failed', 'error');
      }
    } catch (error) {
      show(error instanceof Error ? error.message : 'This administrative action could not be completed.', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleApprove = () => {
    if (!selected || !window.confirm('Approve this mentor application?')) return;
    handleAction(() => adminApproveMentor(selected.id), 'Mentor approved successfully.');
  };

  const handleIdentityPass = () => {
    if (!selected) return;
    handleAction(() => adminSetIdentity(selected.id, true, feedback.trim() || undefined), 'Identity verified.');
  };

  const handleIdentityFail = () => {
    if (!selected) return;
    handleAction(() => adminSetIdentity(selected.id, false, feedback.trim() || undefined), 'Identity verification failed.');
  };

  const handleReject = () => {
    if (!selected || !feedback.trim()) {
      show('Provide a reason for rejecting the application.', 'error');
      return;
    }
    if (!window.confirm('Reject this application?')) return;
    handleAction(() => adminRejectApplication(selected.id, feedback.trim()), 'Application rejected.');
  };

  const handleSuspend = () => {
    if (!selected || !feedback.trim()) {
      show('Provide a reason for suspending the mentor.', 'error');
      return;
    }
    if (!window.confirm('Suspend this mentor?')) return;
    handleAction(() => adminSuspendMentor(selected.id, feedback.trim()), 'Mentor suspended.');
  };

  const handleSkillReview = (skillVerifId: string, decision: 'verified' | 'rejected' | 'needs-evidence') => {
    handleAction(
      () => adminReviewSkill(skillVerifId, decision, feedback.trim() || undefined),
      `Skill marked ${decision.replace(/-/g, ' ')}.`
    );
  };

  const stats = [
    { label: 'Pending review', value: applications.filter((a) => a.status === 'pending_verification').length, variant: 'amber' as const },
    { label: 'Awaiting approval', value: applications.filter((a) => a.status === 'pending_admin_approval').length, variant: 'brand' as const },
    { label: 'Approved', value: applications.filter((a) => a.status === 'approved').length, variant: 'green' as const },
    { label: 'Rejected', value: applications.filter((a) => a.status === 'rejected').length, variant: 'red' as const },
  ];

  return (
    <DashboardLayout>
      <PageHeader title="Mentor verification" description="Review applications, validate evidence, and approve qualified candidates." />

      <dl className="card mb-6 grid overflow-hidden divide-y divide-ink-200 sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
        {stats.map((s) => (
          <div className="flex items-center justify-between gap-3 px-5 py-4" key={s.label}>
            <dt><Badge variant={s.variant}>{s.label}</Badge></dt>
            <dd className="text-2xl font-bold tabular-nums text-ink">{s.value}</dd>
          </div>
        ))}
      </dl>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-8 h-8 text-brand animate-spin" />
        </div>
      ) : applications.length === 0 ? (
        <div className="card p-12 text-center text-ink-400">
          No mentor applications have been submitted yet.
        </div>
      ) : (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(17rem,0.78fr)_minmax(0,1.72fr)]">
          {/* Application list */}
          <section className="card overflow-hidden">
            <div className="space-y-3 border-b border-ink-200 bg-ink-50/60 p-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden="true" />
                <input aria-label="Search applicants" className="input pl-9" placeholder="Search applicants" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <select aria-label="Filter applications by status" className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="all">All applications</option>
                <option value="pending_verification">Pending review</option>
                <option value="verification_failed">Verification failed</option>
                <option value="pending_admin_approval">Awaiting approval</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
            <div className="max-h-[min(55dvh,36rem)] overflow-y-auto xl:max-h-[min(70dvh,48rem)]">
              {filtered.length === 0 ? (
                <div className="p-8 text-center text-sm text-ink-400">No applications match this filter.</div>
              ) : filtered.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => setSelectedId(app.id)}
                  aria-pressed={selected?.id === app.id}
                  className={`w-full border-b border-ink-200 p-4 text-left outline-none transition-colors hover:bg-ink-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-800 ${selected?.id === app.id ? 'bg-brand-50' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words font-medium text-ink">{app.applicantName ?? 'Unknown'}</p>
                      <p className="mt-1 text-xs text-ink-300">{app.skills?.length ?? 0} skills submitted</p>
                    </div>
                    <Badge variant={
                      app.status === 'approved' ? 'green' :
                      app.status === 'rejected' || app.status === 'suspended' ? 'red' :
                      app.status === 'pending_admin_approval' ? 'brand' :
                      'amber'
                    }>
                      {app.status.replace(/_/g, ' ')}
                    </Badge>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Detail panel */}
          {selected ? (
            <section className="space-y-5">
              {/* Application header */}
              <div className="card p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm text-ink-400">Mentor application</p>
                    <h2 className="mt-1 break-words text-2xl font-semibold text-ink">{selected.applicantName ?? 'Unknown applicant'}</h2>
                    <p className="mt-1 text-sm text-ink-400 [overflow-wrap:anywhere]">{selected.applicantEmail}</p>
                  </div>
                  <Badge variant={
                    selected.status === 'approved' ? 'green' :
                    selected.status === 'rejected' || selected.status === 'suspended' ? 'red' :
                    selected.status === 'pending_admin_approval' ? 'brand' :
                    'amber'
                  }>
                    {selected.status.replace(/_/g, ' ')}
                  </Badge>
                </div>

                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-ink-300">Professional headline</p>
                    <p className="mt-1 break-words text-sm text-ink-400">{selected.professionalHeadline || 'Not provided.'}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-wider text-ink-300">Location</p>
                    <p className="mt-1 break-words text-sm text-ink-400">{selected.location || 'Not provided.'}</p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-xs uppercase tracking-wider text-ink-300">Biography</p>
                    <p className="mt-1 break-words text-sm leading-6 text-ink-400 [overflow-wrap:anywhere]">{selected.biography || 'Not provided.'}</p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-xs uppercase tracking-wider text-ink-300">Links</p>
                    <div className="mt-1 flex flex-wrap gap-3 text-sm">
                      {selected.linkedinUrl && <a href={selected.linkedinUrl} target="_blank" rel="noopener noreferrer" className="text-brand-400 hover:text-brand-300">LinkedIn</a>}
                      {selected.githubUrl && <a href={selected.githubUrl} target="_blank" rel="noopener noreferrer" className="text-brand-400 hover:text-brand-300">GitHub</a>}
                      {selected.portfolioUrl && <a href={selected.portfolioUrl} target="_blank" rel="noopener noreferrer" className="text-brand-400 hover:text-brand-300">Portfolio</a>}
                      {!selected.linkedinUrl && !selected.githubUrl && !selected.portfolioUrl && <span className="text-ink-400">No links provided.</span>}
                    </div>
                  </div>
                </div>

                {selected.certifications.length > 0 && (
                  <div className="mt-5 space-y-3">
                    <h3 className="font-semibold text-ink">Application certifications</h3>
                    {selected.certifications.map((certification) => (
                      <CertificationReview key={certification.id} certification={certification}
                        canReview={Boolean(selected.submittedAt)}
                        onReview={async (decision, note) => {
                          const updated = await adminReviewMentorCertification(selected.id, certification.id, decision, note);
                          const reviewed = updated.find((item) => item.id === certification.id);
                          if (!reviewed) throw new Error('The certification decision could not be confirmed.');
                          setApplications((current) => current.map((application) => application.id === selected.id
                            ? { ...application, certifications: application.certifications.map((item) => item.id === reviewed.id ? reviewed : item) }
                            : application));
                          show('Certification review saved.', 'success');
                        }} />
                    ))}
                  </div>
                )}

                {/* Mentor profile details */}
                {(() => {
                  const mp = mentorProfile?.userId === selected.userId ? mentorProfile : null;
                  if (!mp) return null;
                  return (
                    <div className="mt-5 rounded-xl border border-ink-200 p-4">
                      <p className="text-xs uppercase tracking-wider text-ink-300 mb-3">Mentor profile details</p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex items-center gap-2 text-sm text-ink-400">
                          <Briefcase className="h-4 w-4 text-brand-800" />
                          <span>{mp.experienceYears} year{mp.experienceYears !== 1 ? 's' : ''} of experience</span>
                        </div>
                        <div className="flex items-start gap-2 text-sm text-ink-400">
                          <GraduationCap className="h-4 w-4 text-brand-800 mt-0.5 shrink-0" />
                          <span>{mp.education || 'Education not provided'}</span>
                        </div>
                        {mp.certifications.length > 0 && (
                          <div className="sm:col-span-2">
                            <div className="flex items-center gap-2 text-sm text-ink-400 mb-2">
                              <Award className="h-4 w-4 text-brand-800" />
                              <span>Certifications</span>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {mp.certifications.map((cert, i) => (
                                <Badge key={i} variant="outline">{cert}</Badge>
                              ))}
                            </div>
                          </div>
                        )}
                        {mp.mentorshipAreas.length > 0 && (
                          <div className="sm:col-span-2">
                            <p className="text-sm text-ink-400 mb-2">Mentorship areas</p>
                            <div className="flex flex-wrap gap-2">
                              {mp.mentorshipAreas.map((area, i) => (
                                <Badge key={i} variant="gray">{area}</Badge>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Verification status indicators */}
                <div className="mt-5 flex flex-wrap gap-3">
                  <div className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${selected.identityVerified ? 'bg-emerald-950 text-emerald-300' : 'bg-ink-100 text-ink-400'}`}>
                    <ShieldCheck className="h-4 w-4" /> Identity: {selected.identityVerified ? 'Verified' : 'Pending'}
                  </div>
                  <div className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${selected.competencyVerified ? 'bg-emerald-950 text-emerald-300' : 'bg-ink-100 text-ink-400'}`}>
                    <Check className="h-4 w-4" /> Competency: {selected.competencyVerified ? 'Passed' : 'Pending'}
                  </div>
                  <div className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${selected.adminApproved ? 'bg-emerald-950 text-emerald-300' : 'bg-ink-100 text-ink-400'}`}>
                    <ClipboardCheck className="h-4 w-4" /> Admin approval: {selected.adminApproved ? 'Approved' : 'Pending'}
                  </div>
                </div>

                <div className="mt-5">
                  <MentorInterviewAdminPanel
                    key={selected.id}
                    applicationId={selected.id}
                    applicantName={selected.applicantName ?? 'this applicant'}
                    canSchedule={Boolean(selected.submittedAt)
                      && ['pending_verification', 'verification_failed', 'pending_admin_approval'].includes(selected.status)}
                    onAssessmentSaved={() => {
                      setLoading(true);
                      void loadApplications();
                    }}
                  />
                </div>

                {/* Reviewer note */}
                <label className="label mt-5 block">Reviewer note
                  <textarea
                    className="input mt-1.5 min-h-20"
                    placeholder="Explain the decision or next requirement"
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                  />
                </label>

                {/* Action buttons */}
                <div className="mt-5 flex flex-wrap gap-2">
                  {actionLoading && <Loader2 className="w-5 h-5 text-brand animate-spin" />}
                  <Button size="sm" className="min-h-11" onClick={handleIdentityPass} disabled={actionLoading || selected.identityVerified}>
                    <Check className="h-4 w-4" /> Verify identity
                  </Button>
                  <Button size="sm" variant="secondary" className="min-h-11" onClick={handleIdentityFail} disabled={actionLoading}>
                    Fail identity
                  </Button>
                  <span className="w-px bg-ink-200 mx-1" />
                  <Button
                    size="sm"
                    className="min-h-11"
                    onClick={handleApprove}
                    disabled={actionLoading || !canApproveSelected}
                    title={!selected.identityVerified
                      ? 'Identity verification must pass first'
                      : !selected.competencyVerified
                        ? 'A passed interview assessment is required first'
                        : selected.status !== 'pending_admin_approval'
                          ? 'The application is not awaiting final approval'
                          : undefined}
                  >
                    <Check className="h-4 w-4" /> Approve mentor
                  </Button>
                  <Button size="sm" variant="ghost" className="min-h-11" onClick={handleReject} disabled={actionLoading}>
                    <X className="h-4 w-4" /> Reject
                  </Button>
                  {selected.status === 'approved' && (
                    <Button size="sm" variant="ghost" onClick={handleSuspend} disabled={actionLoading} className="min-h-11 text-red-400">
                      <Ban className="h-4 w-4" /> Suspend
                    </Button>
                  )}
                </div>

                {selected.rejectionReason && (
                  <div className="mt-4 rounded-xl border border-red-800 bg-red-950/20 p-4">
                    <p className="text-xs font-semibold text-red-300 uppercase tracking-wider mb-1">
                      {selected.status === 'suspended' ? 'Suspension reason' : 'Previous rejection reason'}
                    </p>
                    <p className="text-sm text-ink-400">{selected.rejectionReason}</p>
                  </div>
                )}
              </div>

              {/* Skill reviews */}
              {selected.skills && selected.skills.length > 0 && (
                <div className="card p-6">
                  <div className="mb-4">
                    <h2 className="text-lg font-semibold text-ink">Competency review</h2>
                    <p className="text-sm text-ink-400">Review the selected skills and professional information before making a competency decision.</p>
                  </div>
                  <div className="space-y-4">
                    {selected.skills.map((skill) => (
                      <div key={skill.id} className="rounded-xl border border-ink-200 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h3 className="break-words font-medium text-ink">{skill.skillName}</h3>
                            <p className="text-xs text-ink-300">
                              {skill.evidenceData?.length
                                ? `${skill.evidenceData.length} optional supporting item(s)`
                                : 'No optional supporting material'}
                            </p>
                          </div>
                          <Badge variant={
                            skill.status === 'verified' ? 'green' :
                            skill.status === 'rejected' ? 'red' :
                            skill.status === 'needs-evidence' ? 'amber' :
                            'gray'
                          }>
                            {skill.status.replace(/-/g, ' ')}
                          </Badge>
                        </div>

                        <div className="mt-3 space-y-2">
                          {skill.evidenceData?.map((ev, i) => (
                            <div key={i} className="rounded-lg bg-ink-50 p-3 text-sm">
                              <div className="flex items-center gap-2 text-ink-600">
                                <FileText className="h-4 w-4 text-brand-800" />
                                <span className="min-w-0 break-words">{ev.title}</span>
                              </div>
                              <p className="mt-1 break-words text-xs text-ink-300 [overflow-wrap:anywhere]">{ev.description}</p>
                              {ev.url && <p className="mt-1 break-all text-xs text-brand-400">{ev.url}</p>}
                            </div>
                          ))}
                        </div>

                        <div className="mt-4 flex flex-wrap gap-2">
                          <Button size="sm" onClick={() => handleSkillReview(skill.id, 'verified')} disabled={actionLoading}>
                            <Check className="h-4 w-4" /> Approve skill
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => handleSkillReview(skill.id, 'rejected')} disabled={actionLoading}>
                            <X className="h-4 w-4" /> Reject
                          </Button>
                        </div>

                        {skill.feedback && (
                          <p className="mt-3 text-sm text-ink-400">Feedback: {skill.feedback}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* History */}
              {selected.history && selected.history.length > 0 && (
                <div className="card p-6">
                  <h2 className="text-lg font-semibold text-ink mb-4">Decision history</h2>
                  <div className="space-y-3">
                    {selected.history.map((h) => (
                      <div key={h.id} className="flex items-start gap-3 text-sm">
                        <div className="w-2 h-2 rounded-full bg-brand mt-1.5 shrink-0" />
                        <div>
                          <p className="text-ink-600">{h.action}</p>
                          {h.note && <p className="break-words text-ink-300 mt-0.5 [overflow-wrap:anywhere]">{h.note}</p>}
                          <p className="text-xs text-ink-300 mt-0.5">{new Date(h.created_at).toLocaleString()}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          ) : (
            <div className="card p-12 text-center text-ink-400">Select an application to review.</div>
          )}
        </div>
      )}
    </DashboardLayout>
  );
}
