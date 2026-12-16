'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Paperclip } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  getCourseMilestoneEvidenceUrls,
  getEnrollmentMilestones,
  resubmitCourseCompletion,
} from '@/services/courseMilestoneService';
import type { CourseCompletionResubmissionResult } from '@/services/courseMilestoneService';
import type {
  CourseCompletionMilestoneRevision,
  CourseCompletionRequest,
  CourseEnrollment,
  CourseMilestoneSubmission,
  CourseMilestoneStatus,
  EnrollmentMilestone,
} from '@/types';

const MIN_RESPONSE_LENGTH = 20;
const MAX_RESPONSE_LENGTH = 4000;

interface CourseCompletionResubmissionDialogProps {
  open: boolean;
  enrollment: CourseEnrollment;
  previousRequest: CourseCompletionRequest;
  revisions: CourseCompletionMilestoneRevision[];
  canSubmit: boolean;
  blockedReason: string | null;
  onClose: () => void;
  onSubmitted: (result: CourseCompletionResubmissionResult) => Promise<void>;
}

function milestoneStatus(status: CourseMilestoneStatus): {
  label: string;
  variant: 'gray' | 'outline' | 'amber' | 'green';
} {
  switch (status) {
    case 'in_progress': return { label: 'In progress', variant: 'outline' };
    case 'submitted': return { label: 'Awaiting mentor review', variant: 'amber' };
    case 'changes_requested': return { label: 'Revision requested', variant: 'amber' };
    case 'approved': return { label: 'Approved', variant: 'green' };
    default: return { label: 'Not started', variant: 'gray' };
  }
}

function submissionStatus(status: CourseMilestoneSubmission['status']): {
  label: string;
  variant: 'amber' | 'green' | 'gray';
} {
  if (status === 'approved') return { label: 'Approved', variant: 'green' };
  if (status === 'changes_requested') return { label: 'Changes requested', variant: 'amber' };
  return { label: 'Submitted', variant: 'gray' };
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString('en-KE', { dateStyle: 'medium' });
}

function getErrorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function CourseCompletionResubmissionDialog({
  open,
  enrollment,
  previousRequest,
  revisions,
  canSubmit,
  blockedReason,
  onClose,
  onSubmitted,
}: CourseCompletionResubmissionDialogProps) {
  const [milestones, setMilestones] = useState<EnrollmentMilestone[]>([]);
  const [workLoading, setWorkLoading] = useState(false);
  const [workError, setWorkError] = useState<string | null>(null);
  const [response, setResponse] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [loadingEvidenceId, setLoadingEvidenceId] = useState<string | null>(null);
  const [evidenceUrls, setEvidenceUrls] = useState<Record<string, string[]>>({});
  const [evidenceErrors, setEvidenceErrors] = useState<Record<string, string>>({});

  const loadWork = useCallback(async () => {
    setWorkLoading(true);
    setWorkError(null);
    try {
      setMilestones(await getEnrollmentMilestones(enrollment.id));
    } catch (error) {
      setWorkError(getErrorText(error, 'Could not load previous milestone work.'));
    } finally {
      setWorkLoading(false);
    }
  }, [enrollment.id]);

  useEffect(() => {
    if (open) void loadWork();
  }, [loadWork, open]);

  const responseLength = response.trim().length;
  const responseValid = responseLength >= MIN_RESPONSE_LENGTH
    && response.length <= MAX_RESPONSE_LENGTH;

  const handleEvidence = async (submissionId: string) => {
    setLoadingEvidenceId(submissionId);
    setEvidenceErrors((current) => ({ ...current, [submissionId]: '' }));
    try {
      const urls = await getCourseMilestoneEvidenceUrls(submissionId);
      setEvidenceUrls((current) => ({ ...current, [submissionId]: urls }));
    } catch (error) {
      setEvidenceErrors((current) => ({
        ...current,
        [submissionId]: getErrorText(error, 'Could not load evidence for this submission.'),
      }));
    } finally {
      setLoadingEvidenceId(null);
    }
  };

  const handleReview = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!responseValid) return;
    setSubmitError(null);
    setReviewing(true);
  };

  const handleSubmit = async () => {
    if (!canSubmit || !responseValid || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await resubmitCourseCompletion(previousRequest.id, response);
      await onSubmitted(result);
      setResponse('');
      setReviewing(false);
      onClose();
    } catch (error) {
      setSubmitError(getErrorText(error, 'Could not resubmit course completion for review.'));
    } finally {
      setSubmitting(false);
    }
  };

  const close = () => {
    if (!submitting) onClose();
  };

  const milestoneTitle = (milestoneId: string) =>
    milestones.find((milestone) => milestone.id === milestoneId)?.title;

  return (
    <Modal
      open={open}
      onClose={close}
      title={reviewing ? 'Review your resubmission' : 'Address completion feedback'}
      size="xl"
    >
      <div className="space-y-5">
        <section aria-labelledby="previous-completion-request-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 id="previous-completion-request-heading" className="font-semibold text-ink">
              Previous completion request
            </h4>
            <Badge variant="red">Rejected</Badge>
          </div>
          <dl className="grid gap-x-5 gap-y-3 rounded-lg bg-ink-100/45 p-4 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-xs font-medium text-ink-400">Course</dt>
              <dd className="mt-1 break-words text-sm font-semibold text-ink">{enrollment.courseTitle}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-medium text-ink-400">Mentor</dt>
              <dd className="mt-1 break-words text-sm font-semibold text-ink">{enrollment.mentorName}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-ink-400">Requested</dt>
              <dd className="mt-1 text-sm text-ink-300">
                <time dateTime={previousRequest.requestedAt}>{formatDate(previousRequest.requestedAt)}</time>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-ink-400">Reviewed</dt>
              <dd className="mt-1 text-sm text-ink-300">
                {previousRequest.reviewedAt
                  ? <time dateTime={previousRequest.reviewedAt}>{formatDate(previousRequest.reviewedAt)}</time>
                  : 'Review date unavailable'}
              </dd>
            </div>
          </dl>
          {previousRequest.learnerResponse ? (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-ink-300">Learner response on that request</p>
              <p className="whitespace-pre-line break-words text-sm leading-6 text-ink-300">
                {previousRequest.learnerResponse}
              </p>
            </div>
          ) : (
            <p className="text-sm leading-6 text-ink-400">
              No separate written response was stored with this completion request.
            </p>
          )}
        </section>

        <section aria-labelledby="previous-mentor-feedback-heading" className="space-y-2">
          <h4 id="previous-mentor-feedback-heading" className="font-semibold text-ink">
            Mentor rejection feedback
          </h4>
          <blockquote className="rounded-r-lg border-l-2 border-rose-400 bg-ink-900/70 px-4 py-3">
            <p className="whitespace-pre-line break-words text-sm leading-6 text-ink">
              {previousRequest.mentorFeedback || 'No written mentor feedback was recorded for this request.'}
            </p>
          </blockquote>
        </section>

        <section aria-labelledby="completion-milestone-context-heading" className="space-y-2">
          <h4 id="completion-milestone-context-heading" className="font-semibold text-ink">
            Milestone context
          </h4>
          {revisions.length > 0 ? (
            <ul className="space-y-3">
              {revisions.map((revision) => {
                const title = milestoneTitle(revision.enrollmentMilestoneId);
                return (
                  <li key={revision.id} className="border-l-2 border-amber-500/70 pl-3">
                    <p className="break-words text-sm font-semibold text-ink">
                      {title ?? (workLoading ? 'Loading linked milestone…' : 'Associated milestone details unavailable')}
                    </p>
                    <p className="mt-1 text-xs text-ink-400">
                      Associated {formatDate(revision.assignedAt)}
                    </p>
                    {revision.revisionInstructions && (
                      <p className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-ink-300">
                        {revision.revisionInstructions}
                      </p>
                    )}
                    <Link
                      href={`/learner/course-enquiries?enrollmentId=${encodeURIComponent(enrollment.id)}&completionRequestId=${encodeURIComponent(previousRequest.id)}#enrollment-milestone-${encodeURIComponent(revision.enrollmentMilestoneId)}`}
                      onClick={close}
                      className="mt-2 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-300 hover:underline"
                    >
                      Open this milestone’s submission tools
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-lg bg-ink-100/45 px-3 py-2.5 text-sm leading-6 text-ink-300">
              The mentor did not associate this decision with a specific milestone.
            </p>
          )}
        </section>

        {!reviewing && (
          <section aria-labelledby="previous-milestone-work-heading" className="space-y-3 border-t border-ink-200 pt-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 id="previous-milestone-work-heading" className="font-semibold text-ink">
                  Review previous milestone work
                </h4>
                <p className="mt-1 text-sm leading-6 text-ink-400">
                  Review submitted attempts, mentor feedback, approval status, and private evidence before responding.
                </p>
              </div>
              {workError && (
                <Button size="sm" variant="secondary" onClick={() => void loadWork()}>
                  Retry loading work
                </Button>
              )}
            </div>
            {workLoading ? (
              <p className="flex items-center gap-2 text-sm text-ink-300" role="status">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-800 border-t-transparent" />
                Loading milestone submissions…
              </p>
            ) : workError ? (
              <p className="break-words text-sm text-rose-200" role="alert">{workError}</p>
            ) : milestones.length === 0 ? (
              <p className="text-sm text-ink-400">No milestone plan or submission history is available for this enrolment.</p>
            ) : (
              <div className="divide-y divide-ink-200 border-y border-ink-200">
                {milestones.map((milestone) => {
                  const status = milestoneStatus(milestone.status);
                  return (
                    <article key={milestone.id} className="space-y-3 py-4 first:pt-4 last:pb-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <h5 className="break-words font-semibold text-ink">{milestone.title}</h5>
                          <Badge variant={milestone.isRequired ? 'outline' : 'gray'}>
                            {milestone.isRequired ? 'Required' : 'Optional'}
                          </Badge>
                        </div>
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </div>
                      <p className="whitespace-pre-line break-words text-sm leading-6 text-ink-300">
                        {milestone.description}
                      </p>
                      <p className="break-words text-sm text-ink-400">
                        <span className="font-semibold text-ink-300">Expected deliverable:</span>{' '}
                        {milestone.expectedDeliverable}
                      </p>

                      {milestone.submissions.length === 0 ? (
                        <p className="text-sm text-ink-400">No submission has been recorded for this milestone.</p>
                      ) : (
                        <div className="divide-y divide-ink-200 border-t border-ink-200">
                          {milestone.submissions.map((submission) => {
                            const submissionState = submissionStatus(submission.status);
                            return (
                              <div key={submission.id} className="space-y-2 py-3 first:pt-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-sm font-medium text-ink-300">
                                    Attempt {submission.attemptNumber} ·{' '}
                                    <time dateTime={submission.submittedAt}>{formatDate(submission.submittedAt)}</time>
                                  </p>
                                  <Badge variant={submissionState.variant}>{submissionState.label}</Badge>
                                </div>
                                {submission.reviewedAt && (
                                  <p className="text-xs text-ink-400">
                                    Reviewed <time dateTime={submission.reviewedAt}>{formatDate(submission.reviewedAt)}</time>
                                  </p>
                                )}
                                <p className="whitespace-pre-line break-words text-sm leading-6 text-ink-300">
                                  {submission.description}
                                </p>
                                {submission.mentorFeedback && (
                                  <div className="border-l-2 border-amber-500/70 pl-3">
                                    <p className="text-xs font-semibold text-amber-200">Mentor feedback</p>
                                    <p className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-ink-300">
                                      {submission.mentorFeedback}
                                    </p>
                                  </div>
                                )}
                                {submission.evidenceCount > 0 && (
                                  <div className="space-y-1">
                                    {!evidenceUrls[submission.id] && (
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        loading={loadingEvidenceId === submission.id}
                                        onClick={() => void handleEvidence(submission.id)}
                                        className="gap-1"
                                      >
                                        <Paperclip className="h-3.5 w-3.5" />
                                        View evidence ({submission.evidenceCount})
                                      </Button>
                                    )}
                                    {evidenceErrors[submission.id] && (
                                      <p className="break-words text-sm text-rose-200" role="alert">
                                        {evidenceErrors[submission.id]}
                                      </p>
                                    )}
                                    {evidenceUrls[submission.id]?.length === 0 && (
                                      <p className="text-sm text-ink-400" role="status">
                                        Evidence links are unavailable for this submission.
                                      </p>
                                    )}
                                    {evidenceUrls[submission.id]?.map((url, index) => (
                                      <a
                                        key={url}
                                        href={url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="flex min-h-11 w-fit items-center gap-1 text-sm font-medium text-brand-300 hover:underline"
                                      >
                                        Evidence file {index + 1}
                                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                      </a>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {reviewing ? (
          <section aria-labelledby="resubmission-review-heading" className="space-y-4 border-t border-ink-200 pt-4">
            <div>
              <h4 id="resubmission-review-heading" className="font-semibold text-ink">
                Review your response before submitting
              </h4>
              <p className="mt-1 text-sm text-ink-400">
                This response will be saved with a new completion request. The rejected request and its feedback remain unchanged.
              </p>
            </div>
            <div className="rounded-lg border-l-2 border-brand-500 bg-ink-100/45 px-4 py-3">
              <p className="text-xs font-semibold text-ink-300">Your response to {enrollment.mentorName}</p>
              <p className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-ink">{response.trim()}</p>
            </div>
            {blockedReason && (
              <p className="rounded-lg bg-amber-950/25 p-3 text-sm leading-6 text-amber-200" role="status">
                {blockedReason}
              </p>
            )}
            {submitError && <p className="break-words text-sm text-rose-200" role="alert">{submitError}</p>}
            <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
              <Button type="button" variant="secondary" disabled={submitting} onClick={() => setReviewing(false)}>
                Back to editing
              </Button>
              <Button type="button" loading={submitting} disabled={!canSubmit} onClick={() => void handleSubmit()}>
                Submit completion review
              </Button>
            </div>
          </section>
        ) : (
          <form onSubmit={handleReview} className="space-y-3 border-t border-ink-200 pt-4">
            <div>
              <label htmlFor={`completion-resubmission-response-${previousRequest.id}`} className="block font-semibold text-ink">
                Explain how you have addressed the mentor&apos;s feedback
              </label>
              <p className="mt-1 text-sm leading-6 text-ink-400">
                Describe the changes you made or the work you completed. For general feedback, explain your response without guessing which milestone the mentor meant.
              </p>
            </div>
            <textarea
              id={`completion-resubmission-response-${previousRequest.id}`}
              className="input min-h-32 resize-y"
              value={response}
              maxLength={MAX_RESPONSE_LENGTH}
              minLength={MIN_RESPONSE_LENGTH}
              required
              onChange={(event) => {
                setResponse(event.target.value);
                setSubmitError(null);
              }}
              placeholder="Explain what you changed, completed, or clarified in response to your mentor’s feedback."
            />
            <p className="text-right text-xs text-ink-400" aria-live="polite">
              {response.length.toLocaleString()} / {MAX_RESPONSE_LENGTH.toLocaleString()} characters
            </p>
            {responseLength < MIN_RESPONSE_LENGTH && (
              <p className="text-sm text-ink-300">
                Enter at least {MIN_RESPONSE_LENGTH} non-whitespace characters.
              </p>
            )}
            {blockedReason && (
              <p className="rounded-lg bg-amber-950/25 p-3 text-sm leading-6 text-amber-200" role="status">
                {blockedReason}
              </p>
            )}
            {submitError && <p className="break-words text-sm text-rose-200" role="alert">{submitError}</p>}
            <div className="flex flex-col-reverse gap-2 border-t border-ink-200 pt-4 sm:flex-row sm:justify-end">
              <Button type="button" variant="secondary" disabled={submitting} onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={!responseValid || submitting}>
                Review resubmission
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
