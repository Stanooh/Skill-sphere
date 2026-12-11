'use client';

import { useEffect, useState } from 'react';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui';
import { Search, BookOpen, Loader2, AlertTriangle, Users, Clock, Calendar } from 'lucide-react';
import { getAdminWorkshops } from '@/services/adminService';
import type { AdminWorkshopRow } from '@/services/adminService';
import { getErrorMessage } from '@/lib/network';

export function AdminWorkshopsPage() {
  const [workshops, setWorkshops] = useState<AdminWorkshopRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft' | 'completed'>('all');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getAdminWorkshops();
        if (active) setWorkshops(data);
      } catch (err) {
        if (active) setError(getErrorMessage(err, 'Could not load workshops. Please try again.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, [reloadKey]);

  const filtered = workshops
    .filter((w) => statusFilter === 'all' || w.status === statusFilter)
    .filter((w) => {
      if (!query) return true;
      const q = query.toLowerCase();
      return (
        w.title.toLowerCase().includes(q) ||
        w.mentorName.toLowerCase().includes(q) ||
        (w.description && w.description.toLowerCase().includes(q))
      );
    });

  return (
    <DashboardLayout>
      <PageHeader title="Workshop management" description="Monitor workshop publishing, schedules, and registration capacity." />

      {error && (
        <div className="card mb-5 flex items-center gap-3 border-red-800 p-4" role="alert">
          <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
          <div>
            <p className="font-semibold text-ink">Failed to load workshops</p>
            <p className="text-sm text-ink-400">{error}</p>
          </div>
          <Button variant="secondary" size="sm" className="ml-auto" onClick={() => setReloadKey((k) => k + 1)}>Retry</Button>
        </div>
      )}

      <div className="card mb-5 flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-300" aria-hidden="true" />
          <input
            className="input pl-10"
            aria-label="Search workshops by title, mentor, or description"
            placeholder="Search by title or mentor…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div role="group" aria-label="Filter workshops by status" className="flex gap-1 overflow-x-auto rounded-lg bg-ink-50 p-1">
          {(['all', 'published', 'draft', 'completed'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              aria-pressed={statusFilter === s}
              className={`min-h-10 shrink-0 rounded-md px-3 py-2 text-sm font-medium capitalize outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-800 ${statusFilter === s ? 'bg-ink-800 text-ink shadow-sm' : 'text-ink-400 hover:text-ink'}`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="card flex min-h-48 items-center justify-center gap-2 p-8 text-ink-400" role="status">
          <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Loading workshops…
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<BookOpen className="w-6 h-6" />}
            title="No workshops found"
            description={query ? 'Try a different search.' : 'Workshops created by mentors will appear here.'}
          />
        </div>
      ) : (
        <>
        <ul className="space-y-3 lg:hidden">
          {filtered.map((w) => (
            <li key={w.id} className="card p-4 sm:p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <Badge variant={w.status === 'published' ? 'green' : w.status === 'completed' ? 'brand' : w.status === 'cancelled' ? 'red' : 'gray'}>
                      {w.status}
                    </Badge>
                    <h3 className="font-semibold text-ink break-words">{w.title}</h3>
                  </div>
                  <p className="mb-3 line-clamp-2 text-sm text-ink-400">{w.description || 'No description provided.'}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-400">
                    <span className="font-medium text-ink-600 [overflow-wrap:anywhere]">By {w.mentorName}</span>
                    <span className="flex items-center gap-1"><Calendar className="w-3 h-3" aria-hidden="true" /> {new Date(w.date).toLocaleDateString()}</span>
                    <span className="flex items-center gap-1"><Clock className="w-3 h-3" aria-hidden="true" /> {w.durationMinutes} min</span>
                    <span className="flex items-center gap-1">
                      <Users className="w-3 h-3" aria-hidden="true" /> {w.registrationCount}/{w.capacity} registered
                      {w.capacity > 0 && (
                        <span className={`ml-1 font-medium ${
                          Math.round((w.registrationCount / w.capacity) * 100) >= 80 ? 'text-green-600'
                          : Math.round((w.registrationCount / w.capacity) * 100) >= 40 ? 'text-amber-600'
                          : 'text-ink-400'
                        }`}>
                          ({Math.round((w.registrationCount / w.capacity) * 100)}% full)
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <div className="card hidden overflow-hidden lg:block">
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full min-w-[68rem]">
              <thead>
                <tr className="border-b border-ink-200 bg-ink-50 text-left">
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Workshop</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Mentor</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Schedule</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Registrations</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-ink-400">Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((workshop) => {
                  const fillRate = workshop.capacity > 0
                    ? Math.round((workshop.registrationCount / workshop.capacity) * 100)
                    : 0;
                  return (
                    <tr key={workshop.id} className="border-b border-ink-100 last:border-0 hover:bg-ink-50/70">
                      <td className="max-w-80 px-4 py-3">
                        <p className="truncate text-sm font-semibold text-ink">{workshop.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-ink-400">{workshop.description || 'No description provided.'}</p>
                      </td>
                      <td className="px-4 py-3 text-sm text-ink-600">{workshop.mentorName}</td>
                      <td className="px-4 py-3">
                        <p className="text-sm tabular-nums text-ink">{new Date(workshop.date).toLocaleDateString()}</p>
                        <p className="mt-0.5 text-xs text-ink-400">{workshop.durationMinutes} min</p>
                      </td>
                      <td className="w-60 px-4 py-3">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className="tabular-nums text-ink">{workshop.registrationCount}/{workshop.capacity}</span>
                          <span className="text-ink-400">{fillRate}% full</span>
                        </div>
                        {workshop.capacity > 0 && (
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-label={`${workshop.title} registration capacity`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(fillRate, 100)}>
                            <div className={`h-full rounded-full ${fillRate >= 80 ? 'bg-green-500' : fillRate >= 40 ? 'bg-brand' : 'bg-ink-300'}`} style={{ width: `${Math.min(fillRate, 100)}%` }} />
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={workshop.status === 'published' ? 'green' : workshop.status === 'completed' ? 'brand' : workshop.status === 'cancelled' ? 'red' : 'gray'}>
                          {workshop.status}
                        </Badge>
                      </td>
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
          Showing {filtered.length} of {workshops.length} workshops
        </p>
      )}
    </DashboardLayout>
  );
}
