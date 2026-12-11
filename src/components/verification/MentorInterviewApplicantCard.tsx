'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, ExternalLink, Loader2, RotateCw, Video } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { getMyMentorInterview } from '@/services/mentorInterviewService';
import type { MentorInterview } from '@/types';

function formatInterviewTime(value: string, timezone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timezone,
    timeZoneName: 'short',
  }).format(new Date(value));
}

export function MentorInterviewApplicantCard({ applicationId }: { applicationId: string }) {
  const [interview, setInterview] = useState<MentorInterview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    getMyMentorInterview(applicationId).then((value) => {
      if (active) setInterview(value);
    }).catch(() => {
      if (active) setLoadError(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [applicationId]);

  const loadInterview = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      setInterview(await getMyMentorInterview(applicationId));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [applicationId]);

  if (!loading && !loadError && !interview) return null;

  return (
    <section className="card mt-6 p-6" aria-labelledby="applicant-interview-heading">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-brand-50 p-2.5 text-brand-800">
          <CalendarClock className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 id="applicant-interview-heading" className="font-semibold text-ink">Mentor interview</h2>
          {loading ? (
            <p className="mt-2 flex items-center gap-2 text-sm text-ink-400" role="status">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Loading interview details…
            </p>
          ) : loadError ? (
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <p className="text-sm text-red-700" role="alert">Interview details could not be loaded.</p>
              <Button type="button" size="sm" variant="outline" onClick={() => void loadInterview()}>
                <RotateCw className="h-4 w-4" aria-hidden="true" /> Try again
              </Button>
            </div>
          ) : interview?.status === 'scheduled' ? (
            <>
              <p className="mt-2 text-sm leading-6 text-ink-400">
                {formatInterviewTime(interview.scheduledAt, interview.timezone)}
                {' · '}{interview.durationMinutes} minutes
                {' · Times shown in '}{interview.timezone}
              </p>
              <a
                className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
                href={interview.meetingUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Video className="h-4 w-4" aria-hidden="true" />
                Join interview
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </>
          ) : interview?.status === 'completed' ? (
            <p className="mt-2 text-sm leading-6 text-ink-400">
              Your interview has been completed. An administrator will update your application status.
            </p>
          ) : (
            <p className="mt-2 text-sm leading-6 text-ink-400">
              Your interview was cancelled. An administrator will contact you if a new time is arranged.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
