import Link from 'next/link';
import { Activity, ArrowRight, CalendarDays, Check } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import type { LearnerProgressSummary } from '@/services/roadmapProgressService';
import type { Session } from '@/types';

interface LearnerAgendaProps {
  upcomingSessions: readonly Session[];
  recentActivity: LearnerProgressSummary['recentActivity'];
}

export function LearnerAgenda({ upcomingSessions, recentActivity }: LearnerAgendaProps) {
  return (
    <div className="min-w-0 space-y-6">
      <section aria-labelledby="learner-sessions-heading">
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2">
          <h2 id="learner-sessions-heading" className="text-lg tracking-tight">Upcoming sessions</h2>
          <Link
            href="/learner/sessions"
            aria-label="View all mentorship sessions"
            className="btn-ghost min-h-11 shrink-0 px-2 text-sm text-brand-900 focus-visible:ring-brand-800 motion-reduce:transition-none"
          >
            View all <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>

        {upcomingSessions.length > 0 ? (
          <ul className="divide-y divide-ink-200 border-y border-ink-200">
            {upcomingSessions.map((session) => {
              const confirmed = session.status === 'accepted';
              return (
                <li key={session.id} className="flex items-start gap-3 py-3.5">
                  <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-brand-50 text-brand-800">
                    <CalendarDays aria-hidden="true" className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                      <h3 className="min-w-0 break-words text-sm font-medium">{session.title}</h3>
                      <Badge variant={confirmed ? 'green' : 'amber'} className="shrink-0">
                        {confirmed ? 'Confirmed' : 'Pending'}
                      </Badge>
                    </div>
                    <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs leading-5 text-ink-400">
                      <time dateTime={session.scheduledDate}>
                        {new Date(session.scheduledDate).toLocaleDateString('en-US', {
                          weekday: 'long',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </time>
                      <span aria-hidden="true">·</span>
                      <span>{session.durationMinutes} min</span>
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex items-start gap-3 border-t border-ink-200 py-4">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-brand-50 text-brand-800">
              <CalendarDays aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-medium">No upcoming sessions</h3>
              <p className="mt-1 text-sm leading-5 text-ink-400">Request a mentorship session to get started.</p>
              <Link
                href="/learner/mentors"
                className="btn-ghost -ml-2 mt-1 min-h-11 px-2 text-sm text-brand-900 focus-visible:ring-brand-800 motion-reduce:transition-none"
              >
                Find mentors <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="learner-activity-heading">
        <h2 id="learner-activity-heading" className="mb-3 text-lg tracking-tight">Recent activity</h2>
        {recentActivity.length > 0 ? (
          <ul className="divide-y divide-ink-200 border-y border-ink-200">
            {recentActivity.map((item) => (
              <li key={item.id} className="flex items-start gap-3 py-3.5">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-brand-50 text-brand-800">
                  <Check aria-hidden="true" className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="break-words text-sm font-medium">{item.itemTitle}</h3>
                  <p className="mt-1 break-words text-xs leading-5 text-ink-400">
                    {item.roadmapTitle} <span aria-hidden="true">·</span> {item.stageTitle}
                  </p>
                  <p className="flex flex-wrap gap-x-1.5 text-xs leading-5 text-ink-300">
                    <span>Completed {item.itemType}</span>
                    <span aria-hidden="true">·</span>
                    <time dateTime={item.completedAt}>
                      {new Date(item.completedAt).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </time>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex items-start gap-3 border-t border-ink-200 py-4">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-ink-100 text-ink-400">
              <Activity aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-medium">No recent learning activity</h3>
              <p className="mt-1 text-sm leading-5 text-ink-400">
                Complete a roadmap topic or milestone to see it here.
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
