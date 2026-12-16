'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BookOpen, BookOpenCheck, MessageSquareText } from 'lucide-react';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { EnrollmentMilestones } from '@/components/courses/EnrollmentMilestones';
import { CourseCompletionPanel } from '@/components/courses/CourseCompletionPanel';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import {
  getCourseCompletionMilestoneRevisions,
  getCourseCompletionRequest,
} from '@/services/courseMilestoneService';
import { getLearnerCourseEnrollments, getLearnerCourseEnquiries } from '@/services/courseService';
import type {
  CourseCompletionMilestoneRevision,
  CourseCompletionRequest,
  CourseEnrollment,
  CourseEnquiry,
} from '@/types';

function statusLabel(enquiry: CourseEnquiry): { label: string; variant: 'amber' | 'green' | 'gray' } {
  if (enquiry.status === 'accepted') return { label: 'Officially enrolled', variant: 'green' };
  if (enquiry.status === 'responded') return { label: 'Mentor responded', variant: 'green' };
  if (enquiry.status === 'closed') return { label: 'Closed', variant: 'gray' };
  return { label: 'Awaiting response', variant: 'amber' };
}

function enrollmentStatus(enrollment: CourseEnrollment): { label: string; variant: 'brand' | 'green' | 'gray' } {
  if (enrollment.status === 'completed') return { label: 'Completed', variant: 'brand' };
  if (enrollment.status === 'cancelled') return { label: 'Cancelled', variant: 'gray' };
  return { label: 'Active', variant: 'green' };
}

export function LearnerCourseEnquiriesPage() {
  const { user } = useAuth();
  const { show } = useToast();
  const searchParams = useSearchParams();
  const completionRequestId = searchParams.get('completionRequestId');
  const requestedEnrollmentId = searchParams.get('enrollmentId');
  const [enquiries, setEnquiries] = useState<CourseEnquiry[]>([]);
  const [enrollments, setEnrollments] = useState<CourseEnrollment[]>([]);
  const [completionFocus, setCompletionFocus] = useState<CourseCompletionRequest | null>(null);
  const [completionRevisions, setCompletionRevisions] = useState<CourseCompletionMilestoneRevision[]>([]);
  const [focusedEnrollmentId, setFocusedEnrollmentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [completionFeedbackLoading, setCompletionFeedbackLoading] = useState(false);
  const [completionFeedbackError, setCompletionFeedbackError] = useState<string | null>(null);

  const loadCompletionFeedback = useCallback(async (availableEnrollments: CourseEnrollment[]) => {
    if (!user) return;
    if (!completionRequestId) {
      setCompletionFocus(null);
      setCompletionRevisions([]);
      setCompletionFeedbackError(null);
      setCompletionFeedbackLoading(false);
      return;
    }

    setCompletionFeedbackLoading(true);
    setCompletionFeedbackError(null);
    try {
      const requestedCompletion = await getCourseCompletionRequest(completionRequestId);
      const ownedCompletion = requestedCompletion?.learnerId === user.id ? requestedCompletion : null;
      const nextCompletionRevisions = ownedCompletion?.status === 'rejected'
        ? await getCourseCompletionMilestoneRevisions([ownedCompletion.id])
        : [];
      setCompletionFocus(ownedCompletion);
      setCompletionRevisions(nextCompletionRevisions);
      setFocusedEnrollmentId(
        ownedCompletion && availableEnrollments.some((enrollment) => enrollment.id === ownedCompletion.enrollmentId)
          ? ownedCompletion.enrollmentId
          : requestedEnrollmentId && availableEnrollments.some((enrollment) => enrollment.id === requestedEnrollmentId)
            ? requestedEnrollmentId
          : null,
      );
    } catch (error) {
      setCompletionFocus(null);
      setCompletionRevisions([]);
      setCompletionFeedbackError(
        error instanceof Error
          ? error.message
          : 'Could not load completion feedback. Your courses and enquiries remain available.',
      );
    } finally {
      setCompletionFeedbackLoading(false);
    }
  }, [completionRequestId, requestedEnrollmentId, user]);

  const loadEnquiries = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError(false);
    let loadedEnrollments: CourseEnrollment[] | null = null;
    try {
      const [nextEnquiries, nextEnrollments] = await Promise.all([
        getLearnerCourseEnquiries(user.id),
        getLearnerCourseEnrollments(user.id),
      ]);
      loadedEnrollments = nextEnrollments;
      setEnquiries(nextEnquiries);
      setEnrollments(nextEnrollments);
      setFocusedEnrollmentId(
        requestedEnrollmentId && nextEnrollments.some((enrollment) => enrollment.id === requestedEnrollmentId)
          ? requestedEnrollmentId
          : null,
      );
    } catch (error) {
      setLoadError(true);
      show(error instanceof Error ? error.message : 'Could not load your course enquiries.', 'error');
    } finally {
      setLoading(false);
    }
    if (loadedEnrollments) await loadCompletionFeedback(loadedEnrollments);
  }, [loadCompletionFeedback, requestedEnrollmentId, show, user]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await loadEnquiries();
    };
    void run();
    return () => {
      active = false;
    };
  }, [loadEnquiries]);

  useEffect(() => {
    if (loading || !focusedEnrollmentId) return;
    const firstRevision = completionRevisions[0];
    const targetId = completionFocus?.status === 'rejected'
      ? firstRevision
        ? `enrollment-milestone-${firstRevision.enrollmentMilestoneId}`
        : `enrollment-milestones-${focusedEnrollmentId}`
      : `enrollment-completion-${focusedEnrollmentId}`;
    document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [completionFocus?.id, completionFocus?.status, completionRevisions, focusedEnrollmentId, loading]);

  if (!user) return null;

  return (
    <DashboardLayout>
      <PageHeader
        title="My Courses & Enquiries"
        description="Official enrolments are created only after a mentor accepts your course enquiry."
      />
      {completionRequestId && completionFeedbackLoading && (
        <div className="card mb-4 flex items-center gap-3 p-4 text-sm text-ink-400" role="status">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />
          Loading completion feedback…
        </div>
      )}
      {completionFeedbackError && (
        <div className="card mb-4 flex flex-wrap items-center justify-between gap-3 border border-rose-800 p-4" role="alert">
          <p className="text-sm text-rose-200">{completionFeedbackError}</p>
          <Button size="sm" variant="secondary" onClick={() => void loadCompletionFeedback(enrollments)}>
            Retry feedback
          </Button>
        </div>
      )}
      {loading ? (
        <div className="card flex min-h-48 items-center justify-center gap-3 text-sm text-ink-300" role="status">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand border-t-transparent" />
          Loading your enquiries…
        </div>
      ) : loadError ? (
        <div className="card space-y-3 p-8 text-center" role="alert">
          <p className="text-sm text-ink-400">Your course enquiries could not be loaded.</p>
          <Button variant="secondary" onClick={() => void loadEnquiries()}>Try again</Button>
        </div>
      ) : enquiries.length === 0 && enrollments.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title="No course enquiries yet"
            description="Visit a mentor’s public profile to explore their courses and ask about an offering that interests you."
            action={<Link href="/mentors"><Button>Explore mentors</Button></Link>}
          />
        </div>
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="learner-enrollments-heading" className="space-y-4">
            <div>
              <h2 id="learner-enrollments-heading" className="text-xl font-semibold text-ink">Official course enrolments</h2>
              <p className="mt-1 text-sm text-ink-400">These are courses your mentor has formally accepted you into.</p>
            </div>
            {enrollments.length === 0 ? (
              <div className="card">
                <EmptyState
                  icon={<BookOpenCheck className="h-6 w-6" />}
                  title="No official course enrolments yet"
                  description="Pending enquiries do not count as enrolments. Your course will appear here after the mentor accepts it."
                />
              </div>
            ) : (
              enrollments.map((enrollment) => {
                const status = enrollmentStatus(enrollment);
                const highlighted = focusedEnrollmentId === enrollment.id;
                const rejectedFeedback = completionFocus?.status === 'rejected'
                  && completionFocus.enrollmentId === enrollment.id
                  && completionFocus.mentorFeedback
                  ? {
                    feedback: completionFocus.mentorFeedback,
                    reviewedAt: completionFocus.reviewedAt,
                    revisions: completionRevisions.filter(
                      (revision) => revision.completionRequestId === completionFocus.id,
                    ),
                  }
                  : undefined;
                return (
                  <article
                    key={enrollment.id}
                    id={`enrollment-${enrollment.id}`}
                    className={`card space-y-4 ${highlighted ? 'border-brand ring-1 ring-brand/40' : ''}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-ink-300">Official enrolment</p>
                        <h3 className="mt-1 text-lg font-semibold text-ink">{enrollment.courseTitle}</h3>
                        <p className="mt-1 text-sm text-ink-400">Mentor: {enrollment.mentorName}</p>
                        <p className="mt-1 text-xs text-ink-300">
                          Enrolled {new Date(enrollment.enrolledAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                        </p>
                      </div>
                      <Badge variant={status.variant}>{status.label}</Badge>
                    </div>
                    <div className="rounded-xl bg-ink-900/40 p-4">
                      <p className="text-sm font-semibold text-ink-300">{enrollment.courseCategory} · {enrollment.courseDuration}</p>
                      <p className="mt-2 whitespace-pre-line text-sm leading-6 text-ink-500">{enrollment.courseDescription}</p>
                      <p className="mt-2 text-xs text-ink-400">
                        Skills: {enrollment.courseSkills.join(', ') || 'Not specified'} · {enrollment.courseDeliveryMethod.replace('_', ' ')}
                      </p>
                      <p className="mt-1 text-xs text-ink-400">
                        {enrollment.courseCurrency} {new Intl.NumberFormat('en-KE', { maximumFractionDigits: 2 }).format(enrollment.coursePriceAmount)}{enrollment.coursePricingType === 'hourly' ? '/hour' : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 border-t border-ink-100 pt-3">
                      {enrollment.mentorId && (
                        <Link href={`/mentors/${encodeURIComponent(enrollment.mentorId)}`}>
                          <Button size="sm" variant="secondary">View mentor profile</Button>
                        </Link>
                      )}
                      {enrollment.conversationId && (
                        <Link href={`/learner/messages?conversationId=${encodeURIComponent(enrollment.conversationId)}`}>
                          <Button size="sm" variant="secondary" className="gap-1">
                            <MessageSquareText className="h-3.5 w-3.5" />Message mentor
                          </Button>
                        </Link>
                      )}
                    </div>
                    <EnrollmentMilestones
                      enrollment={enrollment}
                      viewerRole="learner"
                      completionFeedback={rejectedFeedback}
                    />
                    <CourseCompletionPanel enrollment={enrollment} viewerRole="learner" />
                  </article>
                );
              })
            )}
          </section>

          <section aria-labelledby="learner-enquiries-heading" className="space-y-4">
            <div>
              <h2 id="learner-enquiries-heading" className="text-xl font-semibold text-ink">Course enquiries</h2>
              <p className="mt-1 text-sm text-ink-400">Enquiries remain separate from official course enrolments.</p>
            </div>
            {enquiries.filter((enquiry) => enquiry.status !== 'accepted').length === 0 ? (
              <div className="card">
                <EmptyState
                  icon={<BookOpen className="h-6 w-6" />}
                  title="No pending or previous enquiries"
                  description="Visit a mentor’s public profile to explore courses and ask about an offering."
                  action={<Link href="/mentors"><Button>Explore mentors</Button></Link>}
                />
              </div>
            ) : enquiries.filter((enquiry) => enquiry.status !== 'accepted').map((enquiry) => {
            const status = statusLabel(enquiry);
            const highlighted = searchParams.get('enquiryId') === enquiry.id;
            return (
              <article
                key={enquiry.id}
                id={`enquiry-${enquiry.id}`}
                className={`card space-y-4 ${highlighted ? 'border-brand ring-1 ring-brand/40' : ''}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-300">Course enquiry</p>
                    <h2 className="mt-1 text-lg font-semibold text-ink">{enquiry.courseTitle}</h2>
                    <p className="mt-1 text-xs text-ink-300">
                      Sent {new Date(enquiry.createdAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                    </p>
                  </div>
                  <Badge variant={status.variant}>{status.label}</Badge>
                </div>
                {enquiry.message && (
                  <div className="rounded-xl bg-ink-900/40 p-4">
                    <p className="mb-1 text-xs font-semibold text-ink-300">Your message</p>
                    <p className="whitespace-pre-line text-sm leading-6 text-ink-500">{enquiry.message}</p>
                  </div>
                )}
                {enquiry.mentorResponse ? (
                  <div className="rounded-xl border border-emerald-900/50 bg-emerald-950/30 p-4">
                    <p className="mb-1 text-xs font-semibold text-emerald-300">Mentor response</p>
                    <p className="whitespace-pre-line text-sm leading-6 text-ink-500">{enquiry.mentorResponse}</p>
                  </div>
                ) : (
                  <p className="text-sm text-ink-400">The mentor will be notified and can reply here.</p>
                )}
                <div className="flex flex-wrap gap-2 border-t border-ink-100 pt-3">
                  <Link href={`/mentors/${encodeURIComponent(enquiry.mentorId)}`}>
                    <Button size="sm" variant="secondary">View mentor profile</Button>
                  </Link>
                  <Link
                    href={
                      enquiry.conversationId
                        ? `/learner/messages?conversationId=${encodeURIComponent(enquiry.conversationId)}`
                        : `/learner/messages?mentorId=${encodeURIComponent(enquiry.mentorId)}`
                    }
                  >
                    <Button size="sm" variant="secondary" className="gap-1">
                      <MessageSquareText className="h-3.5 w-3.5" />Message mentor
                    </Button>
                  </Link>
                </div>
              </article>
            );
          })}
          </section>
        </div>
      )}
    </DashboardLayout>
  );
}
