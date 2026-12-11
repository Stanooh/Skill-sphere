'use client';

import { useState, type FormEvent } from 'react';
import { useToast } from '@/context/ToastContext';
import { Button } from '@/components/ui/Button';
import type {
  MentorInterviewAdminRecord,
  MentorInterviewDecision,
} from '@/types';
import type { MentorInterviewScheduleInput } from '@/services/mentorInterviewService';

function localDateTimeValue(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

interface InterviewScheduleFormProps {
  interview: MentorInterviewAdminRecord | null;
  timezone: string;
  saving: boolean;
  onSave: (input: MentorInterviewScheduleInput) => Promise<void>;
  onCancel?: () => Promise<void>;
}

export function InterviewScheduleForm({
  interview,
  timezone,
  saving,
  onSave,
  onCancel,
}: InterviewScheduleFormProps) {
  const { show } = useToast();
  const [scheduledAt, setScheduledAt] = useState(
    () => interview ? localDateTimeValue(interview.scheduledAt) : '',
  );
  const [durationMinutes, setDurationMinutes] = useState(interview?.durationMinutes ?? 45);
  const [meetingUrl, setMeetingUrl] = useState(interview?.meetingUrl ?? '');

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const date = new Date(scheduledAt);
    if (!scheduledAt || Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
      show('Choose a future interview date and time.', 'error');
      return;
    }
    if (!/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/i.test(meetingUrl.trim())) {
      show('Enter a valid Google Meet link.', 'error');
      return;
    }
    if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 120) {
      show('Interview duration must be between 15 and 120 minutes.', 'error');
      return;
    }
    void onSave({
      scheduledAt: date.toISOString(),
      durationMinutes,
      timezone,
      meetingUrl: meetingUrl.trim(),
    });
  };

  return (
    <form className="space-y-4" onSubmit={submit}>
      <h3 className="text-sm font-semibold text-ink">
        {interview ? 'Reschedule interview' : 'Schedule interview'}
      </h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="label">
          Date and time
          <input
            className="input mt-1.5"
            type="datetime-local"
            required
            value={scheduledAt}
            onChange={(event) => setScheduledAt(event.target.value)}
          />
        </label>
        <label className="label">
          Duration
          <select
            className="input mt-1.5"
            value={durationMinutes}
            onChange={(event) => setDurationMinutes(Number(event.target.value))}
          >
            {[15, 30, 45, 60, 90, 120].map((minutes) => (
              <option key={minutes} value={minutes}>{minutes} minutes</option>
            ))}
          </select>
        </label>
        <label className="label sm:col-span-2">
          Google Meet link
          <input
            className="input mt-1.5"
            type="url"
            required
            inputMode="url"
            placeholder="https://meet.google.com/abc-defg-hij"
            pattern="https://meet[.]google[.]com/[a-zA-Z]{3}-[a-zA-Z]{4}-[a-zA-Z]{3}/?"
            value={meetingUrl}
            onChange={(event) => setMeetingUrl(event.target.value)}
          />
        </label>
        <p className="text-xs text-ink-400 sm:col-span-2">
          Times use your local timezone ({timezone}). Create the meeting in Google Meet separately and paste its link here.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" loading={saving}>
          {interview ? 'Save reschedule' : 'Schedule interview'}
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="destructive" onClick={() => void onCancel()} disabled={saving}>
            Cancel interview
          </Button>
        )}
      </div>
    </form>
  );
}

interface InterviewAssessmentFormProps {
  saving: boolean;
  onSave: (input: {
    decision: MentorInterviewDecision;
    competencyScore: number;
    communicationScore: number;
    internalNotes: string;
    applicantFeedback?: string;
  }) => Promise<void>;
  onCancel: () => void;
}

export function InterviewAssessmentForm({ saving, onSave, onCancel }: InterviewAssessmentFormProps) {
  const { show } = useToast();
  const [decision, setDecision] = useState<MentorInterviewDecision>('pass');
  const [competencyScore, setCompetencyScore] = useState(3);
  const [communicationScore, setCommunicationScore] = useState(3);
  const [internalNotes, setInternalNotes] = useState('');
  const [applicantFeedback, setApplicantFeedback] = useState('');

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (internalNotes.trim().length < 10) {
      show('Add at least 10 characters of private assessment notes.', 'error');
      return;
    }
    if (decision === 'fail' && applicantFeedback.trim().length < 10) {
      show('Add at least 10 characters of feedback for the applicant.', 'error');
      return;
    }
    void onSave({
      decision,
      competencyScore,
      communicationScore,
      internalNotes: internalNotes.trim(),
      applicantFeedback: applicantFeedback.trim() || undefined,
    });
  };

  return (
    <form className="space-y-4" onSubmit={submit}>
      <h3 className="font-semibold text-ink">Private interview assessment</h3>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="label">
          Decision
          <select className="input mt-1.5" value={decision} onChange={(event) => setDecision(event.target.value as MentorInterviewDecision)}>
            <option value="pass">Pass</option>
            <option value="fail">Fail</option>
          </select>
        </label>
        <label className="label">
          Competency score
          <select className="input mt-1.5" value={competencyScore} onChange={(event) => setCompetencyScore(Number(event.target.value))}>
            {[1, 2, 3, 4, 5].map((score) => <option key={score} value={score}>{score} / 5</option>)}
          </select>
        </label>
        <label className="label">
          Communication score
          <select className="input mt-1.5" value={communicationScore} onChange={(event) => setCommunicationScore(Number(event.target.value))}>
            {[1, 2, 3, 4, 5].map((score) => <option key={score} value={score}>{score} / 5</option>)}
          </select>
        </label>
      </div>
      <label className="label block">
        Internal reviewer notes
        <textarea
          className="input mt-1.5 min-h-24"
          minLength={10}
          maxLength={4000}
          required
          value={internalNotes}
          onChange={(event) => setInternalNotes(event.target.value)}
        />
        <span className="mt-1 block text-xs text-ink-400">Visible only to administrators.</span>
      </label>
      {decision === 'fail' && (
        <label className="label block">
          Feedback for applicant
          <textarea
            className="input mt-1.5 min-h-20"
            minLength={10}
            maxLength={1000}
            required
            value={applicantFeedback}
            onChange={(event) => setApplicantFeedback(event.target.value)}
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" loading={saving}>Save assessment</Button>
        <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={onCancel}>
          Keep editing later
        </Button>
      </div>
    </form>
  );
}
