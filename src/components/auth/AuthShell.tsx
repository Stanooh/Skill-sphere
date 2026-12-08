'use client';

import Link from 'next/link';
import Image from 'next/image';
import { ArrowUpRight, GraduationCap } from 'lucide-react';
import type { ReactNode } from 'react';

interface AuthShellProps {
  eyebrow: string;
  title: string;
  description: string;
  footer: ReactNode;
  children: ReactNode;
}

function BrandMark({ inverse = false }: { inverse?: boolean }) {
  return (
    <span
      className={`flex h-10 w-10 items-center justify-center rounded-xl ${
        inverse ? 'bg-white/15 text-white' : 'bg-brand text-ink-50'
      }`}
    >
      <GraduationCap className="h-5 w-5" aria-hidden="true" />
    </span>
  );
}

export function AuthShell({ eyebrow, title, description, footer, children }: AuthShellProps) {
  return (
    <main className="relative isolate min-h-screen bg-ink-50 bg-[url('/images/signup/in.png')] bg-cover bg-center bg-no-repeat px-3 py-3 sm:px-5 sm:py-5 lg:bg-none lg:px-8 lg:py-8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-ink-900/55 lg:hidden" />
      <div className="relative z-10 mx-auto flex min-h-[calc(100vh-1.5rem)] max-w-[1400px] flex-col overflow-hidden rounded-[2rem] border border-ink-200 bg-ink-800/90 shadow-card-hover backdrop-blur-sm sm:min-h-[calc(100vh-2.5rem)] lg:min-h-[calc(100vh-4rem)] lg:flex-row lg:rounded-[2.5rem] lg:bg-ink-800 lg:backdrop-blur-none">
        <section className="relative hidden min-h-[260px] w-full overflow-hidden bg-ink-900 p-8 text-white lg:flex lg:min-h-0 lg:w-[48%] lg:flex-col lg:justify-between lg:p-12 xl:p-16">
          <Image
            src="/images/signup/in.png"
            alt="Students collaborating and learning together"
            fill
            loading="lazy"
            sizes="48vw"
            className="object-cover object-center"
          />
          <div className="absolute inset-0 bg-ink-900/45" />

          <Link href="/" className="relative z-10 flex w-fit items-center gap-3">
            <BrandMark inverse />
            <span className="font-heading text-xl font-bold tracking-tight">SkillSphere</span>
          </Link>

          <div className="relative z-10">
            <p className="mb-4 text-sm font-semibold uppercase tracking-[0.18em] text-white/75">
              Learn. Connect. Grow.
            </p>
            <h1 className="max-w-xl text-4xl font-semibold leading-tight xl:text-5xl">
              Turn your ambition into progress.
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-white/80">
              Build meaningful skills with trusted mentors and a community that helps you move forward.
            </p>
          </div>

          <p className="relative z-10 text-sm text-white/70">
            Skill-sharing, mentorship, and personalized learning.
          </p>
        </section>

        <section className="flex min-w-0 flex-1 items-center justify-center overflow-y-auto bg-transparent px-5 py-8 sm:px-10 lg:bg-ink-800 lg:px-12 xl:px-20">
          <div className="w-full max-w-[520px]">
            <Link href="/" className="mb-8 flex w-fit items-center gap-3 lg:hidden">
              <BrandMark />
              <span className="font-heading text-lg font-bold tracking-tight text-ink">SkillSphere</span>
            </Link>

            <div className="mb-7">
              <p className="mb-3 text-sm font-semibold uppercase tracking-[0.16em] text-brand">
                {eyebrow}
              </p>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{title}</h2>
                  <p className="mt-3 max-w-md text-sm leading-6 text-ink-400">{description}</p>
                </div>
                <ArrowUpRight className="mt-1 hidden h-6 w-6 shrink-0 text-brand sm:block" aria-hidden="true" />
              </div>
            </div>

            {children}
            {footer}
          </div>
        </section>
      </div>
    </main>
  );
}
