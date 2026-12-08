'use client';

import { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { isValidImageUrl } from '@/lib/workshopCover';

export { isValidImageUrl } from '@/lib/workshopCover';

interface WorkshopCoverImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  onLoad?: () => void;
  onError?: () => void;
}

export function WorkshopCoverImage({ src, alt, className = '', onLoad, onError }: WorkshopCoverImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const trimmed = src?.trim() || '';
  const showImage = isValidImageUrl(trimmed) && failedSrc !== trimmed;

  return (
    <div className={`relative w-full aspect-[16/9] overflow-hidden bg-gradient-to-br from-brand/20 via-ink-100 to-ink-200 ${className}`}>
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={trimmed}
          alt={alt}
          loading="lazy"
          onLoad={() => {
            setFailedSrc(null);
            onLoad?.();
          }}
          onError={() => {
            setFailedSrc(trimmed);
            onError?.();
          }}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-ink-400">
          <div className="w-11 h-11 rounded-xl bg-brand/15 flex items-center justify-center">
            <BookOpen className="w-5 h-5 text-brand-800" />
          </div>
          <span className="font-heading text-xs font-medium text-ink-400">SkillSphere Workshop</span>
        </div>
      )}
    </div>
  );
}
