import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedProfile } from '@/lib/supabase/authorization';
import { createClient } from '@/lib/supabase/server';

const requestSchema = z.object({ userId: z.string().uuid() });
const noStore = { headers: { 'Cache-Control': 'no-store' } };
const fallbackNotificationMessage = 'The account was removed, but its notification email could not be queued.';

type EmailJob = {
  targetUserId: string;
  recipientEmail: string | null;
  recipientName: string | null;
  status: 'pending' | 'queued' | 'failed';
  failureCode: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseEmailJob(data: unknown): EmailJob | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!isRecord(row)
    || typeof row.target_user_id !== 'string'
    || (row.recipient_email !== null && typeof row.recipient_email !== 'string')
    || (row.recipient_name !== null && typeof row.recipient_name !== 'string')
    || (row.status !== 'pending' && row.status !== 'queued' && row.status !== 'failed')
    || (row.failure_code !== null && typeof row.failure_code !== 'string')) {
    return null;
  }

  return {
    targetUserId: row.target_user_id,
    recipientEmail: row.recipient_email,
    recipientName: row.recipient_name,
    status: row.status,
    failureCode: row.failure_code,
  };
}

async function getEmailJob(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const { data, error } = await supabase.rpc('admin_get_account_removal_email', { p_user_id: userId });
  if (error) {
    console.error('[admin-account-removal] Could not read notification record', { code: error.code });
    return { job: null, error: true };
  }
  if (data === null) return { job: null, error: false };
  const job = parseEmailJob(data);
  if (job) return { job, error: false };
  if (Array.isArray(data) && data.length === 0) return { job: null, error: false };
  console.error('[admin-account-removal] Notification record had an invalid shape');
  return { job: null, error: true };
}

async function updateEmailJob(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  status: 'queued' | 'failed',
  details: { providerMessageId?: string; failureCode?: string } = {}
) {
  const { error } = await supabase.rpc('admin_update_account_removal_email', {
    p_user_id: userId,
    p_status: status,
    p_provider_message_id: details.providerMessageId ?? null,
    p_failure_code: details.failureCode ?? null,
  });
  if (error) {
    console.error('[admin-account-removal] Could not update notification status', {
      code: error.code,
      requestedStatus: status,
    });
    return false;
  }
  return true;
}

function notificationResponse(
  alreadyRemoved: boolean,
  notificationStatus: 'queued' | 'failed',
  notificationMessage: string,
  notificationRetryable = true
) {
  return NextResponse.json({
    accountRemoved: true,
    alreadyRemoved,
    notificationStatus,
    notificationMessage,
    notificationRetryable,
  }, noStore);
}

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin) {
    return NextResponse.json({ error: 'Please submit this action from the SkillSphere admin dashboard.' }, {
      status: 403,
      ...noStore,
    });
  }

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'The account-removal request was invalid.' }, { status: 400, ...noStore });
  }

  const authenticated = await getAuthenticatedProfile();
  if (!authenticated) {
    return NextResponse.json({ error: 'Please sign in again to continue.' }, { status: 401, ...noStore });
  }
  if (authenticated.profile.role !== 'admin') {
    return NextResponse.json({ error: 'Administrator access is required.' }, { status: 403, ...noStore });
  }

  const supabase = await createClient();
  const { userId } = parsed.data;
  const existing = await getEmailJob(supabase, userId);
  if (existing.error) {
    return NextResponse.json({ error: 'Could not verify the account-removal status. No removal was attempted.' }, {
      status: 503,
      ...noStore,
    });
  }

  let alreadyRemoved = !!existing.job;
  let job = existing.job;
  if (!job) {
    const { error } = await supabase.rpc('admin_remove_user', { p_user_id: userId });
    if (error) {
      console.error('[admin-account-removal] Account removal failed', { code: error.code });
      return NextResponse.json({ error: 'The account could not be removed. No notification was sent.' }, {
        status: 500,
        ...noStore,
      });
    }

    const created = await getEmailJob(supabase, userId);
    if (created.error || !created.job) {
      console.error('[admin-account-removal] Account removed without a readable notification record');
      return notificationResponse(false, 'failed', fallbackNotificationMessage);
    }
    job = created.job;
    alreadyRemoved = false;
  }

  if (job.status === 'queued') {
    return notificationResponse(alreadyRemoved, 'queued', 'The notification email has already been queued.');
  }
  if (job.failureCode === 'missing_recipient' || !job.recipientEmail) {
    return notificationResponse(
      alreadyRemoved,
      'failed',
      'The account was removed, but no email address was available.',
      false
    );
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  if (!apiKey || !from) {
    await updateEmailJob(supabase, userId, 'failed', { failureCode: 'missing_email_configuration' });
    return notificationResponse(
      alreadyRemoved,
      'failed',
      'The account was removed, but email delivery is not configured on the server.'
    );
  }

  const recipientName = job.recipientName?.trim() || 'there';
  const text = [
    `Dear ${recipientName},`,
    '',
    'We are sorry to inform you that your SkillSphere account has been removed by an administrator.',
    '',
    'As a result, you will no longer be able to access your account or use the services associated with it.',
    '',
    'If you believe this action was taken in error or would like further clarification, please contact the SkillSphere support team for assistance.',
    '',
    'We appreciate the time you spent being part of the SkillSphere community and thank you for your understanding.',
    '',
    'Kind regards,',
    'SkillSphere Administration Team',
  ].join('\n');

  let response: Response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `skillsphere/account-removal/${userId}`,
      },
      body: JSON.stringify({
        from,
        to: [job.recipientEmail],
        subject: 'Important Notice Regarding Your SkillSphere Account',
        text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    const failureCode = error instanceof Error && error.name === 'TimeoutError'
      ? 'provider_timeout'
      : 'provider_network_error';
    console.error('[admin-account-removal] Email provider request failed', { failureCode });
    await updateEmailJob(supabase, userId, 'failed', { failureCode });
    return notificationResponse(
      alreadyRemoved,
      'failed',
      'The account was removed, but the email provider could not be reached. You can retry the notification.'
    );
  }

  const providerResult: unknown = await response.json().catch(() => null);
  const providerMessageId = isRecord(providerResult) && typeof providerResult.id === 'string'
    ? providerResult.id
    : null;
  if (!response.ok || !providerMessageId) {
    const failureCode = response.ok ? 'provider_unconfirmed' : `provider_http_${response.status}`;
    console.error('[admin-account-removal] Email provider did not confirm acceptance', {
      failureCode,
      status: response.status,
    });
    await updateEmailJob(supabase, userId, 'failed', { failureCode });
    return notificationResponse(
      alreadyRemoved,
      'failed',
      'The account was removed, but the email provider did not confirm the notification. You can retry it.'
    );
  }

  await updateEmailJob(supabase, userId, 'queued', { providerMessageId });
  return notificationResponse(
    alreadyRemoved,
    'queued',
    'The notification email was accepted and queued by the email provider.'
  );
}
