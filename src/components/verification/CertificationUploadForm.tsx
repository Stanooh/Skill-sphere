"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import {
  CERTIFICATE_ACCEPT,
  CERTIFICATE_MAX_BYTES,
  isValidMentorEvidenceUrl,
} from "@/lib/mentorEvidence";
import { getErrorMessage } from "@/lib/network";
import { toast } from "@/lib/toast";
import type {
  MentorCertificationInput,
  MentorCertificationUploadStage,
} from "@/services/mentorVerificationService";

const emptyFields = {
  name: "",
  institution: "",
  verificationUrl: "",
  credentialId: "",
};
const stageLabels = {
  preparing: "Preparing certificate upload",
  uploading: "Uploading certificate",
  saving: "Saving certification details",
};

export function CertificationUploadForm({
  disabled,
  onUpload,
}: {
  disabled: boolean;
  onUpload: (
    id: string,
    fields: MentorCertificationInput,
    file: File,
    onStage: (stage: MentorCertificationUploadStage) => void,
  ) => Promise<void>;
}) {
  const [fields, setFields] = useState(emptyFields);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<
    "preparing" | MentorCertificationUploadStage | null
  >(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const attemptId = useRef<string | null>(null);
  const uploading = useRef(false);
  const verificationUrlInvalid = Boolean(
    fields.verificationUrl.trim() &&
    !isValidMentorEvidenceUrl(fields.verificationUrl),
  );

  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file || uploading.current || disabled || verificationUrlInvalid)
      return;
    uploading.current = true;
    setError(null);
    setStage("preparing");
    try {
      const id = (attemptId.current ??= crypto.randomUUID());
      await onUpload(id, fields, file, setStage);
      setFields(emptyFields);
      setFile(null);
      attemptId.current = null;
      if (fileInput.current) fileInput.current.value = "";
      toast.success("Certification added successfully.");
    } catch (error) {
      console.error("[certification] Upload failed:", error);
      const message = getErrorMessage(
        error,
        "Could not add the certification. Please try again.",
      );
      setError(message);
      toast.error(message);
    } finally {
      uploading.current = false;
      setStage(null);
    }
  };

  return (
    <form onSubmit={upload} className="space-y-3">
      <fieldset
        disabled={disabled || stage !== null}
        className="grid gap-3 sm:grid-cols-2"
      >
        <div className="sm:col-span-2">
          <span className="label">Certificate file</span>
          <input
            ref={fileInput}
            type="file"
            accept={CERTIFICATE_ACCEPT}
            className="sr-only"
            onChange={(event) => {
              const chosen = event.target.files?.[0] ?? null;
              const supported =
                chosen && /\.(pdf|jpe?g|png)$/i.test(chosen.name);
              attemptId.current = null;
              if (
                chosen &&
                (!supported || chosen.size > CERTIFICATE_MAX_BYTES)
              ) {
                setError(
                  !supported
                    ? "Choose a PDF, JPG, JPEG or PNG certificate."
                    : "Choose a certificate of up to 10 MB.",
                );
                setFile(null);
                event.target.value = "";
              } else {
                setError(null);
                setFile(chosen);
              }
            }}
          />
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-ink-300 bg-ink-50 p-3">
            <div className="min-w-0">
              {file ? (
                <>
                  <p className="break-all text-sm font-medium text-ink">
                    {file.name}
                  </p>
                  <p className="text-xs text-ink-400">
                    {(file.size / (1024 * 1024)).toFixed(2)} MB
                  </p>
                </>
              ) : (
                <p className="text-sm text-ink-500">
                  PDF, JPG, JPEG or PNG. Up to 10 MB.
                </p>
              )}
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => fileInput.current?.click()}
              >
                {file ? "Replace file" : "Choose file"}
              </Button>
              {file && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setFile(null);
                    setError(null);
                    attemptId.current = null;
                    if (fileInput.current) fileInput.current.value = "";
                  }}
                >
                  Remove
                </Button>
              )}
            </div>
          </div>
        </div>
        <label className="label">
          Certification name
          <input
            className="input mt-1.5"
            value={fields.name}
            required
            onChange={(event) =>
              setFields({ ...fields, name: event.target.value })
            }
          />
        </label>
        <label className="label">
          Issuing institution
          <input
            className="input mt-1.5"
            value={fields.institution}
            required
            onChange={(event) =>
              setFields({ ...fields, institution: event.target.value })
            }
          />
        </label>
        <label className="label">
          Verification URL (optional)
          <input
            type="url"
            className="input mt-1.5"
            value={fields.verificationUrl}
            aria-invalid={verificationUrlInvalid}
            onChange={(event) =>
              setFields({ ...fields, verificationUrl: event.target.value })
            }
          />
        </label>
        <label className="label">
          Credential ID (optional)
          <input
            className="input mt-1.5"
            value={fields.credentialId}
            onChange={(event) =>
              setFields({ ...fields, credentialId: event.target.value })
            }
          />
        </label>
      </fieldset>
      {verificationUrlInvalid && (
        <p className="text-sm text-red-600">
          Enter a valid verification URL or leave it blank.
        </p>
      )}
      {stage && (
        <div className="space-y-1">
          <p role="status" className="text-sm text-ink-500">
            {stageLabels[stage]}…
          </p>
          <progress
            aria-label={stageLabels[stage]}
            className="h-2 w-full accent-brand"
          />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <Button
        type="submit"
        size="sm"
        disabled={
          disabled ||
          stage !== null ||
          !file ||
          !fields.name.trim() ||
          !fields.institution.trim() ||
          verificationUrlInvalid
        }
      >
        Add certification
      </Button>
    </form>
  );
}
