'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/context/AuthContext';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import {
  Search,
  Users,
  Star,
  CheckCircle2,
  PenLine,
  Trash2,
  AlertCircle,
  Target,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getErrorMessage, handleRealtimeStatus } from '@/lib/network';
import {
  fetchRecommendationsForMentor,
  createRecommendation,
  updateRecommendation,
  withdrawRecommendation,
} from '@/services/recommendationService';
import type { StudentRecommendation, Skill, LearnerProfile } from '@/types';
import { useToast } from '@/context/ToastContext';

// ─── Types ───────────────────────────────────────────────────────────────────

interface MentoredStudent {
  userId: string;
  name: string;
  avatar: string | null;
  profile: Pick<LearnerProfile, 'bio' | 'location' | 'learningGoal' | 'skillLevels' | 'profileComplete' | 'employerVisibility'>;
  skills: Skill[];
  completedSessionsCount: number;
  hasRecommendation: boolean;
  existingRec: StudentRecommendation | undefined;
}

function getDiscoveryStatus(
  recommendation: StudentRecommendation,
  student?: MentoredStudent,
): { label: string; variant: 'green' | 'amber' | 'gray' | 'red' } {
  if (recommendation.adminAction === 'hidden') return { label: 'Hidden by admin', variant: 'red' };
  if (recommendation.studentApprovalStatus === 'pending') return { label: 'Awaiting learner consent', variant: 'amber' };
  if (recommendation.studentApprovalStatus === 'declined') return { label: 'Declined by learner', variant: 'gray' };
  if (!student) return { label: 'Eligibility unavailable', variant: 'gray' };
  if (!student.profile.profileComplete) return { label: 'Profile incomplete', variant: 'amber' };
  if (!student.profile.employerVisibility) return { label: 'Learner opted out', variant: 'gray' };
  return { label: 'Discoverable on Find Talents', variant: 'green' };
}

// ─── Constants ───────────────────────────────────────────────────────────────

const CAREER_AREAS = [
  'Frontend Developer',
  'Backend Developer',
  'Full-Stack Developer',
  'UI/UX Designer',
  'Data Analyst',
  'DevOps Engineer',
  'Mobile Developer',
  'Product Manager',
  'Software Engineer',
];

const STRENGTHS_OPTIONS = [
  'Problem solving',
  'Quick learner',
  'Attention to detail',
  'Communication',
  'Consistency',
  'Initiative',
  'Collaboration',
  'Time management',
  'Critical thinking',
  'Adaptability',
];

// ─── Supabase data loader ─────────────────────────────────────────────────────

async function fetchMentoredStudents(mentorId: string, recs: StudentRecommendation[]): Promise<MentoredStudent[]> {
  const supabase = createClient();

  // 1. Load all sessions where this mentor is involved (all statuses)
  const { data: sessions, error: sessErr } = await supabase
    .from('sessions')
    .select('learner_id, status')
    .eq('mentor_id', mentorId);

  if (sessErr) throw new Error(sessErr.message);
  if (!sessions?.length) return [];

  const learnerIds = [...new Set(sessions.map((s) => s.learner_id))];
  const [identities, details, catalogue] = await Promise.all([
    supabase.from('profiles').select('id,full_name,avatar_url').in('id', learnerIds),
    supabase.from('learner_profiles').select('user_id,bio,location,learning_goal,skill_ids,skill_levels,profile_complete,employer_visibility')
      .in('user_id', learnerIds),
    supabase.from('skills').select('id,name,category'),
  ]);
  const error = identities.error ?? details.error ?? catalogue.error;
  if (error) throw new Error(error.message);

  const detailsById = new Map((details.data ?? []).map((row) => [row.user_id, row]));
  return (identities.data ?? []).map((identity) => {
    const learner = detailsById.get(identity.id);
    const skills = (catalogue.data ?? []).filter((skill) =>
      Array.isArray(learner?.skill_ids) && learner.skill_ids.includes(skill.id));
    const skillLevels: LearnerProfile['skillLevels'] = {};
    for (const skill of skills) {
      const level = learner?.skill_levels?.[skill.id];
      if (level === 'beginner' || level === 'intermediate' || level === 'advanced' || level === 'expert') {
        skillLevels[skill.id] = level;
      }
    }
    // Recommendations are ordered newest first. Older endorsements remain in the submitted list.
    const existingRec = recs.find((rec) => rec.studentId === identity.id);
    return {
      userId: identity.id,
      name: identity.full_name || 'Learner',
      avatar: identity.avatar_url,
      profile: {
        bio: learner?.bio ?? '',
        location: learner?.location ?? '',
        learningGoal: learner?.learning_goal ?? '',
        skillLevels,
        profileComplete: learner?.profile_complete === true,
        employerVisibility: learner?.employer_visibility === true,
      },
      skills,
      completedSessionsCount: sessions.filter((s) => s.learner_id === identity.id && s.status === 'completed').length,
      hasRecommendation: Boolean(existingRec),
      existingRec,
    };
  });
}

// ─── RecommendationForm ───────────────────────────────────────────────────────

function RecommendationForm({
  student,
  existingRec,
  mentorId,
  onClose,
  onSaved,
}: {
  student: MentoredStudent;
  existingRec?: StudentRecommendation;
  mentorId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { show } = useToast();
  const [strengths, setStrengths] = useState<string[]>(existingRec?.strengths ?? []);
  const [technicalSkills, setTechnicalSkills] = useState<string[]>(
    existingRec?.technicalSkills ?? student.skills.map((s) => s.name)
  );
  const [techSkillInput, setTechSkillInput] = useState('');
  const [communication, setCommunication] = useState(existingRec?.communicationAssessment ?? '');
  const [problemSolving, setProblemSolving] = useState(existingRec?.problemSolvingAssessment ?? '');
  const [achievements, setAchievements] = useState<string[]>(existingRec?.achievements ?? []);
  const [achievementInput, setAchievementInput] = useState('');
  const [careerAreas, setCareerAreas] = useState<string[]>(
    existingRec?.careerAreas ?? (student.profile.learningGoal ? [student.profile.learningGoal] : [])
  );
  const careerOptions = [...new Set([...CAREER_AREAS, student.profile.learningGoal, ...careerAreas].filter(Boolean))];
  const [recommendation, setRecommendation] = useState(existingRec?.recommendation ?? '');
  const writtenRecommendation = recommendation.trim();
  const characterCount = [...writtenRecommendation].length;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggleStrength = (s: string) => {
    setStrengths((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const toggleCareer = (c: string) => {
    setCareerAreas((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  };

  const addTechSkill = () => {
    const val = techSkillInput.trim();
    if (val && !technicalSkills.includes(val)) {
      setTechnicalSkills((prev) => [...prev, val]);
      setTechSkillInput('');
    }
  };

  const addAchievement = () => {
    const val = achievementInput.trim();
    if (val && !achievements.includes(val)) {
      setAchievements((prev) => [...prev, val]);
      setAchievementInput('');
    }
  };

  const handleSave = async () => {
    if (characterCount < 40) {
      setError('Please provide a substantive recommendation (at least 40 characters).');
      return;
    }
    if (strengths.length === 0) {
      setError('Please select at least one professional strength.');
      return;
    }
    if (careerAreas.length === 0) {
      setError('Please select at least one suitable career area.');
      return;
    }

    setSaving(true);
    setError('');

    const payload = {
      strengths,
      technicalSkills,
      communicationAssessment: communication.trim(),
      problemSolvingAssessment: problemSolving.trim(),
      achievements,
      careerAreas,
      recommendation: writtenRecommendation,
    };

    try {
      const saved = existingRec
        ? await updateRecommendation(existingRec.id, mentorId, payload, existingRec.updatedAt)
        : await createRecommendation({ studentId: student.userId, ...payload });
      show(saved.studentApprovalStatus === 'pending'
        ? 'Recommendation submitted. The learner can approve it for Find Talents.'
        : 'Recommendation saved.', 'success');
      await onSaved();
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'Could not save the recommendation.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 p-3.5 rounded-lg bg-ink-100 border border-ink-200">
        <Avatar src={student.avatar ?? undefined} name={student.name} size="sm" />
        <div className="flex-1 min-w-0">
          <p className="break-words font-semibold text-ink text-sm">{student.name}</p>
          <p className="break-words text-xs text-ink-400">{student.profile.learningGoal || 'No goal specified'}</p>
        </div>
        <div className="text-right text-xs text-ink-400 shrink-0">
          <span>{new Date().toLocaleDateString()}</span>
        </div>
      </div>

      {/* Strengths */}
      <div>
        <label className="label">Professional Strengths</label>
        <div className="flex flex-wrap gap-1.5">
          {STRENGTHS_OPTIONS.map((s) => {
            const active = strengths.includes(s);
            return (
              <button
                key={s}
                type="button"
                onClick={() => toggleStrength(s)}
                className={`badge cursor-pointer transition-colors ${
                  active ? 'bg-brand text-white' : 'bg-ink-100 text-ink-400 hover:bg-ink-200'
                }`}
              >
                {s}
              </button>
            );
          })}
        </div>
      </div>

      {/* Technical skills */}
      <div>
        <label className="label">Demonstrated Technical Skills</label>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {technicalSkills.map((s) => (
            <span
              key={s}
              className="badge bg-brand-900 text-brand-200 cursor-pointer hover:bg-red-950 hover:text-red-400"
              onClick={() => setTechnicalSkills((prev) => prev.filter((x) => x !== s))}
              title="Click to remove"
            >
              {s} ×
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            className="input flex-1"
            placeholder="Add another skill..."
            value={techSkillInput}
            onChange={(e) => setTechSkillInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addTechSkill();
              }
            }}
          />
          <Button size="sm" variant="secondary" type="button" onClick={addTechSkill}>
            Add
          </Button>
        </div>
      </div>

      {/* Communication assessment */}
      <div>
        <label className="label">Communication &amp; Collaboration</label>
        <textarea
          className="input min-h-20"
          value={communication}
          onChange={(e) => setCommunication(e.target.value)}
          placeholder="Assess the student's communication, receptiveness to feedback, and collaborative demeanor..."
        />
      </div>

      {/* Problem solving assessment */}
      <div>
        <label className="label">Problem-Solving Ability</label>
        <textarea
          className="input min-h-20"
          value={problemSolving}
          onChange={(e) => setProblemSolving(e.target.value)}
          placeholder="Describe how the student approaches technical hurdles and architectural questions..."
        />
      </div>

      {/* Notable achievements */}
      <div>
        <label className="label">Notable Achievements &amp; Projects</label>
        <div className="space-y-1.5 mb-2">
          {achievements.map((a) => (
            <div key={a} className="flex items-center justify-between p-2 bg-ink-100 rounded-lg text-xs">
              <span className="text-ink">{a}</span>
              <button
                type="button"
                className="text-ink-400 hover:text-red-400"
                onClick={() => setAchievements((prev) => prev.filter((x) => x !== a))}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            className="input flex-1"
            placeholder="Add a milestone, project, or achievement..."
            value={achievementInput}
            onChange={(e) => setAchievementInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addAchievement();
              }
            }}
          />
          <Button size="sm" variant="secondary" type="button" onClick={addAchievement}>
            Add
          </Button>
        </div>
      </div>

      {/* Career Areas */}
      <div>
        <label className="label">Suitable Career Areas / Job Roles</label>
        <div className="flex flex-wrap gap-1.5">
          {careerOptions.map((c) => {
            const active = careerAreas.includes(c);
            return (
              <button
                key={c}
                type="button"
                onClick={() => toggleCareer(c)}
                className={`badge cursor-pointer transition-colors ${
                  active ? 'bg-brand text-white' : 'bg-ink-100 text-ink-400 hover:bg-ink-200'
                }`}
              >
                {c}
              </button>
            );
          })}
        </div>
      </div>

      {/* Written Recommendation */}
      <div>
        <label className="label">
          Written Mentor Recommendation <span className="text-ink-400 font-normal">(professional endorsement)</span>
        </label>
        <textarea
          className="input min-h-32"
          value={recommendation}
          onChange={(e) => setRecommendation(e.target.value)}
          placeholder="Throughout our mentorship, this student demonstrated strong problem-solving skills, consistency, and an excellent ability to apply newly learned concepts..."
        />
        <p className="text-xs text-ink-400 mt-1">{characterCount} characters</p>
      </div>

      {error && (
        <div className="flex items-center gap-2 text-sm text-red-400 p-3 bg-red-950/40 rounded-lg border border-red-800">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="flex gap-3 pt-2 border-t border-ink-100">
        <Button variant="secondary" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={handleSave} disabled={saving} className="flex-1">
          {saving ? 'Saving...' : existingRec ? 'Update Recommendation' : 'Submit for Publication'}
        </Button>
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function MentorStudentRecommendations() {
  const { user } = useAuth();
  const { show } = useToast();
  const [search, setSearch] = useState('');
  const [formStudent, setFormStudent] = useState<MentoredStudent | null>(null);
  const [activeTab, setActiveTab] = useState<'students' | 'submitted'>('students');
  const [students, setStudents] = useState<MentoredStudent[]>([]);
  const [myRecs, setMyRecs] = useState<StudentRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const requestVersion = useRef(0);
  const loadData = useCallback((signal?: AbortSignal) => {
    if (!user) return Promise.resolve();
    const version = ++requestVersion.current;
    const current = () => !signal?.aborted && version === requestVersion.current;
    return fetchRecommendationsForMentor(user.id)
      .then(async (recs) => ({ recs, learners: await fetchMentoredStudents(user.id, recs) }))
      .then(({ recs, learners }) => {
        if (!current()) return;
        setStudents(learners);
        setMyRecs(recs);
        setLoadError(null);
        setLoading(false);
      }, (error: unknown) => {
        if (!current()) return;
        setLoadError(getErrorMessage(error, 'Could not load student data.'));
        setLoading(false);
      });
  }, [user]);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  // Realtime subscription on sessions so new requests appear automatically
  useEffect(() => {
    if (!user) return;
    const supabase = createClient();
    const channel = supabase
      .channel('mentor-sessions-watch')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'sessions',
          filter: `mentor_id=eq.${user.id}`,
        },
        () => {
          void loadData();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'student_recommendations',
          filter: `mentor_id=eq.${user.id}`,
        },
        () => {
          void loadData();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'student_recommendations',
          filter: `mentor_id=eq.${user.id}`,
        },
        () => {
          void loadData();
        }
      )
      .subscribe(handleRealtimeStatus);

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user, loadData]);

  const filteredStudents = students.filter((s) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      s.name.toLowerCase().includes(q) ||
      s.profile.learningGoal.toLowerCase().includes(q) ||
      s.skills.some((sk) => sk.name.toLowerCase().includes(q))
    );
  });

  const handleWithdraw = async (recId: string) => {
    if (!user) return;
    try {
      await withdrawRecommendation(recId, user.id);
      show('Recommendation withdrawn.', 'info');
      await loadData();
    } catch (err) {
      show(err instanceof Error ? err.message : 'Withdrawal failed.', 'error');
    }
  };

  if (!user) return null;

  return (
    <DashboardLayout>
      <PageHeader
        title="Student Recommendations"
        description="Review learners who have requested your mentorship and endorse their professional capabilities for employer discovery."
      />

      {/* Tabs */}
      <div className="flex gap-2 mb-6 border-b border-ink-200">
        <button
          onClick={() => setActiveTab('students')}
          className={`px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === 'students'
              ? 'text-brand-800 border-b-2 border-brand-800 font-semibold'
              : 'text-ink-400 hover:text-ink'
          }`}
        >
          Learners Who Requested Mentorship ({students.length})
        </button>
        <button
          onClick={() => setActiveTab('submitted')}
          className={`px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === 'submitted'
              ? 'text-brand-800 border-b-2 border-brand-800 font-semibold'
              : 'text-ink-400 hover:text-ink'
          }`}
        >
          Submitted Recommendations ({myRecs.length})
        </button>
      </div>

      {/* Loading state */}
      {loading && (
        <div className="flex flex-col items-center justify-center py-20 gap-3">
          <Loader2 className="w-8 h-8 text-brand-800 animate-spin" />
          <p className="text-sm text-ink-400">Loading student data…</p>
        </div>
      )}

      {/* Error state */}
      {!loading && loadError && (
        <div className="card p-8 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-red-400 mx-auto" />
          <p className="text-sm text-red-400">{loadError}</p>
          <Button size="sm" variant="secondary" onClick={() => void loadData()}>
            <RefreshCw className="w-4 h-4" /> Retry
          </Button>
        </div>
      )}

      {/* Students tab */}
      {!loading && !loadError && activeTab === 'students' && (
        <div className="space-y-6">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-300" />
            <input
              className="input pl-10 w-full"
              placeholder="Search by name, learning goal, or technical skills…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {filteredStudents.length === 0 ? (
            <div className="card p-12 text-center">
              <Users className="w-12 h-12 text-ink-300 mx-auto mb-3" />
              <p className="font-semibold text-ink mb-1">
                {students.length === 0 ? 'No learners yet' : 'No matching learners'}
              </p>
              <p className="text-sm text-ink-400 max-w-md mx-auto">
                {students.length === 0
                  ? 'Learners who send you a mentorship request will appear here automatically.'
                  : 'Try a different search term.'}
              </p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredStudents.map((s) => (
                <div key={s.userId} className="card p-5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-start gap-3 mb-3">
                      <Avatar src={s.avatar ?? undefined} name={s.name} />
                      <div className="flex-1 min-w-0">
                        <h3 className="break-words font-semibold text-ink">{s.name}</h3>
                        {s.profile.learningGoal && (
                          <p className="text-xs text-brand-800 break-words flex items-center gap-1 mt-0.5">
                            <Target className="w-3 h-3" /> {s.profile.learningGoal}
                          </p>
                        )}
                        {s.profile.location && (
                          <p className="text-xs text-ink-400 mt-0.5">{s.profile.location}</p>
                        )}
                      </div>
                    </div>

                    {s.hasRecommendation && (
                      <div className="mb-3">
                        <span className="badge bg-brand-900 text-brand-200 inline-flex items-center gap-1 text-xs">
                          <CheckCircle2 className="w-3 h-3" /> Recommendation Submitted
                        </span>
                      </div>
                    )}

                    {s.profile.bio && (
                      <p className="break-words whitespace-pre-line text-xs text-ink-400 mb-3">{s.profile.bio}</p>
                    )}

                    {/* Skills */}
                    {s.skills.length > 0 && (
                      <div className="mb-4">
                        <p className="text-xs font-medium text-ink-400 mb-1.5">Skills</p>
                        <div className="flex flex-wrap gap-1">
                          {s.skills.slice(0, 4).map((sk) => (
                            <span key={sk.id} className="badge bg-ink-100 text-ink-400 text-xs">
                              {sk.name}
                              {s.profile.skillLevels[sk.id] && (
                                <span className="opacity-70 ml-1">({s.profile.skillLevels[sk.id]})</span>
                              )}
                            </span>
                          ))}
                          {s.skills.length > 4 && (
                            <span className="badge bg-ink-100 text-ink-400 text-xs">
                              +{s.skills.length - 4}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Session count */}
                    {s.completedSessionsCount > 0 && (
                      <div className="p-2.5 rounded-lg bg-ink-100 text-xs text-ink-400 mb-4">
                        <span className="block font-semibold text-ink">{s.completedSessionsCount}</span>
                        <span>Completed session{s.completedSessionsCount !== 1 ? 's' : ''}</span>
                      </div>
                    )}
                  </div>

                  <Button
                    fullWidth
                    variant={s.hasRecommendation ? 'secondary' : 'primary'}
                    size="sm"
                    onClick={() => setFormStudent(s)}
                  >
                    <PenLine className="w-4 h-4" />
                    {s.hasRecommendation ? 'Edit Recommendation' : 'Recommend Student'}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Submitted recommendations tab */}
      {!loading && !loadError && activeTab === 'submitted' && (
        <div className="space-y-4">
          {myRecs.length === 0 ? (
            <div className="card p-12 text-center">
              <Star className="w-12 h-12 text-ink-300 mx-auto mb-3" />
              <p className="font-semibold text-ink mb-1">No recommendations submitted yet</p>
              <p className="text-sm text-ink-400">
                Switch to the &quot;Learners Who Requested Mentorship&quot; tab to write your first
                professional recommendation.
              </p>
            </div>
          ) : (
            myRecs.map((rec: StudentRecommendation) => {
              const studentObj = students.find((st) => st.userId === rec.studentId);
              const studentName = studentObj?.name ?? 'Student';
              const discoveryStatus = getDiscoveryStatus(rec, studentObj);
              return (
                <div key={rec.id} className="card p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-ink-100">
                    <div className="flex items-center gap-3">
                      <Avatar src={studentObj?.avatar ?? undefined} name={studentName} size="sm" />
                      <div>
                        <p className="font-semibold text-ink text-sm">{studentName}</p>
                        <p className="text-xs text-ink-400">
                          Submitted on {new Date(rec.createdAt).toLocaleDateString()}
                          {rec.updatedAt !== rec.createdAt && ' (edited)'}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={
                        rec.studentApprovalStatus === 'accepted' ? 'green'
                          : rec.studentApprovalStatus === 'pending' ? 'amber' : 'gray'
                      }>
                        {rec.studentApprovalStatus === 'accepted' ? 'Learner consent received'
                          : rec.studentApprovalStatus === 'pending' ? 'Pending learner review' : 'Declined by learner'}
                      </Badge>
                      <Badge variant={discoveryStatus.variant}>
                        {discoveryStatus.label}
                      </Badge>

                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          if (studentObj) {
                            setFormStudent({ ...studentObj, existingRec: rec, hasRecommendation: true });
                          }
                        }}
                        title="Edit recommendation"
                      >
                        <PenLine className="w-4 h-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleWithdraw(rec.id)}
                        title="Withdraw recommendation"
                        className="text-red-400 hover:text-red-300"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>

                  <p className="text-sm text-ink-400 italic">&quot;{rec.recommendation}&quot;</p>

                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {rec.careerAreas.map((area: string) => (
                      <span key={area} className="badge bg-brand-900 text-brand-200 text-xs">
                        {area}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Recommendation Form Modal */}
      <Modal
        open={formStudent !== null}
        onClose={() => setFormStudent(null)}
        title={formStudent?.hasRecommendation ? 'Edit Recommendation' : 'Recommend Student'}
        size="lg"
      >
        {formStudent && (
          <RecommendationForm
            student={formStudent}
            existingRec={formStudent.existingRec}
            mentorId={user.id}
            onClose={() => setFormStudent(null)}
            onSaved={loadData}
          />
        )}
      </Modal>
    </DashboardLayout>
  );
}
