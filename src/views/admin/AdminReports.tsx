'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { EmptyState } from '@/components/ui';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import {
  Users, CalendarDays, BookOpen, TrendingUp, Star,
  ClipboardList, GraduationCap, Compass, Loader2, AlertTriangle,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { getAdminReportData } from '@/services/adminService';
import type { AdminReportData } from '@/services/adminService';
import { getErrorMessage } from '@/lib/network';

export function AdminReportsPage() {
  const [data, setData] = useState<AdminReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await getAdminReportData();
        if (active) setData(result);
      } catch (err) {
        if (active) setError(getErrorMessage(err, 'Could not load reports. Please try again.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, [reloadKey]);

  if (loading) {
    return (
      <DashboardLayout>
        <PageHeader title="Reports & Activity" description="Platform analytics and insights." />
        <div className="flex min-h-48 items-center justify-center gap-3 text-ink-400" role="status">
          <Loader2 className="w-6 h-6 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Loading reports…
        </div>
      </DashboardLayout>
    );
  }

  if (error || !data) {
    return (
      <DashboardLayout>
        <PageHeader title="Reports & Activity" description="Platform analytics and insights." />
        <div className="card border-red-800 p-5" role="alert">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
            <div>
              <p className="font-semibold text-ink">Failed to load reports</p>
              <p className="text-sm text-ink-400">{error}</p>
            </div>
            <Button variant="secondary" size="sm" className="ml-auto" onClick={() => setReloadKey((k) => k + 1)}>Retry</Button>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  const { stats, mentors, skills, workshops, recentSessions } = data;

  // Compute derived data for charts from real records
  const topMentors = [...mentors]
    .sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount)
    .slice(0, 5);

  // Skill popularity: count how many mentor_profiles list each skill
  const skillUsage = skills
    .map((s) => ({
      name: s.name,
      category: s.category,
      mentorCount: s.mentorCount,
    }))
    .sort((a, b) => b.mentorCount - a.mentorCount);

  const maxMentorCount = Math.max(...skillUsage.map((s) => s.mentorCount), 1);

  // Workshop fill rates
  const workshopRegs = workshops
    .map((w) => ({
      title: w.title,
      registrations: w.registrationCount,
      capacity: w.capacity,
      fillRate: w.capacity > 0 ? Math.round((w.registrationCount / w.capacity) * 100) : 0,
      status: w.status,
    }))
    .sort((a, b) => b.registrations - a.registrations);

  const avgMentorRating =
    mentors.filter((m) => m.reviewCount > 0).length > 0
      ? (
          mentors
            .filter((m) => m.reviewCount > 0)
            .reduce((sum, m) => sum + m.rating, 0) /
          mentors.filter((m) => m.reviewCount > 0).length
        ).toFixed(1)
      : '—';

  return (
    <DashboardLayout>
      <PageHeader title="Reports & activity" description="Platform analytics derived from live administrative records." />

      <div className="card mb-6 overflow-hidden">
        <div className="grid grid-cols-2 divide-x divide-y divide-ink-200 lg:grid-cols-4 lg:divide-y-0">
          <div className="flex items-start gap-3 p-4 sm:p-5">
            <Users className="mt-1 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <div className="min-w-0"><p className="text-xs font-medium text-ink-400">Total users</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{stats.totalUsers}</p></div>
          </div>
          <div className="flex items-start gap-3 p-4 sm:p-5">
            <CalendarDays className="mt-1 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <div className="min-w-0"><p className="text-xs font-medium text-ink-400">Sessions</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{stats.totalSessions}</p><p className="mt-1 text-xs text-ink-400">{stats.completedSessions} completed</p></div>
          </div>
          <div className="flex items-start gap-3 p-4 sm:p-5">
            <BookOpen className="mt-1 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <div className="min-w-0"><p className="text-xs font-medium text-ink-400">Workshops</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{stats.totalWorkshops}</p><p className="mt-1 text-xs text-ink-400">{stats.publishedWorkshops} published</p></div>
          </div>
          <div className="flex items-start gap-3 p-4 sm:p-5">
            <Star className="mt-1 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <div className="min-w-0"><p className="text-xs font-medium text-ink-400">Average mentor rating</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{avgMentorRating}</p><p className="mt-1 text-xs text-ink-400">rated mentors</p></div>
          </div>
        </div>
      </div>

      <div className="mb-6 grid gap-5 xl:grid-cols-2">
        {/* Mentor performance */}
        <div className="card p-5 sm:p-6">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-ink">
            <Compass className="h-5 w-5 text-brand" aria-hidden="true" /> Mentor performance
          </h2>
          {topMentors.length === 0 ? (
            <EmptyState
              icon={<Compass className="w-5 h-5" />}
              title="No mentor data"
              description="Mentor profiles will appear here once approved."
            />
          ) : (
            <div className="space-y-3">
              {topMentors.map((m, idx) => (
                <div key={m.id} className="flex items-center justify-between gap-3 border-b border-ink-200 pb-3 last:border-0 last:pb-0">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="w-5 shrink-0 text-sm font-medium tabular-nums text-ink-400">{idx + 1}</span>
                    <Avatar src={m.avatarUrl ?? undefined} name={m.fullName ?? undefined} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{m.fullName}</p>
                      <p className="truncate text-xs text-ink-400">
                        {m.professionalTitle || 'Mentor'} • {m.workshopCount} workshop{m.workshopCount !== 1 ? 's' : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Star className="h-4 w-4 fill-amber-500 text-amber-500" aria-hidden="true" />
                    {m.reviewCount > 0 ? (
                      <>
                        <span className="text-sm font-semibold text-ink">{m.rating.toFixed(1)}</span>
                        <span className="text-xs text-ink-400">({m.reviewCount})</span>
                      </>
                    ) : (
                      <span className="text-xs text-ink-400">No ratings</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Skill popularity */}
        <div className="card p-5 sm:p-6">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-ink">
            <TrendingUp className="h-5 w-5 text-brand" aria-hidden="true" /> Skill popularity
          </h2>
          {skillUsage.length === 0 ? (
            <EmptyState icon={<TrendingUp className="w-5 h-5" />} title="No skills data" description="Skills will appear here once added." />
          ) : (
            <div className="space-y-3">
              {skillUsage.slice(0, 8).map((s) => (
                <div key={s.name}>
                  <div className="mb-1 flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="min-w-0 break-words text-sm font-medium text-ink [overflow-wrap:anywhere]">{s.name}</span>
                    <span className="shrink-0 text-xs text-ink-400">{s.mentorCount} mentor{s.mentorCount !== 1 ? 's' : ''}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-label={`${s.name} mentor count relative to the most popular skill`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((s.mentorCount / maxMentorCount) * 100)}>
                    <div
                      className="h-full rounded-full bg-brand"
                      style={{ width: `${(s.mentorCount / maxMentorCount) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Workshop fill rates */}
      <div className="card mb-6 p-5 sm:p-6">
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-ink">
          <BookOpen className="h-5 w-5 text-brand" aria-hidden="true" /> Workshop registration rates
        </h2>
        {workshopRegs.length === 0 ? (
          <EmptyState icon={<BookOpen className="w-5 h-5" />} title="No workshops yet" description="Workshops created by mentors will appear here." />
        ) : (
          <div className="space-y-4">
            {workshopRegs.map((w, idx) => (
              <div key={`${w.title}-${idx}`}>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="min-w-0 break-words text-sm font-medium text-ink [overflow-wrap:anywhere]">{w.title}</span>
                    <Badge variant={w.status === 'published' ? 'green' : w.status === 'completed' ? 'brand' : 'gray'}>
                      {w.status}
                    </Badge>
                  </div>
                  <span className="ml-auto shrink-0 text-xs tabular-nums text-ink-400">
                    {w.registrations}/{w.capacity} ({w.fillRate}%)
                  </span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-label={`${w.title} registration rate`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(w.fillRate, 100)}>
                  <div
                    className={`h-full rounded-full ${
                      w.fillRate >= 80 ? 'bg-green-500' : w.fillRate >= 40 ? 'bg-brand' : 'bg-ink-300'
                    }`}
                    style={{ width: `${Math.min(w.fillRate, 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent sessions */}
      {recentSessions.length > 0 && (
        <div className="card mb-6 p-5 sm:p-6">
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-ink">
            <CalendarDays className="h-5 w-5 text-brand" aria-hidden="true" /> Recent sessions
          </h2>
          <ul className="space-y-3 md:hidden">
            {recentSessions.slice(0, 10).map((session) => (
              <li key={session.id} className="rounded-lg border border-ink-200 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{session.title}</p>
                    <p className="mt-1 text-xs text-ink-400">Learner: {session.learnerName}</p>
                    <p className="text-xs text-ink-400">Mentor: {session.mentorName}</p>
                  </div>
                  <Badge variant={session.status === 'accepted' ? 'green' : session.status === 'pending' ? 'amber' : session.status === 'completed' ? 'brand' : 'gray'}>
                    {session.status}
                  </Badge>
                </div>
                <p className="mt-2 text-xs text-ink-400">{new Date(session.createdAt).toLocaleDateString()}</p>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[42rem] text-sm">
              <thead>
                <tr className="border-b border-ink-200 text-left">
                  <th className="pb-2 text-xs font-semibold uppercase tracking-wider text-ink-400">Session</th>
                  <th className="pb-2 text-xs font-semibold uppercase tracking-wider text-ink-400">Learner</th>
                  <th className="pb-2 text-xs font-semibold uppercase tracking-wider text-ink-400">Mentor</th>
                  <th className="pb-2 text-xs font-semibold uppercase tracking-wider text-ink-400">Status</th>
                  <th className="pb-2 text-xs font-semibold uppercase tracking-wider text-ink-400">Date</th>
                </tr>
              </thead>
              <tbody>
                {recentSessions.slice(0, 10).map((s) => (
                  <tr key={s.id} className="border-b border-ink-100 last:border-0">
                    <td className="py-2 font-medium text-ink">{s.title}</td>
                    <td className="py-2 text-ink-400">{s.learnerName}</td>
                    <td className="py-2 text-ink-400">{s.mentorName}</td>
                    <td className="py-2">
                      <Badge
                        variant={
                          s.status === 'accepted' ? 'green'
                          : s.status === 'pending' ? 'amber'
                          : s.status === 'completed' ? 'brand'
                          : 'gray'
                        }
                      >
                        {s.status}
                      </Badge>
                    </td>
                    <td className="py-2 text-ink-400">
                      {new Date(s.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Platform health summary */}
      <div className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-ink-200 px-4 py-3">
          <ClipboardList className="h-4 w-4 text-brand" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ink">Platform composition</h2>
        </div>
        <dl className="grid grid-cols-1 divide-y divide-ink-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="flex items-baseline justify-between gap-3 px-4 py-3 sm:px-5">
            <dt className="flex items-center gap-2 text-sm text-ink-400"><GraduationCap className="h-4 w-4" aria-hidden="true" />Learners</dt>
            <dd className="text-lg font-semibold tabular-nums text-ink">{stats.totalLearners}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 px-4 py-3 sm:px-5">
            <dt className="flex items-center gap-2 text-sm text-ink-400"><Compass className="h-4 w-4" aria-hidden="true" />Mentors</dt>
            <dd className="text-right text-lg font-semibold tabular-nums text-ink">{stats.totalMentors}<span className="ml-2 text-xs font-normal text-ink-400">{stats.activatedMentors} activated</span></dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 px-4 py-3 sm:px-5">
            <dt className="flex items-center gap-2 text-sm text-ink-400"><ClipboardList className="h-4 w-4" aria-hidden="true" />Pending applications</dt>
            <dd className="text-lg font-semibold tabular-nums text-ink">{stats.pendingApplications}</dd>
          </div>
        </dl>
      </div>
    </DashboardLayout>
  );
}
