'use client';

import Link from 'next/link';
import { Star, MapPin, Bookmark, Briefcase, Calendar, MessageSquare } from 'lucide-react';
import type { Mentor, Skill } from '@/types';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { PublicTrustIndicators } from '@/components/verification/VerificationComponents';

export function MentorCard({
  mentor,
  matchPercentage,
  matchingSkills = [],
  relatedMatchingSkills = [],
  isSaved,
  onSaveToggle,
  variant,
}: {
  mentor: Mentor;
  matchPercentage?: number;
  matchingSkills?: Skill[];
  relatedMatchingSkills?: Skill[];
  isSaved?: boolean;
  onSaveToggle?: () => void;
  variant?: 'learner-dashboard';
}) {
  const dashboard = variant === 'learner-dashboard';
  const isUnavailable = mentor.profile.availability === 'unavailable';
  const isRecommendation = matchingSkills.length > 0 || relatedMatchingSkills.length > 0;
  const highlightedSkillIds = new Set([...matchingSkills, ...relatedMatchingSkills].map((skill) => skill.id));
  const experienceYears = mentor.profile.experienceYears;
  const skillGroups = [
    { label: 'Matching skills', skills: matchingSkills, variant: 'brand' },
    { label: 'Related expertise', skills: relatedMatchingSkills, variant: 'gray' },
    {
      label: isRecommendation ? 'Other expertise' : null,
      skills: mentor.skills.filter((skill) => !highlightedSkillIds.has(skill.id)).slice(0, 5),
      variant: 'gray',
    },
  ] as const;
  const profileHref = `/mentors/${mentor.user.id}`;
  const messageHref = `/learner/messages?mentorId=${mentor.user.id}`;
  const profileLabel = isUnavailable ? 'View Profile (Unavailable)' : 'View Profile';

  return (
    <div
      className={dashboard
        ? 'flex min-w-0 flex-col rounded-xl border border-ink-200 bg-ink-800 p-4 sm:p-5'
        : `card p-5 hover:shadow-card-hover transition-shadow duration-200 flex flex-col ${
          isUnavailable ? 'border-ink-200/70 opacity-90' : ''
        }`}
    >
      <div className="flex items-start gap-3 mb-4">
        <Avatar
          src={mentor.user.avatar}
          name={mentor.user.name}
          size={dashboard ? 'md' : 'lg'}
          className={dashboard ? 'ring-1 ring-ink-200' : undefined}
        />
        <div className="flex-1 min-w-0">
          <Link
            href={profileHref}
            className={dashboard ? 'group inline-block max-w-full rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-800' : 'hover:text-brand-300'}
          >
            <h3 className={dashboard ? 'text-base font-semibold tracking-tight text-ink [overflow-wrap:anywhere] group-hover:text-brand-900' : 'font-semibold text-ink truncate'}>
              {mentor.user.name}
            </h3>
          </Link>
          <p className={dashboard ? 'text-sm leading-snug text-ink-400 [overflow-wrap:anywhere]' : 'text-sm text-ink-400 truncate'}>
            {mentor.profile.professionalTitle}
          </p>
          <div className={dashboard ? 'mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-400' : 'flex items-center gap-3 mt-1 text-xs text-ink-400'}>
            {mentor.profile.location && (
              <span className={dashboard ? 'inline-flex min-w-0 items-start gap-1 [overflow-wrap:anywhere]' : 'flex items-center gap-1'}>
                <MapPin className={dashboard ? 'mt-0.5 h-3 w-3 shrink-0' : 'w-3 h-3'} /> {mentor.profile.location}
              </span>
            )}
            <span className="flex items-center gap-1">
              <Star className="w-3 h-3 text-amber-500 fill-amber-500" />{' '}
              {mentor.profile.reviewCount > 0
                ? `${mentor.profile.rating.toFixed(1)} (${mentor.profile.reviewCount})`
                : 'No ratings yet'}
            </span>
          </div>
        </div>
        {matchPercentage !== undefined && (
          dashboard ? (
            <div className="shrink-0 rounded-md border border-brand-200 bg-brand-50 px-2 py-1 text-center text-brand-900">
              <div className="text-sm font-semibold leading-tight tabular-nums">{matchPercentage}%</div>
              <div className="text-[0.6875rem] leading-tight">Skill match</div>
            </div>
          ) : (
            <div className="text-right shrink-0">
              <div className={`text-2xl font-bold ${matchPercentage >= 80 ? 'text-brand' : 'text-ink'}`}>
                {matchPercentage}%
              </div>
              <div className="text-xs text-ink-400">Skill Match</div>
            </div>
          )
        )}
      </div>

      {isRecommendation && experienceYears > 0 && (
        <p className="flex items-center gap-1.5 text-sm text-ink-400 mb-3">
          <Briefcase className="w-4 h-4" aria-hidden="true" />
          {experienceYears} {experienceYears === 1 ? 'year' : 'years'} of experience
        </p>
      )}
      <div className="mb-3"><PublicTrustIndicators mentorId={mentor.user.id} /></div>
      <div className={dashboard ? 'mb-4 space-y-2.5' : 'space-y-3 mb-4'}>
        {skillGroups.filter(({ skills }) => skills.length > 0).map(({ label, skills, variant }) => (
          <div key={label ?? 'expertise'}>
            {label && <p className="text-xs font-medium text-ink-400 mb-1.5">{label}</p>}
            <div className="flex flex-wrap gap-1.5">
              {skills.map((skill) => (
                <Badge key={skill.id} variant={dashboard && variant === 'gray' ? 'outline' : variant} className={dashboard ? 'max-w-full [overflow-wrap:anywhere]' : undefined}>
                  {skill.name}
                </Badge>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2 mb-4">
        {mentor.profile.availability === 'available' && (
          <Badge variant="green"><Calendar className="w-3 h-3" /> Available • Accepting requests</Badge>
        )}
        {mentor.profile.availability === 'limited' && (
          <Badge variant="amber"><Calendar className="w-3 h-3" /> Limited availability</Badge>
        )}
        {isUnavailable && (
          <Badge variant="red"><Calendar className="w-3 h-3" /> Unavailable • Not accepting requests</Badge>
        )}
      </div>

      {dashboard ? (
        <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-ink-200 pt-3">
          <Link href={profileHref} className="btn-secondary btn-sm min-h-11 min-w-0 flex-1 text-center motion-reduce:transition-none">
            {profileLabel}
          </Link>
          <Link
            href={messageHref}
            aria-label="Message mentor"
            title="Message mentor"
            className="btn-ghost min-h-11 w-11 shrink-0 p-0 motion-reduce:transition-none"
          >
            <MessageSquare className="h-4 w-4" aria-hidden="true" />
          </Link>
          {onSaveToggle && (
            <Button
              type="button"
              variant="ghost"
              aria-label="Save mentor"
              aria-pressed={Boolean(isSaved)}
              title={isSaved ? 'Remove saved mentor' : 'Save mentor'}
              onClick={onSaveToggle}
              className="min-h-11 w-11 shrink-0 !p-0 motion-reduce:transition-none aria-pressed:text-brand-900"
            >
              <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} aria-hidden="true" />
            </Button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 mt-auto">
          <Link href={profileHref} className="flex-1">
            <Button variant="secondary" fullWidth>{profileLabel}</Button>
          </Link>
          <Link href={messageHref} title="Message Mentor">
            <Button variant="ghost" className="px-2.5 text-ink-400 hover:text-brand" aria-label="Message Mentor">
              <MessageSquare className="w-4 h-4" />
            </Button>
          </Link>
          {onSaveToggle && (
            <Button variant="ghost" onClick={onSaveToggle} className="px-2.5">
              <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-brand text-brand' : 'text-ink-400'}`} />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function MentorMatchBadge({ percentage }: { percentage: number }) {
  const color = percentage >= 80 ? 'bg-brand text-white' : percentage >= 50 ? 'bg-brand-900 text-brand-200' : 'bg-ink-100 text-ink-600';
  return (
    <span className={`badge ${color} font-semibold`}>
      {percentage}% Match
    </span>
  );
}
