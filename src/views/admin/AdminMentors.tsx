'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui';
import { Search, Compass, Star, MapPin, Loader2, AlertTriangle } from 'lucide-react';
import { getAdminMentors } from '@/services/adminService';
import type { AdminMentorRow } from '@/services/adminService';
import { getErrorMessage } from '@/lib/network';

export function AdminMentorsPage() {
  const [mentors, setMentors] = useState<AdminMentorRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'activated' | 'pending'>('all');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getAdminMentors();
        if (active) setMentors(data);
      } catch (err) {
        if (active) setError(getErrorMessage(err, 'Could not load mentors. Please try again.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, [reloadKey]);

  const filtered = mentors
    .filter((m) => {
      if (statusFilter === 'activated') return m.activated;
      if (statusFilter === 'pending') return !m.activated;
      return true;
    })
    .filter((m) => {
      if (!query) return true;
      const q = query.toLowerCase();
      return (
        m.fullName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.professionalTitle.toLowerCase().includes(q) ||
        m.location.toLowerCase().includes(q)
      );
    });

  return (
    <DashboardLayout>
      <PageHeader title="Mentor directory" description="Review mentor profiles, activation, availability, and platform activity." />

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
            aria-label="Search mentors by name, title, email, or location"
            placeholder="Search by name, title, or location…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div role="group" aria-label="Filter mentors by activation" className="flex gap-1 overflow-x-auto rounded-lg bg-ink-50 p-1">
          {(['all', 'activated', 'pending'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              aria-pressed={statusFilter === s}
              className={`min-h-10 shrink-0 rounded-md px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-800 ${statusFilter === s ? 'bg-ink-800 text-ink shadow-sm' : 'text-ink-400 hover:text-ink'}`}
            >
              {s === 'all' ? 'All' : s === 'activated' ? 'Activated' : 'Not Activated'}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="card flex min-h-48 items-center justify-center gap-2 p-8 text-ink-400" role="status">
          <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Loading mentors…
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Compass className="w-6 h-6" />}
            title="No mentors found"
            description={query ? 'Try a different search.' : 'No mentors have registered yet.'}
          />
        </div>
      ) : (
        <>
        <ul className="space-y-3 lg:hidden">
          {filtered.map((m) => (
            <li key={m.id} className="card p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <Avatar src={m.avatarUrl ?? undefined} name={m.fullName ?? undefined} size="lg" />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-semibold text-ink">{m.fullName}</h3>
                  <p className="truncate text-sm text-ink-400">{m.professionalTitle || 'Mentor'}</p>
                  <p className="mt-1 break-all text-xs text-ink-400">{m.email}</p>
                  {m.location && <p className="mt-1 flex min-w-0 items-start gap-1 text-xs text-ink-400 [overflow-wrap:anywhere]"><MapPin className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />{m.location}</p>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <Badge variant={m.activated ? 'green' : 'amber'}>
                    {m.activated ? 'Activated' : 'Not activated'}
                  </Badge>
                  <Badge variant={m.availability === 'available' ? 'green' : m.availability === 'limited' ? 'amber' : 'red'}>
                    {m.availability}
                  </Badge>
                  <Badge variant={m.profileComplete ? 'gray' : 'amber'}>
                    {m.profileComplete ? 'Profile complete' : 'Profile incomplete'}
                  </Badge>
                </div>
              </div>

              {m.bio && <p className="mt-3 line-clamp-2 break-words text-sm text-ink-400 [overflow-wrap:anywhere]">{m.bio}</p>}

              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-ink-200 pt-3 text-center text-sm">
                <div>
                  <p className="text-lg font-bold text-ink">{m.sessionCount}</p>
                  <p className="text-xs text-ink-400">Sessions</p>
                </div>
                <div>
                  <p className="text-lg font-bold text-ink">{m.workshopCount}</p>
                  <p className="text-xs text-ink-400">Workshops</p>
                </div>
                <div>
                  <p className="text-lg font-bold text-ink">{m.experienceYears}</p>
                  <p className="text-xs text-ink-400">Yrs Exp.</p>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <div className="card hidden overflow-hidden lg:block">
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full min-w-[78rem]">
              <thead>
                <tr className="border-b border-ink-200 bg-ink-50 text-left">
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Mentor</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Activation</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Profile</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Availability</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Location</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-ink-400">Experience</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-ink-400">Sessions</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-ink-400">Workshops</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-ink-400">Rating</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((mentor) => (
                  <tr key={mentor.id} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/70">
                    <td className="px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar src={mentor.avatarUrl ?? undefined} name={mentor.fullName} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">{mentor.fullName}</p>
                          <p className="truncate text-xs text-ink-400">{mentor.professionalTitle || 'Mentor'}</p>
                          <p className="truncate text-xs text-ink-400">{mentor.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={mentor.activated ? 'green' : 'amber'}>{mentor.activated ? 'Activated' : 'Not activated'}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={mentor.profileComplete ? 'gray' : 'amber'}>{mentor.profileComplete ? 'Complete' : 'Incomplete'}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={mentor.availability === 'available' ? 'green' : mentor.availability === 'limited' ? 'amber' : 'red'}>{mentor.availability}</Badge>
                    </td>
                    <td className="break-words px-4 py-3 text-sm text-ink-400 [overflow-wrap:anywhere]">{mentor.location || '—'}</td>
                    <td className="px-4 py-3 text-right text-sm tabular-nums text-ink-400">{mentor.experienceYears} yrs</td>
                    <td className="px-4 py-3 text-right text-sm tabular-nums text-ink">{mentor.sessionCount}</td>
                    <td className="px-4 py-3 text-right text-sm tabular-nums text-ink">{mentor.workshopCount}</td>
                    <td className="px-4 py-3 text-right">
                      {mentor.reviewCount > 0 ? (
                        <span className="inline-flex items-center gap-1 text-sm font-semibold tabular-nums text-ink">
                          <Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden="true" />
                          {mentor.rating.toFixed(1)} <span className="text-xs font-normal text-ink-400">({mentor.reviewCount})</span>
                        </span>
                      ) : <span className="text-xs text-ink-400">No ratings</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}
      {!loading && !error && (
        <p className="text-xs text-ink-400 mt-4 text-right">
          Showing {filtered.length} of {mentors.length} mentors
        </p>
      )}
    </DashboardLayout>
  );
}
