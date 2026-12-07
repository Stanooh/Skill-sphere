'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Image from 'next/image';
import { Download, Eye } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CERTIFICATION_STATUS_LABELS, isValidMentorEvidenceUrl } from '@/lib/mentorEvidence';
import { getErrorMessage } from '@/lib/network';
import { getMentorCertificateDocument } from '@/services/mentorVerificationService';
import type { MentorCertification } from '@/types';

export function CertificationEvidence({ certification, children }: {
  certification: MentorCertification;
  children?: ReactNode;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewDimensions, setPreviewDimensions] = useState<{ width: number; height: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestPending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (previewUrl) return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const openDocument = async (action: 'preview' | 'download') => {
    if (requestPending.current) return;
    requestPending.current = true;
    setBusy(true);
    setError(null);
    try {
      const file = await getMentorCertificateDocument(certification);
      if (!mounted.current) return;
      const url = URL.createObjectURL(file);
      if (action === 'preview') {
        setPreviewDimensions(null);
        setPreviewUrl(url);
      } else {
        const link = document.createElement('a');
        link.href = url;
        link.download = certification.fileName;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      if (mounted.current) setError(getErrorMessage(error, 'Could not open the certificate. Please try again.'));
    } finally {
      requestPending.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const badgeVariant = certification.status === 'approved'
    ? 'green'
    : certification.status === 'rejected' ? 'red' : 'amber';
  const isPdf = certification.mimeType === 'application/pdf';

  return (
    <article className="space-y-3 rounded-xl border border-ink-200 p-4 text-left">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="break-words font-semibold text-ink [overflow-wrap:anywhere]">{certification.name}</h3>
          <p className="break-words text-sm text-ink-400 [overflow-wrap:anywhere]">{certification.institution}</p>
        </div>
        <Badge variant={badgeVariant}>{CERTIFICATION_STATUS_LABELS[certification.status]}</Badge>
      </div>

      {certification.credentialId && (
        <dl className="flex flex-wrap gap-2 text-sm">
          <dt className="text-ink-400">Credential ID</dt>
          <dd className="break-all text-ink">{certification.credentialId}</dd>
        </dl>
      )}
      {certification.verificationUrl && isValidMentorEvidenceUrl(certification.verificationUrl) && (
        <a href={certification.verificationUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-brand-800 underline">
          Open verification URL
        </a>
      )}
      {certification.feedback && (
        <div className="rounded-lg bg-ink-50 p-3 text-sm">
          <p className="font-medium text-ink">Reviewer feedback</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-ink-500 [overflow-wrap:anywhere]">{certification.feedback}</p>
        </div>
      )}

      <p className="break-all text-sm text-ink-400">{certification.fileName}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={busy}
          onClick={() => previewUrl ? setPreviewUrl(null) : void openDocument('preview')}>
          <Eye className="h-4 w-4" /> {previewUrl ? 'Close preview' : 'Preview certificate'}
        </Button>
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={busy} onClick={() => void openDocument('download')}>
          <Download className="h-4 w-4" /> Download original
        </Button>
        {busy && <span role="status" className="text-sm text-ink-400">Opening certificate…</span>}
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {previewUrl && (isPdf ? (
        <div className="space-y-2">
          <iframe src={previewUrl} title={'PDF certificate for ' + certification.name}
            referrerPolicy="no-referrer" className="h-[min(32rem,60dvh)] min-h-64 w-full rounded-lg border border-ink-200" />
          <a href={previewUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-brand-800 underline">
            Open PDF in a new tab
          </a>
        </div>
      ) : (
        // The authenticated download is a local blob URL.
        <Image
          src={previewUrl}
          alt={'Certificate for ' + certification.name}
          width={previewDimensions?.width ?? 1}
          height={previewDimensions?.height ?? 1}
          unoptimized
          onLoad={({ currentTarget }) => {
            const { naturalWidth, naturalHeight } = currentTarget;
            setPreviewDimensions((current) => (
              current?.width === naturalWidth && current.height === naturalHeight
                ? current
                : { width: naturalWidth, height: naturalHeight }
            ));
          }}
          className="h-auto w-auto max-h-[32rem] max-w-full rounded-lg object-contain"
        />
      ))}
      {children}
    </article>
  );
}
