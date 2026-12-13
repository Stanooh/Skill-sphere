'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { BookOpen, CalendarDays, Clock3, MessageSquareText, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Textarea } from '@/components/ui/Input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { getPublishedMentorCourses, submitCourseEnquiry } from '@/services/courseService';
import type { MentorCourse } from '@/types';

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

export function MentorCoursesSection({ mentorId, mentorName }: { mentorId: string; mentorName: string }) {
  const { user } = useAuth();
  const { show } = useToast();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [courses, setCourses] = useState<MentorCourse[]>([]);
  const [loadedMentorId, setLoadedMentorId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [manuallySelectedCourse, setManuallySelectedCourse] = useState<MentorCourse | null>(null);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const requestSequence = useRef(0);
  const courseEnquiryId = searchParams.get('courseEnquiry');
  const currentCourses = loadedMentorId === mentorId ? courses : [];
  const selectedCourse = (manuallySelectedCourse?.mentorId === mentorId ? manuallySelectedCourse : null)
    ?? currentCourses.find((course) => course.id === courseEnquiryId)
    ?? null;

  const loadCourses = useCallback(async () => {
    const request = ++requestSequence.current;
    setLoading(true);
    setLoadError(false);
    try {
      const nextCourses = await getPublishedMentorCourses(mentorId);
      if (request === requestSequence.current) {
        setCourses(nextCourses);
        setLoadedMentorId(mentorId);
      }
    } catch (error) {
      if (request === requestSequence.current) {
        setLoadError(true);
        setLoadedMentorId(mentorId);
        show(error instanceof Error ? error.message : 'Could not load this mentor’s courses.', 'error');
      }
    } finally {
      if (request === requestSequence.current) setLoading(false);
    }
  }, [mentorId, show]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await loadCourses();
    };
    void run();
    return () => {
      active = false;
    };
  }, [loadCourses]);

  const closeEnquiry = () => {
    setManuallySelectedCourse(null);
    setMessage('');
    if (searchParams.has('courseEnquiry')) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('courseEnquiry');
      router.replace(params.toString() ? `${pathname}?${params.toString()}` : pathname, { scroll: false });
    }
  };

  const handleEnquiry = async () => {
    if (!user || user.role !== 'learner' || !selectedCourse || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const enquiry = await submitCourseEnquiry(mentorId, selectedCourse.id, message);
      show('Your enquiry was sent. The mentor has been notified.', 'success');
      if (enquiry.conversationId) {
        router.push(`/learner/messages?conversationId=${encodeURIComponent(enquiry.conversationId)}`);
      } else {
        closeEnquiry();
      }
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not send your course enquiry.', 'error');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const loginNext = selectedCourse
    ? `/mentors/${encodeURIComponent(mentorId)}?courseEnquiry=${encodeURIComponent(selectedCourse.id)}`
    : `/mentors/${encodeURIComponent(mentorId)}`;

  return (
    <section className="card space-y-5 p-5 sm:p-6" aria-labelledby="mentor-courses-heading">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-900 text-brand">
          <BookOpen className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h2 id="mentor-courses-heading" className="text-lg font-bold text-ink">Courses &amp; Pricing</h2>
          <p className="mt-1 text-sm text-ink-400">Explore courses and training programmes offered by {mentorName}.</p>
        </div>
      </div>

      {loading || loadedMentorId !== mentorId ? (
        <div className="flex min-h-32 items-center justify-center gap-3 text-sm text-ink-300" role="status">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand border-t-transparent" />
          Loading course offerings…
        </div>
      ) : loadError ? (
        <div className="rounded-xl border border-ink-200 p-5 text-center">
          <p className="text-sm text-ink-400">Course offerings could not be loaded right now.</p>
          <Button size="sm" variant="secondary" className="mt-3" onClick={() => void loadCourses()}>Try again</Button>
        </div>
      ) : currentCourses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-ink-200 bg-ink-900/20 px-5 py-8 text-center">
          <Sparkles className="mx-auto h-6 w-6 text-brand" aria-hidden="true" />
          <h3 className="mt-3 text-sm font-semibold text-ink">No courses listed just yet</h3>
          <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-ink-400">
            {mentorName} has not published any course offerings. Check back later to see what’s available.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {currentCourses.map((course) => (
            <article key={course.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-ink-200 bg-ink-800">
              {course.coverImage && (
                <div className="relative aspect-[2/1] overflow-hidden bg-ink-700">
                  <Image src={course.coverImage} alt="" fill unoptimized sizes="(max-width: 640px) 100vw, 50vw" className="object-cover" />
                </div>
              )}
              <div className="flex flex-1 flex-col p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{course.category}</Badge>
                  <Badge variant={course.isAvailable ? 'green' : 'gray'}>
                    {course.isAvailable ? 'Available' : 'Currently unavailable'}
                  </Badge>
                </div>
                <h3 className="mt-3 text-base font-semibold text-ink">{course.title}</h3>
                <p className="mt-2 line-clamp-4 text-sm leading-6 text-ink-400">{course.description}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {course.skills.slice(0, 8).map((skill) => <Badge key={skill} variant="gray">{skill}</Badge>)}
                  {course.skills.length > 8 && <Badge variant="gray">+{course.skills.length - 8} more</Badge>}
                </div>
                <p className="mt-4 text-xl font-bold text-brand">{priceLabel(course)}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-300">
                  <span className="inline-flex items-center gap-1.5"><Clock3 className="h-3.5 w-3.5" />{course.duration}</span>
                  <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" />{deliveryLabel(course.deliveryMethod)}</span>
                </div>
                <Button
                  className="mt-4 w-full gap-2"
                  disabled={!course.isAvailable || (!!user && user.role !== 'learner') || user?.id === mentorId}
                  onClick={() => setManuallySelectedCourse(course)}
                >
                  <MessageSquareText className="h-4 w-4" aria-hidden="true" />
                  {!course.isAvailable ? 'Currently unavailable' : user && user.role !== 'learner' ? 'Learners can enquire' : 'Enquire About This Course'}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal open={!!selectedCourse} onClose={closeEnquiry} title="Enquire about this course">
        {selectedCourse && (
          <div className="space-y-4">
            <div className="rounded-xl bg-ink-900/40 p-4">
              <p className="font-semibold text-ink">{selectedCourse.title}</p>
              <p className="mt-1 text-sm text-ink-400">{priceLabel(selectedCourse)} · {selectedCourse.duration}</p>
            </div>
            {!user ? (
              <>
                <p className="text-sm leading-6 text-ink-400">
                  Sign in or create a learner account to send your enquiry to {mentorName}. Your course selection will be kept.
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Link href={`/login?next=${encodeURIComponent(loginNext)}`} className="flex-1">
                    <Button fullWidth>Sign in</Button>
                  </Link>
                  <Link href={`/register?next=${encodeURIComponent(loginNext)}`} className="flex-1">
                    <Button fullWidth variant="secondary">Create account</Button>
                  </Link>
                </div>
              </>
            ) : user.role !== 'learner' || user.id === mentorId ? (
              <p className="text-sm leading-6 text-ink-400">Only learners can enquire about a mentor’s course.</p>
            ) : (
              <>
                <Textarea
                  label="Message (optional)"
                  rows={4}
                  maxLength={2000}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  placeholder="Ask a question or tell the mentor what you hope to learn."
                />
                <p className="text-xs text-ink-300">{message.length}/2,000 characters</p>
                <div className="flex gap-2">
                  <Button variant="secondary" fullWidth disabled={submitting} onClick={closeEnquiry}>Cancel</Button>
                  <Button fullWidth loading={submitting} onClick={() => void handleEnquiry()}>
                    {submitting ? 'Sending…' : 'Send enquiry'}
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>
    </section>
  );
}
