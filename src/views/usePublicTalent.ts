'use client';

import { useEffect, useState } from 'react';
import { fetchTalentProfiles } from '@/services/talentService';
import type { TalentProfile } from '@/types';

const emptyTalent: TalentProfile[] = [];
const refreshIntervalMs = 30_000;

type TalentResult = {
  studentId: string | undefined;
  status: 'ready' | 'error';
  rows: TalentProfile[];
};

export function usePublicTalent(studentId?: string) {
  const [result, setResult] = useState<TalentResult | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let fetching = false;
    const refresh = async () => {
      if (document.hidden || fetching) return;
      fetching = true;
      try {
        const rows = await fetchTalentProfiles(studentId, controller.signal);
        if (!controller.signal.aborted) setResult({ studentId, status: 'ready', rows });
      } catch {
        if (!controller.signal.aborted) setResult({ studentId, status: 'error', rows: emptyTalent });
      } finally {
        fetching = false;
      }
    };

    // Revalidate the public projection without subscribing to private recommendation rows.
    void refresh();
    const timer = window.setInterval(refresh, refreshIntervalMs);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [studentId, attempt]);

  const current = result?.studentId === studentId ? result : null;
  return {
    status: current?.status ?? 'loading',
    talent: current?.rows ?? emptyTalent,
    retry: () => {
      setResult(null);
      setAttempt((value) => value + 1);
    },
  } as const;
}
