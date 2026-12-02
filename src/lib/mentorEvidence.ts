import type { MentorCertification, MentorCertificationMimeType } from '@/types';

export const MENTOR_EVIDENCE_REQUIRED =
  'Add at least one valid GitHub, LinkedIn or portfolio URL, or upload a certificate with its name and issuing institution.';

export const CERTIFICATE_ACCEPT = '.pdf,.jpg,.jpeg,.png';
export const CERTIFICATE_MAX_BYTES = 10 * 1024 * 1024;
export const CERTIFICATION_STATUS_LABELS: Record<MentorCertification['status'], string> = {
  pending: 'Pending review',
  approved: 'Approved',
  rejected: 'Rejected',
  needs_clarification: 'Clarification requested',
};

const authority = /^https?:\/\/(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?(?:[/?#].*)?$/i;
const hostname = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?[.])*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?[.]?$/i;
const ipv4 = /^(0|[1-9][0-9]{0,2})([.](0|[1-9][0-9]{0,2})){3}$/;
const numericHostEnding = /(^|[.])(?:[0-9]+|0x[0-9a-f]*)[.]?$/i;

// Match the HTTP(S) URL validation in the application submission migration.
export function isValidMentorEvidenceUrl(input?: string | null, requiredHostname?: string): boolean {
  const value = input?.trim() ?? '';
  if (/[\s\\\x00-\x1f\x7f-\x9f]/.test(value)) return false;
  const match = authority.exec(value);
  if (!match || Number(match[2] ?? '0') > 65535) return false;

  const host = match[1];
  if (!host.startsWith('[')) {
    if (numericHostEnding.test(host) ? !ipv4.test(host) : host.length > 253 || !hostname.test(host)) {
      return false;
    }
  }
  try {
    const hostname = new URL(value).hostname.replace(/\.$/, '');
    return requiredHostname
      ? hostname === requiredHostname || hostname.endsWith(`.${requiredHostname}`)
      : Boolean(hostname);
  } catch {
    return false;
  }
}

export function isMentorCertificationEvidence(certification: MentorCertification): boolean {
  return (certification.status === 'pending' || certification.status === 'approved')
    && Boolean(certification.name.trim() && certification.institution.trim() && certification.filePath);
}

const signatures: Record<MentorCertificationMimeType, readonly number[]> = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46, 0x2d],
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
};

export async function isCertificateDocument(document: Blob, mimeType: MentorCertificationMimeType): Promise<boolean> {
  const signature = signatures[mimeType];
  if (!signature || document.size > CERTIFICATE_MAX_BYTES || document.size < signature.length) return false;
  const firstBytes = new Uint8Array(await document.slice(0, signature.length).arrayBuffer());
  return signature.every((byte, index) => firstBytes[index] === byte);
}
