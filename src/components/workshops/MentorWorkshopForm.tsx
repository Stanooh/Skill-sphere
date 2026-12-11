'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input, Textarea, Select } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { WorkshopCoverImage } from '@/components/workshops/WorkshopCoverImage';
import { isValidImageUrl, validateWorkshopCoverFile } from '@/lib/workshopCover';
import { useSkillCatalogue } from '@/components/profile/useSkillCatalogue';
import { useToast } from '@/context/ToastContext';
import { getErrorMessage } from '@/lib/network';
import {
  getWorkshopCoverObjectPath,
  saveMentorWorkshop,
  type WorkshopCoverSelection,
  type WorkshopInput,
} from '@/services/workshopService';
import type { Workshop, WorkshopFormat } from '@/types';
import { Link2, Upload } from 'lucide-react';

type CoverMethod = 'upload' | 'url';
type PreviewStatus = 'loading' | 'loaded' | 'error';

interface FilePreview {
  file: File;
  src: string;
  status: PreviewStatus;
}

interface InitialCoverState {
  method: CoverMethod | null;
  url: string;
  uploadUrl: string | null;
}

interface MentorWorkshopFormProps {
  mentorId: string;
  open: boolean;
  workshop: Workshop | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

interface FormState {
  title: string;
  description: string;
  skillId: string;
  date: string;
  startTime: string;
  endTime: string;
  format: WorkshopFormat;
  meetingLink: string;
  location: string;
  capacity: string;
  learningObjectives: string;
  prerequisites: string;
}

function getInitialCoverState(workshop: Workshop | null, mentorId: string): InitialCoverState {
  const coverImage = workshop?.coverImage ?? null;
  const isStoredUpload = Boolean(getWorkshopCoverObjectPath(coverImage, mentorId));
  return {
    method: coverImage ? isStoredUpload ? 'upload' : 'url' : null,
    url: coverImage && !isStoredUpload ? coverImage : '',
    uploadUrl: isStoredUpload ? coverImage : null,
  };
}

function toFormState(workshop: Workshop | null): FormState {
  return {
    title: workshop?.title ?? '',
    description: workshop?.description ?? '',
    skillId: workshop?.skillId ?? '',
    date: workshop?.date.slice(0, 10) ?? '',
    startTime: workshop?.startTime ?? workshop?.date.slice(11, 16) ?? '',
    endTime: workshop?.endTime ?? '',
    format: workshop?.format ?? 'online',
    meetingLink: workshop?.meetingLink ?? '',
    location: workshop?.location ?? '',
    capacity: String(workshop?.capacity ?? 20),
    learningObjectives: workshop?.learningObjectives?.join('\n') ?? '',
    prerequisites: workshop?.prerequisites ?? '',
  };
}

function minutesBetween(start: string, end: string): number {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  return eh * 60 + em - (sh * 60 + sm);
}

function validate(
  form: FormState,
  coverMethod: CoverMethod | null,
  cover: WorkshopCoverSelection,
  requireCover: boolean,
  coverPreviewStatus: PreviewStatus | null
): string | null {
  if (!form.title.trim() || !form.description.trim() || !form.skillId || !form.date || !form.startTime || !form.endTime) {
    return 'Please fill in the title, description, skill, date and times.';
  }
  if (minutesBetween(form.startTime, form.endTime) <= 0) {
    return 'The end time must be after the start time.';
  }
  const capacity = Number(form.capacity);
  if (!Number.isInteger(capacity) || capacity < 1) {
    return 'Maximum participants must be a whole number of at least 1.';
  }
  if (form.format === 'online' && !form.meetingLink.trim()) {
    return 'Add a meeting link for an online workshop.';
  }
  if (form.format === 'in_person' && !form.location.trim()) {
    return 'Add a physical location for an in-person workshop.';
  }

  if (requireCover && !coverMethod) {
    return 'Choose a cover image method before publishing this workshop.';
  }
  if (coverMethod === 'upload' && cover.method === 'none') {
    return 'Choose a cover image file before saving.';
  }
  if (cover.method === 'url') {
    if (!cover.url.trim() || !isValidImageUrl(cover.url)) {
      return 'Enter a valid HTTP(S) image URL or a site-local image path.';
    }
    if (coverPreviewStatus === 'error') {
      return 'This image could not be loaded. Check the URL and try again.';
    }
    if (coverPreviewStatus !== 'loaded') {
      return 'Wait for the cover image preview to load before saving.';
    }
  }
  if (cover.method === 'upload') {
    if (cover.source.type === 'new') {
      const fileError = validateWorkshopCoverFile(cover.source.file);
      if (fileError) return fileError;
    }
    if (coverPreviewStatus === 'error') {
      return 'This image could not be previewed. Choose a valid image file.';
    }
    if (coverPreviewStatus !== 'loaded') {
      return 'Wait for the cover image preview to load before saving.';
    }
  }
  return null;
}

function buildCoverSelection(
  method: CoverMethod | null,
  url: string,
  file: File | null,
  existingUploadUrl: string | null
): WorkshopCoverSelection {
  if (method === 'url') return { method: 'url', url };
  if (method === 'upload' && file) return { method: 'upload', source: { type: 'new', file } };
  if (method === 'upload' && existingUploadUrl) {
    return { method: 'upload', source: { type: 'existing', url: existingUploadUrl } };
  }
  return { method: 'none' };
}

function buildInput(form: FormState, cover: WorkshopCoverSelection): WorkshopInput {
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    cover,
    skillId: form.skillId,
    date: `${form.date}T${form.startTime}`,
    startTime: form.startTime,
    endTime: form.endTime,
    durationMinutes: minutesBetween(form.startTime, form.endTime),
    capacity: Number(form.capacity),
    format: form.format,
    meetingLink: form.format === 'online' ? form.meetingLink.trim() : undefined,
    location: form.format === 'in_person' ? form.location.trim() : undefined,
    learningObjectives: form.learningObjectives
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
    prerequisites: form.prerequisites.trim() || undefined,
  };
}

export function MentorWorkshopForm({ mentorId, open, workshop, onClose, onSaved }: MentorWorkshopFormProps) {
  const formKey = `${open}:${JSON.stringify(toFormState(workshop))}:${workshop?.coverImage ?? ''}`;
  return (
    <MentorWorkshopFormFields
      key={formKey}
      mentorId={mentorId}
      open={open}
      workshop={workshop}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

function MentorWorkshopFormFields({ mentorId, open, workshop, onClose, onSaved }: MentorWorkshopFormProps) {
  const { show } = useToast();
  const [form, setForm] = useState<FormState>(() => toFormState(workshop));
  const [coverDefaults] = useState(() => getInitialCoverState(workshop, mentorId));
  const [coverMethod, setCoverMethod] = useState<CoverMethod | null>(coverDefaults.method);
  const [coverImageUrl, setCoverImageUrl] = useState(coverDefaults.url);
  const [selectedCoverFile, setSelectedCoverFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<FilePreview | null>(null);
  const [urlPreview, setUrlPreview] = useState<{ src: string; status: PreviewStatus } | null>(null);
  const [existingUploadPreview, setExistingUploadPreview] = useState<{ src: string; status: PreviewStatus } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const update = (field: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const filePreviewUrl = filePreview?.src;
  useEffect(() => {
    if (!filePreviewUrl) return;
    return () => URL.revokeObjectURL(filePreviewUrl);
  }, [filePreviewUrl]);

  const normalizedCoverUrl = coverImageUrl.trim();
  const coverUrlPreviewStatus: PreviewStatus | null = isValidImageUrl(normalizedCoverUrl)
    ? urlPreview?.src === normalizedCoverUrl ? urlPreview.status : 'loading'
    : null;
  const existingUploadPreviewStatus: PreviewStatus | null = coverDefaults.uploadUrl
    ? existingUploadPreview?.src === coverDefaults.uploadUrl ? existingUploadPreview.status : 'loading'
    : null;
  const activeUploadPreviewStatus: PreviewStatus | null = selectedCoverFile
    ? filePreview?.file === selectedCoverFile ? filePreview.status : 'loading'
    : existingUploadPreviewStatus;
  const activeCoverPreviewStatus = coverMethod === 'url'
    ? coverUrlPreviewStatus
    : coverMethod === 'upload' ? activeUploadPreviewStatus : null;
  const isLive = workshop?.status === 'published';

  const chooseCoverMethod = (method: CoverMethod) => {
    if (saving) return;
    const nextMethod = coverMethod === method && !isLive ? null : method;
    setCoverMethod(nextMethod);
    if (nextMethod !== 'upload') {
      setSelectedCoverFile(null);
      setFilePreview(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
    if (nextMethod !== 'url') {
      setCoverImageUrl('');
      setUrlPreview(null);
    }
    if (nextMethod === 'upload') {
      setCoverImageUrl('');
      setUrlPreview(null);
    }
    setError(null);
  };

  const handleCoverUrlChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const url = event.target.value;
    setCoverImageUrl(url);
    const trimmedUrl = url.trim();
    setUrlPreview(isValidImageUrl(trimmedUrl) ? { src: trimmedUrl, status: 'loading' } : null);
    setError(null);
  };

  const handleCoverFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;

    const validationError = validateWorkshopCoverFile(file);
    if (validationError) {
      setSelectedCoverFile(null);
      setFilePreview(null);
      event.currentTarget.value = '';
      setError(validationError);
      return;
    }

    setSelectedCoverFile(file);
    setFilePreview({ file, src: URL.createObjectURL(file), status: 'loading' });
    setError(null);
  };

  const handleRemoveSelectedFile = () => {
    setSelectedCoverFile(null);
    setFilePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setError(null);
  };

  const handleSave = async (publish: boolean) => {
    if (saving) return;
    const cover = buildCoverSelection(coverMethod, coverImageUrl, selectedCoverFile, coverDefaults.uploadUrl);
    const problem = validate(form, coverMethod, cover, publish || isLive, activeCoverPreviewStatus);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    try {
      await saveMentorWorkshop(mentorId, buildInput(form, cover), workshop?.id, publish, () => setUploadingCover(true));
      onSaved(publish ? 'Workshop published.' : workshop ? 'Workshop updated.' : 'Draft saved.');
    } catch (err) {
      const message = getErrorMessage(err, 'Could not save the workshop.');
      setError(message);
      show(message, 'error');
    } finally {
      setUploadingCover(false);
      setSaving(false);
    }
  };

  const skills = useSkillCatalogue();
  const isEditing = workshop !== null;

  return (
    <Modal open={open} onClose={onClose} title={isEditing ? 'Edit Workshop' : 'Create Workshop'} size="lg">
      <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
        <Input label="Workshop title" value={form.title} onChange={update('title')} placeholder="Advanced React Patterns Workshop" />
        <Textarea label="Description" rows={3} value={form.description} onChange={update('description')} placeholder="Describe what learners will gain from this workshop..." />

        <fieldset className="space-y-3">
          <legend className="label">Workshop cover image</legend>
          <p className="text-sm text-ink-400">Choose one method. A cover image is required to publish; drafts may be saved without one.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              aria-pressed={coverMethod === 'upload'}
              onClick={() => chooseCoverMethod('upload')}
              disabled={saving}
              className={`flex min-w-0 items-center gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-60 ${
                coverMethod === 'upload' ? 'border-brand-600 bg-brand-900/20' : 'border-ink-200 bg-ink-800 hover:border-ink-100'
              }`}
            >
              <Upload className={`h-5 w-5 shrink-0 ${coverMethod === 'upload' ? 'text-brand-300' : 'text-ink-400'}`} aria-hidden="true" />
              <span className="min-w-0">
                <span className="block font-medium text-ink-100">Upload Cover Image</span>
                <span className="mt-1 block text-sm text-ink-400">Choose a JPEG, PNG, or WebP file</span>
              </span>
            </button>
            <button
              type="button"
              aria-pressed={coverMethod === 'url'}
              onClick={() => chooseCoverMethod('url')}
              disabled={saving}
              className={`flex min-w-0 items-center gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-60 ${
                coverMethod === 'url' ? 'border-brand-600 bg-brand-900/20' : 'border-ink-200 bg-ink-800 hover:border-ink-100'
              }`}
            >
              <Link2 className={`h-5 w-5 shrink-0 ${coverMethod === 'url' ? 'text-brand-300' : 'text-ink-400'}`} aria-hidden="true" />
              <span className="min-w-0">
                <span className="block font-medium text-ink-100">Use Image URL</span>
                <span className="mt-1 block text-sm text-ink-400">Use an existing HTTP(S) image link</span>
              </span>
            </button>
          </div>
          {!coverMethod && (
            <p className="text-sm text-ink-400">Select an option above to add a cover image.</p>
          )}
          {coverMethod === 'upload' && (
            <div className="space-y-3">
              <Input
                ref={fileInputRef}
                id="workshop-cover-file"
                label="Choose cover image"
                type="file"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                disabled={saving}
                onChange={handleCoverFileChange}
                hint="JPEG, PNG, or WebP. Maximum file size: 5 MB."
              />
              <div className="overflow-hidden rounded-xl border border-ink-200">
                {selectedCoverFile && filePreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={filePreview.src}
                    alt="Selected workshop cover preview"
                    className="aspect-video w-full object-cover"
                    onLoad={() => setFilePreview((current) => current?.file === selectedCoverFile ? { ...current, status: 'loaded' } : current)}
                    onError={() => setFilePreview((current) => current?.file === selectedCoverFile ? { ...current, status: 'error' } : current)}
                  />
                ) : coverDefaults.uploadUrl ? (
                  <WorkshopCoverImage
                    src={coverDefaults.uploadUrl}
                    alt="Current workshop cover preview"
                    onLoad={() => setExistingUploadPreview({ src: coverDefaults.uploadUrl ?? '', status: 'loaded' })}
                    onError={() => setExistingUploadPreview({ src: coverDefaults.uploadUrl ?? '', status: 'error' })}
                  />
                ) : (
                  <WorkshopCoverImage src={null} alt="Workshop cover preview" />
                )}
              </div>
              {selectedCoverFile && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-400">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{selectedCoverFile.name}</span>
                  <button type="button" className="text-brand-300 underline underline-offset-2" onClick={handleRemoveSelectedFile} disabled={saving}>
                    Remove selected file
                  </button>
                </div>
              )}
              {activeUploadPreviewStatus === 'loading' && <p role="status" className="text-sm text-ink-400">Loading image preview…</p>}
              {activeUploadPreviewStatus === 'error' && <p role="alert" className="text-sm text-red-400">This image could not be previewed. Choose a valid image file.</p>}
            </div>
          )}
          {coverMethod === 'url' && (
            <div className="space-y-3">
              <Input
                label="Image URL"
                value={coverImageUrl}
                onChange={handleCoverUrlChange}
                placeholder="https://example.com/workshop-cover.jpg"
                disabled={saving}
                error={coverImageUrl.trim() && !isValidImageUrl(coverImageUrl)
                  ? 'Enter a valid HTTP(S) image URL or a site-local image path.'
                  : undefined}
                hint="The image must load successfully before the workshop can be saved."
              />
              {coverUrlPreviewStatus && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-ink-400">Cover image preview</p>
                  <div className="overflow-hidden rounded-xl border border-ink-200">
                    <WorkshopCoverImage
                      src={normalizedCoverUrl}
                      alt="Workshop cover preview"
                      onLoad={() => setUrlPreview({ src: normalizedCoverUrl, status: 'loaded' })}
                      onError={() => setUrlPreview({ src: normalizedCoverUrl, status: 'error' })}
                    />
                  </div>
                  {coverUrlPreviewStatus === 'loading' && <p role="status" className="text-sm text-ink-400">Loading image preview…</p>}
                  {coverUrlPreviewStatus === 'error' && <p role="alert" className="text-sm text-red-400">This image could not be loaded. Check the URL and image permissions.</p>}
                </div>
              )}
            </div>
          )}
        </fieldset>

        <Select label="Category or skill" value={form.skillId} onChange={update('skillId')}>
          <option value="">Select a skill</option>
          {skills.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </Select>
        <div className="grid sm:grid-cols-3 gap-4">
          <Input label="Workshop date" type="date" value={form.date} onChange={update('date')} />
          <Input label="Start time" type="time" value={form.startTime} onChange={update('startTime')} />
          <Input label="End time" type="time" value={form.endTime} onChange={update('endTime')} />
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Select label="Delivery format" value={form.format} onChange={update('format')}>
            <option value="online">Online</option>
            <option value="in_person">In-person</option>
          </Select>
          <Input
            label="Maximum participants"
            type="number"
            min={1}
            value={form.capacity}
            onChange={update('capacity')}
            hint={workshop ? `${workshop.registeredCount} currently registered` : undefined}
          />
        </div>
        {form.format === 'online' ? (
          <Input label="Meeting link" value={form.meetingLink} onChange={update('meetingLink')} placeholder="https://meet.example.com/your-room" />
        ) : (
          <Input label="Physical location" value={form.location} onChange={update('location')} placeholder="Building, street and room" />
        )}
        <Textarea label="Learning objectives" rows={3} value={form.learningObjectives} onChange={update('learningObjectives')} placeholder="One objective per line" />
        <Input label="Prerequisites (optional)" value={form.prerequisites} onChange={update('prerequisites')} placeholder="Basic JavaScript knowledge" />

        {error && <p role="alert" className="text-sm text-red-500">{error}</p>}

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Button variant="secondary" fullWidth disabled={saving} onClick={onClose}>Cancel</Button>
          {!isLive && <Button variant="secondary" fullWidth disabled={saving} onClick={() => handleSave(false)}>Save as draft</Button>}
          <Button fullWidth disabled={saving} onClick={() => handleSave(!isLive)}>{uploadingCover ? 'Uploading cover…' : saving ? 'Saving…' : isLive ? 'Save changes' : 'Publish workshop'}</Button>
        </div>
      </div>
    </Modal>
  );
}
