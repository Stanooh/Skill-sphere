'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Dialog } from '@base-ui/react/dialog';
import { Calendar, Clock, Users, ExternalLink, MapPin, X } from 'lucide-react';
import type { Workshop } from '@/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { Modal } from '@/components/ui/Modal';
import { WorkshopCoverImage } from '@/components/workshops/WorkshopCoverImage';

export function WorkshopCard({
  workshop,
  isRegistered,
  onRegisterToggle,
  registrationPending = false,
  registrationHref,
  registrationUnavailableLabel,
  onComplete,
  completionPending = false,
  showMentor = true,
  publicView = false,
  variant,
}: {
  workshop: Workshop;
  isRegistered?: boolean;
  onRegisterToggle?: () => void;
  registrationPending?: boolean;
  registrationHref?: string;
  registrationUnavailableLabel?: string;
  onComplete?: () => void;
  completionPending?: boolean;
  showMentor?: boolean;
  publicView?: boolean;
  variant?: 'learner-dashboard';
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const dashboard = variant === 'learner-dashboard';
  const { mentorName, mentorAvatar, mentorTitle } = workshop;
  const spotsLeft = workshop.capacity - workshop.registeredCount;
  const isFull = spotsLeft <= 0;
  const dateLabel = new Date(workshop.date).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const publishedBadge = <Badge variant={isFull ? 'gray' : 'green'}>{isFull ? 'Full' : 'Upcoming'}</Badge>;
  const registrationBadge = isRegistered ? (
    <Badge variant={workshop.registrationCompletedAt ? 'green' : 'brand'}>
      {workshop.registrationCompletedAt ? 'Completed' : 'Registered'}
    </Badge>
  ) : null;

  const skillBadge = workshop.skillName && (
    <Badge variant="brand" className={dashboard ? 'max-w-full [overflow-wrap:anywhere]' : undefined}>{workshop.skillName}</Badge>
  );

  const card = (
    <div className={dashboard
      ? 'flex min-w-0 flex-wrap overflow-hidden rounded-xl border border-ink-200 bg-ink-800'
      : 'card group overflow-hidden hover:shadow-card-hover transition-all duration-200 flex flex-col'}
    >
      {dashboard ? (
        <div className="relative min-h-36 min-w-0 flex-[1_0_9rem] bg-ink-100">
          <WorkshopCoverImage src={workshop.coverImage} alt={workshop.title} className="!absolute inset-0 h-full !aspect-auto !bg-none" />
        </div>
      ) : <WorkshopCoverImage src={workshop.coverImage} alt={workshop.title} />}

      <div className={dashboard ? 'flex min-w-0 flex-[2_1_17rem] flex-col p-4 sm:p-5' : 'p-5 flex flex-col flex-1'}>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          {skillBadge}
          {workshop.status === 'published' && !isRegistered && publishedBadge}
          {workshop.status === 'completed' && <Badge variant="gray">Workshop completed</Badge>}
          {registrationBadge}
          {workshop.format && (
            <Badge variant="outline">{workshop.format === 'in_person' ? 'In person' : 'Online'}</Badge>
          )}
        </div>

        <h3 className={dashboard ? 'mb-1.5 line-clamp-2 text-base font-semibold tracking-tight text-ink [overflow-wrap:anywhere]' : 'font-semibold text-ink text-base mb-1.5 line-clamp-2'}>
          {workshop.title}
        </h3>
        <p className={dashboard ? 'mb-4 line-clamp-2 text-sm leading-relaxed text-ink-400 [overflow-wrap:anywhere]' : 'text-sm text-ink-400 mb-4 line-clamp-2'}>
          {workshop.description}
        </p>

        {showMentor && mentorName && (
          <Link
            href={publicView ? `/mentors/${workshop.mentorId}` : `/learner/mentors/${workshop.mentorId}`}
            className={dashboard
              ? 'group/mentor mb-4 flex min-w-0 items-center gap-2.5 rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-800'
              : 'flex items-center gap-2.5 mb-4 group/mentor'}
          >
            <Avatar src={mentorAvatar} name={mentorName} size="sm" />
            <div className="min-w-0">
              <p className={dashboard ? 'truncate text-sm font-medium text-ink group-hover/mentor:text-brand-900' : 'text-sm font-medium text-ink group-hover/mentor:text-brand truncate'}>
                {mentorName}
              </p>
              {mentorTitle && <p className="text-xs text-ink-400 truncate">{mentorTitle}</p>}
            </div>
          </Link>
        )}

        <div className={dashboard ? 'mb-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-ink-400' : 'space-y-1.5 mb-4 text-sm text-ink-400'}>
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 shrink-0" />
            <span>
              {dateLabel}
              {workshop.startTime ? ` • ${workshop.startTime}` : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 shrink-0" /> {workshop.durationMinutes} minutes
          </div>
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 shrink-0" /> {workshop.registeredCount}/{workshop.capacity} registered
          </div>
        </div>

        <div className={dashboard ? 'mt-auto space-y-2 border-t border-ink-200 pt-3' : 'mt-auto space-y-2'}>
          <div className={dashboard ? 'flex flex-wrap gap-2' : 'flex gap-2'}>
            {dashboard ? (
              <Dialog.Trigger render={<Button variant="secondary" size="sm" fullWidth className="min-h-11 motion-reduce:transition-none" />}>
                View Details
              </Dialog.Trigger>
            ) : (
              <Button variant="secondary" size="sm" fullWidth onClick={() => setDetailsOpen(true)}>
                View Details
              </Button>
            )}
            {onRegisterToggle && workshop.status === 'published' && (
              isRegistered ? (
                publicView ? (
                  <Button variant="secondary" size="sm" fullWidth disabled>
                    Registered
                  </Button>
                ) : (
                  <Button variant="secondary" size="sm" fullWidth disabled={registrationPending} onClick={onRegisterToggle}>
                    {registrationPending ? 'Updating...' : 'Unregister'}
                  </Button>
                )
              ) : isFull ? (
                <Button variant="secondary" size="sm" fullWidth disabled>
                  Full
                </Button>
              ) : (
                <Button size="sm" fullWidth disabled={registrationPending} onClick={onRegisterToggle}>
                  {registrationPending ? 'Registering...' : 'Register'}
                </Button>
              )
            )}
            {publicView && !onRegisterToggle && workshop.status === 'published' && registrationHref && (
              <Link href={registrationHref} className="w-full">
                <Button size="sm" fullWidth>Sign Up / Sign In</Button>
              </Link>
            )}
            {publicView && !onRegisterToggle && workshop.status === 'published' && !registrationHref && registrationUnavailableLabel && (
              <Button variant="secondary" size="sm" fullWidth disabled>{registrationUnavailableLabel}</Button>
            )}
          </div>
          {onComplete && isRegistered && (
            <Button
              variant="secondary"
              size="sm"
              fullWidth
              disabled={completionPending || Boolean(workshop.registrationCompletedAt)}
              onClick={onComplete}
            >
              {workshop.registrationCompletedAt
                ? 'Completed'
                : completionPending
                  ? 'Saving...'
                  : 'Mark as Complete'}
            </Button>
          )}
          {workshop.status === 'published' && (
            <p className="text-xs text-ink-400">{spotsLeft} {spotsLeft === 1 ? 'seat' : 'seats'} remaining</p>
          )}
        </div>
      </div>
    </div>
  );

  const details = (
    <WorkshopDetails
      workshop={workshop}
      dashboard={dashboard}
      isRegistered={isRegistered}
      dateLabel={dateLabel}
      skillBadge={skillBadge}
      publishedBadge={publishedBadge}
      registrationBadge={registrationBadge}
    />
  );

  if (dashboard) {
    return (
      <Dialog.Root open={detailsOpen} onOpenChange={setDetailsOpen}>
        {card}
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-ink-900/80 transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none" />
          <Dialog.Popup className="fixed inset-x-4 top-1/2 z-50 mx-auto flex max-h-[92dvh] max-w-2xl -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-ink-200 bg-ink-800 shadow-card-hover transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 motion-reduce:transition-none">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-ink-200 px-4 py-2 sm:px-5">
              <Dialog.Title className="line-clamp-3 min-w-0 text-base font-semibold text-ink [overflow-wrap:anywhere]">{workshop.title}</Dialog.Title>
              <Dialog.Close className="btn-ghost min-h-11 w-11 shrink-0 p-0 motion-reduce:transition-none" aria-label="Close workshop details">
                <X className="h-5 w-5" aria-hidden="true" />
              </Dialog.Close>
            </div>
            <div className="overflow-y-auto p-4 sm:p-5">{details}</div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  return (
    <>
      {card}
      <Modal open={detailsOpen} onClose={() => setDetailsOpen(false)} title={workshop.title} size="lg">
        {details}
      </Modal>
    </>
  );
}

function WorkshopDetails({
  workshop,
  dashboard,
  isRegistered,
  dateLabel,
  skillBadge,
  publishedBadge,
  registrationBadge,
}: {
  workshop: Workshop;
  dashboard: boolean;
  isRegistered?: boolean;
  dateLabel: string;
  skillBadge: ReactNode;
  publishedBadge: ReactNode;
  registrationBadge: ReactNode;
}) {
  const { mentorName, mentorAvatar, mentorTitle } = workshop;

  return (
    <div className={dashboard ? 'space-y-4 [overflow-wrap:anywhere]' : 'space-y-4'}>
      <WorkshopCoverImage
        src={workshop.coverImage}
        alt={workshop.title}
        className={dashboard ? 'max-h-56 rounded-lg bg-ink-100 !bg-none' : 'rounded-xl'}
      />
      <div className="flex flex-wrap gap-2">
        {skillBadge}
        {workshop.status === 'published' && !isRegistered
          ? publishedBadge
          : !isRegistered && <Badge variant="gray">{workshop.status}</Badge>}
        {workshop.status === 'completed' && isRegistered && <Badge variant="gray">Workshop completed</Badge>}
        {registrationBadge}
        {workshop.format && (
          <Badge variant="outline">{workshop.format === 'in_person' ? 'In person' : 'Online'}</Badge>
        )}
      </div>
      {dashboard ? (
        <Dialog.Description className="whitespace-pre-line text-sm leading-relaxed text-ink-400 [overflow-wrap:anywhere]">
          {workshop.description}
        </Dialog.Description>
      ) : <p className="text-sm text-ink-500 whitespace-pre-line">{workshop.description}</p>}
      {mentorName && (
        <div className="flex items-center gap-3 p-3 rounded-xl bg-ink-50">
          <Avatar src={mentorAvatar} name={mentorName} size="sm" />
          <div>
            <p className="text-sm font-semibold text-ink">{mentorName}</p>
            {mentorTitle && <p className="text-xs text-ink-400">{mentorTitle}</p>}
          </div>
        </div>
      )}
      <div className="grid sm:grid-cols-3 gap-3 text-sm text-ink-400">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4" />
          {dateLabel}
          {workshop.startTime ? ` ${workshop.startTime}` : ''}
        </div>
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4" /> {workshop.durationMinutes} min
        </div>
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4" /> {workshop.registeredCount}/{workshop.capacity} enrolled
        </div>
      </div>
      {workshop.format === 'in_person' && workshop.location && (
        <p className="flex items-start gap-2 text-sm text-ink-500">
          <MapPin className="w-4 h-4 shrink-0" /> {workshop.location}
        </p>
      )}
      {Boolean(workshop.learningObjectives?.length) && (
        <div className="text-sm text-ink-500">
          <h4 className="font-semibold text-ink">Learning objectives</h4>
          <ul className="ml-5 list-disc">
            {workshop.learningObjectives?.map((objective, index) => <li key={index}>{objective}</li>)}
          </ul>
        </div>
      )}
      {workshop.prerequisites && (
        <div className="text-sm text-ink-500">
          <h4 className="font-semibold text-ink">Prerequisites</h4>
          <p className="whitespace-pre-line">{workshop.prerequisites}</p>
        </div>
      )}
      {workshop.meetingLink && isRegistered && (
        <a
          href={workshop.meetingLink}
          target="_blank"
          rel="noopener noreferrer"
          className={dashboard
            ? 'inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-medium text-brand-900 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-800'
            : 'inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline'}
        >
          <ExternalLink className="w-4 h-4" /> Join Workshop Link
        </a>
      )}
    </div>
  );
}
