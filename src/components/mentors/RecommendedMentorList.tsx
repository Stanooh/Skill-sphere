'use client';

import Link from 'next/link';
import { CircleAlert, Compass, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { MentorCard } from '@/components/mentors/MentorCard';
import { EmptyState } from '@/components/ui';
import { Button } from '@/components/ui/Button';
import { useLearnerMentorRecommendations } from '@/hooks/useLearnerMentorRecommendations';
import type { Mentor } from '@/types';

interface RecommendedMentorListProps {
  learnerId: string;
  savedIds: ReadonlySet<string>;
  onSaveToggle?: (mentorId: string) => void;
  filterMentor?: (mentor: Mentor) => boolean;
  limit?: number;
  variant?: 'learner-dashboard';
}

export function RecommendedMentorList({
  learnerId,
  savedIds,
  onSaveToggle,
  filterMentor,
  limit,
  variant,
}: RecommendedMentorListProps) {
  const { result, error, refresh } = useLearnerMentorRecommendations(learnerId);
  const dashboard = variant === 'learner-dashboard';
  const profileActionClass = dashboard ? 'btn-primary btn-sm min-h-11 motion-reduce:transition-none' : 'btn-primary';

  const emptyState = (title: string, description: string, action?: ReactNode) => dashboard ? (
    <div className="flex flex-col items-start gap-4 rounded-xl border border-ink-200 bg-ink-800 p-4 sm:flex-row sm:items-center sm:p-5">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-900">
        <Compass className="h-5 w-5" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="mt-1 text-sm leading-relaxed text-ink-400">{description}</p>
      </div>
      {action}
    </div>
  ) : (
    <div className="card">
      <EmptyState icon={<Compass className="w-6 h-6" />} title={title} description={description} action={action} />
    </div>
  );

  if (error) {
    if (dashboard) {
      return (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-ink-200 bg-ink-800 p-4 sm:p-5">
          <CircleAlert className="h-5 w-5 shrink-0 text-red-300" aria-hidden="true" />
          <p className="min-w-0 flex-1 basis-36 text-sm text-ink-400 [overflow-wrap:anywhere]" role="alert">{error}</p>
          <Button variant="secondary" size="sm" type="button" onClick={refresh} className="min-h-11 motion-reduce:transition-none">Try again</Button>
        </div>
      );
    }
    return (
      <div className="card p-6 text-center">
        <p className="text-sm text-ink-400 mb-3" role="alert">{error}</p>
        <Button variant="secondary" size="sm" type="button" onClick={refresh}>Try again</Button>
      </div>
    );
  }

  if (!result) {
    if (dashboard) {
      return (
        <p className="flex items-center gap-3 rounded-xl border border-ink-200 bg-ink-800 p-4 text-sm text-ink-400 sm:p-5" role="status">
          <LoaderCircle className="h-5 w-5 shrink-0 text-brand-800 motion-safe:animate-spin" aria-hidden="true" />
          Loading mentor recommendations…
        </p>
      );
    }
    return <p className="card p-8 text-center text-ink-400" role="status">Loading mentor recommendations...</p>;
  }

  if (!result.hasSelectedSkills) {
    return emptyState(
      'Choose learning skills',
      'Add the skills you want to learn to your profile to get personalized mentor recommendations.',
      <Link href="/learner/profile" className={profileActionClass}>Update Learning Skills</Link>,
    );
  }

  if (!result.profileComplete) {
    return emptyState(
      'Complete your learning profile',
      'Save your profile and skills to see mentors who can help you develop those skills.',
      <Link href="/learner/profile" className={profileActionClass}>Complete Profile</Link>,
    );
  }

  const recommendations = result.recommendations
    .filter(({ mentor }) => !filterMentor || filterMentor(mentor))
    .slice(0, limit);

  if (recommendations.length === 0) {
    const noMatches = result.recommendations.length === 0;
    return emptyState(
      noMatches ? 'No matching mentors available' : 'No recommendations match your search',
      noMatches
        ? 'No eligible mentors currently list expertise in your selected learning skills.'
        : 'Try a different name, title, or skill.',
      noMatches ? (
        <div className="flex flex-wrap gap-2">
          <Link href="/learner/profile" className={profileActionClass}>Update Skills</Link>
          <Link href="/learner/mentors?view=all" className="btn-secondary btn-sm min-h-11 motion-reduce:transition-none">Explore Other Mentors</Link>
        </div>
      ) : undefined,
    );
  }

  return (
    <div className={dashboard ? 'grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3' : 'grid sm:grid-cols-2 lg:grid-cols-3 gap-4'}>
      {recommendations.map(({ mentor, matchingSkills, relatedMatchingSkills, matchPercentage }) => (
        <MentorCard
          key={mentor.user.id}
          mentor={mentor}
          matchPercentage={matchingSkills.length > 0 ? matchPercentage : undefined}
          matchingSkills={matchingSkills}
          relatedMatchingSkills={relatedMatchingSkills}
          isSaved={savedIds.has(mentor.user.id)}
          onSaveToggle={onSaveToggle && (() => onSaveToggle(mentor.user.id))}
          variant={variant}
        />
      ))}
    </div>
  );
}
