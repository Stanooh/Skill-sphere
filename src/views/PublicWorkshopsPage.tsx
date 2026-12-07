'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PublicBrowseLayout } from '@/components/layout/PublicBrowseLayout';
import { WorkshopCard } from '@/components/workshops/WorkshopCard';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { getErrorMessage } from '@/lib/network';
import { getLearnerWorkshops, registerLearnerForWorkshop } from '@/services/workshopService';
import type { Workshop } from '@/types';

export function PublicWorkshopsPage() {
  const { user, loading: authLoading } = useAuth();
  const { show } = useToast();
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const registrationPending = useRef(false);
  const learnerId = user?.role === 'learner' ? user.id : undefined;

  const loadWorkshops = useCallback(async () => {
    if (authLoading) return;
    try {
      setWorkshops(await getLearnerWorkshops(learnerId));
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [authLoading, learnerId]);

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    void getLearnerWorkshops(learnerId).then((data) => {
      if (active) {
        setWorkshops(data);
        setFailed(false);
      }
    }).catch(() => {
      if (active) setFailed(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [authLoading, learnerId]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (!loading && !document.hidden) void loadWorkshops();
    };
    window.addEventListener('focus', refreshWhenVisible);
    window.addEventListener('pageshow', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.removeEventListener('focus', refreshWhenVisible);
      window.removeEventListener('pageshow', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [loadWorkshops, loading]);

  useEffect(() => {
    if (loading) return;
    const workshopId = new URLSearchParams(window.location.search).get('workshop');
    if (workshopId) {
      document.getElementById(`workshop-${workshopId}`)?.scrollIntoView({ block: 'center' });
    }
  }, [loading, workshops]);

  const handleRegister = async (workshopId: string) => {
    if (!learnerId || registrationPending.current || workshops.some(
      (workshop) => workshop.id === workshopId && workshop.registeredLearnerIds.includes(learnerId)
    )) return;

    registrationPending.current = true;
    setPendingId(workshopId);
    try {
      await registerLearnerForWorkshop(workshopId);
      show('Registered for workshop!', 'success');
      await loadWorkshops();
    } catch (error) {
      show(getErrorMessage(error, 'Could not register for the workshop.'), 'error');
    } finally {
      registrationPending.current = false;
      setPendingId(null);
    }
  };

  return (
    <PublicBrowseLayout
      title="Workshops"
      description="Upcoming and past workshops led by our mentors. Sign up to register and attend."
    >
      {failed ? <p role="alert">Could not load workshops. Please refresh to try again.</p> : loading || authLoading ? (
        <div className="card p-12 text-center text-sm text-ink-300">Loading workshops...</div>
      ) : workshops.length === 0 ? (
        <div className="card p-12 text-center text-sm text-ink-300">No public workshops available at this time.</div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {workshops.map((w) => (
            <div key={w.id} id={`workshop-${w.id}`} className="scroll-mt-24">
              <WorkshopCard
                workshop={w}
                publicView
                isRegistered={Boolean(learnerId && w.registeredLearnerIds.includes(learnerId))}
                onRegisterToggle={learnerId ? () => void handleRegister(w.id) : undefined}
                registrationPending={pendingId === w.id}
                registrationHref={!user ? `/login?next=${encodeURIComponent(`/workshops?workshop=${w.id}`)}` : undefined}
                registrationUnavailableLabel={user && user.role !== 'learner' ? 'Learners only' : undefined}
              />
            </div>
          ))}
        </div>
      )}
    </PublicBrowseLayout>
  );
}
