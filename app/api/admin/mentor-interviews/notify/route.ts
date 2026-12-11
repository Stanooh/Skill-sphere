import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedProfile } from '@/lib/supabase/authorization';
import { createClient } from '@/lib/supabase/server';
import { renderMentorInterviewEmail } from '@/lib/emailTemplates';
import { getResendConfigurationStatus, sendResendEmail } from '@/lib/resendEmail';

const requestSchema = z.object({
  interviewId: z.string().uuid(),
  event: z.enum(['scheduled', 'rescheduled', 'cancelled']),
});
const noStore = { headers: { 'Cache-Control': 'no-store' } };

type InterviewEmailPayload = {
  recipient_email: string | null;
  recipient_name: string | null;
  scheduled_at: string;
  duration_minutes: number;
  timezone: string;
  meeting_url: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  updated_at: string;
};

function isPayload(value: unknown): value is InterviewEmailPayload {
  return typeof value === 'object'
    && value !== null
    && 'recipient_email' in value
    && (value.recipient_email === null || typeof value.recipient_email === 'string')
    && 'recipient_name' in value
    && (value.recipient_name === null || typeof value.recipient_name === 'string')
    && 'scheduled_at' in value
    && typeof value.scheduled_at === 'string'
    && 'duration_minutes' in value
    && typeof value.duration_minutes === 'number'
    && 'timezone' in value
    && typeof value.timezone === 'string'
    && 'meeting_url' in value
    && typeof value.meeting_url === 'string'
    && 'status' in value
    && (value.status === 'scheduled' || value.status === 'completed' || value.status === 'cancelled')
    && 'updated_at' in value
    && typeof value.updated_at === 'string';
}

function emailResponse(
  status: 'sent' | 'not_configured' | 'failed',
  message: string,
  httpStatus = 200,
) {
  return NextResponse.json({ status, message }, { status: httpStatus, ...noStore });
}

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin) {
    return emailResponse('failed', 'Please submit this action from the SkillSphere admin dashboard.', 403);
  }

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return emailResponse('failed', 'The interview notification request was invalid.', 400);
  }

  const authenticated = await getAuthenticatedProfile();
  if (!authenticated) {
    return emailResponse('failed', 'Please sign in again to continue.', 401);
  }
  if (authenticated.profile.role !== 'admin') {
    return emailResponse('failed', 'Administrator access is required.', 403);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('admin_get_mentor_interview_email_payload', {
    p_interview_id: parsed.data.interviewId,
  });
  if (error || !Array.isArray(data) || data.length !== 1 || !isPayload(data[0])) {
    console.error('[admin-mentor-interview-email] Could not load notification details', {
      code: error?.code,
    });
    return emailResponse('failed', 'The interview is saved, but its email notification could not be prepared.');
  }

  const payload = data[0];
  if ((parsed.data.event === 'cancelled' && payload.status !== 'cancelled')
    || (parsed.data.event !== 'cancelled' && payload.status !== 'scheduled')) {
    return emailResponse('failed', 'The interview changed before its email notification could be sent.');
  }
  if (!payload.recipient_email) {
    return emailResponse('failed', 'The interview is saved, but no applicant email address is available.');
  }

  const configuration = getResendConfigurationStatus();
  if (!configuration.configured) {
    return emailResponse(
      'not_configured',
      'Interview changes are saved, but email is not configured. Set RESEND_API_KEY and RESEND_FROM_EMAIL on the server.',
    );
  }

  const event = parsed.data.event;
  const template = renderMentorInterviewEmail({
    event,
    recipientName: payload.recipient_name,
    scheduledAt: payload.scheduled_at,
    durationMinutes: payload.duration_minutes,
    timezone: payload.timezone,
    meetingUrl: payload.meeting_url,
  });
  const idempotencyVersion = payload.updated_at.replace(/[^a-zA-Z0-9]/g, '');
  const result = await sendResendEmail({
    to: payload.recipient_email,
    ...template,
    idempotencyKey: `skillsphere/mentor-interview/${parsed.data.interviewId}/${event}/${idempotencyVersion}`,
  });

  if (result.status === 'sent') {
    return emailResponse('sent', 'The applicant email was accepted by the provider.');
  }
  if (result.status === 'not_configured') {
    return emailResponse(
      'not_configured',
      'Interview changes are saved, but email is not configured. Set RESEND_API_KEY and RESEND_FROM_EMAIL on the server.',
    );
  }
  if (result.status === 'indeterminate') {
    return emailResponse('failed', 'The interview is saved, but email delivery could not be confirmed.');
  }

  console.error('[admin-mentor-interview-email] Provider rejected email', {
    failureCode: result.failureCode,
    status: result.providerStatus,
  });
  const testingSenderGuidance = result.testingSender
    ? ' With onboarding@resend.dev, Resend permits delivery only to the verified Resend account email; configure a verified sender domain to email applicants.'
    : '';
  return emailResponse(
    'failed',
    `The interview is saved, but Resend rejected the email.${testingSenderGuidance}`,
  );
}
