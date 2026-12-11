'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, ExternalLink, Loader2, RotateCw, Video } from 'lucide-react';
import { useToast } from '@/context/ToastContext';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { InterviewAssessmentForm, InterviewScheduleForm } from '@/components/verification/MentorInterviewForms';
import {
  adminCancelMentorInterview,
  adminListMentorInterviews,
  adminRescheduleMentorInterview,
  adminScheduleMentorInterview,
  adminSubmitMentorInterviewAssessment,
  sendMentorInterviewEmail,
  type MentorInterviewScheduleInput,
} from '@/services/mentorInterviewService';
import type {
  MentorInterviewAdminRecord,
  MentorInterviewDecision,
} from '@/types';

interface MentorInterviewAdminPanelProps {
  applicationId: string;
  applicantName: string;
  canSchedule: boolean;
  onAssessmentSaved: () => void;
}

function formatInterviewTime(value: string, timezone: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timezone,
    timeZoneName: 'short',
  }).format(new Date(value));
}

export function MentorInterviewAdminPanel({
  applicationId,
  applicantName,
  canSchedule,
  onAssessmentSaved,
}: MentorInterviewAdminPanelProps) {
  const { show } = useToast();
  const [interviews, setInterviews] = useState<MentorInterviewAdminRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [assessmentVisible, setAssessmentVisible] = useState(false);

  const timezone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    [],
  );
  const interview = interviews
    .filter((item) => item.applicationId === applicationId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  const canScheduleInterview = canSchedule && interview?.assessmentDecision !== 'pass';

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      setInterviews(await adminListMentorInterviews());
    } catch (error) {
      setLoadError(true);
      show(error instanceof Error ? error.message : 'Could not load interview details.', 'error');
    } finally {
      setLoading(false);
    }
  }, [show]);

  useEffect(() => {
    let active = true;
    adminListMentorInterviews().then((items) => {
      if (active) setInterviews(items);
    }).catch((error: unknown) => {
      if (active) {
        setLoadError(true);
        show(error instanceof Error ? error.message : 'Could not load interview details.', 'error');
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [applicationId, show]);

  const notifyApplicant = async (
    interviewId: string,
    event: 'scheduled' | 'rescheduled' | 'cancelled',
    successMessage: string,
  ) => {
    const email = await sendMentorInterviewEmail(interviewId, event);
    if (email.status === 'sent') {
      show(`${successMessage} The email was accepted for delivery.`, 'success');
    } else {
      show(
        `${successMessage} ${email.message} The applicant can view this update in SkillSphere notifications.`,
        'warning',
      );
    }

  };

  const saveSchedule = async (input: MentorInterviewScheduleInput) => {
    if (!canSchedule) return;

    setSaving(true);
    try {
      let interviewId = interview?.status === 'scheduled' ? interview.id : null;
      const emailEvent = interviewId ? 'rescheduled' : 'scheduled';
      if (interviewId) {
        await adminRescheduleMentorInterview(interviewId, input);
      } else {
        interviewId = await adminScheduleMentorInterview(applicationId, input);
      }
      setAssessmentVisible(false);
      await refresh();
      await notifyApplicant(interviewId, emailEvent, interview?.status === 'scheduled'
        ? 'Interview rescheduled.'
        : 'Interview scheduled.');
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not save the interview.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const cancelInterview = async () => {
    if (!interview || interview.status !== 'scheduled'
      || !window.confirm(`Cancel the interview scheduled with ${applicantName}?`)) return;
    setSaving(true);
    try {
      await adminCancelMentorInterview(interview.id);
      setAssessmentVisible(false);
      await refresh();
      await notifyApplicant(interview.id, 'cancelled', 'Interview cancelled.');
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not cancel this interview.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveAssessment = async (input: {
    decision: MentorInterviewDecision;
    competencyScore: number;
    communicationScore: number;
    internalNotes: string;
    applicantFeedback?: string;
  }) => {
    if (!interview || interview.status !== 'scheduled') return;

    setSaving(true);
    try {
      await adminSubmitMentorInterviewAssessment(interview.id, {
        ...input,
      });
      await refresh();
      onAssessmentSaved();
      show(input.decision === 'pass'
        ? 'Interview assessment passed. The application is ready for final admin approval.'
        : 'Interview assessment saved. The applicant was informed of the outcome.', 'success');
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not save this assessment.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card space-y-5 p-5 sm:p-6" aria-labelledby="mentor-interview-heading">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-brand-50 p-2.5 text-brand-800">
          <CalendarClock className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 id="mentor-interview-heading" className="font-semibold text-ink">Interview & competency assessment</h2>
          <p className="mt-1 text-sm text-ink-400">
            Schedule a manual Google Meet interview and record the assessment before final approval.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label="Refresh interview details"
          onClick={() => void refresh()}
          disabled={loading || saving}
        >
          <RotateCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-sm text-ink-400" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading interview details…
        </div>
      ) : loadError ? (
        <p className="text-sm text-red-700" role="alert">
          Interview details could not be loaded. Refresh before scheduling or recording an assessment.
        </p>
      ) : (
        <>
          {interview && (
            <div className="rounded-xl border border-ink-200 bg-ink-50/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-ink">
                  {interview.status === 'scheduled' ? 'Scheduled interview' : `Interview ${interview.status}`}
                </p>
                <Badge variant={
                  interview.status === 'completed'
                    ? interview.assessmentDecision === 'pass' ? 'green' : 'red'
                    : interview.status === 'cancelled' ? 'gray' : 'amber'
                }>
                  {interview.status === 'completed' && interview.assessmentDecision
                    ? `Assessment ${interview.assessmentDecision}`
                    : interview.status}
                </Badge>
              </div>
              <p className="mt-2 text-sm text-ink-400">
                {formatInterviewTime(interview.scheduledAt, interview.timezone)}
                {' · '}{interview.durationMinutes} minutes
                {' · '}{interview.timezone}
              </p>
              {interview.status === 'scheduled' && (
                <a
                  className="mt-3 inline-flex items-center gap-2 break-all text-sm font-medium text-brand-800 hover:text-brand-700"
                  href={interview.meetingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Video className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {interview.meetingUrl}
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </a>
              )}
              {interview.assessmentDecision && (
                <div className="mt-4 border-t border-ink-200 pt-4 text-sm">
                  <p className="font-medium text-ink">
                    Competency {interview.competencyScore}/5 · Communication {interview.communicationScore}/5
                  </p>
                  {interview.internalNotes && (
                    <p className="mt-2 whitespace-pre-wrap text-ink-400">{interview.internalNotes}</p>
                  )}
                  {interview.applicantFeedback && (
                    <p className="mt-2 text-ink-400">
                      <span className="font-medium text-ink">Applicant feedback: </span>
                      {interview.applicantFeedback}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {canScheduleInterview && (
            <InterviewScheduleForm
              key={`${interview?.id ?? 'new'}:${interview?.updatedAt ?? ''}`}
              interview={interview?.status === 'scheduled' ? interview : null}
              timezone={timezone}
              saving={saving}
              onSave={saveSchedule}
              onCancel={interview?.status === 'scheduled' ? cancelInterview : undefined}
            />
          )}

          {interview?.status === 'scheduled' && (
            <div className="border-t border-ink-200 pt-5">
              {!assessmentVisible ? (
                <Button type="button" size="sm" variant="secondary" onClick={() => setAssessmentVisible(true)}>
                  Record interview assessment
                </Button>
              ) : (
                <InterviewAssessmentForm
                  saving={saving}
                  onSave={saveAssessment}
                  onCancel={() => setAssessmentVisible(false)}
                />
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
