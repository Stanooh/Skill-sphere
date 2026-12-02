'use client';

import { Suspense, useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { EmptyState, Tabs } from '@/components/ui';
import { CalendarDays, Clock, Video, X } from 'lucide-react';
import { getSessionsForLearner, subscribeToSessions, updateSessionStatus } from '@/services/sessionService';
import type { Session, SessionStatus } from '@/types';
import Link from 'next/link';

const statusConfig: Record<SessionStatus, { label: string; variant: 'amber' | 'green' | 'red' | 'gray' }> = {
  pending: { label: 'Pending', variant: 'amber' },
  accepted: { label: 'Accepted', variant: 'green' },
  declined: { label: 'Rejected', variant: 'red' },
  completed: { label: 'Completed', variant: 'gray' },
  cancelled: { label: 'Cancelled', variant: 'red' },
};

function LearnerSessionsInner() {
  const { user } = useAuth();
  const { show } = useToast();
  const searchParams = useSearchParams();
  const targetSessionId = searchParams.get('sessionId');

  const [tabOverride, setTabOverride] = useState<string | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    if (!user) return;
    try {
      setSessions(await getSessionsForLearner(user.id));
      setLoadError(false);
    } catch { setLoadError(true); }
    finally { setLoading(false); }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const run = async () => {
      if (active) await loadSessions();
    };
    void run();

    const unsubscribe = subscribeToSessions('learner_id', user.id, () => {
      void loadSessions();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [user, loadSessions]);

  if (!user) return null;
  if (loadError) return <DashboardLayout><p role="alert">Could not load sessions. <button onClick={loadSessions}>Retry</button></p></DashboardLayout>;

  const handleCancel = async (sessionId: string) => {
    setCancellingId(sessionId);
    try {
      await updateSessionStatus(sessionId, 'cancelled');
      show('Mentorship request cancelled.', 'info');
      await loadSessions();
    } catch (err) {
      console.error(err);
      show('Failed to cancel request.', 'error');
    } finally {
      setCancellingId(null);
    }
  };

  const upcoming = sessions.filter((s) => s.status === 'pending' || s.status === 'accepted');
  const completed = sessions.filter((s) => s.status === 'completed');
  const cancelled = sessions.filter((s) => s.status === 'declined' || s.status === 'cancelled');

  const targetSession = targetSessionId ? sessions.find((s) => s.id === targetSessionId) ?? null : null;
  const inferredTab = targetSession
    ? targetSession.status === 'completed'
      ? 'completed'
      : targetSession.status === 'declined' || targetSession.status === 'cancelled'
      ? 'cancelled'
      : 'upcoming'
    : 'upcoming';

  const tab = tabOverride ?? inferredTab;
  const displayed = tab === 'upcoming' ? upcoming : tab === 'completed' ? completed : cancelled;

  return (
    <DashboardLayout>
      <PageHeader title="My Sessions" description="View and manage your mentorship requests and sessions." />

      {!loading && targetSessionId && !targetSession && (
        <div className="card p-4 mb-6 border-brand/30 bg-brand-50/20">
          <p className="text-sm text-ink-500">
            The referenced mentorship session could not be found or is no longer available.
          </p>
        </div>
      )}

      <div className="mb-6 overflow-x-auto">
        <Tabs
          tabs={[
            { id: 'upcoming', label: `Active (${upcoming.length})` },
            { id: 'completed', label: `Completed (${completed.length})` },
            { id: 'cancelled', label: `Declined / Cancelled (${cancelled.length})` },
          ]}
          active={tab}
          onChange={setTabOverride}
        />
      </div>

      {loading ? (
        <div className="card p-12 text-center text-sm text-ink-300">Loading sessions...</div>
      ) : displayed.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<CalendarDays className="w-6 h-6" />}
            title="No sessions here"
            description="Request a mentorship session with a mentor to get started."
            action={<Link href="/learner/mentors"><Button>Find Mentors</Button></Link>}
          />
        </div>
      ) : (
        <div className="space-y-3">
          {displayed.map((session) => {
            const mentorName = session.mentorName || 'SkillSphere Mentor';
            const cfg = statusConfig[session.status];
            const isHighlighted = targetSessionId === session.id;
            return (
              <div
                key={session.id}
                className={`card p-5 transition-all ${
                  isHighlighted ? 'ring-2 ring-brand border-brand' : ''
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex items-start gap-4 flex-1 min-w-0">
                    <Link href={`/learner/mentors/${session.mentorId}`} className="shrink-0">
                      <Avatar src={session.mentorAvatar} name={mentorName} size="md" />
                    </Link>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-ink">{session.title}</h3>
                        <Badge variant={cfg.variant}>{cfg.label}</Badge>
                      </div>
                      {session.description && (
                        <p className="text-sm text-ink-400 mt-0.5 break-words">{session.description}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-3 text-sm text-ink-400">
                        <Link href={`/learner/mentors/${session.mentorId}`} className="hover:text-brand font-medium">
                          with {mentorName}
                        </Link>
                        <span className="flex items-center gap-1">
                          <CalendarDays className="w-4 h-4" />
                          {new Date(session.scheduledDate).toLocaleDateString('en-US', {
                            weekday: 'short',
                            month: 'short',
                            day: 'numeric',
                          })}
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-4 h-4" />
                          {session.durationMinutes} min
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(session.status === 'pending' || session.status === 'accepted') && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={cancellingId === session.id}
                        onClick={() => handleCancel(session.id)}
                      >
                        <X className="w-4 h-4" /> {session.status === 'pending' ? 'Cancel Request' : 'Cancel Session'}
                      </Button>
                    )}
                    {session.status === 'accepted' && (
                      <>
                        <Link href={`/learner/mentors/${session.mentorId}`}>
                          <Button size="sm" variant="secondary">Rate Mentor</Button>
                        </Link>
                        <Link href={`/learner/messages?mentorId=${session.mentorId}`}>
                          <Button size="sm" variant="secondary" className="gap-1.5">
                            <Video className="w-4 h-4" />
                            Message
                          </Button>
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </DashboardLayout>
  );
}

export function LearnerSessionsPage() {
  return (
    <Suspense fallback={<DashboardLayout><div className="card p-12 text-center text-sm text-ink-300">Loading sessions...</div></DashboardLayout>}>
      <LearnerSessionsInner />
    </Suspense>
  );
}
