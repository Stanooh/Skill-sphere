'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { getErrorMessage } from '@/lib/network';
import type { MentorCertification, MentorCertificationDecision } from '@/types';
import { CertificationEvidence } from './CertificationEvidence';

export function CertificationReview({ certification, canReview, onReview }: {
  certification: MentorCertification;
  canReview: boolean;
  onReview: (decision: MentorCertificationDecision, feedback: string) => Promise<void>;
}) {
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);

  const recordDecision = async (decision: MentorCertificationDecision) => {
    if (!canReview || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    try {
      await onReview(decision, feedback);
      setFeedback('');
    } catch (error) {
      setError(getErrorMessage(error, 'Could not record the certification decision. Please try again.'));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <CertificationEvidence certification={certification}>
      {canReview && (
        <div className="space-y-2 border-t border-ink-200 pt-3">
          <label className="label block">Certification feedback
            <textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} disabled={saving}
              className="input mt-1.5 min-h-16" placeholder="Required to reject or request clarification" />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" className="min-h-11" disabled={saving} onClick={() => void recordDecision('approved')}>
              Approve certification
            </Button>
            <Button type="button" size="sm" variant="secondary" className="min-h-11" disabled={saving || !feedback.trim()}
              onClick={() => void recordDecision('rejected')}>Reject certification</Button>
            <Button type="button" size="sm" variant="secondary" className="min-h-11" disabled={saving || !feedback.trim()}
              onClick={() => void recordDecision('needs_clarification')}>Request clarification</Button>
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        </div>
      )}
    </CertificationEvidence>
  );
}
