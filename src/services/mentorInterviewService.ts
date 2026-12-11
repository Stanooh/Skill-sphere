import { createClient } from '@/lib/supabase/client';
import type {
  MentorInterview,
  MentorInterviewAdminRecord,
  MentorInterviewDecision,
} from '@/types';

export interface MentorInterviewScheduleInput {
  scheduledAt: string;
  durationMinutes: number;
  timezone: string;
  meetingUrl: string;
}

export interface MentorInterviewAssessmentInput {
  decision: MentorInterviewDecision;
  competencyScore: number;
  communicationScore: number;
  internalNotes: string;
  applicantFeedback?: string;
}

export type MentorInterviewEmailEvent = 'scheduled' | 'rescheduled' | 'cancelled';
export type MentorInterviewEmailStatus = 'sent' | 'not_configured' | 'failed';

export interface MentorInterviewEmailResult {
  status: MentorInterviewEmailStatus;
  message: string;
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(row: UnknownRecord, key: string): string {
  const value = row[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('Interview data could not be loaded. Refresh and try again.');
  }
  return value;
}

function stringValue(row: UnknownRecord, key: string): string {
  const value = row[key];
  if (typeof value !== 'string') {
    throw new Error('Interview data could not be loaded. Refresh and try again.');
  }
  return value;
}

function nullableString(row: UnknownRecord, key: string): string | null {
  const value = row[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw new Error('Interview data could not be loaded. Refresh and try again.');
  }
  return value;
}

function nullableNumber(row: UnknownRecord, key: string): number | null {
  const value = row[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number') {
    throw new Error('Interview data could not be loaded. Refresh and try again.');
  }
  return value;
}

function mapInterview(value: unknown): MentorInterview {
  if (!isRecord(value)) {
    throw new Error('Interview data could not be loaded. Refresh and try again.');
  }
  const status = requiredString(value, 'status');
  if (status !== 'scheduled' && status !== 'completed' && status !== 'cancelled') {
    throw new Error('Interview data could not be loaded. Refresh and try again.');
  }
  const durationMinutes = value.duration_minutes;
  if (typeof durationMinutes !== 'number') {
    throw new Error('Interview data could not be loaded. Refresh and try again.');
  }
  const userId = nullableString(value, 'user_id');
  return {
    id: requiredString(value, 'id'),
    applicationId: requiredString(value, 'application_id'),
    ...(userId ? { userId } : {}),
    scheduledAt: requiredString(value, 'scheduled_at'),
    durationMinutes,
    timezone: requiredString(value, 'timezone'),
    meetingUrl: requiredString(value, 'meeting_url'),
    status,
    createdAt: requiredString(value, 'created_at'),
    updatedAt: requiredString(value, 'updated_at'),
  };
}

function mapAdminInterview(value: unknown): MentorInterviewAdminRecord {
  if (!isRecord(value)) {
    throw new Error('Interview data could not be loaded. Refresh and try again.');
  }
  const interview = mapInterview(value);
  const decision = nullableString(value, 'assessment_decision');
  if (decision !== null && decision !== 'pass' && decision !== 'fail') {
    throw new Error('Interview data could not be loaded. Refresh and try again.');
  }
  const userId = requiredString(value, 'user_id');
  return {
    ...interview,
    userId,
    applicantName: requiredString(value, 'applicant_name'),
    applicantEmail: stringValue(value, 'applicant_email'),
    assessmentDecision: decision,
    competencyScore: nullableNumber(value, 'competency_score'),
    communicationScore: nullableNumber(value, 'communication_score'),
    internalNotes: nullableString(value, 'internal_notes'),
    applicantFeedback: nullableString(value, 'applicant_feedback'),
    assessedAt: nullableString(value, 'assessed_at'),
  };
}

function reportFailure(operation: string, error: unknown): void {
  const code = isRecord(error) && typeof error.code === 'string' ? error.code : undefined;
  console.error(`[mentor-interviews] ${operation} failed`, { code });
}

export async function adminListMentorInterviews(): Promise<MentorInterviewAdminRecord[]> {
  const { data, error } = await createClient().rpc('admin_list_mentor_interviews');
  if (error || !Array.isArray(data)) {
    reportFailure('list interviews', error);
    throw new Error('Could not load mentor interview details. Please refresh and try again.');
  }
  return data.map(mapAdminInterview);
}

export async function getMyMentorInterview(
  applicationId: string,
): Promise<MentorInterview | null> {
  const { data, error } = await createClient()
    .from('mentor_interviews')
    .select('id, application_id, scheduled_at, duration_minutes, timezone, meeting_url, status, created_at, updated_at')
    .eq('application_id', applicationId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    reportFailure('load applicant interview', error);
    throw new Error('Could not load your interview details. Please refresh and try again.');
  }
  return data ? mapInterview(data) : null;
}

export async function adminScheduleMentorInterview(
  applicationId: string,
  input: MentorInterviewScheduleInput,
): Promise<string> {
  const { data, error } = await createClient().rpc('admin_schedule_mentor_interview', {
    p_application_id: applicationId,
    p_scheduled_at: input.scheduledAt,
    p_duration_minutes: input.durationMinutes,
    p_timezone: input.timezone,
    p_meeting_url: input.meetingUrl,
  });
  if (error || typeof data !== 'string') {
    reportFailure('schedule interview', error);
    throw new Error('Could not schedule this interview. Check the details and try again.');
  }
  return data;
}

export async function adminRescheduleMentorInterview(
  interviewId: string,
  input: MentorInterviewScheduleInput,
): Promise<void> {
  const { error } = await createClient().rpc('admin_reschedule_mentor_interview', {
    p_interview_id: interviewId,
    p_scheduled_at: input.scheduledAt,
    p_duration_minutes: input.durationMinutes,
    p_timezone: input.timezone,
    p_meeting_url: input.meetingUrl,
  });
  if (error) {
    reportFailure('reschedule interview', error);
    throw new Error('Could not update this interview. Check the details and try again.');
  }
}

export async function adminCancelMentorInterview(interviewId: string): Promise<void> {
  const { error } = await createClient().rpc('admin_cancel_mentor_interview', {
    p_interview_id: interviewId,
  });
  if (error) {
    reportFailure('cancel interview', error);
    throw new Error('Could not cancel this interview. Refresh and try again.');
  }
}

export async function adminSubmitMentorInterviewAssessment(
  interviewId: string,
  input: MentorInterviewAssessmentInput,
): Promise<void> {
  const { error } = await createClient().rpc('admin_submit_mentor_interview_assessment', {
    p_interview_id: interviewId,
    p_decision: input.decision,
    p_competency_score: input.competencyScore,
    p_communication_score: input.communicationScore,
    p_internal_notes: input.internalNotes,
    p_applicant_feedback: input.applicantFeedback?.trim() || null,
  });
  if (error) {
    reportFailure('save interview assessment', error);
    throw new Error('Could not save this interview assessment. Review the required fields and try again.');
  }
}

export async function sendMentorInterviewEmail(
  interviewId: string,
  event: MentorInterviewEmailEvent,
): Promise<MentorInterviewEmailResult> {
  try {
    const response = await fetch('/api/admin/mentor-interviews/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ interviewId, event }),
    });
    const result: unknown = await response.json().catch(() => null);
    if (isRecord(result)
      && (result.status === 'sent' || result.status === 'not_configured' || result.status === 'failed')
      && typeof result.message === 'string') {
      return { status: result.status, message: result.message };
    }
    return {
      status: 'failed',
      message: 'The interview is saved, but its email notification could not be confirmed.',
    };
  } catch (error) {
    reportFailure('send interview email', error);
    return {
      status: 'failed',
      message: 'The interview is saved, but its email notification could not be confirmed.',
    };
  }
}
