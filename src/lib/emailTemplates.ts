export interface EmailTemplate {
  subject: string;
  text: string;
  html: string;
}

export type MentorInterviewEmailEvent = 'scheduled' | 'rescheduled' | 'cancelled';

interface MentorInterviewEmailInput {
  event: MentorInterviewEmailEvent;
  recipientName: string | null;
  scheduledAt: string;
  durationMinutes: number;
  timezone: string;
  meetingUrl: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatScheduledTime(value: string, timezone: string): string {
  return new Intl.DateTimeFormat('en', {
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

function renderBrandedEmail(preheader: string, content: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <title>SkillSphere</title>
    <style>
      @media only screen and (max-width: 600px) {
        .email-container { width: 100% !important; }
        .email-content { padding: 24px 20px !important; }
      }
    </style>
  </head>
  <body style="margin:0;padding:0;background:#f3f6fa;font-family:Arial,Helvetica,sans-serif;color:#17233b;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f3f6fa;">
      <tr>
        <td align="center" style="padding:32px 12px;">
          <table role="presentation" class="email-container" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e3e8ef;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:22px 28px;background:#17233b;color:#ffffff;font-size:20px;font-weight:700;letter-spacing:.2px;">
                SkillSphere
              </td>
            </tr>
            <tr>
              <td class="email-content" style="padding:32px 36px;font-size:16px;line-height:1.6;">
                ${content}
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px;border-top:1px solid #e8edf3;color:#637087;font-size:12px;line-height:1.5;">
                This is an important account notification from SkillSphere. Please do not reply to this automated email.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function detailRow(label: string, value: string): string {
  return `<tr>
    <td style="padding:10px 12px;border-bottom:1px solid #e8edf3;color:#637087;font-size:14px;vertical-align:top;">${escapeHtml(label)}</td>
    <td style="padding:10px 12px;border-bottom:1px solid #e8edf3;color:#17233b;font-size:14px;font-weight:600;vertical-align:top;">${escapeHtml(value)}</td>
  </tr>`;
}

export function renderMentorInterviewEmail(input: MentorInterviewEmailInput): EmailTemplate {
  const name = input.recipientName?.trim() || 'there';
  const date = formatScheduledTime(input.scheduledAt, input.timezone);
  const isCancelled = input.event === 'cancelled';
  const subject = input.event === 'scheduled'
    ? 'Your SkillSphere mentor interview is scheduled'
    : input.event === 'rescheduled'
      ? 'Your SkillSphere mentor interview was rescheduled'
      : 'Your SkillSphere mentor interview was cancelled';
  const heading = input.event === 'scheduled'
    ? 'Your interview is scheduled'
    : input.event === 'rescheduled'
      ? 'Your interview details have changed'
      : 'Your interview was cancelled';
  const appointmentDetails = [
    `Date and time: ${date}`,
    `Duration: ${input.durationMinutes} minutes`,
  ];

  if (!isCancelled) appointmentDetails.push(`Google Meet: ${input.meetingUrl}`);

  const text = [
    `Hello ${name},`,
    '',
    heading + '.',
    '',
    ...appointmentDetails,
    '',
    isCancelled
      ? 'The previous meeting link should no longer be used. You can review your application status in SkillSphere.'
      : 'Please join using the Google Meet link at the scheduled time. You can also review these details in your SkillSphere application status.',
    '',
    'SkillSphere Administration',
  ].join('\n');

  const meetLink = isCancelled
    ? ''
    : `<p style="margin:22px 0 0;">
        <a href="${escapeHtml(input.meetingUrl)}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#244b83;color:#ffffff;text-decoration:none;font-weight:700;">Join Google Meet</a>
      </p>`;
  const content = `<h1 style="margin:0 0 16px;color:#17233b;font-size:24px;line-height:1.3;">${escapeHtml(heading)}</h1>
    <p style="margin:0 0 20px;">Hello ${escapeHtml(name)},</p>
    <p style="margin:0 0 20px;">${isCancelled
      ? 'The following mentor interview appointment has been cancelled:'
      : 'Please find the details of your mentor interview below.'}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #e3e8ef;border-radius:10px;border-spacing:0;">
      ${detailRow('Date and time', date)}
      ${detailRow('Duration', `${input.durationMinutes} minutes`)}
      ${isCancelled ? '' : detailRow('Meeting', 'Google Meet')}
    </table>
    ${meetLink}
    <p style="margin:22px 0 0;color:#46536a;">${isCancelled
      ? 'The previous meeting link should no longer be used. You can review your application status in SkillSphere.'
      : 'Please join using the link at the scheduled time. You can also review these details in your SkillSphere application status.'}</p>
    <p style="margin:24px 0 0;">SkillSphere Administration</p>`;

  return {
    subject,
    text,
    html: renderBrandedEmail(subject, content),
  };
}

export function renderAccountRemovalEmail(recipientName: string | null): EmailTemplate {
  const name = recipientName?.trim() || 'there';
  const subject = 'Your SkillSphere account has been removed';
  const text = [
    `Hello ${name},`,
    '',
    'This confirms that an administrator has removed your SkillSphere account.',
    'You can no longer sign in or use the services associated with that account.',
    '',
    'If you believe this action was taken in error, please contact SkillSphere support through the website.',
    '',
    'Kind regards,',
    'SkillSphere Administration',
  ].join('\n');
  const content = `<h1 style="margin:0 0 16px;color:#17233b;font-size:24px;line-height:1.3;">Your account has been removed</h1>
    <p style="margin:0 0 16px;">Hello ${escapeHtml(name)},</p>
    <p style="margin:0 0 16px;">This confirms that an administrator has removed your SkillSphere account. You can no longer sign in or use the services associated with that account.</p>
    <p style="margin:0 0 24px;">If you believe this action was taken in error, please contact SkillSphere support through the website.</p>
    <p style="margin:0;">Kind regards,<br>SkillSphere Administration</p>`;

  return {
    subject,
    text,
    html: renderBrandedEmail(subject, content),
  };
}
