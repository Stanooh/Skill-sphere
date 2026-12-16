import { type HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

type CardProps = HTMLAttributes<HTMLDivElement>;

export function Card({ className, ...props }: CardProps) {
  return (
    <div
      className={cn('min-w-0 overflow-hidden rounded-xl border border-ink-200 bg-ink-800 shadow-card', className)}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: CardProps) {
  return <div className={cn('min-w-0 p-4 sm:p-5', className)} {...props} />;
}

export function CardContent({ className, ...props }: CardProps) {
  return <div className={cn('min-w-0 px-4 pb-4 sm:px-5 sm:pb-5', className)} {...props} />;
}

export function CardFooter({ className, ...props }: CardProps) {
  return (
    <div
      className={cn('flex min-w-0 flex-wrap items-center gap-2 border-t border-ink-200 px-4 py-3 sm:px-5', className)}
      {...props}
    />
  );
}
