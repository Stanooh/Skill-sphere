'use client';

import { useEffect, useState, useCallback } from 'react';
import { useToast } from '@/context/ToastContext';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui';
import { Plus, Trash2, Bookmark, Loader2, AlertTriangle, Search, Users } from 'lucide-react';
import { getAdminSkills, adminCreateSkill, adminDeleteSkill } from '@/services/adminService';
import type { AdminSkillRow } from '@/services/adminService';
import { getErrorMessage } from '@/lib/network';

export function AdminSkillsPage() {
  const { show } = useToast();
  const [skills, setSkills] = useState<AdminSkillRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const loadSkills = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAdminSkills();
      setSkills(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load skills. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getAdminSkills();
        if (active) setSkills(data);
      } catch (err) {
        if (active) setError(getErrorMessage(err, 'Could not load skills. Please try again.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => { active = false; };
  }, []);

  const categories = Array.from(new Set(skills.map((s) => s.category))).sort();

  const filtered = skills.filter((s) => {
    const matchesQuery = !query || s.name.toLowerCase().includes(query.toLowerCase());
    const matchesCategory = !categoryFilter || s.category === categoryFilter;
    return matchesQuery && matchesCategory;
  });

  const displayedCategories = Array.from(new Set(filtered.map((s) => s.category))).sort();

  const handleCreate = async () => {
    if (!name.trim() || !category.trim()) {
      show('Please enter a name and category.', 'error');
      return;
    }
    setCreating(true);
    const { error: err, skill } = await adminCreateSkill(name.trim(), category.trim());
    setCreating(false);
    if (err) {
      show(`Error creating skill: ${err}`, 'error');
    } else if (skill) {
      show(`Skill "${skill.name}" created.`, 'success');
      setSkills((prev) => [...prev, skill].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)));
      setCreateOpen(false);
      setName('');
      setCategory('');
    }
  };

  const handleDelete = async (skillId: string, skillName: string) => {
    setDeletingId(skillId);
    const { error: err } = await adminDeleteSkill(skillId);
    setDeletingId(null);
    if (err) {
      show(`Error removing skill: ${err}`, 'error');
    } else {
      show(`Skill "${skillName}" removed.`, 'info');
      setSkills((prev) => prev.filter((s) => s.id !== skillId));
    }
  };

  return (
    <DashboardLayout>
      <PageHeader
        title="Skill catalog"
        description="Manage the skills available across mentor and learner profiles."
        action={<Button onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> Add skill</Button>}
      />

      {error && (
        <div className="card mb-5 flex items-center gap-3 border-red-800 p-4" role="alert">
          <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
          <div>
            <p className="font-semibold text-ink">Failed to load skills</p>
            <p className="text-sm text-ink-400">{error}</p>
          </div>
          <Button variant="secondary" size="sm" className="ml-auto" onClick={() => void loadSkills()}>Retry</Button>
        </div>
      )}

      {!loading && !error && (
        <div className="card mb-5 flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-300" aria-hidden="true" />
            <input
              className="input pl-10"
              aria-label="Search skills by name"
              placeholder="Search skills…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select
            className="input sm:w-56"
            aria-label="Filter skills by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      )}

      {loading ? (
        <div className="card flex min-h-48 items-center justify-center gap-2 p-8 text-ink-400" role="status">
          <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Loading skills…
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Bookmark className="w-6 h-6" />}
            title="No skills found"
            description={query ? 'Try a different search.' : 'Add skills to build the platform catalog.'}
            action={<Button onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4" /> Add Skill</Button>}
          />
        </div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          {displayedCategories.map((cat) => {
            const catSkills = filtered.filter((s) => s.category === cat);
            return (
              <section key={cat} className="card overflow-hidden">
                <header className="flex items-center justify-between gap-3 border-b border-ink-200 px-4 py-3">
                  <h3 className="min-w-0 break-words text-sm font-semibold text-ink">{cat}</h3>
                  <span className="shrink-0 text-xs tabular-nums text-ink-400">{catSkills.length} skills</span>
                </header>
                <ul className="divide-y divide-ink-100">
                  {catSkills.map((skill) => (
                    <li key={skill.id} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-50">
                          <Bookmark className="h-4 w-4 text-brand" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <span className="block truncate text-sm font-medium text-ink">{skill.name}</span>
                          <span className="mt-0.5 flex items-center gap-1 text-xs text-ink-400">
                            <Users className="h-3 w-3" aria-hidden="true" /> {skill.mentorCount} mentor{skill.mentorCount !== 1 ? 's' : ''}
                          </span>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleDelete(skill.id, skill.name)}
                        disabled={deletingId === skill.id}
                        aria-label={`Remove ${skill.name}`}
                        className="min-h-11 min-w-11 shrink-0 text-red-500 hover:bg-red-50"
                      >
                        {deletingId === skill.id ? (
                          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                        ) : (
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        )}
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      {!loading && !error && (
        <p className="text-xs text-ink-400 mt-4 text-right">
          {filtered.length} of {skills.length} skills
        </p>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Add Skill" size="sm">
        <div className="space-y-4">
          <Input
            label="Skill name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Rust"
          />
          <div>
            <Input
              label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="e.g., Backend"
              list="category-suggestions"
            />
            <datalist id="category-suggestions">
              {categories.map((c) => <option key={c} value={c} />)}
            </datalist>
          </div>
          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row">
            <Button variant="secondary" className="w-full sm:w-auto sm:flex-1" onClick={() => setCreateOpen(false)} disabled={creating}>
              Cancel
            </Button>
            <Button className="w-full sm:w-auto sm:flex-1" onClick={() => void handleCreate()} disabled={creating}>
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Add Skill'}
            </Button>
          </div>
        </div>
      </Modal>
    </DashboardLayout>
  );
}
