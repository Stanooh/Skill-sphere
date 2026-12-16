'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Paperclip, Play, Send } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/context/ToastContext';
import {
  getCourseMilestoneEvidenceUrls,
  getEnrollmentMilestones,
  reviewCourseMilestoneSubmission,
  startCourseMilestone,
  submitCourseMilestone,
} from '@/services/courseMilestoneService';
import type {
  CourseCompletionMilestoneRevision,
  CourseEnrollment,
  CourseMilestoneStatus,
  EnrollmentMilestone,
} from '@/types';

interface EnrollmentMilestonesProps {
  enrollment: CourseEnrollment;
  viewerRole: 'learner' | 'mentor';
  completionFeedback?: {
    feedback: string;
    reviewedAt: string | null;
    revisions: CourseCompletionMilestoneRevision[];
  };
}

function milestoneStatus(status: CourseMilestoneStatus): { label: string; variant: 'gray' | 'brand' | 'amber' | 'green' } {
  switch (status) {
    case 'in_progress': return { label: 'In progress', variant: 'brand' };
    case 'submitted': return { label: 'Awaiting mentor review', variant: 'amber' };
    case 'changes_requested': return { label: 'Revision requested', variant: 'amber' };
    case 'approved': return { label: 'Approved', variant: 'green' };
    default: return { label: 'Not started', variant: 'gray' };
  }
}

function requiredProgress(milestones: EnrollmentMilestone[]): number {
  if (milestones.length === 0) return 0;
  const required = milestones.filter((milestone) => milestone.isRequired);
  if (required.length === 0) return 100;
  return Math.round((required.filter((milestone) => milestone.status === 'approved').length / required.length) * 100);
}

export function EnrollmentMilestones({
  enrollment,
  viewerRole,
  completionFeedback,
}: EnrollmentMilestonesProps) {
  const { show } = useToast();
  const [milestones, setMilestones] = useState<EnrollmentMilestone[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [descriptions, setDescriptions] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File[]>>({});
  const [evidenceUrls, setEvidenceUrls] = useState<Record<string, string[]>>({});
  const focusedFeedbackMilestoneId = useRef<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      setMilestones(await getEnrollmentMilestones(enrollment.id));
    } catch (error) {
      setLoadError(true);
      show(error instanceof Error ? error.message : 'Could not load course milestones.', 'error');
    } finally {
      setLoading(false);
    }
  }, [enrollment.id, show]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await load();
    };
    void run();
    return () => {
      active = false;
    };
  }, [load]);

  useEffect(() => {
    if (loading) return;
    const targetMilestoneId = completionFeedback?.revisions[0]?.enrollmentMilestoneId;
    if (!targetMilestoneId || focusedFeedbackMilestoneId.current === targetMilestoneId) return;
    document.getElementById(`enrollment-milestone-${targetMilestoneId}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    focusedFeedbackMilestoneId.current = targetMilestoneId;
  }, [completionFeedback?.revisions, loading]);

  const progress = useMemo(() => requiredProgress(milestones), [milestones]);
  const outstandingRequired = milestones.filter(
    (milestone) => milestone.isRequired && milestone.status !== 'approved',
  );

  const handleStart = async (milestone: EnrollmentMilestone) => {
    setBusyId(milestone.id);
    try {
      await startCourseMilestone(milestone.id);
      await load();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not start this milestone.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmit = async (milestone: EnrollmentMilestone) => {
    if (!enrollment.learnerId) return;
    setBusyId(milestone.id);
    try {
      await submitCourseMilestone(
        enrollment.learnerId,
        enrollment.id,
        milestone,
        descriptions[milestone.id] ?? '',
        files[milestone.id] ?? [],
      );
      setDescriptions((current) => ({ ...current, [milestone.id]: '' }));
      setFiles((current) => ({ ...current, [milestone.id]: [] }));
      show('Your milestone work was submitted to the mentor.', 'success');
      await load();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not submit this milestone.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleReview = async (
    milestone: EnrollmentMilestone,
    decision: 'approved' | 'changes_requested',
  ) => {
    const submission = milestone.submissions[milestone.submissions.length - 1];
    if (!submission) return;
    setBusyId(milestone.id);
    try {
      await reviewCourseMilestoneSubmission(
        submission.id,
        decision,
        feedback[milestone.id] ?? undefined,
      );
      setFeedback((current) => ({ ...current, [milestone.id]: '' }));
      show(decision === 'approved' ? 'Milestone submission approved.' : 'Revision request sent to the learner.', 'success');
      await load();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not review this submission.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const showEvidence = async (submissionId: string) => {
    setBusyId(submissionId);
    try {
      const urls = await getCourseMilestoneEvidenceUrls(submissionId);
      setEvidenceUrls((current) => ({ ...current, [submissionId]: urls }));
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not open submission evidence.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const selectFiles = (milestoneId: string, selected: FileList | null) => {
    const next = Array.from(selected ?? []);
    if (next.length > 5) {
      show('Attach no more than five evidence files.', 'error');
      return;
    }
    setFiles((current) => ({ ...current, [milestoneId]: next }));
  };

  if (loading) {
    return (
      <div
        id={`enrollment-milestones-${enrollment.id}`}
        tabIndex={-1}
        className="scroll-mt-24 flex min-h-24 items-center justify-center gap-3 text-sm text-ink-300"
        role="status"
      >
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />
        Loading milestone progress…
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        id={`enrollment-milestones-${enrollment.id}`}
        tabIndex={-1}
        className="scroll-mt-24 space-y-2 rounded-xl border border-ink-200 p-4"
        role="alert"
      >
        <p className="text-sm text-ink-400">Milestone progress could not be loaded.</p>
        <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
      </div>
    );
  }

  if (milestones.length === 0) {
    return (
      <div
        id={`enrollment-milestones-${enrollment.id}`}
        tabIndex={-1}
        className="scroll-mt-24 rounded-xl border border-ink-200 p-4"
      >
        <p className="text-sm font-semibold text-ink-300">Milestone plan not available yet</p>
        <p className="mt-1 text-sm leading-6 text-ink-400">
          The mentor will add the course learning activities. This progress view does not represent course completion approval.
        </p>
      </div>
    );
  }

  return (
    <section
      id={`enrollment-milestones-${enrollment.id}`}
      tabIndex={-1}
      className="scroll-mt-24 space-y-4 border-t border-ink-100 pt-4"
      aria-label="Course milestone progress"
    >
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-semibold text-ink">Learning milestones</h3>
          <span className="text-sm font-semibold text-brand">{progress}% of required milestones approved</span>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-ink-100"
          role="progressbar"
          aria-label="Required milestone progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${progress}%` }} />
        </div>
        <p className="text-xs leading-5 text-ink-400">
          Progress is based on mentor-approved required milestones. It is not course completion approval or certificate eligibility.
        </p>
      </div>

      {completionFeedback && (
        <div className="space-y-2 rounded-xl border border-rose-800 bg-rose-950/25 p-4" role="note">
          <p className="font-semibold text-rose-200">Final completion review feedback</p>
          <p className="whitespace-pre-line text-sm leading-6 text-ink-200">{completionFeedback.feedback}</p>
          {completionFeedback.reviewedAt && (
            <p className="text-xs text-ink-400">
              Reviewed {new Date(completionFeedback.reviewedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
            </p>
          )}
          {completionFeedback.revisions.length > 0 ? (
            <div className="text-xs leading-5 text-ink-300">
              <p className="font-semibold">Your mentor explicitly linked this feedback to:</p>
              <ul className="list-inside list-disc">
                {completionFeedback.revisions.map((revision) => {
                  const milestone = milestones.find((item) => item.id === revision.enrollmentMilestoneId);
                  return (
                    <li key={revision.id}>
                      {milestone?.title ?? 'Course milestone'} · assigned{' '}
                      {new Date(revision.assignedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <p className="text-xs leading-5 text-ink-400">
              No specific milestone was associated with this decision. Review the requirements below, and ask your mentor
              to clarify before changing an already approved milestone.
            </p>
          )}
        </div>
      )}

      {outstandingRequired.length > 0 && (
        <div className="rounded-xl border border-amber-900/70 bg-amber-950/20 p-4">
          <p className="text-sm font-semibold text-amber-200">Required milestones still needing approval</p>
          <ul className="mt-2 space-y-1 text-sm text-ink-300">
            {outstandingRequired.map((milestone) => {
              const nextAction = milestone.status === 'submitted'
                ? 'awaiting mentor approval'
                : milestone.status === 'changes_requested'
                  ? 'revise and resubmit'
                  : milestone.status === 'not_started'
                    ? 'start, complete, and submit'
                    : 'complete and submit';
              return (
                <li key={milestone.id}>
                  {milestone.title} — {nextAction}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="space-y-3">
        {milestones.map((milestone) => {
          const status = milestoneStatus(milestone.status);
          const latestSubmission = milestone.submissions[milestone.submissions.length - 1];
          const completionRevisions = completionFeedback?.revisions.filter(
            (revision) => revision.enrollmentMilestoneId === milestone.id,
          ) ?? [];
          const learnerCanSubmit = viewerRole === 'learner'
            && enrollment.status === 'active'
            && (milestone.status === 'in_progress' || milestone.status === 'changes_requested');
          const mentorCanReview = viewerRole === 'mentor'
            && enrollment.status === 'active'
            && milestone.status === 'submitted'
            && latestSubmission?.status === 'submitted';

          return (
            <article
              key={milestone.id}
              id={`enrollment-milestone-${milestone.id}`}
              tabIndex={-1}
              className={`scroll-mt-24 space-y-3 rounded-xl border p-4 ${completionRevisions.length > 0 ? 'border-rose-800 ring-1 ring-rose-900/50' : 'border-ink-200'}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-semibold text-ink">{milestone.position + 1}. {milestone.title}</h4>
                    <Badge variant={milestone.isRequired ? 'brand' : 'outline'}>
                      {milestone.isRequired ? 'Required' : 'Optional'}
                    </Badge>
                    {milestone.requiresEvidence && <Badge variant="gray">Evidence required</Badge>}
                  </div>
                  <Badge variant={status.variant} className="mt-2">{status.label}</Badge>
                </div>
                {viewerRole === 'learner' && milestone.status === 'not_started' && enrollment.status === 'active' && (
                  <Button size="sm" variant="secondary" loading={busyId === milestone.id} onClick={() => void handleStart(milestone)} className="gap-1">
                    <Play className="h-3.5 w-3.5" />Start milestone
                  </Button>
                )}
              </div>
              <p className="whitespace-pre-line text-sm leading-6 text-ink-400">{milestone.description}</p>
              <p className="text-sm text-ink-300">
                <span className="font-semibold">Expected deliverable:</span> {milestone.expectedDeliverable}
              </p>
              {completionRevisions.length > 0 && completionFeedback && (
                <div className="rounded-lg border border-rose-900/70 bg-rose-950/25 p-3">
                  <p className="text-xs font-semibold text-rose-200">Revision instructions for this milestone</p>
                  {completionRevisions.map((revision) => (
                    <p
                      key={revision.id}
                      className="mt-1 whitespace-pre-line text-sm leading-6 text-ink-200"
                    >
                      {revision.revisionInstructions || completionFeedback.feedback}
                    </p>
                  ))}
                  <p className="mt-2 text-xs leading-5 text-ink-400">
                    This milestone was explicitly returned for revision. Its previous submission and review history are
                    preserved; submit a new attempt below after addressing the feedback.
                  </p>
                </div>
              )}
              {milestone.status === 'changes_requested' && latestSubmission?.mentorFeedback && (
                <div className="rounded-lg border border-amber-800 bg-amber-950/30 p-3">
                  <p className="text-xs font-semibold text-amber-200">Mentor feedback</p>
                  <p className="mt-1 whitespace-pre-line text-sm text-ink-300">{latestSubmission.mentorFeedback}</p>
                </div>
              )}
              {latestSubmission && (
                <div className="space-y-2 rounded-lg bg-ink-900/40 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink-300">
                      Submission attempt {latestSubmission.attemptNumber} · {new Date(latestSubmission.submittedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                    </p>
                    {latestSubmission.evidenceCount > 0 && (
                      <Button size="sm" variant="secondary" loading={busyId === latestSubmission.id} onClick={() => void showEvidence(latestSubmission.id)} className="gap-1">
                        <Paperclip className="h-3.5 w-3.5" />View evidence ({latestSubmission.evidenceCount})
                      </Button>
                    )}
                  </div>
                  <p className="whitespace-pre-line text-sm leading-6 text-ink-400">{latestSubmission.description}</p>
                  {evidenceUrls[latestSubmission.id]?.map((url, index) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 items-center gap-1 pr-3 text-sm font-medium text-brand hover:underline"
                    >
                      Evidence file {index + 1}<ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ))}
                </div>
              )}

              {milestone.submissions.length > 1 && (
                <details className="text-sm">
                  <summary className="min-h-11 cursor-pointer py-2 font-medium text-ink-300">
                    Earlier attempts ({milestone.submissions.length - 1})
                  </summary>
                  <div className="space-y-2">
                    {milestone.submissions.slice(0, -1).map((submission) => (
                      <div key={submission.id} className="rounded-lg bg-ink-900/40 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs text-ink-300">
                            Attempt {submission.attemptNumber} · {submission.status.replace('_', ' ')}
                          </p>
                          {submission.evidenceCount > 0 && (
                            <Button size="sm" variant="secondary" loading={busyId === submission.id} onClick={() => void showEvidence(submission.id)}>
                              View evidence ({submission.evidenceCount})
                            </Button>
                          )}
                        </div>
                        <p className="mt-2 whitespace-pre-line text-sm leading-6 text-ink-400">{submission.description}</p>
                        {submission.mentorFeedback && <p className="mt-2 whitespace-pre-line text-sm text-amber-200">{submission.mentorFeedback}</p>}
                        {evidenceUrls[submission.id]?.map((url, index) => (
                          <a key={url} href={url} target="_blank" rel="noreferrer" className="mr-3 inline-flex min-h-11 items-center gap-1 text-sm text-brand hover:underline">
                            Evidence file {index + 1}<ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ))}
                      </div>
                    ))}
                  </div>
                </details>
              )}

              {learnerCanSubmit && (
                <div className="space-y-3 border-t border-ink-100 pt-3">
                  <label className="block text-sm font-medium text-ink-300">
                    Describe your progress
                    <textarea
                      className="input mt-1 min-h-24 resize-y"
                      value={descriptions[milestone.id] ?? ''}
                      maxLength={4000}
                      minLength={20}
                      onChange={(event) => setDescriptions((current) => ({ ...current, [milestone.id]: event.target.value }))}
                      placeholder="Explain what you completed and how it meets the expected deliverable."
                    />
                  </label>
                  <label className="block text-sm font-medium text-ink-300">
                    Evidence files {milestone.requiresEvidence ? '(required)' : '(optional)'}
                    <input
                      className="input mt-1"
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                      multiple
                      onChange={(event) => selectFiles(milestone.id, event.target.files)}
                    />
                    <span className="mt-1 block text-xs font-normal text-ink-400">
                      PDF, JPEG, PNG, or WebP; up to five files, 10 MB each.
                    </span>
                  </label>
                  {(files[milestone.id] ?? []).length > 0 && (
                    <ul className="list-inside list-disc text-xs text-ink-400">
                      {files[milestone.id].map((file) => <li key={`${file.name}:${file.size}`}>{file.name}</li>)}
                    </ul>
                  )}
                  <Button
                    size="sm"
                    loading={busyId === milestone.id}
                    disabled={busyId === milestone.id}
                    onClick={() => void handleSubmit(milestone)}
                    className="gap-1"
                  >
                    <Send className="h-3.5 w-3.5" />Submit for mentor review
                  </Button>
                </div>
              )}

              {mentorCanReview && latestSubmission && (
                <div className="space-y-3 border-t border-ink-100 pt-3">
                  <label className="block text-sm font-medium text-ink-300">
                    Feedback {`(required for revision requests)`}
                    <textarea
                      className="input mt-1 min-h-20 resize-y"
                      value={feedback[milestone.id] ?? ''}
                      maxLength={4000}
                      onChange={(event) => setFeedback((current) => ({ ...current, [milestone.id]: event.target.value }))}
                      placeholder="Provide actionable feedback if the learner needs to revise."
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" loading={busyId === milestone.id} onClick={() => void handleReview(milestone, 'approved')}>
                      Approve milestone
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busyId === milestone.id || (feedback[milestone.id] ?? '').trim().length < 20}
                      onClick={() => void handleReview(milestone, 'changes_requested')}
                    >
                      Request changes
                    </Button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
