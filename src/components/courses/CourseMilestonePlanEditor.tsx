'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/context/ToastContext';
import { getCourseMilestoneTemplates, saveCourseMilestones } from '@/services/courseMilestoneService';
import type { CourseMilestoneTemplate } from '@/types';

type MilestoneDraft = Omit<CourseMilestoneTemplate, 'id' | 'position'> & {
  id?: string;
  key: string;
};

interface CourseMilestonePlanEditorProps {
  courseId: string;
  courseTitle: string;
  onClose: () => void;
  onSaved: () => void;
}

function emptyMilestone(): MilestoneDraft {
  const key = crypto.randomUUID();
  return {
    key,
    title: '',
    description: '',
    expectedDeliverable: '',
    isRequired: true,
    requiresEvidence: false,
  };
}

export function CourseMilestonePlanEditor({
  courseId,
  courseTitle,
  onClose,
  onSaved,
}: CourseMilestonePlanEditorProps) {
  const { show } = useToast();
  const [milestones, setMilestones] = useState<MilestoneDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const saved = await getCourseMilestoneTemplates(courseId);
      setMilestones(saved.map((milestone) => ({
        id: milestone.id,
        key: milestone.id,
        title: milestone.title,
        description: milestone.description,
        expectedDeliverable: milestone.expectedDeliverable,
        isRequired: milestone.isRequired,
        requiresEvidence: milestone.requiresEvidence,
      })));
    } catch (error) {
      setLoadError(true);
      show(error instanceof Error ? error.message : 'Could not load this course milestone plan.', 'error');
    } finally {
      setLoading(false);
    }
  }, [courseId, show]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await load();
    };
    void run();
    return () => {
      active = false;
    };
  }, [load]);

  const updateMilestone = (id: string, patch: Partial<MilestoneDraft>) => {
    setMilestones((current) => current.map((milestone) => (
      milestone.key === id ? { ...milestone, ...patch } : milestone
    )));
  };

  const moveMilestone = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= milestones.length) return;
    setMilestones((current) => {
      const reordered = [...current];
      [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
      return reordered;
    });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await saveCourseMilestones(courseId, milestones.map((milestone) => ({
        id: milestone.id,
        title: milestone.title,
        description: milestone.description,
        expectedDeliverable: milestone.expectedDeliverable,
        isRequired: milestone.isRequired,
        requiresEvidence: milestone.requiresEvidence,
      })));
      show('Course milestone plan saved. Existing learner plans remain unchanged.', 'success');
      onSaved();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not save this milestone plan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Milestone plan: ${courseTitle}`} size="xl">
      {loading ? (
        <div className="flex min-h-32 items-center justify-center gap-3 text-sm text-ink-300" role="status">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand border-t-transparent" />
          Loading milestone plan…
        </div>
      ) : loadError ? (
        <div className="space-y-3" role="alert">
          <p className="text-sm text-ink-400">This milestone plan could not be loaded. It is not safe to edit or save it yet.</p>
          <Button type="button" variant="secondary" onClick={() => void load()}>Try again</Button>
        </div>
      ) : (
        <form className="space-y-5" onSubmit={(event) => void submit(event)}>
          <p className="text-sm leading-6 text-ink-400">
            Set the learning activities and expected deliverables for future enrolments. Existing learners keep their original milestone snapshots.
          </p>
          {milestones.length === 0 && (
            <p className="rounded-xl border border-amber-800 bg-amber-950/30 p-3 text-sm text-amber-200">
              Add at least one milestone before saving. Current enrolled learners receive this initial plan when it is first saved.
            </p>
          )}
          {milestones.length > 0 && !milestones.some((milestone) => milestone.isRequired) && (
            <p className="rounded-xl border border-amber-800 bg-amber-950/30 p-3 text-sm text-amber-200">
              Learners cannot request final course completion until at least one milestone is marked required and approved.
            </p>
          )}
          <div className="space-y-4">
            {milestones.map((milestone, index) => (
              <fieldset key={milestone.key} className="space-y-3 rounded-xl border border-ink-200 p-4">
                <legend className="px-2 text-sm font-semibold text-ink">Milestone {index + 1}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm font-medium text-ink-300">
                    Title
                    <input
                      className="input mt-1"
                      value={milestone.title}
                      maxLength={160}
                      minLength={2}
                      required
                      onChange={(event) => updateMilestone(milestone.key, { title: event.target.value })}
                    />
                  </label>
                  <label className="block text-sm font-medium text-ink-300">
                    Expected deliverable
                    <input
                      className="input mt-1"
                      value={milestone.expectedDeliverable}
                      maxLength={1000}
                      minLength={5}
                      required
                      onChange={(event) => updateMilestone(milestone.key, { expectedDeliverable: event.target.value })}
                    />
                  </label>
                </div>
                <label className="block text-sm font-medium text-ink-300">
                  Instructions
                  <textarea
                    className="input mt-1 min-h-24 resize-y"
                    value={milestone.description}
                    maxLength={4000}
                    minLength={20}
                    required
                    onChange={(event) => updateMilestone(milestone.key, { description: event.target.value })}
                  />
                </label>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <label className="inline-flex min-h-11 items-center gap-2 text-sm text-ink-300">
                    <input
                      type="checkbox"
                      checked={milestone.isRequired}
                      onChange={(event) => updateMilestone(milestone.key, { isRequired: event.target.checked })}
                    />
                    Required for progress
                  </label>
                  <label className="inline-flex min-h-11 items-center gap-2 text-sm text-ink-300">
                    <input
                      type="checkbox"
                      checked={milestone.requiresEvidence}
                      onChange={(event) => updateMilestone(milestone.key, { requiresEvidence: event.target.checked })}
                    />
                    Require evidence file
                  </label>
                  <div className="ml-auto flex gap-1">
                    <Button type="button" size="sm" variant="ghost" aria-label="Move milestone up" disabled={index === 0} onClick={() => moveMilestone(index, -1)}>
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button type="button" size="sm" variant="ghost" aria-label="Move milestone down" disabled={index === milestones.length - 1} onClick={() => moveMilestone(index, 1)}>
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button type="button" size="sm" variant="ghost" aria-label="Remove milestone" onClick={() => setMilestones((current) => current.filter((entry) => entry.key !== milestone.key))}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </fieldset>
            ))}
          </div>
          <div className="flex flex-wrap justify-between gap-2 border-t border-ink-100 pt-4">
            <Button
              type="button"
              variant="secondary"
              disabled={milestones.length >= 30}
              onClick={() => setMilestones((current) => [...current, emptyMilestone()])}
              className="gap-1"
            >
              <Plus className="h-4 w-4" />Add milestone
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
              <Button type="submit" loading={saving} disabled={milestones.length === 0}>
                {saving ? 'Saving…' : 'Save milestone plan'}
              </Button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
