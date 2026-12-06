'use client';

import { useEffect, useState } from 'react';
import { getErrorMessage } from '@/lib/network';
import { getLearnerMentorRecommendations, type LearnerMentorRecommendations } from '@/services/mentorProfileService';

const refreshIntervalMs = 30_000;
const profileChannelName = 'skillsphere:learner-profile-saved';

type Snapshot = { userId: string } & (
  | { result: LearnerMentorRecommendations; error: null }
  | { result: null; error: string }
);

function openProfileChannel() {
  try {
    return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(profileChannelName);
  } catch {
    return null;
  }
}

export function notifyLearnerProfileSaved(userId: string) {
  const channel = openProfileChannel();
  channel?.postMessage(userId);
  channel?.close();
}

export function useLearnerMentorRecommendations(userId?: string) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId) return;

    const controller = new AbortController();
    let fetching = false;
    const load = async () => {
      if (document.hidden || fetching || controller.signal.aborted) return;
      fetching = true;
      try {
        const result = await getLearnerMentorRecommendations(controller.signal);
        if (!controller.signal.aborted) setSnapshot({ userId, result, error: null });
      } catch (error) {
        if (!controller.signal.aborted) {
          setSnapshot({ userId, result: null, error: getErrorMessage(error, 'Could not load mentor recommendations.') });
        }
      } finally {
        fetching = false;
      }
    };

    const channel = openProfileChannel();
    if (channel) {
      channel.onmessage = ({ data }) => {
        if (data !== userId) return;
        controller.abort();
        setSnapshot(null);
        setAttempt((value) => value + 1);
      };
    }

    // Revalidate against current public eligibility while the page is visible.
    void load();
    const timer = window.setInterval(load, refreshIntervalMs);
    window.addEventListener('focus', load);
    window.addEventListener('pageshow', load);
    window.addEventListener('online', load);
    document.addEventListener('visibilitychange', load);
    return () => {
      controller.abort();
      channel?.close();
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
      window.removeEventListener('pageshow', load);
      window.removeEventListener('online', load);
      document.removeEventListener('visibilitychange', load);
    };
  }, [userId, attempt]);

  const current = snapshot?.userId === userId ? snapshot : null;
  return {
    result: current?.result ?? null,
    error: current?.error ?? null,
    refresh: () => {
      setSnapshot(null);
      setAttempt((value) => value + 1);
    },
  };
}
