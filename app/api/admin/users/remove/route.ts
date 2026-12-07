import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedProfile } from '@/lib/supabase/authorization';
import { createClient } from '@/lib/supabase/server';

const requestSchema = z.object({
  userId: z.string().uuid(),
  action: z.enum(['remove', 'reconcile']).default('remove'),
});
const noStore = { headers: { 'Cache-Control': 'no-store' } };

type RemovalRecord = {
  accountStatus: 'removed' | 'not_removed' | 'indeterminate';
  alreadyRemoved: boolean;
  notificationStatus: 'pending' | 'sending' | 'queued' | 'failed' | 'indeterminate' | 'not_sent';
  recipientEmail: string | null;
  recipientName: string | null;
  failureCode: string | null;
};

type ClientNotificationStatus = 'queued' | 'failed' | 'indeterminate' | 'not_sent';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseRemovalRecord(data: unknown): RemovalRecord | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!isRecord(row)
    || (row.account_status !== 'removed' && row.account_status !== 'not_removed'
      && row.account_status !== 'indeterminate')
    || typeof row.already_removed !== 'boolean'
    || (row.notification_status !== 'pending' && row.notification_status !== 'sending'
      && row.notification_status !== 'queued' && row.notification_status !== 'failed'
      && row.notification_status !== 'indeterminate' && row.notification_status !== 'not_sent')
    || (row.recipient_email !== null && typeof row.recipient_email !== 'string')
    || (row.recipient_name !== null && typeof row.recipient_name !== 'string')
    || (row.failure_code !== null && typeof row.failure_code !== 'string')) {
    return null;
  }

  return {
    accountStatus: row.account_status,
    alreadyRemoved: row.already_removed,
    notificationStatus: row.notification_status,
    recipientEmail: row.recipient_email,
    recipientName: row.recipient_name,
    failureCode: row.failure_code,
  };
}

async function getRemovalStatus(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const { data, error } = await supabase.rpc('admin_reconcile_account_removal', { p_user_id: userId });
  if (error) {
    console.error('[admin-account-removal] Reconciliation failed', { code: error.code });
    return { record: null, error };
  }
  const record = parseRemovalRecord(data);
  if (record) return { record, error: null };
  console.error('[admin-account-removal] Reconciliation returned an invalid status record');
  return { record: null, error: null };
}

async function updateEmailStatus(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  status: 'sending' | 'queued' | 'failed' | 'indeterminate',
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

function respond(
  record: RemovalRecord,
  message: string,
  options: {
    notificationStatus?: ClientNotificationStatus;
    notificationRetryable?: boolean;
    canRetryRemoval?: boolean;
    canReconcile?: boolean;
  } = {}
) {
  const notificationStatus = options.notificationStatus
    ?? (record.notificationStatus === 'queued' ? 'queued'
      : record.notificationStatus === 'sending' || record.notificationStatus === 'indeterminate'
        ? 'indeterminate'
        : record.notificationStatus === 'not_sent' ? 'not_sent' : 'failed');

  return NextResponse.json({
    accountStatus: record.accountStatus,
    alreadyRemoved: record.alreadyRemoved,
    notificationStatus,
    notificationMessage: message,
    notificationRetryable: options.notificationRetryable ?? false,
    canRetryRemoval: options.canRetryRemoval ?? false,
    canReconcile: options.canReconcile ?? record.accountStatus === 'indeterminate',
  }, noStore);
}

function emptyRecord(accountStatus: RemovalRecord['accountStatus']): RemovalRecord {
  return {
    accountStatus,
    alreadyRemoved: false,
    notificationStatus: 'not_sent',
    recipientEmail: null,
    recipientName: null,
    failureCode: null,
  };
}

function removalFailureMessage(code: string | undefined) {
  if (code === '23503') {
    return 'A related database constraint prevented removal. No account data was deleted.';
  }
  if (code === '42501') {
    return 'The database did not authorize this removal. No account data was deleted.';
  }
  return 'The database rejected the removal. The account remains active; review the server diagnostic before retrying.';
}

function responseError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, ...noStore });
}

async function dispatchEmail(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  record: RemovalRecord
) {
  if (record.notificationStatus === 'queued') {
    return respond(record, 'The notification email was already queued by the provider.', {
      notificationStatus: 'queued',
    });
  }
  if (record.notificationStatus === 'sending' || record.notificationStatus === 'indeterminate') {
    return respond(record, 'Account removal is confirmed, but email delivery is indeterminate. Check the provider before retrying.', {
      notificationStatus: 'indeterminate',
    });
  }
  if (record.failureCode === 'missing_recipient' || !record.recipientEmail) {
    return respond(record, 'Account removal is confirmed, but no recipient email was available.', {
      notificationStatus: 'failed',
    });
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  if (!apiKey || !from) {
    return respond(record, 'Account removal is confirmed, but email delivery is not configured on the server.', {
      notificationStatus: 'failed',
      notificationRetryable: true,
    });
  }

  const markedSending = await updateEmailStatus(supabase, userId, 'sending');
  if (!markedSending) {
    return respond(record, 'Account removal is confirmed, but the email attempt could not be safely recorded.', {
      notificationStatus: 'failed',
      notificationRetryable: true,
    });
  }

  const recipientName = record.recipientName?.trim() || 'there';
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
        to: [record.recipientEmail],
        subject: 'Important Notice Regarding Your SkillSphere Account',
        text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    const failureCode = error instanceof Error && error.name === 'TimeoutError'
      ? 'provider_timeout'
      : 'provider_network_error';
    console.error('[admin-account-removal] Provider response was indeterminate', { failureCode });
    await updateEmailStatus(supabase, userId, 'indeterminate', { failureCode });
    return respond(record, 'Account removal is confirmed, but email delivery is indeterminate. Check the provider before retrying.', {
      notificationStatus: 'indeterminate',
    });
  }

  const providerResult: unknown = await response.json().catch(() => null);
  const providerMessageId = isRecord(providerResult) && typeof providerResult.id === 'string'
    ? providerResult.id
    : null;
  if (response.ok && providerMessageId) {
    const recorded = await updateEmailStatus(supabase, userId, 'queued', { providerMessageId });
    if (!recorded) {
      return respond(record, 'The email provider accepted the notification; its status record could not be updated.', {
        notificationStatus: 'queued',
      });
    }
    return respond(record, 'The notification email was accepted and queued by the provider.', {
      notificationStatus: 'queued',
    });
  }

  const ambiguousProviderResponse = response.status === 408 || response.status >= 500 || response.ok;
  const failureCode = response.ok ? 'provider_unconfirmed' : `provider_http_${response.status}`;
  console.error('[admin-account-removal] Email provider did not confirm delivery', {
    failureCode,
    status: response.status,
  });
  if (ambiguousProviderResponse) {
    await updateEmailStatus(supabase, userId, 'indeterminate', { failureCode });
    return respond(record, 'Account removal is confirmed, but email delivery is indeterminate. Check the provider before retrying.', {
      notificationStatus: 'indeterminate',
    });
  }

  const recorded = await updateEmailStatus(supabase, userId, 'failed', { failureCode });
  return respond(record, recorded
    ? 'Account removal is confirmed, but the email provider rejected the notification. You can retry the email.'
    : 'Account removal is confirmed, but the email status could not be recorded. Reconcile it before retrying.', {
    notificationStatus: recorded ? 'failed' : 'indeterminate',
    notificationRetryable: recorded,
  });
}

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin) {
    return responseError('Please submit this action from the SkillSphere admin dashboard.', 403);
  }

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return responseError('The account-removal request was invalid.', 400);

  const authenticated = await getAuthenticatedProfile();
  if (!authenticated) return responseError('Please sign in again to continue.', 401);
  if (authenticated.profile.role !== 'admin') {
    return responseError('Administrator access is required.', 403);
  }

  const supabase = await createClient();
  const { userId, action } = parsed.data;
  let record: RemovalRecord | null = null;
  let alreadyRemoved = false;

  if (action === 'reconcile') {
    const reconciled = await getRemovalStatus(supabase, userId);
    if (!reconciled.record) {
      return respond(
        emptyRecord('indeterminate'),
        'The account status is still indeterminate. Do not retry removal until it can be reconciled.',
        { notificationStatus: 'indeterminate', canReconcile: false }
      );
    }
    record = reconciled.record;
  } else {
    const { data, error } = await supabase.rpc('admin_remove_user_with_notification', { p_user_id: userId });
    if (!error) record = parseRemovalRecord(data);
    if (error || !record) {
      const code = error?.code;
      console.error('[admin-account-removal] Removal RPC did not return a confirmed result', { code });
      if (code === 'PGRST202') {
        return respond(
          emptyRecord('not_removed'),
          'The account-removal database migration is unavailable. No deletion was attempted; apply the required Supabase migration.',
          { notificationStatus: 'not_sent' }
        );
      }

      const reconciled = await getRemovalStatus(supabase, userId);
      if (!reconciled.record) {
        return respond(
          emptyRecord('indeterminate'),
          'The removal status could not be established. Do not retry removal until the account is reconciled.',
          { notificationStatus: 'indeterminate', canReconcile: true }
        );
      }
      record = reconciled.record;
      alreadyRemoved = record.accountStatus === 'removed';
      if (record.accountStatus === 'not_removed') {
        const message = record.failureCode === 'account_protected'
          ? 'Administrator accounts cannot be removed through this workflow.'
          : error ? removalFailureMessage(code) : 'The account remains active. Reconciliation confirmed that removal did not commit.';
        return respond(record, message, {
          notificationStatus: 'not_sent',
          canRetryRemoval: record.failureCode !== 'account_protected',
        });
      }
    }
  }

  if (!record) {
    return respond(
      emptyRecord('indeterminate'),
      'The removal status could not be established. Do not retry removal until the account is reconciled.',
      { notificationStatus: 'indeterminate', canReconcile: true }
    );
  }

  if (record.accountStatus === 'not_removed') {
    const protectedAccount = record.failureCode === 'account_protected';
    return respond(record, protectedAccount
      ? 'Administrator accounts cannot be removed through this workflow.'
      : 'The account still exists. Reconciliation confirmed it was not removed; you may safely retry.', {
      notificationStatus: 'not_sent',
      canRetryRemoval: !protectedAccount,
    });
  }
  if (record.accountStatus === 'indeterminate') {
    return respond(
      record,
      'The removal status could not be established. Do not retry removal until the account is reconciled.',
      { notificationStatus: 'indeterminate', canReconcile: true }
    );
  }

  if (alreadyRemoved && action === 'remove') {
    record = { ...record, alreadyRemoved: true };
  }
  return dispatchEmail(supabase, userId, record);
}
