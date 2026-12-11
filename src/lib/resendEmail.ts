import 'server-only';
import { createHash } from 'node:crypto';

export interface ResendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
}

export type ResendEmailResult =
  | { status: 'sent'; messageId: string }
  | { status: 'not_configured' }
  | { status: 'rejected'; failureCode: string; testingSender: boolean; providerStatus: number }
  | { status: 'indeterminate'; failureCode: string };

interface ResendConfiguration {
  apiKey: string;
  from: string;
}

function getConfiguration(): ResendConfiguration | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.RESEND_FROM_EMAIL?.trim();
  return apiKey && from ? { apiKey, from } : null;
}

function isTestingSender(from: string): boolean {
  const bracketedAddress = from.match(/<([^<>]+)>$/)?.[1];
  return (bracketedAddress ?? from).trim().toLowerCase() === 'onboarding@resend.dev';
}

export function getResendConfigurationStatus(): {
  configured: boolean;
  testingSender: boolean;
} {
  const configuration = getConfiguration();
  return {
    configured: configuration !== null,
    testingSender: configuration ? isTestingSender(configuration.from) : false,
  };
}

export async function sendResendEmail(input: ResendEmailInput): Promise<ResendEmailResult> {
  const configuration = getConfiguration();
  if (!configuration) return { status: 'not_configured' };

  const senderFingerprint = createHash('sha256')
    .update(configuration.from.toLowerCase())
    .digest('hex')
    .slice(0, 16);
  const idempotencyKey = `${input.idempotencyKey}/${senderFingerprint}`;

  let response: Response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${configuration.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        from: configuration.from,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    const failureCode = error instanceof Error && error.name === 'TimeoutError'
      ? 'provider_timeout'
      : 'provider_network_error';
    console.error('[resend] Email request outcome is indeterminate', { failureCode });
    return { status: 'indeterminate', failureCode };
  }

  const providerResult: unknown = await response.json().catch(() => null);
  const messageId = typeof providerResult === 'object'
    && providerResult !== null
    && 'id' in providerResult
    && typeof providerResult.id === 'string'
    ? providerResult.id
    : null;

  if (response.ok && messageId) return { status: 'sent', messageId };
  if (response.ok || response.status === 408 || response.status >= 500) {
    return { status: 'indeterminate', failureCode: 'provider_unconfirmed' };
  }

  return {
    status: 'rejected',
    failureCode: `provider_http_${response.status}`,
    testingSender: isTestingSender(configuration.from),
    providerStatus: response.status,
  };
}
