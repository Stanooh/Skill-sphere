'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, ChevronDown, Clock3, RotateCcw } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { CourseCompletionResubmissionDialog } from '@/components/courses/CourseCompletionResubmissionDialog';
import { useToast } from '@/context/ToastContext';
import {
  assignCourseCompletionMilestoneRevision,
  approveCourseCompletion,
  getCourseCompletionEligibility,
  getCourseCompletionMilestoneRevisions,
  getEnrollmentCompletionRequests,
  getEnrollmentMilestoneOptions,
  rejectCourseCompletion,
  requestCourseCompletion,
} from '@/services/courseMilestoneService';
import type { CourseCompletionResubmissionResult } from '@/services/courseMilestoneService';
import type {
  CourseCompletionEligibility,
  CourseCompletionMilestoneRevision,
  CourseCompletionRequest,
  CourseEnrollment,
  EnrollmentMilestoneOption,
} from '@/types';

interface CourseCompletionPanelProps {
  enrollment: CourseEnrollment;
  viewerRole: 'learner' | 'mentor';
}

export function CourseCompletionPanel({
  enrollment,
  viewerRole,
}: CourseCompletionPanelProps) {
  const { show } = useToast();
  const searchParams = useSearchParams();
  const requestedCompletionId = searchParams.get('completionRequestId');
  const [eligibility, setEligibility] = useState<CourseCompletionEligibility | null>(null);
  const [history, setHistory] = useState<CourseCompletionRequest[]>([]);
  const [historyNotice, setHistoryNotice] = useState<string | null>(null);
  const [milestoneOptions, setMilestoneOptions] = useState<EnrollmentMilestoneOption[]>([]);
  const [revisionAssignments, setRevisionAssignments] = useState<CourseCompletionMilestoneRevision[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resubmissionOpen, setResubmissionOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mentorNotes, setMentorNotes] = useState('');
  const [rejectionFeedback, setRejectionFeedback] = useState('');
  const [selectedMilestoneId, setSelectedMilestoneId] = useState('');
  const [selectedRevisionMilestoneIds, setSelectedRevisionMilestoneIds] = useState<string[]>([]);
  const [revisionInstructions, setRevisionInstructions] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setHistoryNotice(null);
    try {
      const [nextEligibility, nextHistory, nextMilestoneOptions] = await Promise.all([
        getCourseCompletionEligibility(enrollment.id),
        getEnrollmentCompletionRequests(enrollment.id),
        getEnrollmentMilestoneOptions(enrollment.id),
      ]);
      const rejectedRequestIds = nextHistory.requests
        .filter((request) => request.status === 'rejected')
        .map((request) => request.id);
      const nextRevisionAssignments = await getCourseCompletionMilestoneRevisions(rejectedRequestIds);
      setEligibility(nextEligibility);
      setHistory(nextHistory.requests);
      setHistoryNotice(
        nextHistory.resubmissionFieldsAvailable
          ? null
          : 'Completion history loaded, but this database does not include learner-response and resubmission-link fields. Apply 20261216000500_course_completion_resubmissions.sql to enable those details.',
      );
      setMilestoneOptions(nextMilestoneOptions);
      setRevisionAssignments(nextRevisionAssignments);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not load course completion status.';
      setLoadError(message);
      show(message, 'error');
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
    if (
      viewerRole !== 'mentor'
      || !requestedCompletionId
      || loading
      || !history.some((request) => request.id === requestedCompletionId)
    ) {
      return;
    }
    document.getElementById(`enrollment-completion-${enrollment.id}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [enrollment.id, history, loading, requestedCompletionId, viewerRole]);

  const handleRequest = async () => {
    if (!eligibility?.eligible) return;
    setBusy(true);
    try {
      await requestCourseCompletion(enrollment.id);
      setConfirmOpen(false);
      show('Completion review requested. Your mentor has been notified.', 'success');
      await load();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not request course completion review.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const pendingRequest = history.find((request) => request.status === 'pending_review')
    ?? (eligibility?.pendingRequestId
      ? history.find((request) => request.id === eligibility.pendingRequestId)
      : undefined);
  const previousRequestForPending = pendingRequest?.resubmitsRequestId
    ? history.find((request) => request.id === pendingRequest.resubmitsRequestId)
    : undefined;

  const handleResubmitted = async (
    result: CourseCompletionResubmissionResult,
  ) => {
    setResubmissionOpen(false);
    show(
      result.notificationSent
        ? 'Completion review resubmitted. Your updated request is awaiting your mentor’s review.'
        : 'Your completion review was resubmitted, but the mentor notification could not be delivered. Please contact your mentor directly.',
      result.notificationSent ? 'success' : 'error',
    );
    await load();
  };

  const handleApprove = async () => {
    if (!pendingRequest) return;
    setBusy(true);
    try {
      const result = await approveCourseCompletion(pendingRequest.id, mentorNotes);
      setMentorNotes('');
      show(
        result.notificationSent
          ? 'Course completion approved.'
          : 'Course completion approved and recorded, but the learner notification could not be delivered. Please notify them directly.',
        result.notificationSent ? 'success' : 'error',
      );
      await load();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not approve course completion.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    if (!pendingRequest) return;
    setBusy(true);
    try {
      const selectedRevisions = selectedRevisionMilestoneIds.map((milestoneId) => ({
        milestoneId,
        instructions: revisionInstructions[milestoneId] ?? '',
      }));
      if (selectedRevisions.some((revision) => revision.instructions.trim().length < 20)) {
        show('Provide revision instructions of at least 20 characters for every selected milestone.', 'error');
        setBusy(false);
        return;
      }
      const result = await rejectCourseCompletion(
        pendingRequest.id,
        rejectionFeedback,
        selectedRevisions,
      );
      setRejectionFeedback('');
      setSelectedMilestoneId('');
      setSelectedRevisionMilestoneIds([]);
      setRevisionInstructions({});
      show(
        result.notificationSent
          ? selectedRevisions.length > 0
            ? `Completion review rejected. ${selectedRevisions.length} milestone(s) were returned for revision and the learner was notified.`
            : 'Completion review rejected and feedback sent to the learner.'
          : selectedRevisions.length > 0
            ? 'Completion review rejected and milestones were returned for revision, but the learner notification could not be delivered. Please notify them directly.'
            : 'Completion review rejected and recorded, but the learner notification could not be delivered. Please notify them directly.',
        result.notificationSent ? 'success' : 'error',
      );
      await load();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not reject course completion.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAssignRevision = async (request: CourseCompletionRequest) => {
    if (!selectedMilestoneId) return;
    setBusy(true);
    try {
      const selectedMilestone = milestoneOptions.find((milestone) => milestone.id === selectedMilestoneId);
      await assignCourseCompletionMilestoneRevision(request.id, selectedMilestoneId);
      setSelectedMilestoneId('');
      show(
        selectedMilestone
          ? `Feedback assigned to ${selectedMilestone.title}. The learner can now revise it.`
          : 'Completion feedback assigned to the selected milestone.',
        'success',
      );
      await load();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not assign completion feedback to this milestone.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div
        id={`enrollment-completion-${enrollment.id}`}
        tabIndex={-1}
        className="scroll-mt-24 flex min-h-24 items-center justify-center gap-3 text-sm text-ink-300"
        role="status"
      >
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-800 border-t-transparent" />
        Loading completion status…
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        id={`enrollment-completion-${enrollment.id}`}
        tabIndex={-1}
        className={`scroll-mt-24 space-y-2 ${
          viewerRole === 'learner'
            ? 'rounded-lg border-l-2 border-rose-400 bg-ink-100/35 p-4'
            : 'rounded-xl border border-ink-200 p-4'
        }`}
        role="alert"
      >
        <p className="break-words text-sm text-ink-300">{loadError}</p>
        <Button size="sm" variant="secondary" onClick={() => void load()}>Try again</Button>
      </div>
    );
  }

  if (!eligibility) return null;

  const outstanding = eligibility.requiredMilestoneCount - eligibility.approvedRequiredMilestoneCount;
  const latest = history[0];
  const latestRejected = latest?.status === 'rejected'
    && !pendingRequest
    && !eligibility.hasPendingRequest
    && !eligibility.completionApproved;
  const latestRevisions = latest
    ? revisionAssignments.filter((revision) => revision.completionRequestId === latest.id)
    : [];
  const latestAssignedMilestoneIds = new Set(
    latestRevisions.map((revision) => revision.enrollmentMilestoneId),
  );
  const latestAssignableMilestones = milestoneOptions.filter(
    (milestone) => milestone.isRequired
      && milestone.status !== 'submitted'
      && !latestAssignedMilestoneIds.has(milestone.id),
  );
  const milestoneTitle = (milestoneId: string) =>
    milestoneOptions.find((milestone) => milestone.id === milestoneId)?.title ?? 'Course milestone';
  const canResubmit = eligibility.eligible
    && enrollment.status === 'active'
    && !eligibility.hasPendingRequest
    && !eligibility.completionApproved;
  const resubmissionBlockedReason = enrollment.status !== 'active'
    ? 'Only an active course enrolment can be resubmitted for completion review.'
    : eligibility.completionApproved
      ? 'This course already has an approved completion.'
      : eligibility.hasPendingRequest
        ? 'A completion review is already awaiting mentor review.'
        : eligibility.requiredMilestoneCount === 0
          ? 'Your mentor must configure at least one required milestone before a completion review can be resubmitted.'
          : outstanding > 0
            ? `Complete the ${outstanding} outstanding required ${outstanding === 1 ? 'milestone' : 'milestones'} and wait for mentor approval before resubmitting.`
            : 'Completion eligibility is being refreshed. Refresh the course completion status before submitting.';

  return (
    <section
      id={`enrollment-completion-${enrollment.id}`}
      tabIndex={-1}
      className={`scroll-mt-24 space-y-4 ${
        viewerRole === 'learner'
          ? 'border-t border-ink-200 pt-5'
          : 'rounded-xl border border-ink-200 bg-ink-100/35 p-4 sm:p-5'
      }`}
      aria-label="Course completion review"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-ink">Final course completion</h3>
          <p className="mt-1 text-sm text-ink-400">
            Mentor approval is separate from milestone progress and certificate issuance.
          </p>
        </div>
        {eligibility.completionApproved ? (
          <Badge variant="green">Completion approved</Badge>
        ) : pendingRequest ? (
          <Badge variant="amber">Awaiting mentor review</Badge>
        ) : eligibility.eligible ? (
          <Badge variant={viewerRole === 'learner' ? 'outline' : 'brand'}>Eligible for final review</Badge>
        ) : (
          <Badge variant="gray">Not yet eligible</Badge>
        )}
      </div>

      {viewerRole === 'learner' ? (
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <p className="text-ink-300">
            <span className="text-ink-400">Required milestones:</span>{' '}
            <span className="font-semibold text-ink">
              {eligibility.approvedRequiredMilestoneCount} / {eligibility.requiredMilestoneCount} approved
            </span>
          </p>
          <p className="text-ink-300">
            <span className="text-ink-400">Optional milestones:</span>{' '}
            <span className="font-semibold text-ink">{eligibility.optionalMilestoneCount}</span>
          </p>
          {eligibility.requiredMilestoneCount === 0 && (
            <p className="text-sm text-amber-200">
              Your mentor must configure required milestones before a completion review can be requested.
            </p>
          )}
          {!eligibility.eligible && eligibility.requiredMilestoneCount > 0 && (
            <p className="text-sm text-ink-300">
              {outstanding > 0
                ? `${outstanding} required ${outstanding === 1 ? 'milestone remains' : 'milestones remain'} for approval.`
                : 'Course milestone eligibility is being refreshed.'}
            </p>
          )}
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-lg bg-ink-800/75 px-3 py-2.5">
            <p className="text-xs font-medium text-ink-300">Required milestones</p>
            <p className="mt-1 text-sm font-semibold text-ink">
              {eligibility.approvedRequiredMilestoneCount} / {eligibility.requiredMilestoneCount} approved
            </p>
          </div>
          <div className="rounded-lg bg-ink-800/75 px-3 py-2.5">
            <p className="text-xs font-medium text-ink-300">Optional milestones</p>
            <p className="mt-1 text-sm font-semibold text-ink">{eligibility.optionalMilestoneCount}</p>
          </div>
          {eligibility.requiredMilestoneCount === 0 && (
            <p className="text-sm text-amber-200 sm:col-span-2">
              The mentor must configure at least one required milestone before final completion review can be requested.
            </p>
          )}
          {!eligibility.eligible && eligibility.requiredMilestoneCount > 0 && (
            <p className="text-sm text-ink-400 sm:col-span-2">
              {outstanding > 0
                ? `${outstanding} required ${outstanding === 1 ? 'milestone remains' : 'milestones remain'} for approval.`
                : 'Course milestone eligibility is being refreshed.'}
            </p>
          )}
        </div>
      )}

      {viewerRole === 'learner' && (
        <>
          {eligibility.completionApproved ? (
            <div className="flex items-start gap-3 rounded-lg bg-emerald-950/25 p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
              <div>
                <p className="font-semibold text-emerald-200">Your course completion was approved</p>
                {eligibility.approvedAt && (
                  <p className="mt-1 text-sm text-ink-400">
                    Approved {new Date(eligibility.approvedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                  </p>
                )}
              </div>
            </div>
          ) : pendingRequest ? (
            <div className="flex items-start gap-3 rounded-lg bg-amber-950/25 p-4">
              <Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div>
                <p className="font-semibold text-amber-200">
                  {pendingRequest.resubmitsRequestId
                    ? 'Completion review resubmitted'
                    : 'Your completion review is awaiting mentor review'}
                </p>
                <p className="mt-1 text-sm text-ink-400">
                  {pendingRequest.resubmitsRequestId
                    ? 'Your updated completion review has been submitted successfully and is awaiting your mentor’s review. '
                    : 'Your completion review is awaiting your mentor’s review. '}
                  {pendingRequest.resubmitsRequestId ? 'Submitted' : 'Requested'}{' '}
                  {new Date(pendingRequest.requestedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}.
                </p>
                {pendingRequest.learnerResponse && (
                  <div className="mt-3 border-l-2 border-brand-500/70 pl-3">
                    <p className="text-xs font-semibold text-ink-300">Your response to the mentor</p>
                    <p className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-ink">
                      {pendingRequest.learnerResponse}
                    </p>
                  </div>
                )}
                {previousRequestForPending && (
                  <p className="mt-2 text-sm text-ink-400">
                    The previous rejection remains in completion request history below.
                  </p>
                )}
              </div>
            </div>
          ) : latestRejected ? (
            <div className="space-y-4 py-1" role="status">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-base font-semibold text-ink">Previous completion request rejected</h4>
                <Badge variant="red">Rejected</Badge>
                {latest.reviewedAt && (
                  <p className="w-full text-sm text-ink-400 sm:w-auto">
                    Reviewed {new Date(latest.reviewedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                  </p>
                )}
              </div>
              <p className="text-sm leading-6 text-ink-300">
                Review your mentor’s feedback and correct any outstanding work. Rejecting final completion does not
                automatically change the status of your milestones; check each milestone’s status and its own feedback.
              </p>
              {latest.mentorFeedback && (
                <blockquote className="rounded-r-lg border-l-2 border-rose-400 bg-ink-900/70 px-4 py-3">
                  <p className="text-xs font-semibold text-ink-300">Mentor feedback</p>
                  <p className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-ink">{latest.mentorFeedback}</p>
                </blockquote>
              )}
              {latestRevisions.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-ink">Milestones requiring revision</p>
                  <ul className="space-y-2 text-sm text-ink-300">
                    {latestRevisions.map((revision) => (
                      <li key={revision.id} className="border-l-2 border-amber-500/70 pl-3">
                        <a
                          href={`#enrollment-milestone-${encodeURIComponent(revision.enrollmentMilestoneId)}`}
                          className="min-h-11 break-words py-1 font-semibold text-ink hover:text-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-700"
                        >
                          {milestoneTitle(revision.enrollmentMilestoneId)}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="rounded-lg bg-ink-100/45 px-3 py-2.5 text-sm leading-6 text-ink-300">
                  No milestone was associated with this decision. If the feedback refers to particular evidence, message
                  your mentor to clarify rather than guessing which milestone they meant.
                </p>
              )}
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <Button
                  type="button"
                  className="min-h-11 w-full sm:w-auto"
                  onClick={() => setResubmissionOpen(true)}
                >
                  Address Feedback &amp; Resubmit
                </Button>
                {!latestRevisions.length && enrollment.conversationId && (
                  <Link href={`/learner/messages?conversationId=${encodeURIComponent(enrollment.conversationId)}`}>
                    <Button className="w-full sm:w-auto" variant="secondary">Ask mentor to identify the milestone</Button>
                  </Link>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  loading={loading}
                  onClick={() => void load()}
                  className="sm:ml-auto"
                >
                  Refresh eligibility
                </Button>
              </div>
              <p className="text-sm leading-6 text-ink-400">
                {eligibility.eligible
                  ? enrollment.status === 'active'
                    ? 'Your required milestones remain approved. Use Address Feedback & Resubmit to send your response and request another final review.'
                    : 'This enrolment is not active, so another completion request cannot be submitted.'
                  : eligibility.requiredMilestoneCount === 0
                    ? 'Ask your mentor to add required milestones before resubmitting.'
                    : outstanding > 0
                      ? 'Resubmit outstanding required work and wait for mentor approval before resubmitting the completion request.'
                      : 'Eligibility is being refreshed. Use Refresh eligibility to check again.'}
              </p>
            </div>
          ) : (
            eligibility.eligible && enrollment.status === 'active' ? (
              <Button onClick={() => setConfirmOpen(true)} className="min-h-11 gap-1">
                <RotateCcw className="h-4 w-4" />Request Completion Review
              </Button>
            ) : eligibility.eligible ? (
              <p className="text-sm leading-6 text-ink-300">
                This enrolment is not active, so a completion request cannot be submitted.
              </p>
            ) : null
          )}
        </>
      )}

      {viewerRole === 'mentor' && pendingRequest && (
        <div className="space-y-4 rounded-xl border border-brand-800 bg-brand-950/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-ink">Completion decision</p>
            <p className="text-xs text-ink-400">
              Requested {new Date(pendingRequest.requestedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
            </p>
          </div>
          {pendingRequest.learnerResponse && (
            <div className="rounded-lg border-l-2 border-brand-500 bg-ink-900/50 px-4 py-3">
              <p className="text-sm font-semibold text-ink">Learner&apos;s response to your feedback</p>
              <p className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-ink">
                {pendingRequest.learnerResponse}
              </p>
            </div>
          )}
          {previousRequestForPending?.status === 'rejected' && (
            <div className="rounded-lg border-l-2 border-amber-500/70 bg-ink-900/40 px-4 py-3">
              <p className="text-sm font-semibold text-ink">
                Previous rejection · {new Date(previousRequestForPending.reviewedAt ?? previousRequestForPending.requestedAt)
                  .toLocaleDateString('en-KE', { dateStyle: 'medium' })}
              </p>
              {previousRequestForPending.mentorFeedback && (
                <p className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-ink-300">
                  {previousRequestForPending.mentorFeedback}
                </p>
              )}
              {revisionAssignments
                .filter((revision) => revision.completionRequestId === previousRequestForPending.id)
                .map((revision) => (
                  <p key={revision.id} className="mt-2 text-sm text-amber-200">
                    Assigned milestone: {milestoneTitle(revision.enrollmentMilestoneId)}
                    {revision.revisionInstructions && (
                      <span className="mt-1 block whitespace-pre-line text-ink-300">
                        {revision.revisionInstructions}
                      </span>
                    )}
                  </p>
                ))}
            </div>
          )}
          <label className="block text-sm font-medium text-ink-300">
            Approval notes (optional)
            <textarea
              className="input mt-1 min-h-20 resize-y"
              value={mentorNotes}
              maxLength={4000}
              onChange={(event) => setMentorNotes(event.target.value)}
              placeholder="Add an optional note to accompany the approval."
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={busy} onClick={() => void handleApprove()}>
              Approve completion
            </Button>
          </div>
          <label className="block text-sm font-medium text-ink-300">
            Rejection feedback (required)
            <textarea
              className="input mt-1 min-h-24 resize-y"
              value={rejectionFeedback}
              maxLength={4000}
              onChange={(event) => setRejectionFeedback(event.target.value)}
              placeholder="Explain what the learner must address before requesting review again."
            />
          </label>
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium text-ink-300">
              Milestone revisions (optional)
            </legend>
            <p className="text-xs leading-5 text-ink-400">
              Leave all milestones unselected for general completion feedback. Select only milestones that need new
              evidence or correction; their previous submissions will remain in history.
            </p>
            {milestoneOptions.filter((milestone) => milestone.isRequired && milestone.status !== 'submitted').length === 0 ? (
              <p className="text-xs text-ink-400">No eligible milestones are available for revision.</p>
            ) : milestoneOptions
              .filter((milestone) => milestone.isRequired && milestone.status !== 'submitted')
              .map((milestone) => {
                const selected = selectedRevisionMilestoneIds.includes(milestone.id);
                return (
                  <div key={milestone.id} className="rounded-lg border border-ink-200 p-3">
                    <label className="flex min-h-11 cursor-pointer items-start gap-2 text-sm font-medium text-ink-300">
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={(event) => {
                          setSelectedRevisionMilestoneIds((current) =>
                            event.target.checked
                              ? [...current, milestone.id]
                              : current.filter((id) => id !== milestone.id),
                          );
                        }}
                        className="mt-1"
                      />
                      <span>
                        {milestone.position + 1}. {milestone.title}
                        <span className="ml-2 text-xs font-normal text-ink-400">
                          ({milestone.status.replace('_', ' ')})
                        </span>
                      </span>
                    </label>
                    {selected && (
                      <label className="mt-2 block text-xs font-medium text-ink-300">
                        Revision instructions
                        <textarea
                          className="input mt-1 min-h-20 resize-y"
                          value={revisionInstructions[milestone.id] ?? ''}
                          maxLength={4000}
                          onChange={(event) => setRevisionInstructions((current) => ({
                            ...current,
                            [milestone.id]: event.target.value,
                          }))}
                          placeholder="Explain exactly what corrected evidence or work this learner must submit."
                        />
                      </label>
                    )}
                  </div>
                );
              })}
          </fieldset>
          <Button
            size="sm"
            variant="destructive"
            loading={busy}
            disabled={
              rejectionFeedback.trim().length < 20
              || selectedRevisionMilestoneIds.some(
                (milestoneId) => (revisionInstructions[milestoneId] ?? '').trim().length < 20,
              )
            }
            onClick={() => void handleReject()}
          >
            Reject completion
          </Button>
        </div>
      )}

      {viewerRole === 'mentor' && latestRejected && latest && latestAssignableMilestones.length > 0 && (
        <div className="space-y-3 rounded-xl border border-amber-900/70 bg-amber-950/20 p-4">
          <div>
            <p className="font-semibold text-amber-200">Associate prior rejection feedback with a milestone</p>
            <p className="mt-1 text-sm leading-5 text-ink-400">
              Use this for an existing rejection that did not have a milestone selected. The association is recorded
              separately; if the selected milestone was approved, it will be returned for revision without deleting its
              submission history.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <select
              className="input min-w-0 flex-1"
              value={selectedMilestoneId}
              onChange={(event) => setSelectedMilestoneId(event.target.value)}
              aria-label="Milestone associated with the latest completion rejection"
            >
              <option value="">Select milestone…</option>
              {latestAssignableMilestones.map((milestone) => (
                <option key={milestone.id} value={milestone.id}>
                  {milestone.position + 1}. {milestone.title} ({milestone.status.replace('_', ' ')})
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="secondary"
              loading={busy}
              disabled={!selectedMilestoneId || !latestAssignableMilestones.some((milestone) => milestone.id === selectedMilestoneId)}
              onClick={() => void handleAssignRevision(latest)}
            >
              Assign for revision
            </Button>
          </div>
        </div>
      )}

      {historyNotice && (
        <p className="rounded-lg bg-amber-950/25 p-3 text-sm leading-6 text-amber-200" role="status">
          {historyNotice}
        </p>
      )}
      {history.length === 0 ? (
        <p className="text-sm text-ink-400" role="status">No previous completion requests.</p>
      ) : (
        <details className="group border-t border-ink-200 pt-3 text-sm">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 font-medium text-ink marker:hidden [&::-webkit-details-marker]:hidden">
            <span>Completion request history</span>
            <span className="flex shrink-0 items-center gap-2">
              <Badge variant="outline">{history.length} {history.length === 1 ? 'request' : 'requests'}</Badge>
              <ChevronDown className="h-4 w-4 text-ink-300 transition-transform group-open:rotate-180" aria-hidden="true" />
            </span>
          </summary>
          <div className="divide-y divide-ink-200">
            {history.map((request) => (
              <article key={request.id} className="space-y-2 py-4 first:pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge
                    variant={request.status === 'approved' ? 'green' : request.status === 'rejected' ? 'red' : 'amber'}
                  >
                    {request.status === 'pending_review'
                      ? 'Pending review'
                      : request.status === 'approved'
                        ? 'Approved'
                        : 'Rejected'}
                  </Badge>
                  <time className="text-xs text-ink-400" dateTime={request.requestedAt}>
                    Requested {new Date(request.requestedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                  </time>
                </div>
                {request.mentorFeedback && (
                  <p className="whitespace-pre-line break-words text-sm leading-6 text-ink-300">{request.mentorFeedback}</p>
                )}
                {request.learnerResponse && (
                  <div className="border-l-2 border-brand-500/70 pl-3">
                    <p className="text-xs font-semibold text-ink-300">Learner&apos;s resubmission response</p>
                    <p className="mt-1 whitespace-pre-line break-words text-sm leading-6 text-ink-300">
                      {request.learnerResponse}
                    </p>
                  </div>
                )}
                {request.resubmitsRequestId && history.find(
                  (previous) => previous.id === request.resubmitsRequestId && previous.status === 'rejected',
                ) && (
                  <p className="text-xs text-ink-400">
                    Resubmitted after a rejected completion request.
                  </p>
                )}
                {revisionAssignments
                  .filter((revision) => revision.completionRequestId === request.id)
                  .map((revision) => (
                    <p key={revision.id} className="mt-2 text-xs text-amber-200">
                      Feedback assigned to {milestoneTitle(revision.enrollmentMilestoneId)} ·{' '}
                      {new Date(revision.assignedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                      {revision.revisionInstructions && (
                        <span className="mt-1 block whitespace-pre-line text-ink-300">
                          {revision.revisionInstructions}
                        </span>
                      )}
                    </p>
                  ))}
                {viewerRole === 'mentor' && request.status === 'rejected' && request.id !== latest?.id && (
                  (() => {
                    const assignedMilestoneIds = new Set(
                      revisionAssignments
                        .filter((revision) => revision.completionRequestId === request.id)
                        .map((revision) => revision.enrollmentMilestoneId),
                    );
                    const assignableMilestones = milestoneOptions.filter(
                      (milestone) =>                       milestone.isRequired
                      && milestone.status !== 'submitted'
                      && !assignedMilestoneIds.has(milestone.id),
                    );
                    if (assignableMilestones.length === 0) return null;
                    return (
                      <div className="mt-3 space-y-2 rounded-lg border border-amber-900/70 bg-amber-950/20 p-3">
                        <p className="text-xs leading-5 text-ink-400">
                          Link this existing rejection to a milestone only if the feedback specifically applies to it.
                          This is recorded separately and preserves the completion decision history.
                        </p>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <select
                            className="input min-w-0 flex-1"
                            value={selectedMilestoneId}
                            onChange={(event) => setSelectedMilestoneId(event.target.value)}
                            aria-label="Milestone associated with this rejection"
                          >
                            <option value="">Select milestone…</option>
                            {assignableMilestones.map((milestone) => (
                              <option key={milestone.id} value={milestone.id}>
                                {milestone.position + 1}. {milestone.title} ({milestone.status.replace('_', ' ')})
                              </option>
                            ))}
                          </select>
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={busy}
                            disabled={!selectedMilestoneId || !assignableMilestones.some((milestone) => milestone.id === selectedMilestoneId)}
                            onClick={() => void handleAssignRevision(request)}
                          >
                            Assign for revision
                          </Button>
                        </div>
                      </div>
                    );
                  })()
                )}
                {request.reviewedAt && (
                  <p className="text-xs text-ink-400">
                    Reviewed <time dateTime={request.reviewedAt}>{new Date(request.reviewedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}</time>
                  </p>
                )}
              </article>
            ))}
          </div>
        </details>
      )}

      {viewerRole === 'learner' && (
        <Modal
          open={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          title="Request course completion review"
          size="md"
        >
          <div className="space-y-4">
            <p className="text-sm leading-6 text-ink-400">
              Confirm that you want your mentor to review final completion for <strong className="text-ink">{enrollment.courseTitle}</strong>.
            </p>
            <div className="space-y-2 rounded-xl bg-ink-900/40 p-4 text-sm text-ink-400">
              <p><span className="font-semibold text-ink-300">Mentor:</span> {enrollment.mentorName}</p>
              <p><span className="font-semibold text-ink-300">Required milestones:</span> {eligibility.approvedRequiredMilestoneCount} / {eligibility.requiredMilestoneCount} approved</p>
              <p><span className="font-semibold text-ink-300">Optional milestones:</span> {eligibility.optionalMilestoneCount}</p>
              <p><span className="font-semibold text-ink-300">Overall required-progress:</span> {eligibility.requiredMilestoneCount > 0 ? Math.round((eligibility.approvedRequiredMilestoneCount / eligibility.requiredMilestoneCount) * 100) : 0}%</p>
            </div>
            <p className="text-xs leading-5 text-ink-400">
              Your mentor will approve or reject the request. Approval is not certificate issuance.
            </p>
            <div className="flex flex-col-reverse gap-2 border-t border-ink-100 pt-4 sm:flex-row sm:justify-end">
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button type="button" loading={busy} onClick={() => void handleRequest()}>
                Send completion request
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {viewerRole === 'learner' && latestRejected && latest && (
        <CourseCompletionResubmissionDialog
          open={resubmissionOpen}
          enrollment={enrollment}
          previousRequest={latest}
          revisions={latestRevisions}
          canSubmit={canResubmit}
          blockedReason={canResubmit ? null : resubmissionBlockedReason}
          onClose={() => setResubmissionOpen(false)}
          onSubmitted={handleResubmitted}
        />
      )}
    </section>
  );
}
