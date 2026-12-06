import Link from 'next/link';
import { Progress } from '@base-ui/react/progress';
import { ArrowRight, Check, Route } from 'lucide-react';
import type { HydratedRoadmap, LearnerProgressSummary } from '@/services/roadmapProgressService';

type RoadmapOverviewProps = {
  roadmap: HydratedRoadmap | null;
  summary: LearnerProgressSummary | null;
};

export function LearnerRoadmapOverview({ roadmap, summary }: RoadmapOverviewProps) {
  return (
    <section
      aria-labelledby="learner-roadmap-heading"
      className="min-w-0 overflow-hidden rounded-xl border border-ink-200 border-t-2 border-t-brand-800 bg-ink-800"
    >
      <div className="flex items-center gap-3 border-b border-ink-200 bg-ink-100/50 px-4 py-3 sm:px-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-800">
          <Route className="size-[18px]" aria-hidden="true" />
        </span>
        <h2 id="learner-roadmap-heading" className="text-base font-semibold">Learning roadmap</h2>
      </div>

      <div className="flex flex-col items-start gap-4 px-4 py-5 sm:flex-row sm:justify-between sm:px-5">
        <div className="min-w-0">
          <h3 className="break-words text-xl font-semibold tracking-tight">
            {roadmap ? roadmap.title : 'Start your learning journey'}
          </h3>
          <p className="mt-1.5 break-words text-sm leading-relaxed text-ink-400">
            {roadmap ? roadmap.careerGoal : 'Generate a personalized roadmap based on your skills and goals.'}
          </p>
        </div>
        <Link
          href={roadmap ? { pathname: '/learner/roadmap', query: { id: roadmap.id } } : '/learner/roadmap/create'}
          className="btn-primary min-h-11 max-w-full self-start text-sm motion-reduce:transition-none sm:shrink-0"
        >
          {roadmap ? 'View roadmap' : 'Generate Roadmap'}
          <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
        </Link>
      </div>

      <dl className="grid grid-cols-3 divide-x divide-ink-200 border-t border-ink-200">
        <div className="min-w-0 px-2.5 py-3 sm:px-5 sm:py-4">
          <dt id="learner-roadmap-progress" className="text-xs leading-snug text-ink-400">Roadmap progress</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">
            {roadmap ? (
              <>
                <span aria-hidden="true">{roadmap.percentage}%</span>
                <Progress.Root value={roadmap.percentage} aria-labelledby="learner-roadmap-progress" className="mt-1.5">
                  <Progress.Track className="h-1.5 overflow-hidden rounded-full bg-ink-100">
                    <Progress.Indicator className="h-full rounded-full bg-brand-800 motion-safe:transition-[width]" />
                  </Progress.Track>
                </Progress.Root>
                <p className="mt-1.5 text-xs font-normal leading-snug text-ink-400">
                  {roadmap.completedItems} of {roadmap.totalItems} items complete
                </p>
              </>
            ) : (
              <>
                <span aria-hidden="true">&mdash;</span>
                <span className="sr-only">No roadmap yet</span>
              </>
            )}
          </dd>
        </div>
        <div className="min-w-0 px-2.5 py-3 sm:px-5 sm:py-4">
          <dt className="text-xs leading-snug text-ink-400">Topics completed</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">{summary?.completedTopics ?? '—'}</dd>
        </div>
        <div className="min-w-0 px-2.5 py-3 sm:px-5 sm:py-4">
          <dt className="text-xs leading-snug text-ink-400">Sessions completed</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">{summary?.sessionsCompleted ?? '—'}</dd>
        </div>
      </dl>

      {roadmap && roadmap.stages.length > 0 && (
        <div className="border-t border-ink-200 px-4 py-3 sm:px-5">
          <h3 className="text-sm font-semibold">Roadmap stages</h3>
          <ol className="mt-2 divide-y divide-ink-200">
            {roadmap.stages.map((stage, index) => {
              const complete = stage.topics.length + stage.milestones.length > 0
                && stage.topics.every((topic) => topic.completed)
                && stage.milestones.every((milestone) => milestone.completed);

              return (
                <li key={stage.id} className="flex items-start gap-2.5 py-2.5">
                  <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded text-xs font-semibold ${complete ? 'bg-brand-50 text-brand-900' : 'bg-ink-100 text-ink-300'}`}>
                    {complete ? <Check className="size-3.5" /> : index + 1}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className="min-w-0 break-words text-sm font-medium">
                      {stage.title}
                      {complete && <span className="sr-only">, complete</span>}
                    </span>
                    {stage.estimatedDuration && <span className="max-w-full break-words text-xs text-ink-400">{stage.estimatedDuration}</span>}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
