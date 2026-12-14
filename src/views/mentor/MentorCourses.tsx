'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowUpRight,
  BookOpen,
  BookOpenCheck,
  CheckCircle2,
  Clock3,
  EyeOff,
  ListChecks,
  MessageSquareText,
  Pencil,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui';
import { Badge } from '@/components/ui/Badge';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { MentorCourseForm } from '@/components/courses/MentorCourseForm';
import { CourseMilestonePlanEditor } from '@/components/courses/CourseMilestonePlanEditor';
import { EnrollmentMilestones } from '@/components/courses/EnrollmentMilestones';
import { CourseCompletionPanel } from '@/components/courses/CourseCompletionPanel';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import {
  acceptCourseEnquiry,
  closeCourseEnquiry,
  deleteMentorCourse,
  getMentorCourseEnrollments,
  getMentorCourseEnquiries,
  getMentorCourses,
  respondToCourseEnquiry,
  setMentorCourseAvailable,
  setMentorCoursePublished,
} from '@/services/courseService';
import type { CourseEnrollment, CourseEnquiry, MentorCourse } from '@/types';

type CoursesTab = 'courses' | 'enquiries' | 'enrollments' | 'completion-reviews';

const coursePricing = new Intl.NumberFormat('en-KE', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function priceLabel(course: MentorCourse): string {
  const amount = `KES ${coursePricing.format(course.priceAmount)}`;
  return course.pricingType === 'hourly' ? `${amount}/hour` : amount;
}

function deliveryLabel(method: MentorCourse['deliveryMethod']): string {
  if (method === 'in_person') return 'In person';
  return method === 'hybrid' ? 'Hybrid' : 'Online';
}

function enquiryStatus(enquiry: CourseEnquiry): { label: string; variant: 'amber' | 'green' | 'gray' } {
  if (enquiry.status === 'responded') return { label: 'Responded', variant: 'green' };
  if (enquiry.status === 'closed') return { label: 'Closed', variant: 'gray' };
  if (enquiry.status === 'accepted') return { label: 'Accepted enrolment', variant: 'green' };
  return { label: 'New', variant: 'amber' };
}

function enrollmentStatus(enrollment: CourseEnrollment): { label: string; variant: 'brand' | 'green' | 'gray' } {
  if (enrollment.status === 'completed') return { label: 'Completed', variant: 'brand' };
  if (enrollment.status === 'cancelled') return { label: 'Cancelled', variant: 'gray' };
  return { label: 'Active', variant: 'green' };
}

export function MentorCoursesPage() {
  const { user } = useAuth();
  const { show } = useToast();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab: CoursesTab = searchParams.get('tab') === 'enquiries'
    ? 'enquiries'
    : searchParams.get('tab') === 'enrollments'
      ? 'enrollments'
      : searchParams.get('tab') === 'completion-reviews'
        ? 'completion-reviews'
      : 'courses';
  const [courses, setCourses] = useState<MentorCourse[]>([]);
  const [enquiries, setEnquiries] = useState<CourseEnquiry[]>([]);
  const [enrollments, setEnrollments] = useState<CourseEnrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<MentorCourse | null>(null);
  const [milestoneCourse, setMilestoneCourse] = useState<MentorCourse | null>(null);
  const [responseDrafts, setResponseDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError(false);
    try {
      const [nextCourses, nextEnquiries, nextEnrollments] = await Promise.all([
        getMentorCourses(user.id),
        getMentorCourseEnquiries(user.id),
        getMentorCourseEnrollments(user.id),
      ]);
      setCourses(nextCourses);
      setEnquiries(nextEnquiries);
      setEnrollments(nextEnrollments);
      setResponseDrafts((current) => {
        const drafts = { ...current };
        for (const enquiry of nextEnquiries) {
          drafts[enquiry.id] ??= enquiry.mentorResponse ?? '';
        }
        return drafts;
      });
    } catch (error) {
      setLoadError(true);
      show(error instanceof Error ? error.message : 'Could not load your courses and enquiries.', 'error');
    } finally {
      setLoading(false);
    }
  }, [show, user]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await loadData();
    };
    void run();
    return () => {
      active = false;
    };
  }, [loadData]);

  if (!user) return null;

  const selectTab = (tab: CoursesTab) => {
    const params = new URLSearchParams(searchParams.toString());
    if (tab !== 'courses') params.set('tab', tab);
    else params.delete('tab');
    router.replace(params.toString() ? `${pathname}?${params.toString()}` : pathname, { scroll: false });
  };

  const openCreate = () => {
    setEditingCourse(null);
    setFormOpen(true);
  };

  const openEdit = (course: MentorCourse) => {
    setEditingCourse(course);
    setFormOpen(true);
  };

  const handleSaved = async () => {
    setFormOpen(false);
    await loadData();
  };

  const handlePublish = async (course: MentorCourse, publish: boolean) => {
    setBusyId(course.id);
    try {
      await setMentorCoursePublished(user.id, course.id, publish);
      show(publish ? 'Course published on your profile.' : 'Course unpublished.', 'success');
      await loadData();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not update course publication.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleAvailability = async (course: MentorCourse) => {
    setBusyId(course.id);
    try {
      await setMentorCourseAvailable(user.id, course.id, !course.isAvailable);
      show(course.isAvailable ? 'Course marked as unavailable.' : 'Course is available for enquiries.', 'success');
      await loadData();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not update course availability.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (course: MentorCourse) => {
    if (!window.confirm(`Delete “${course.title}”? Existing enquiries will remain in your inbox.`)) return;
    setBusyId(course.id);
    try {
      await deleteMentorCourse(user.id, course.id);
      show('Course deleted.', 'success');
      await loadData();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not delete this course.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleResponse = async (enquiry: CourseEnquiry) => {
    const response = responseDrafts[enquiry.id] ?? '';
    setBusyId(enquiry.id);
    try {
      await respondToCourseEnquiry(user.id, enquiry.id, response);
      show('Your response was sent to the learner.', 'success');
      await loadData();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not send your response.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptEnquiry = async (enquiry: CourseEnquiry) => {
    setBusyId(enquiry.id);
    try {
      await acceptCourseEnquiry(user.id, enquiry.id);
      show('Learner officially enrolled in your course.', 'success');
      await loadData();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not accept this course enquiry.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCloseEnquiry = async (enquiry: CourseEnquiry) => {
    setBusyId(enquiry.id);
    try {
      await closeCourseEnquiry(user.id, enquiry.id);
      show('Enquiry closed.', 'success');
      await loadData();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not close this enquiry.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <DashboardLayout>
      <PageHeader
        title="My Courses & Learners"
        description="Manage your course offerings, respond to enquiries, and support officially enrolled learners."
        action={
          activeTab === 'courses' ? (
            <Button onClick={openCreate} className="gap-2">
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add a course
            </Button>
          ) : undefined
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-ink-200 bg-ink-800 p-1" role="tablist" aria-label="Course management">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'courses'}
            onClick={() => selectTab('courses')}
            className={`min-h-11 rounded-lg px-4 text-sm font-semibold transition-colors ${activeTab === 'courses' ? 'bg-brand-900 text-white' : 'text-ink-400 hover:text-ink'}`}
          >
            Courses ({courses.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'enquiries'}
            onClick={() => selectTab('enquiries')}
            className={`min-h-11 rounded-lg px-4 text-sm font-semibold transition-colors ${activeTab === 'enquiries' ? 'bg-brand-900 text-white' : 'text-ink-400 hover:text-ink'}`}
          >
            Enquiries ({enquiries.filter((enquiry) => enquiry.status === 'new').length} new)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'enrollments'}
            onClick={() => selectTab('enrollments')}
            className={`min-h-11 rounded-lg px-4 text-sm font-semibold transition-colors ${activeTab === 'enrollments' ? 'bg-brand-900 text-white' : 'text-ink-400 hover:text-ink'}`}
          >
            Enrolled learners ({enrollments.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'completion-reviews'}
            onClick={() => selectTab('completion-reviews')}
            className={`min-h-11 rounded-lg px-4 text-sm font-semibold transition-colors ${activeTab === 'completion-reviews' ? 'bg-brand-900 text-white' : 'text-ink-400 hover:text-ink'}`}
          >
            Completion reviews
          </button>
        </div>
        <Link href={`/mentors/${user.id}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand hover:text-brand-700">
          View public profile <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      {loading ? (
        <div className="card flex min-h-48 items-center justify-center gap-3 text-sm text-ink-300" role="status">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand border-t-transparent" />
          Loading courses and enquiries…
        </div>
      ) : loadError ? (
        <div className="card space-y-3 p-8 text-center" role="alert">
          <p className="text-sm text-ink-400">Your courses and enquiries could not be loaded.</p>
          <Button variant="secondary" onClick={() => void loadData()}>Try again</Button>
        </div>
      ) : activeTab === 'courses' ? (
        courses.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={<BookOpen className="h-6 w-6" />}
              title="Your course list is ready to grow"
              description="Add a course or training programme, choose your KES pricing, and publish it for learners to discover."
              action={<Button onClick={openCreate} className="gap-2"><Plus className="h-4 w-4" />Add a course</Button>}
            />
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {courses.map((course) => (
              <article key={course.id} className="card overflow-hidden p-0">
                {course.coverImage && (
                  <div className="relative aspect-[2.4/1] overflow-hidden bg-ink-700">
                    <Image src={course.coverImage} alt="" fill unoptimized sizes="(max-width: 1024px) 100vw, 50vw" className="object-cover" />
                  </div>
                )}
                <div className="p-5">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <Badge variant={course.isPublished ? 'green' : 'gray'}>
                      {course.isPublished ? 'Published' : 'Draft'}
                    </Badge>
                    <Badge variant={course.isAvailable ? 'brand' : 'amber'}>
                      {course.isAvailable ? 'Available for enquiries' : 'Unavailable'}
                    </Badge>
                    <Badge variant="outline">{course.category}</Badge>
                  </div>
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                    <h2 className="text-lg font-semibold text-ink">{course.title}</h2>
                    <p className="shrink-0 text-lg font-bold text-brand">{priceLabel(course)}</p>
                  </div>
                  <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm leading-6 text-ink-400">{course.description}</p>
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {course.skills.map((skill) => <Badge key={skill} variant="gray">{skill}</Badge>)}
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-300">
                    <span className="inline-flex items-center gap-1.5"><Clock3 className="h-3.5 w-3.5" />{course.duration}</span>
                    <span>{deliveryLabel(course.deliveryMethod)}</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-ink-100 p-4">
                  <Button size="sm" variant="secondary" onClick={() => setMilestoneCourse(course)} disabled={busyId === course.id} className="gap-1">
                    <ListChecks className="h-3.5 w-3.5" />Milestones
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => openEdit(course)} disabled={busyId === course.id} className="gap-1">
                    <Pencil className="h-3.5 w-3.5" />Edit
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => void handleAvailability(course)} disabled={busyId === course.id}>
                    {course.isAvailable ? 'Mark unavailable' : 'Mark available'}
                  </Button>
                  <Button
                    size="sm"
                    variant={course.isPublished ? 'secondary' : 'primary'}
                    onClick={() => void handlePublish(course, !course.isPublished)}
                    disabled={busyId === course.id}
                    className="gap-1"
                  >
                    {course.isPublished ? <><EyeOff className="h-3.5 w-3.5" />Unpublish</> : <><Send className="h-3.5 w-3.5" />Publish</>}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void handleDelete(course)} disabled={busyId === course.id} className="ml-auto gap-1 text-red-500 hover:text-red-600">
                    <Trash2 className="h-3.5 w-3.5" />Delete
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )
      ) : activeTab === 'enrollments' ? (
        enrollments.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={<BookOpenCheck className="h-6 w-6" />}
              title="No learners enrolled yet"
              description="Accept an eligible course enquiry to create an official enrolment and see the learner here."
            />
          </div>
        ) : (
          <div className="space-y-4">
            {enrollments.map((enrollment) => {
              const status = enrollmentStatus(enrollment);
              return (
                <article
                  key={enrollment.id}
                  id={`enrollment-${enrollment.id}`}
                  className={`card space-y-4 ${searchParams.get('enrollmentId') === enrollment.id ? 'border-brand ring-1 ring-brand/40' : ''}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-ink-300">Enrolled learner</p>
                      <h2 className="mt-1 text-lg font-semibold text-ink">{enrollment.learnerName}</h2>
                      <p className="mt-1 text-sm text-ink-400">{enrollment.courseTitle}</p>
                    </div>
                    <Badge variant={status.variant}>{status.label}</Badge>
                  </div>
                  <div className="grid gap-3 rounded-xl bg-ink-900/40 p-4 text-sm sm:grid-cols-2">
                    <p><span className="font-semibold text-ink-300">Enrolled:</span> {new Date(enrollment.enrolledAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}</p>
                    <p><span className="font-semibold text-ink-300">Course:</span> {enrollment.courseCategory} · {enrollment.courseDuration}</p>
                    <p><span className="font-semibold text-ink-300">Price:</span> {enrollment.courseCurrency} {coursePricing.format(enrollment.coursePriceAmount)}{enrollment.coursePricingType === 'hourly' ? '/hour' : ''}</p>
                    <p><span className="font-semibold text-ink-300">Delivery:</span> {deliveryLabel(enrollment.courseDeliveryMethod)}</p>
                    <p className="sm:col-span-2 whitespace-pre-line text-ink-400">{enrollment.courseDescription}</p>
                    <p className="sm:col-span-2 text-ink-400">Skills: {enrollment.courseSkills.join(', ') || 'Not specified'}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {enrollment.conversationId && (
                      <Link href={`/mentor/messages?conversationId=${encodeURIComponent(enrollment.conversationId)}`}>
                        <Button size="sm" variant="secondary" className="gap-1">
                          <MessageSquareText className="h-3.5 w-3.5" />Open learner conversation
                        </Button>
                      </Link>
                    )}
                  </div>
                  <EnrollmentMilestones enrollment={enrollment} viewerRole="mentor" />
                  <CourseCompletionPanel enrollment={enrollment} viewerRole="mentor" />
                </article>
              );
            })}
          </div>
        )
      ) : activeTab === 'completion-reviews' ? (
        enrollments.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={<CheckCircle2 className="h-6 w-6" />}
              title="No completion reviews"
              description="Learners who request final course completion review will appear here."
            />
          </div>
        ) : (
          <div className="space-y-4">
            {enrollments.map((enrollment) => (
              <article key={enrollment.id} className="card space-y-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-300">Completion review</p>
                  <h2 className="mt-1 text-lg font-semibold text-ink">{enrollment.learnerName}</h2>
                  <p className="mt-1 text-sm text-ink-400">{enrollment.courseTitle}</p>
                  <p className="mt-1 text-xs text-ink-300">
                    Enrolled {new Date(enrollment.enrolledAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                  </p>
                </div>
                {enrollment.conversationId && (
                  <Link href={`/mentor/messages?conversationId=${encodeURIComponent(enrollment.conversationId)}`}>
                    <Button size="sm" variant="secondary" className="gap-1">
                      <MessageSquareText className="h-3.5 w-3.5" />Open learner conversation
                    </Button>
                  </Link>
                )}
                <EnrollmentMilestones enrollment={enrollment} viewerRole="mentor" />
                <CourseCompletionPanel enrollment={enrollment} viewerRole="mentor" />
              </article>
            ))}
          </div>
        )
      ) : enquiries.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<MessageSquareText className="h-6 w-6" />}
            title="No course enquiries yet"
            description="When a learner asks about one of your published courses, their message and course details will appear here."
          />
        </div>
      ) : (
        <div className="space-y-4">
          {enquiries.map((enquiry) => {
            const status = enquiryStatus(enquiry);
            return (
              <article key={enquiry.id} id={`enquiry-${enquiry.id}`} className="card space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-300">Course enquiry</p>
                    <h2 className="mt-1 text-lg font-semibold text-ink">{enquiry.courseTitle}</h2>
                    <p className="mt-1 text-xs text-ink-300">
                      Received {new Date(enquiry.createdAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                    </p>
                  </div>
                  <Badge variant={status.variant}>{status.label}</Badge>
                </div>
                <div className="rounded-xl bg-ink-900/40 p-4">
                  <p className="mb-1 text-xs font-semibold text-ink-300">Learner message</p>
                  <p className="whitespace-pre-line text-sm leading-6 text-ink-500">{enquiry.message || 'No message included.'}</p>
                </div>
                {enquiry.mentorResponse && (
                  <div className="rounded-xl border border-emerald-900/50 bg-emerald-950/30 p-4">
                    <p className="mb-1 text-xs font-semibold text-emerald-300">Your response</p>
                    <p className="whitespace-pre-line text-sm leading-6 text-ink-500">{enquiry.mentorResponse}</p>
                  </div>
                )}
                {(enquiry.status === 'new' || enquiry.status === 'responded') && (
                  <div className="space-y-2">
                    <label htmlFor={`response-${enquiry.id}`} className="label">Respond to learner</label>
                    <textarea
                      id={`response-${enquiry.id}`}
                      className="input min-h-24 resize-y"
                      maxLength={2000}
                      placeholder="Answer their question or suggest a next step."
                      value={responseDrafts[enquiry.id] ?? ''}
                      onChange={(event) => setResponseDrafts((current) => ({ ...current, [enquiry.id]: event.target.value }))}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => void handleAcceptEnquiry(enquiry)}
                        disabled={busyId === enquiry.id || !enquiry.courseId}
                        className="gap-1"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />Accept and enrol
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => void handleResponse(enquiry)}
                        disabled={busyId === enquiry.id || !(responseDrafts[enquiry.id] ?? '').trim()}
                        className="gap-1"
                      >
                        <Send className="h-3.5 w-3.5" />{enquiry.status === 'responded' ? 'Update response' : 'Send response'}
                      </Button>
                      <Link
                        href={
                          enquiry.conversationId
                            ? `/mentor/messages?conversationId=${encodeURIComponent(enquiry.conversationId)}`
                            : `/mentor/messages?mentorId=${encodeURIComponent(enquiry.learnerId)}`
                        }
                      >
                        <Button size="sm" variant="secondary" className="gap-1">
                          <MessageSquareText className="h-3.5 w-3.5" />Open messages
                        </Button>
                      </Link>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busyId === enquiry.id}
                        onClick={() => void handleCloseEnquiry(enquiry)}
                        className="ml-auto gap-1"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />Close enquiry
                      </Button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {formOpen && (
        <MentorCourseForm
          mentorId={user.id}
          course={editingCourse}
          onClose={() => setFormOpen(false)}
          onSaved={handleSaved}
        />
      )}
      {milestoneCourse && (
        <CourseMilestonePlanEditor
          courseId={milestoneCourse.id}
          courseTitle={milestoneCourse.title}
          onClose={() => setMilestoneCourse(null)}
          onSaved={() => setMilestoneCourse(null)}
        />
      )}
    </DashboardLayout>
  );
}
