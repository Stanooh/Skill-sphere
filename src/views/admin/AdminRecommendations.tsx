'use client';

import { useEffect, useState, useCallback } from 'react';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  Star,
  Trash2,
  Eye,
  EyeOff,
  Building,
  CheckCircle2,
  AlertTriangle,
  History,
  Search,
} from 'lucide-react';
import {
  fetchAllRecommendations,
  adminDeleteRecommendation,
} from '@/services/recommendationService';
import {
  getAllEmployerContactRequests,
} from '@/services/contactRequestService';
import {
  getAdminActionLogs,
} from '@/services/adminLogService';
import { fetchProfileIdentities } from '@/services/dataService';
import { fetchTalentProfiles } from '@/services/talentService';
import { createClient } from '@/lib/supabase/client';
import type { StudentRecommendation, AdminActionLog, EmployerContactRequest, TalentProfile } from '@/types';
import { useToast } from '@/context/ToastContext';

export function AdminRecommendationsPage() {
  const { show } = useToast();

  const [activeTab, setActiveTab] = useState<'recs' | 'profiles' | 'contacts' | 'logs'>('recs');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [identities, setIdentities] = useState(new Map<string, { name: string; avatar?: string }>());
  const [recommendations, setRecommendations] = useState<StudentRecommendation[]>([]);
  const [contacts, setContacts] = useState<EmployerContactRequest[]>([]);
  const [adminLogs, setAdminLogs] = useState<AdminActionLog[]>([]);
  const [visibleLearners, setVisibleLearners] = useState<TalentProfile[]>([]);

  // Moderation modal state
  const [selectedRecToDelete, setSelectedRecToDelete] = useState<StudentRecommendation | null>(null);
  const [deletionNote, setDeletionNote] = useState('');

  const loadData = useCallback(async () => {
    const [recs, reqs, logs, published] = await Promise.all([
      fetchAllRecommendations(),
      getAllEmployerContactRequests(),
      getAdminActionLogs(),
      fetchTalentProfiles(),
    ]);

    setIdentities(await fetchProfileIdentities([
      ...recs.flatMap((r) => [r.studentId, r.mentorId]), ...reqs.map((r) => r.learnerId),
    ]));
    setRecommendations(recs);
    setContacts(reqs);
    setAdminLogs(logs);

    setVisibleLearners(published);
    setLoadError(false);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      await loadData();
    };
    void run().catch(() => { if (active) setLoadError(true); });
    return () => {
      active = false;
    };
  }, [loadData, show]);

  const publishedCount = visibleLearners.reduce((sum, learner) => sum + learner.endorsements.length, 0);
  const pendingCount = recommendations.filter((r) => r.studentApprovalStatus === 'pending').length;

  const handleConfirmDeleteRec = async () => {
    if (!selectedRecToDelete) return;
    try {
      await adminDeleteRecommendation(selectedRecToDelete.id, deletionNote.trim() || 'Removed for policy violation / inappropriate content');
      show('Recommendation removed and moderation log recorded.', 'success');
      setSelectedRecToDelete(null);
      setDeletionNote('');
      await loadData().catch(() => { setLoadError(true); });
    } catch (error) {
      show(error instanceof Error ? error.message : 'Moderation failed.', 'error');
    }
  };

  const handleRevokeVisibility = async (studentId: string, studentName: string) => {
    const supabase = createClient();
    const { error } = await supabase.rpc('admin_revoke_talent_visibility', { p_student_id: studentId });
    if (error) { show('Could not revoke visibility.', 'error'); return; }
    show(`Public employer visibility revoked for ${studentName}.`, 'info');
    await loadData().catch(() => { setLoadError(true); });
  };

  if (loadError) return (
    <DashboardLayout>
      <PageHeader title="Recommendations & talent oversight" description="Moderate endorsements, public talent profiles, employer inquiries, and audit history." />
      <div className="card flex items-center gap-3 border-red-800 p-4" role="alert">
        <AlertTriangle className="h-5 w-5 shrink-0 text-red-500" aria-hidden="true" />
        <div>
          <p className="font-semibold text-ink">Could not load moderation data</p>
          <p className="text-sm text-ink-400">Retry to refresh recommendations, profiles, inquiries, and audit logs.</p>
        </div>
        <Button variant="secondary" size="sm" className="ml-auto" onClick={() => void loadData().catch(() => show('Could not refresh moderation data.', 'error'))}>Retry</Button>
      </div>
    </DashboardLayout>
  );

  const filteredRecs = recommendations.filter((r) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    const mentor = identities.get(r.mentorId);
    const student = identities.get(r.studentId);
    return (
      mentor?.name.toLowerCase().includes(q) ||
      student?.name.toLowerCase().includes(q) ||
      r.recommendation.toLowerCase().includes(q)
    );
  });

  return (
    <DashboardLayout>
      <PageHeader
        title="Recommendations & talent oversight"
        description="Moderate endorsements, public talent profiles, employer inquiries, and audit history."
      />

      <div className="card mb-6 overflow-hidden">
        <div className="grid grid-cols-2 divide-x divide-y divide-ink-200 lg:grid-cols-4 lg:divide-y-0">
          <div className="flex items-start gap-3 p-4 sm:p-5">
            <Star className="mt-1 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <div><p className="text-xs font-medium text-ink-400">Total endorsements</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{recommendations.length}</p></div>
          </div>
          <div className="flex items-start gap-3 p-4 sm:p-5">
            <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <div><p className="text-xs font-medium text-ink-400">Displayed endorsements</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{publishedCount}</p><p className="mt-1 text-xs text-ink-400">{pendingCount} pending review</p></div>
          </div>
          <div className="flex items-start gap-3 p-4 sm:p-5">
            <Eye className="mt-1 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <div><p className="text-xs font-medium text-ink-400">Public candidates</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{visibleLearners.length}</p></div>
          </div>
          <div className="flex items-start gap-3 p-4 sm:p-5">
            <Building className="mt-1 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <div><p className="text-xs font-medium text-ink-400">Employer inquiries</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{contacts.length}</p></div>
          </div>
        </div>
      </div>

      <div className="mb-5 overflow-x-auto border-b border-ink-200">
        <div role="group" aria-label="Oversight section" className="flex min-w-max gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('recs')}
          aria-pressed={activeTab === 'recs'}
          className={`min-h-11 px-4 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-800 ${
            activeTab === 'recs'
              ? 'text-brand border-b-2 border-brand font-semibold'
              : 'text-ink-400 hover:text-ink'
          }`}
        >
          All Recommendations ({recommendations.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('profiles')}
          aria-pressed={activeTab === 'profiles'}
          className={`min-h-11 px-4 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-800 ${
            activeTab === 'profiles'
              ? 'text-brand border-b-2 border-brand font-semibold'
              : 'text-ink-400 hover:text-ink'
          }`}
        >
          Public Talent Profiles ({visibleLearners.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('contacts')}
          aria-pressed={activeTab === 'contacts'}
          className={`min-h-11 px-4 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-800 ${
            activeTab === 'contacts'
              ? 'text-brand border-b-2 border-brand font-semibold'
              : 'text-ink-400 hover:text-ink'
          }`}
        >
          Employer Inquiries ({contacts.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          aria-pressed={activeTab === 'logs'}
          className={`min-h-11 px-4 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand-800 ${
            activeTab === 'logs'
              ? 'text-brand border-b-2 border-brand font-semibold'
              : 'text-ink-400 hover:text-ink'
          }`}
        >
          Audit Logs ({adminLogs.length})
        </button>
        </div>
      </div>

      {loading ? (
        <div className="card flex min-h-48 items-center justify-center gap-2 p-8 text-sm text-ink-400" role="status">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-ink-300 border-t-brand motion-reduce:animate-none" aria-hidden="true" />
          Loading oversight data…
        </div>
      ) : (
        <>
          {/* TAB 1: Recommendations Moderation */}
          {activeTab === 'recs' && (
            <div className="space-y-4">
              <div className="card flex items-center gap-3 p-3">
                <div className="relative w-full max-w-md">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-300" aria-hidden="true" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by mentor, student, or keyword..."
                    aria-label="Search recommendations by mentor, student, or content"
                    className="input pl-9 text-sm"
                  />
                </div>
              </div>

              {filteredRecs.length === 0 ? (
                <div className="card p-12 text-center text-ink-300">No recommendations found.</div>
              ) : (
                <div className="space-y-3">
                  {filteredRecs.map((rec) => {
                    const mentor = identities.get(rec.mentorId);
                    const student = identities.get(rec.studentId);
                    return (
                      <article key={rec.id} className="card p-4 sm:p-5">
                        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
                          <div className="min-w-0 flex-1 space-y-3">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-400">
                              <span className="font-semibold text-ink">
                                Mentor: {mentor?.name || 'Unknown'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-ink">
                                Student: {student?.name || 'Unknown'}
                              </span>
                              <span>{new Date(rec.createdAt).toLocaleDateString()}</span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  rec.studentApprovalStatus === 'accepted'
                                    ? 'bg-emerald-500/10 text-emerald-400'
                                    : rec.studentApprovalStatus === 'pending'
                                    ? 'bg-amber-500/10 text-amber-400'
                                    : 'bg-red-500/10 text-red-400'
                                }`}
                              >
                                Student {rec.studentApprovalStatus}
                              </span>
                            </div>
                            <p className="rounded-lg border border-ink-200 bg-ink-50 p-3 text-sm text-ink-500 italic [overflow-wrap:anywhere]">
                              &ldquo;{rec.recommendation}&rdquo;
                            </p>
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {rec.technicalSkills.map((sk) => (
                                <span
                                  key={sk}
                                  className="max-w-full rounded bg-brand/10 px-2 py-0.5 text-xs text-brand [overflow-wrap:anywhere]"
                                >
                                  {sk}
                                </span>
                              ))}
                            </div>
                          </div>
                          <div className="flex shrink-0 gap-2">
                            <Button
                              variant="secondary"
                              size="sm"
                              className="min-h-11 text-red-500 hover:bg-red-50"
                              onClick={() => setSelectedRecToDelete(rec)}
                            >
                              <Trash2 className="mr-1 h-4 w-4 text-red-500" aria-hidden="true" />
                              Remove
                            </Button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Public Talent Profiles */}
          {activeTab === 'profiles' && (
            <div className="space-y-3">
              {visibleLearners.length === 0 ? (
                <div className="card p-12 text-center text-ink-300">No public profiles listed.</div>
              ) : (
                visibleLearners.map(({user: student, profile: learner}) => {
                  return (
                    <div
                      key={student.id}
                      className="card flex flex-col items-start justify-between gap-4 p-4 sm:flex-row sm:items-center sm:p-5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-brand/10 text-brand font-semibold flex items-center justify-center">
                          {student?.name?.charAt(0) || 'L'}
                        </div>
                        <div className="min-w-0">
                          <h4 className="break-words font-semibold text-ink text-sm">
                            {student?.name || 'Candidate'}
                          </h4>
                          <p className="min-w-0 break-words text-xs text-ink-400">
                            {learner.learningGoal || 'No goal specified'}{learner.location ? ` · ${learner.location}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex w-full items-center gap-2 sm:w-auto">
                        <Button
                          variant="secondary"
                          size="sm"
                          className="min-h-11 w-full sm:w-auto"
                          onClick={() => handleRevokeVisibility(student.id, student.name)}
                        >
                          <EyeOff className="mr-1 h-4 w-4 text-amber-500" aria-hidden="true" />
                          Revoke Visibility
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 3: Employer Inquiries */}
          {activeTab === 'contacts' && (
            <div className="space-y-3">
              {contacts.length === 0 ? (
                <div className="card p-12 text-center text-ink-300">No employer inquiries recorded yet.</div>
              ) : (
                contacts.map((req) => {
                  const student = identities.get(req.learnerId);
                  return (
                    <div key={req.id} className="card p-5 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2 text-xs text-ink-400">
                        <span className="font-semibold text-ink">
                          {req.employerName} ({req.companyName})
                        </span>
                        <time className="shrink-0">{new Date(req.createdAt).toLocaleString()}</time>
                      </div>
                      <p className="break-words text-xs text-ink-400 [overflow-wrap:anywhere]">
                        Candidate recipient: <span className="font-medium text-ink">{student?.name || req.learnerId}</span> · Employer contact: {req.employerEmail}
                      </p>
                      <p className="break-words text-sm text-ink-500 bg-ink-50 p-3 rounded-lg border border-ink-100 [overflow-wrap:anywhere]">
                        {req.message}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 4: Audit Logs */}
          {activeTab === 'logs' && (
            <div className="space-y-3">
              {adminLogs.length === 0 ? (
                <div className="card p-12 text-center text-ink-300">No admin moderation events recorded.</div>
              ) : (
                adminLogs.map((log) => (
                  <div key={log.id} className="card flex flex-col justify-between gap-3 p-4 text-sm sm:flex-row sm:items-center">
                    <div className="flex min-w-0 items-start gap-3">
                      <History className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                      <div className="min-w-0 break-words [overflow-wrap:anywhere]">
                        <span className="font-semibold text-ink">{log.action}</span>
                        {log.note && <p className="text-xs text-ink-400 mt-0.5">{log.note}</p>}
                      </div>
                    </div>
                    <time className="text-xs text-ink-400 sm:shrink-0 sm:whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </time>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}

      {/* Delete Confirmation Modal */}
      {selectedRecToDelete && (
        <Modal
          open={true}
          onClose={() => setSelectedRecToDelete(null)}
          title="Remove Recommendation"
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3 bg-red-500/10 text-red-400 rounded-lg text-sm">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <p>
                Removing this endorsement is permanent and cannot be undone. An audit record will be logged.
              </p>
            </div>
            <div>
              <label htmlFor="recommendation-removal-note" className="label mb-1">Reason for removal (Audit Log Note)</label>
              <textarea
                id="recommendation-removal-note"
                value={deletionNote}
                onChange={(e) => setDeletionNote(e.target.value)}
                placeholder="e.g., Inappropriate language, false claims, policy violation..."
                className="input min-h-[80px] text-sm"
              />
            </div>
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" className="w-full sm:w-auto" onClick={() => setSelectedRecToDelete(null)}>
                Cancel
              </Button>
              <Button variant="primary" className="w-full bg-red-600 hover:bg-red-700 sm:w-auto" onClick={handleConfirmDeleteRec}>
                Confirm Removal
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </DashboardLayout>
  );
}
