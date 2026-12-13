'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BookOpen, MessageSquareText } from 'lucide-react';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { getLearnerCourseEnquiries } from '@/services/courseService';
import type { CourseEnquiry } from '@/types';

function statusLabel(enquiry: CourseEnquiry): { label: string; variant: 'amber' | 'green' | 'gray' } {
  if (enquiry.status === 'responded') return { label: 'Mentor responded', variant: 'green' };
  if (enquiry.status === 'closed') return { label: 'Closed', variant: 'gray' };
  return { label: 'Awaiting response', variant: 'amber' };
}

export function LearnerCourseEnquiriesPage() {
  const { user } = useAuth();
  const { show } = useToast();
  const searchParams = useSearchParams();
  const [enquiries, setEnquiries] = useState<CourseEnquiry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadEnquiries = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError(false);
    try {
      setEnquiries(await getLearnerCourseEnquiries(user.id));
    } catch (error) {
      setLoadError(true);
      show(error instanceof Error ? error.message : 'Could not load your course enquiries.', 'error');
    } finally {
      setLoading(false);
    }
  }, [show, user]);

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

  if (!user) return null;

  return (
    <DashboardLayout>
      <PageHeader
        title="Course Enquiries"
        description="Follow your conversations with mentors about their courses and training programmes."
      />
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
      ) : enquiries.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title="No course enquiries yet"
            description="Visit a mentor’s public profile to explore their courses and ask about an offering that interests you."
            action={<Link href="/mentors"><Button>Explore mentors</Button></Link>}
          />
        </div>
      ) : (
        <div className="space-y-4">
          {enquiries.map((enquiry) => {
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
        </div>
      )}
    </DashboardLayout>
  );
}
