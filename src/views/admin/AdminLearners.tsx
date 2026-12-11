'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui';
import { Search, GraduationCap, MapPin, Loader2, AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { getAdminLearners } from '@/services/adminService';
import type { AdminLearnerRow } from '@/services/adminService';
import { getAdminSkills } from '@/services/adminService';
import type { AdminSkillRow } from '@/services/adminService';
import { getErrorMessage } from '@/lib/network';

export function AdminLearnersPage() {
  const [learners, setLearners] = useState<AdminLearnerRow[]>([]);
  const [skills, setSkills] = useState<AdminSkillRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'visible' | 'hidden'>('all');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const [learnersData, skillsData] = await Promise.all([getAdminLearners(), getAdminSkills()]);
        if (active) {
          setLearners(learnersData);
          setSkills(skillsData);
        }
      } catch (err) {
        if (active) setError(getErrorMessage(err, 'Could not load learner data. Please try again.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, [reloadKey]);

  const skillMap = new Map(skills.map((s) => [s.id, s.name]));

  const filtered = learners
    .filter((l) => {
      if (visibilityFilter === 'visible') return l.employerVisibility;
      if (visibilityFilter === 'hidden') return !l.employerVisibility;
      return true;
    })
    .filter((l) => {
      if (!query) return true;
      const q = query.toLowerCase();
      return (
        l.fullName.toLowerCase().includes(q) ||
        l.email.toLowerCase().includes(q) ||
        (l.location && l.location.toLowerCase().includes(q)) ||
        (l.learningGoal && l.learningGoal.toLowerCase().includes(q))
      );
    });

  return (
    <DashboardLayout>
      <PageHeader title="Learner talent pool" description="Review learner goals, skills, profile readiness, and employer visibility." />

      {error && (
        <div className="card mb-5 flex items-center gap-3 border-red-800 p-4" role="alert">
          <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
          <p className="text-sm text-ink-400">{error}</p>
          <Button variant="secondary" size="sm" className="ml-auto" onClick={() => setReloadKey((k) => k + 1)}>Retry</Button>
        </div>
      )}

      <div className="card mb-5 flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-300" aria-hidden="true" />
          <input
            className="input pl-10"
            aria-label="Search learners by name, email, location, or goal"
            placeholder="Search by name, email, location, or goal…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div role="group" aria-label="Filter learners by employer visibility" className="flex gap-1 overflow-x-auto rounded-lg bg-ink-50 p-1">
          {(['all', 'visible', 'hidden'] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVisibilityFilter(v)}
              aria-pressed={visibilityFilter === v}
              className={`min-h-10 shrink-0 rounded-md px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-800 ${visibilityFilter === v ? 'bg-ink-800 text-ink shadow-sm' : 'text-ink-400 hover:text-ink'}`}
            >
              {v === 'all' ? 'All' : v === 'visible' ? 'Talent Visible' : 'Private'}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="card flex min-h-48 items-center justify-center gap-2 p-8 text-ink-400" role="status">
          <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Loading learners…
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<GraduationCap className="w-6 h-6" />}
            title="No learners found"
            description={query ? 'Try a different search.' : 'No learners have registered yet.'}
          />
        </div>
      ) : (
        <>
        <ul className="space-y-3 lg:hidden">
          {filtered.map((learner) => {
            const learnerSkills = learner.skillIds
              .map((id) => skillMap.get(id))
              .filter(Boolean) as string[];

            return (
              <li key={learner.id} className="card p-4 sm:p-5">
                <div className="flex items-start gap-3 mb-4">
                  <Avatar src={learner.avatarUrl ?? undefined} name={learner.fullName ?? undefined} size="lg" />
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-ink truncate">{learner.fullName}</h3>
                    <p className="text-sm text-ink-400 truncate">{learner.education || 'No education listed'}</p>
                    {learner.location && (
                      <p className="mt-1 flex min-w-0 items-start gap-1 text-xs text-ink-400 [overflow-wrap:anywhere]">
                        <MapPin className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /> {learner.location}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0">
                    <Badge variant={learner.employerVisibility ? 'green' : 'gray'}>
                      {learner.employerVisibility ? <><Eye className="h-3 w-3" aria-hidden="true" /> Public</> : <><EyeOff className="h-3 w-3" aria-hidden="true" /> Private</>}
                    </Badge>
                  </div>
                </div>

                {learner.learningGoal && (
                  <div className="mb-3 rounded-lg bg-ink-50 px-3 py-2">
                    <p className="text-xs text-ink-400">Goal</p>
                    <p className="break-words text-sm font-medium text-ink [overflow-wrap:anywhere]">{learner.learningGoal}</p>
                  </div>
                )}

                <div className="mb-3 flex flex-wrap gap-1.5">
                  {learnerSkills.slice(0, 4).map((name) => (
                    <Badge key={name} variant="gray" className="max-w-full [overflow-wrap:anywhere]">{name}</Badge>
                  ))}
                  {learnerSkills.length > 4 && (
                    <Badge variant="outline">+{learnerSkills.length - 4}</Badge>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-200 pt-3 text-xs text-ink-400">
                  <span>
                    Profile:{' '}
                    <Badge variant={learner.profileComplete ? 'green' : 'amber'} className="text-[10px]">
                      {learner.profileComplete ? 'Complete' : 'Incomplete'}
                    </Badge>
                  </span>
                  <span>Joined {new Date(learner.createdAt).toLocaleDateString()}</span>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="card hidden overflow-hidden lg:block">
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full min-w-[72rem]">
              <thead>
                <tr className="border-b border-ink-200 bg-ink-50 text-left">
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Learner</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Learning goal</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Skills</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Employer visibility</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Profile</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-ink-400">Joined</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((learner) => {
                  const skillNames = learner.skillIds
                    .map((id) => skillMap.get(id))
                    .filter((name): name is string => Boolean(name));
                  return (
                    <tr key={learner.id} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/70">
                      <td className="px-4 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar src={learner.avatarUrl ?? undefined} name={learner.fullName} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-ink">{learner.fullName}</p>
                            <p className="truncate text-xs text-ink-400">{learner.email}</p>
                            <p className="truncate text-xs text-ink-400">{learner.education || 'No education listed'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="max-w-56 px-4 py-3 text-sm text-ink-400"><span className="line-clamp-2 [overflow-wrap:anywhere]">{learner.learningGoal || '—'}</span></td>
                      <td className="max-w-64 px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {skillNames.slice(0, 3).map((name) => <Badge key={name} variant="gray" className="max-w-full [overflow-wrap:anywhere]">{name}</Badge>)}
                          {skillNames.length > 3 && <Badge variant="outline">+{skillNames.length - 3}</Badge>}
                          {skillNames.length === 0 && <span className="text-xs text-ink-400">No skills listed</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={learner.employerVisibility ? 'green' : 'gray'}>
                          {learner.employerVisibility ? 'Public' : 'Private'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={learner.profileComplete ? 'green' : 'amber'}>
                          {learner.profileComplete ? 'Complete' : 'Incomplete'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right text-sm tabular-nums text-ink-400">{new Date(learner.createdAt).toLocaleDateString()}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}
      {!loading && !error && (
        <p className="text-xs text-ink-400 mt-4 text-right">
          Showing {filtered.length} of {learners.length} learners
        </p>
      )}
    </DashboardLayout>
  );
}
