'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { MentorCard } from '@/components/mentors/MentorCard';
import { RecommendedMentorList } from '@/components/mentors/RecommendedMentorList';
import { EmptyState } from '@/components/ui';
import { Search, Compass } from 'lucide-react';
import { getSavedMentorIds, saveMentor, unsaveMentor } from '@/services/savedMentorService';
import { getEligibleMentors } from '@/services/mentorProfileService';
import type { Mentor } from '@/types';

export function LearnerMentorsPage({ initialView = 'recommended' }: { initialView?: 'recommended' | 'all' }) {
  const { user } = useAuth();
  const learnerId = user?.id;
  const { show } = useToast();
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'recommended' | 'all'>(initialView);
  const [allMentors, setAllMentors] = useState<Mentor[]>([]);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [savingId, setSavingId] = useState<string | null>(null);
  const [directoryState, setDirectoryState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    if (!learnerId) return;
    let active = true;
    const load = async () => {
      const [eligible, saved] = await Promise.all([
        getEligibleMentors(),
        getSavedMentorIds(learnerId),
      ]);
      if (!active) return;
      setAllMentors(eligible);
      setSavedIds(new Set(saved));
      setDirectoryState('ready');
    };
    void load().catch(() => { if (active) setDirectoryState('error'); });
    return () => {
      active = false;
    };
  }, [learnerId]);

  if (!user) return null;

  const handleSaveToggle = async (mentorId: string) => {
    if (savingId === mentorId) return;
    setSavingId(mentorId);
    const wasSaved = savedIds.has(mentorId);

    setSavedIds((prev) => {
      const next = new Set(prev);
      if (wasSaved) next.delete(mentorId);
      else next.add(mentorId);
      return next;
    });

    try {
      if (wasSaved) {
        await unsaveMentor(user.id, mentorId);
        show('Mentor removed from saved.', 'info');
      } else {
        await saveMentor(user.id, mentorId);
        show('Mentor saved!', 'success');
      }
    } catch (err) {
      console.error(err);
      setSavedIds((prev) => {
        const next = new Set(prev);
        if (wasSaved) next.add(mentorId);
        else next.delete(mentorId);
        return next;
      });
      show('Could not update saved mentors.', 'error');
    } finally {
      setSavingId(null);
    }
  };

  const normalizedQuery = query.trim().toLowerCase();
  const matchesQuery = (mentor: Mentor) => {
    return (
      mentor.user.name.toLowerCase().includes(normalizedQuery) ||
      mentor.profile.professionalTitle.toLowerCase().includes(normalizedQuery) ||
      mentor.skills.some((skill) => skill.name.toLowerCase().includes(normalizedQuery))
    );
  };
  const displayed = allMentors.filter(matchesQuery);

  return (
    <DashboardLayout>
      <PageHeader title="Find Mentors" description="Browse recommended mentors or search the full directory." />

      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-300" />
          <input
            className="input pl-10"
            placeholder="Search by name, title, or skill..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="flex gap-1 bg-ink-50 rounded-lg p-1 self-start sm:self-auto">
          <button
            onClick={() => setView('recommended')}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${view === 'recommended' ? 'bg-white text-ink shadow-sm' : 'text-ink-400'}`}
          >
            Recommended
          </button>
          <button
            onClick={() => setView('all')}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${view === 'all' ? 'bg-white text-ink shadow-sm' : 'text-ink-400'}`}
          >
            All Mentors
          </button>
        </div>
      </div>

      {view === 'recommended' ? (
        <RecommendedMentorList
          learnerId={user.id}
          savedIds={savedIds}
          onSaveToggle={directoryState === 'ready' ? handleSaveToggle : undefined}
          filterMentor={matchesQuery}
        />
      ) : directoryState === 'loading' ? (
        <p className="card p-8 text-center text-ink-400" role="status">Loading mentors...</p>
      ) : directoryState === 'error' ? (
        <p className="card p-8 text-center text-ink-400" role="alert">Could not load mentors. Please refresh the page.</p>
      ) : displayed.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Compass className="w-6 h-6" />}
            title="No mentors found"
            description="Try a different search term."
          />
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {displayed.map((mentor) => (
            <MentorCard
              key={mentor.user.id}
              mentor={mentor}
              isSaved={savedIds.has(mentor.user.id)}
              onSaveToggle={() => handleSaveToggle(mentor.user.id)}
            />
          ))}
        </div>
      )}
    </DashboardLayout>
  );
}
