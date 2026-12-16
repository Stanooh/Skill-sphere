'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { type ReactNode } from 'react';
import { ArrowRight, BookOpen, BookOpenCheck, MessageSquareText } from 'lucide-react';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { EnrollmentMilestones } from '@/components/courses/EnrollmentMilestones';
import { CourseCompletionPanel } from '@/components/courses/CourseCompletionPanel';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/Card';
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

function statusLabel(enquiry: CourseEnquiry): { label: string; variant: 'brand' | 'amber' | 'green' | 'gray' } {
  if (enquiry.status === 'accepted') return { label: 'Accepted · enrolled', variant: 'green' };
  if (enquiry.status === 'responded') return { label: 'Mentor responded', variant: 'brand' };
  if (enquiry.status === 'closed') return { label: 'Closed', variant: 'gray' };
  return { label: 'New · awaiting response', variant: 'amber' };
}

function enrollmentStatus(enrollment: CourseEnrollment): { label: string; variant: 'brand' | 'green' | 'gray' } {
  if (enrollment.status === 'completed') return { label: 'Completed', variant: 'brand' };
  if (enrollment.status === 'cancelled') return { label: 'Cancelled', variant: 'gray' };
  return { label: 'Active', variant: 'green' };
}

function SummaryCard({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: number;
  detail: string;
  icon: ReactNode;
}) {
  return (
    <Card className="h-full">
      <CardContent className="flex items-center justify-between gap-3 pt-4 sm:pt-5">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink-400">{label}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{value}</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-300">{detail}</p>
        </div>
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-800">
          {icon}
        </span>
      </CardContent>
    </Card>
  );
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

  const activeCourseCount = enrollments.filter((enrollment) => enrollment.status === 'active').length;
  const newEnquiryCount = enquiries.filter((enquiry) => enquiry.status === 'new').length;
  const respondedEnquiryCount = enquiries.filter((enquiry) => enquiry.status === 'responded').length;

  return (
    <DashboardLayout variant="learner-dashboard">
      <div className="space-y-8">
        <header className="space-y-5">
          <PageHeader
            title="My Courses & Enquiries"
            description="Follow your learning progress, review mentor feedback, and keep track of your course conversations."
            action={(
              <Link href="/mentors" className="btn-primary min-h-11 w-full sm:w-auto">
                Explore mentors <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
          />
          {!loading && !loadError && (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <SummaryCard
                label="Active courses"
                value={activeCourseCount}
                detail="Courses you are currently learning"
                icon={<BookOpenCheck className="h-5 w-5" aria-hidden="true" />}
              />
              <SummaryCard
                label="New enquiries"
                value={newEnquiryCount}
                detail="Waiting for a mentor response"
                icon={<BookOpen className="h-5 w-5" aria-hidden="true" />}
              />
              <SummaryCard
                label="Mentor responses"
                value={respondedEnquiryCount}
                detail="Enquiries with a response to review"
                icon={<MessageSquareText className="h-5 w-5" aria-hidden="true" />}
              />
            </div>
          )}
        </header>
      {completionRequestId && completionFeedbackLoading && (
        <div className="card flex items-center gap-3 p-4 text-sm text-ink-400" role="status">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />
          Loading completion feedback…
        </div>
      )}
      {completionFeedbackError && (
        <div className="card flex flex-wrap items-center justify-between gap-3 border border-rose-800 p-4" role="alert">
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
      ) : (
        <>
          <section aria-labelledby="learner-enrollments-heading" className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="learner-enrollments-heading" className="text-xl font-semibold tracking-tight text-ink">Your courses</h2>
                <p className="mt-1 text-sm text-ink-400">Mentor-accepted courses and your learning progress.</p>
              </div>
              <Badge variant="outline">{enrollments.length} {enrollments.length === 1 ? 'course' : 'courses'}</Badge>
            </div>
            {enrollments.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<BookOpenCheck className="h-6 w-6" />}
                  title="No enrolled courses yet"
                  description="When a mentor accepts one of your course enquiries, the course and its learning milestones will appear here."
                  action={(
                    <Link href="/mentors" className="btn-primary min-h-11">
                      Find a mentor <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  )}
                />
              </Card>
            ) : (
              enrollments.map((enrollment) => {
                const status = enrollmentStatus(enrollment);
                const highlighted = focusedEnrollmentId === enrollment.id;
                const sourceEnquiry = enquiries.find((enquiry) => enquiry.id === enrollment.sourceEnquiryId);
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
                  <Card
                    key={enrollment.id}
                    id={`enrollment-${enrollment.id}`}
                    className={highlighted ? 'border-brand-700 ring-1 ring-brand-800/50' : ''}
                  >
                    <CardHeader className="flex flex-wrap items-start justify-between gap-4 border-b border-ink-200 bg-ink-100/35">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="brand">Course enrolment</Badge>
                          {sourceEnquiry?.status === 'accepted' && (
                            <span className="text-xs text-ink-300">Accepted enquiry</span>
                          )}
                        </div>
                        <h3 className="mt-2 break-words text-xl font-semibold tracking-tight text-ink">{enrollment.courseTitle}</h3>
                        <p className="mt-1 break-words text-sm text-ink-400">Mentor · {enrollment.mentorName}</p>
                        <p className="mt-1 text-xs text-ink-300">
                          Enrolled {new Date(enrollment.enrolledAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                        </p>
                      </div>
                      <Badge variant={status.variant} className="shrink-0">{status.label}</Badge>
                    </CardHeader>
                    <CardContent className="space-y-5 pt-4 sm:pt-5">
                      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        {[
                          ['Category', enrollment.courseCategory],
                          ['Duration', enrollment.courseDuration],
                          ['Format', enrollment.courseDeliveryMethod.replace('_', ' ')],
                          [
                            'Tuition',
                            `${enrollment.courseCurrency} ${new Intl.NumberFormat('en-KE', { maximumFractionDigits: 2 }).format(enrollment.coursePriceAmount)}${enrollment.coursePricingType === 'hourly' ? '/hour' : ''}`,
                          ],
                        ].map(([label, value]) => (
                          <div key={label} className="min-w-0 rounded-lg bg-ink-100/50 px-3 py-2.5">
                            <dt className="text-xs font-medium text-ink-300">{label}</dt>
                            <dd className="mt-1 break-words text-sm font-medium capitalize text-ink">{value}</dd>
                          </div>
                        ))}
                      </dl>
                      <div className="space-y-2">
                        <p className="whitespace-pre-line break-words text-sm leading-6 text-ink-400">
                          {enrollment.courseDescription}
                        </p>
                        <p className="break-words text-xs leading-5 text-ink-300">
                          Skills · {enrollment.courseSkills.join(', ') || 'Not specified'}
                        </p>
                      </div>
                    </CardContent>
                    <CardFooter>
                      {enrollment.mentorId && (
                        <Link href={`/mentors/${encodeURIComponent(enrollment.mentorId)}`}>
                          <Button size="sm" variant="secondary" className="min-h-11">View mentor profile</Button>
                        </Link>
                      )}
                      {enrollment.conversationId && (
                        <Link href={`/learner/messages?conversationId=${encodeURIComponent(enrollment.conversationId)}`}>
                          <Button size="sm" variant="secondary" className="min-h-11 gap-1">
                            <MessageSquareText className="h-3.5 w-3.5" />Message mentor
                          </Button>
                        </Link>
                      )}
                    </CardFooter>
                    <div className="space-y-5 px-4 pb-4 sm:px-5 sm:pb-5">
                      <EnrollmentMilestones
                        enrollment={enrollment}
                        viewerRole="learner"
                        completionFeedback={rejectedFeedback}
                      />
                      <CourseCompletionPanel enrollment={enrollment} viewerRole="learner" />
                    </div>
                  </Card>
                );
              })
            )}
          </section>

          <section aria-labelledby="learner-enquiries-heading" className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 id="learner-enquiries-heading" className="text-xl font-semibold tracking-tight text-ink">Course enquiries</h2>
                <p className="mt-1 text-sm text-ink-400">Enquiries are conversations, not enrolments, until accepted by a mentor.</p>
              </div>
              <Badge variant="outline">{enquiries.length} {enquiries.length === 1 ? 'enquiry' : 'enquiries'}</Badge>
            </div>
            {enquiries.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<BookOpen className="h-6 w-6" />}
                  title="No course enquiries yet"
                  description="Explore mentor profiles and ask about a course that fits your learning goals."
                  action={(
                    <Link href="/mentors" className="btn-primary min-h-11">
                      Explore mentors <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  )}
                />
              </Card>
            ) : enquiries.map((enquiry) => {
            const status = statusLabel(enquiry);
            const highlighted = searchParams.get('enquiryId') === enquiry.id;
            const acceptedEnrollment = enquiry.status === 'accepted'
              ? enrollments.find((enrollment) => enrollment.sourceEnquiryId === enquiry.id)
              : undefined;
            return (
              <Card
                key={enquiry.id}
                id={`enquiry-${enquiry.id}`}
                className={highlighted ? 'border-brand-700 ring-1 ring-brand-800/50' : ''}
              >
                <CardHeader className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-300">Course enquiry</p>
                    <h3 className="mt-1 break-words text-lg font-semibold text-ink">{enquiry.courseTitle}</h3>
                    <p className="mt-1 text-xs text-ink-300">
                      Sent {new Date(enquiry.createdAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                    </p>
                  </div>
                  <Badge variant={status.variant} className="shrink-0">{status.label}</Badge>
                </CardHeader>
                <CardContent className="space-y-4">
                  {enquiry.status === 'accepted' && (
                    <p className="text-sm leading-6 text-ink-400">
                      This enquiry was accepted and is now an official course enrolment. Enrolment progress is shown in Your courses.
                    </p>
                  )}
                  {enquiry.message && (
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-ink-300">Your message</p>
                      <p className="whitespace-pre-line break-words text-sm leading-6 text-ink-400">{enquiry.message}</p>
                    </div>
                  )}
                  {enquiry.mentorResponse ? (
                    <div className="space-y-1 border-t border-ink-200 pt-3">
                      <p className="text-xs font-semibold text-ink-300">Mentor response</p>
                      <p className="whitespace-pre-line break-words text-sm leading-6 text-ink-400">{enquiry.mentorResponse}</p>
                    </div>
                  ) : enquiry.status !== 'accepted' && enquiry.status !== 'closed' ? (
                    <p className="text-sm text-ink-400">Your mentor can reply to this enquiry here.</p>
                  ) : null}
                </CardContent>
                <CardFooter>
                  <Link href={`/mentors/${encodeURIComponent(enquiry.mentorId)}`}>
                    <Button size="sm" variant="secondary" className="min-h-11">View mentor profile</Button>
                  </Link>
                  <Link
                    href={
                      enquiry.conversationId
                        ? `/learner/messages?conversationId=${encodeURIComponent(enquiry.conversationId)}`
                        : `/learner/messages?mentorId=${encodeURIComponent(enquiry.mentorId)}`
                    }
                  >
                    <Button size="sm" variant="secondary" className="min-h-11 gap-1">
                      <MessageSquareText className="h-3.5 w-3.5" />Message mentor
                    </Button>
                  </Link>
                  {acceptedEnrollment && (
                    <a href={`#enrollment-${encodeURIComponent(acceptedEnrollment.id)}`} className="btn-ghost min-h-11">
                      View course progress <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </a>
                  )}
                </CardFooter>
              </Card>
            );
          })}
          </section>
        </>
      )}
      </div>
    </DashboardLayout>
  );
}
