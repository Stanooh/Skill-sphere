'use client';

import { useState } from 'react';
import Image from 'next/image';
import { Avatar } from '@/components/ui/Avatar';
import type { Availability } from '@/types';
import { CheckCircle2, Code2, Briefcase, Users, Star, Eye, Calendar, XCircle } from 'lucide-react';

export interface MentorPublicCardProps {
  fullName: string;
  professionalHeadline: string;
  biography: string;
  avatarUrl?: string | null;
  skills: Array<{ id: string; name: string }>;
  experienceYears: number;
  learnerLevels: string[];
  availability?: Availability;
  rating?: number;
  reviewCount?: number;
  isPreview?: boolean;
  className?: string;
}

export function MentorPublicCard({
  fullName,
  professionalHeadline,
  biography,
  avatarUrl,
  skills,
  experienceYears,
  learnerLevels,
  availability,
  rating = 0,
  reviewCount = 0,
  isPreview = false,
  className = '',
}: MentorPublicCardProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showAvatarImage = Boolean(avatarUrl && failedSrc !== avatarUrl);

  // Format learner levels e.g. "Beginner – Intermediate"
  const formattedLevels =
    learnerLevels && learnerLevels.length > 0
      ? learnerLevels.join(' – ')
      : 'All levels';

  const isUnavailable = availability === 'unavailable';

  return (
    <div className={`card p-6 sm:p-8 rounded-2xl bg-ink-800 border border-ink-200 shadow-sm max-w-2xl w-full ${className}`}>
      {/* Header: Photo + Name + Headline + Verified Badge */}
      <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
        <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-2xl overflow-hidden shrink-0 bg-ink-100 border border-ink-200">
          {showAvatarImage && avatarUrl ? (
            <Image
              src={avatarUrl}
              alt={fullName}
              fill
              className="object-cover"
              sizes="(max-width: 640px) 112px, 128px"
              unoptimized
              onError={() => setFailedSrc(avatarUrl)}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-ink-100">
              <Avatar name={fullName || 'Mentor'} size="xl" className="w-full h-full rounded-2xl text-2xl font-bold" />
            </div>
          )}
        </div>

        <div className="flex-1 text-center sm:text-left min-w-0">
          <h2 className="text-2xl sm:text-3xl font-bold text-ink tracking-tight truncate">
            {fullName || 'Mentor'}
          </h2>
          <p className={`text-base sm:text-lg font-medium mt-1 truncate ${professionalHeadline ? 'text-ink-400' : 'text-ink-300 italic'}`}>
            {professionalHeadline || 'Professional title not added yet'}
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-800/70 bg-emerald-950/60 px-3 py-1 text-xs font-semibold text-emerald-300 sm:text-sm">
              <CheckCircle2 className="h-4 w-4 fill-emerald-950 text-emerald-300" />
              <span>Verified mentor</span>
            </div>
            {availability && (
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs sm:text-sm font-semibold border ${
                  isUnavailable
                    ? 'bg-red-950/60 text-red-300 border-red-800/70'
                    : 'bg-emerald-950/60 text-emerald-300 border-emerald-800/70'
                }`}
              >
                {isUnavailable ? <XCircle className="w-4 h-4" /> : <Calendar className="w-4 h-4" />}
                <span>{isUnavailable ? 'Unavailable' : 'Available'}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Biography */}
      <p className={`leading-relaxed text-sm sm:text-base my-6 whitespace-pre-line ${biography ? 'text-ink-600' : 'text-ink-300 italic'}`}>
        {biography || 'Your biography will appear here once entered.'}
      </p>

      {/* Expertise */}
      <div className="mb-6">
        <div className="flex items-center gap-2 font-bold text-ink text-base sm:text-lg mb-3">
          <Code2 className="w-5 h-5 text-brand-700" />
          <span>Expertise</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {skills && skills.length > 0 ? (
            skills.map((skill) => (
              <span
                key={skill.id || skill.name}
                className="inline-flex items-center rounded-full bg-brand-50 px-4 py-1.5 text-sm font-medium text-brand-900"
              >
                {skill.name}
              </span>
            ))
          ) : (
            <span className="text-sm text-ink-300 italic">No verified skills selected</span>
          )}
        </div>
      </div>

      {/* Divider */}
      <hr className="border-ink-200 my-6" />

      {/* Experience, Learner level, Rating */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-ink-400 font-medium text-sm sm:text-base">
            <Briefcase className="w-5 h-5 text-ink-300 shrink-0" />
            <span>Experience</span>
          </div>
          <span className="font-bold text-ink text-sm sm:text-base">
            {experienceYears > 0 ? `${experienceYears} ${experienceYears === 1 ? 'year' : 'years'}` : '0 years'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-ink-400 font-medium text-sm sm:text-base">
            <Users className="w-5 h-5 text-ink-300 shrink-0" />
            <span>Learner level</span>
          </div>
          <span className="font-bold text-ink text-sm sm:text-base text-right">
            {formattedLevels}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-ink-400 font-medium text-sm sm:text-base">
            <Star className="w-5 h-5 text-ink-300 shrink-0" />
            <span>Rating</span>
          </div>
          <span className="font-bold text-ink text-sm sm:text-base">
            {reviewCount > 0 ? `${rating.toFixed(1)} (${reviewCount} ${reviewCount === 1 ? 'review' : 'reviews'})` : 'No ratings yet'}
          </span>
        </div>

        {availability && (
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 text-ink-400 font-medium text-sm sm:text-base">
              <Calendar className="w-5 h-5 text-ink-300 shrink-0" />
              <span>Availability</span>
            </div>
            <span
              className={`font-bold text-sm sm:text-base text-right ${
                isUnavailable ? 'text-red-400' : 'text-emerald-400'
              }`}
            >
              {isUnavailable ? 'Unavailable • Not accepting requests' : 'Available • Accepting requests'}
            </span>
          </div>
        )}
      </div>

      {isPreview && (
        <div className="mt-6 rounded-2xl border border-brand-200 bg-brand-50 p-3 text-center">
          <div className="flex items-center justify-center gap-1.5 text-sm font-semibold text-brand-900">
            <Eye className="w-4 h-4" />
            <span>Live profile preview</span>
          </div>
        </div>
      )}
    </div>
  );
}
