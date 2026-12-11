'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/Button';
import { Input, Textarea, Select } from '@/components/ui/Input';
import { SkillSelector } from '@/components/profile/SkillSelector';
import { ProgressBar } from '@/components/ui';
import {
  Check,
  Eye,
  EyeOff,
  Trash2,
  Star,
  Building,
} from 'lucide-react';
import type { SkillLevel, RecommendationApprovalStatus, StudentRecommendation, EmployerContactRequest } from '@/types';
import { useSkillCatalogue } from '@/components/profile/useSkillCatalogue';
import { fetchProfileIdentities } from '@/services/dataService';
import { uploadUserAvatar, removeUserAvatar } from '@/services/avatarService';
import { ProfilePictureUpload } from '@/components/profile/ProfilePictureUpload';
import {
  fetchRecommendationsForStudent,
  updateStudentApproval,
} from '@/services/recommendationService';
import {
  closeContactRequest,
  getEmployerContactRequestsForLearner,
  replyToContactRequest,
} from '@/services/contactRequestService';
import { deleteOwnAccount } from '@/services/accountService';
import { DeleteAccountDialog } from '@/components/account/DeleteAccountDialog';
import { notifyLearnerProfileSaved } from '@/hooks/useLearnerMentorRecommendations';
import { createClient } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/network';

const steps = ['Basic Info', 'Skills & Interests', 'Skill Levels', 'Learning Goal', 'Preferences'];
const validSkillLevels: SkillLevel[] = ['beginner', 'intermediate', 'advanced', 'expert'];

export function LearnerProfilePage() {
  const { user, logout } = useAuth();
  const { show } = useToast();
  const router = useRouter();

  const [step, setStep] = useState(0);
  const [saved, setSaved] = useState(false);
  const [hasCompletedProfile, setHasCompletedProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const profileSavePending = useRef(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const replyAttempts = useRef(new Map<string, { text: string; operationId: string }>());

  const [identities, setIdentities] = useState(new Map<string, { name: string; avatar?: string }>());
  const skills = useSkillCatalogue();

  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [education, setEducation] = useState('');
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([]);
  const [skillLevels, setSkillLevels] = useState<Record<string, SkillLevel>>({});
  const [learningGoal, setLearningGoal] = useState('');
  const [targetTimeframe, setTargetTimeframe] = useState('');
  const [availableHours, setAvailableHours] = useState(0);
  const [employerVisibility, setEmployerVisibility] = useState<boolean>(
    false
  );

  const [recommendations, setRecommendations] = useState<StudentRecommendation[]>([]);
  const [contactRequests, setContactRequests] = useState<EmployerContactRequest[]>([]);
  const [profileState, setProfileState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [savingVisibility, setSavingVisibility] = useState(false);
  const [savingRecommendationDecision, setSavingRecommendationDecision] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const load = async () => {
      const supabase = createClient();
      const [{ data: lpData, error: profileError }, recs, reqs] = await Promise.all([
        supabase.from('learner_profiles').select('*').eq('user_id', user.id).maybeSingle(),
        fetchRecommendationsForStudent(user.id),
        getEmployerContactRequestsForLearner(user.id),
      ]);

      if (profileError) throw new Error(profileError.message);
      const names = await fetchProfileIdentities(recs.map((r) => r.mentorId));
      if (!active) return;
      setIdentities(names);
      setHasCompletedProfile(lpData?.profile_complete === true);

      if (lpData) {
        if (lpData.bio) setBio(lpData.bio);
        if (lpData.location) setLocation(lpData.location);
        if (lpData.education) setEducation(lpData.education);
        if (lpData.learning_goal) setLearningGoal(lpData.learning_goal);
        if (lpData.target_timeframe) setTargetTimeframe(lpData.target_timeframe);
        if (lpData.available_hours_per_week) setAvailableHours(lpData.available_hours_per_week);
        if (Array.isArray(lpData.skill_ids)) setSelectedSkillIds(lpData.skill_ids);
        if (lpData.skill_levels) setSkillLevels(lpData.skill_levels);
        if (typeof lpData.employer_visibility === 'boolean') setEmployerVisibility(lpData.employer_visibility);
      }

      setRecommendations(recs);
      setContactRequests(reqs);
      setProfileState('ready');
    };

    void load().catch(() => { if (active) setProfileState('error'); });
    return () => {
      active = false;
    };
  }, [user, show]);

  if (!user) return null;
  if (profileState !== 'ready') return <DashboardLayout><p role="status">
    {profileState === 'loading' ? 'Loading profile…' : 'Could not load your profile. Please refresh to try again.'}
  </p></DashboardLayout>;

  const availableSkillIds = selectedSkillIds.filter((id) => skills.some((skill) => skill.id === id));
  const completedSteps = [
    Boolean(bio.trim() && location.trim()),
    availableSkillIds.length > 0,
    availableSkillIds.every((id) => validSkillLevels.includes(skillLevels[id])),
    Boolean(learningGoal.trim()),
  ];

  const handleSave = async () => {
    if (profileSavePending.current) return;
    const incompleteStep = completedSteps.indexOf(false);
    if (incompleteStep !== -1) {
      setStep(incompleteStep);
      show('Complete the required profile information before saving.', 'error');
      return;
    }

    profileSavePending.current = true;
    setSavingProfile(true);
    const fallback = 'Could not save your learner profile.';
    try {
      const { error } = await createClient()
        .from('learner_profiles')
        .upsert({
          user_id: user.id,
          bio,
          location,
          education,
          learning_goal: learningGoal,
          target_timeframe: targetTimeframe,
          available_hours_per_week: availableHours,
          skill_ids: availableSkillIds,
          skill_levels: Object.fromEntries(availableSkillIds.map((id) => [id, skillLevels[id]])),
          profile_complete: true,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id' }).select('user_id').single();
      if (error) throw new Error(getErrorMessage(error, fallback));
      notifyLearnerProfileSaved(user.id);
      setSaved(true);
      setHasCompletedProfile(true);
      show('Profile saved successfully.', 'success');
      if (!hasCompletedProfile) {
        router.push('/learner#recommended-mentors');
      } else {
        setTimeout(() => setSaved(false), 2000);
      }
    } catch (error) {
      show(getErrorMessage(error, fallback), 'error');
    } finally {
      profileSavePending.current = false;
      setSavingProfile(false);
    }
  };

  const handleToggleVisibility = async () => {
    if (savingVisibility || savingRecommendationDecision) return;
    setSavingVisibility(true);
    const nextVal = !employerVisibility;
    const { error } = await createClient().from('learner_profiles')
      .upsert({ user_id: user.id, employer_visibility: nextVal }, { onConflict: 'user_id' }).select('user_id').single();
    setSavingVisibility(false);
    if (error) { show(getErrorMessage(error, 'Could not update profile visibility. Save your profile first.'), 'error'); return; }
    setEmployerVisibility(nextVal);
    show(
      nextVal
        ? 'Public visibility enabled. A completed profile and an accepted recommendation are required for listing.'
        : 'Your profile has been made private and removed from employer search.',
      'info'
    );
  };

  const handleRecommendationDecision = async (
    recId: string,
    status: Exclude<RecommendationApprovalStatus, 'pending'>,
    allowEmployerDiscovery = false,
  ) => {
    const rec = recommendations.find((item) => item.id === recId);
    if (!rec || savingRecommendationDecision) return;
    setSavingRecommendationDecision(true);
    try {
      const saved = await updateStudentApproval(recId, status, rec.updatedAt, allowEmployerDiscovery);
      if (!saved) {
        const current = await fetchRecommendationsForStudent(user.id);
        const names = await fetchProfileIdentities(current.map((item) => item.mentorId));
        setIdentities(names);
        setRecommendations(current);
        show('This recommendation changed. Review the current recommendations before deciding.', 'info');
        return;
      }
      setRecommendations((items) => items.map((item) => item.id === saved.id ? saved : item));
      if (allowEmployerDiscovery) setEmployerVisibility(true);
      show(status === 'accepted' ? 'Recommendation accepted.' : 'Recommendation declined.', 'success');
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not record your decision.', 'error');
    } finally {
      setSavingRecommendationDecision(false);
    }
  };

  const handleDeleteAccount = async () => {
    await deleteOwnAccount();
    await logout();
    router.push('/');
  };

  const progressValue = ((step + 1) / steps.length) * 100;

  return (
    <DashboardLayout>
      <PageHeader
        title="My Profile & Settings"
        description="Manage your learning profile, mentor recommendations, employer visibility, and account settings."
      />

      <div className="max-w-2xl space-y-8">
        {/* Step indicator */}
        <div className="mb-2">
          <div className="flex items-center justify-between mb-3">
            {steps.map((s, idx) => (
              <div key={s} className="flex items-center flex-1 last:flex-none">
                <div className="flex flex-col items-center">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold transition-colors ${
                      idx < step
                        ? 'bg-brand text-white'
                        : idx === step
                        ? 'bg-brand text-white'
                        : 'bg-ink-100 text-ink-400'
                    }`}
                  >
                    {idx < step ? <Check className="w-4 h-4" /> : idx + 1}
                  </div>
                  <span
                    className={`text-xs mt-1 hidden sm:block ${
                      idx === step ? 'text-ink font-medium' : 'text-ink-400'
                    }`}
                  >
                    {s}
                  </span>
                </div>
                {idx < steps.length - 1 && (
                  <div
                    className={`h-0.5 flex-1 mx-2 ${
                      idx < step ? 'bg-brand' : 'bg-ink-100'
                    }`}
                  />
                )}
              </div>
            ))}
          </div>
          <ProgressBar value={progressValue} />
        </div>

        {/* Profile Wizard Form */}
        <div className="card p-6">
          {step === 0 && (
            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-ink mb-2">Basic Information</h3>
              <div className="p-4 bg-ink-50 rounded-xl border border-ink-100">
                <label className="label mb-2">Profile Picture</label>
                <ProfilePictureUpload
                  currentAvatarUrl={user.avatar}
                  userName={user.name}
                  showSaveButton={true}
                  onSave={async (file) => {
                    const res = await uploadUserAvatar(user.id, file);
                    if (res.success) {
                      show('Profile picture updated successfully.', 'success');
                    } else {
                      show(res.error || 'Could not save your profile picture.', 'error');
                    }
                    return res;
                  }}
                  onRemove={async () => {
                    const res = await removeUserAvatar(user.id);
                    if (res.success) {
                      show('Profile picture removed.', 'info');
                    } else {
                      show(res.error || 'Could not remove your profile picture.', 'error');
                    }
                    return res;
                  }}
                />
              </div>
              <Textarea
                label="Bio"
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Tell mentors and employers about yourself, your passion, and background..."
              />
              <Input
                label="Location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Nairobi, Kenya"
              />
              <Input
                label="Education / Academic Background"
                value={education}
                onChange={(e) => setEducation(e.target.value)}
                placeholder="e.g. BSc Computer Science, University of Nairobi"
              />
            </div>
          )}

          {step === 1 && (
            <div>
              <h3 className="text-lg font-semibold text-ink mb-2">Skills & Interests</h3>
              <p className="text-sm text-ink-400 mb-4">
                Select the technical skills you are currently developing.
              </p>
              <SkillSelector
                skills={skills}
                selectedIds={availableSkillIds}
                selectedLevels={skillLevels}
                onChange={(ids, levels) => {
                  setSelectedSkillIds(ids);
                  setSkillLevels(levels);
                }}
              />
            </div>
          )}

          {step === 2 && (
            <div>
              <h3 className="text-lg font-semibold text-ink mb-2">Skill Levels</h3>
              <p className="text-sm text-ink-400 mb-4">
                Specify your current proficiency level for each chosen skill.
              </p>
              {availableSkillIds.length === 0 ? (
                <p className="text-sm text-ink-400">No skills selected. Go back and select skills first.</p>
              ) : (
                <div className="space-y-3">
                  {availableSkillIds.map((skillId) => {
                    const skill = skills.find((s) => s.id === skillId);
                    if (!skill) return null;
                    return (
                      <div
                        key={skillId}
                        className="flex items-center justify-between bg-ink-100 rounded-lg px-4 py-3 border border-ink-200"
                      >
                        <span className="text-sm font-medium text-ink">{skill.name}</span>
                        <Select
                          value={skillLevels[skillId] ?? 'beginner'}
                          onChange={(e) =>
                            setSkillLevels({
                              ...skillLevels,
                              [skillId]: e.target.value as SkillLevel,
                            })
                          }
                          className="w-40"
                        >
                          <option value="beginner">Beginner</option>
                          <option value="intermediate">Intermediate</option>
                          <option value="advanced">Advanced</option>
                          <option value="expert">Expert</option>
                        </Select>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-ink mb-2">Learning Goal & Career Aspiration</h3>
              <Input
                label="What role or goal are you working towards?"
                value={learningGoal}
                onChange={(e) => setLearningGoal(e.target.value)}
                placeholder="e.g. Become a Full-Stack Developer"
              />
              <Select
                label="Target timeframe"
                value={targetTimeframe}
                onChange={(e) => setTargetTimeframe(e.target.value)}
              >
                <option value="">Select a timeframe</option>
                <option value="1 month">1 month</option>
                <option value="3 months">3 months</option>
                <option value="6 months">6 months</option>
                <option value="1 year">1 year</option>
                <option value="No specific deadline">No specific deadline</option>
              </Select>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-ink mb-2">Availability & Preferences</h3>
              <Input
                label="Available study hours per week"
                type="number"
                min={0}
                max={60}
                value={availableHours}
                onChange={(e) => setAvailableHours(Number(e.target.value))}
              />
              <div className="bg-ink-100 rounded-lg p-4 space-y-1.5 border border-ink-200 text-sm">
                <p className="font-medium text-ink">Summary Preview</p>
                <p className="text-ink-400">Skills selected: {availableSkillIds.length}</p>
                <p className="text-ink-400">Target Goal: {learningGoal || 'Not set'}</p>
                <p className="text-ink-400">Timeframe: {targetTimeframe || 'Not specified'}</p>
                <p className="text-ink-400">Commitment: {availableHours} hrs/week</p>
              </div>
            </div>
          )}

          {/* Navigation Controls */}
          <div className="flex items-center justify-between mt-6 pt-6 border-t border-ink-100">
            <Button
              variant="secondary"
              onClick={() => setStep(Math.max(0, step - 1))}
              disabled={step === 0}
            >
              Previous
            </Button>
            {step < steps.length - 1 ? (
              <Button onClick={() => setStep(step + 1)} disabled={!completedSteps[step]}>
                Next
              </Button>
            ) : (
              <Button onClick={handleSave} disabled={savingProfile}>
                {saved ? (
                  <>
                    <Check className="w-4 h-4" /> Saved!
                  </>
                ) : (
                  'Complete & Save Profile'
                )}
              </Button>
            )}
          </div>
        </div>

        {/* Employer Visibility Setting */}
        <div className="card p-6 space-y-4 border border-ink-200">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-semibold text-ink">
                  Allow Employers to Discover My Profile
                </h3>
                {employerVisibility ? (
                  <span className="badge bg-emerald-950 text-emerald-300 border border-emerald-800 text-xs">
                    Discovery Allowed
                  </span>
                ) : (
                  <span className="badge bg-ink-100 text-ink-400 text-xs">Private</span>
                )}
              </div>
              <p className="text-sm text-ink-400 mt-1 max-w-xl">
                Find Talents can show your name, photo, bio, location, education, learning goal, skills,
                and approved mentor endorsements. Your email and phone stay private.
              </p>
            </div>

            <button
              type="button"
              onClick={handleToggleVisibility}
              disabled={savingVisibility || savingRecommendationDecision}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                employerVisibility ? 'bg-brand' : 'bg-ink-200'
              }`}
              role="switch"
              aria-checked={employerVisibility}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                  employerVisibility ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="p-3 rounded-lg bg-ink-100 text-xs text-ink-400 flex items-center gap-2">
            {employerVisibility ? (
              <>
                <Eye className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Your completed profile can appear at <strong>/talent</strong> when you accept a recommendation from an approved mentor.
                </span>
              </>
            ) : (
              <>
                <EyeOff className="w-4 h-4 text-ink-300 shrink-0" />
                <span>
                  Your profile is currently private. You will not appear in the employer talent directory.
                </span>
              </>
            )}
          </div>
        </div>

        {/* Mentor Recommendations Section */}
        <div id="recommendations" className="card p-6 space-y-4 border border-ink-200">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold text-ink">Mentor Recommendations</h3>
              <p className="text-sm text-ink-400 mt-0.5">
                Review each endorsement before it can appear in Find Talents. When you accept a
                recommendation, you can allow employers to discover your completed profile and accepted endorsements.
              </p>
            </div>
            <span className="badge bg-ink-100 text-ink-400">
              {recommendations.length} Received
            </span>
          </div>

          {recommendations.length === 0 ? (
            <div className="p-6 text-center bg-ink-100 rounded-lg text-ink-400 text-sm">
              <Star className="w-6 h-6 mx-auto mb-2 text-ink-300" />
              You haven&apos;t received any mentor recommendations yet. When a mentor you&apos;ve worked with
              submits one, you&apos;ll be able to review and approve it here.
            </div>
          ) : (
            <div className="space-y-4">
              {recommendations.map((rec) => {
                const mentor = identities.get(rec.mentorId);
                const isAccepted = rec.studentApprovalStatus === 'accepted';
                const isDeclined = rec.studentApprovalStatus === 'declined';
                return (
                  <div
                    key={rec.id}
                    className="p-4 rounded-xl bg-ink-100 border border-ink-200 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        {mentor?.avatar && (
                          <Image
                            src={mentor.avatar}
                            alt={mentor.name}
                            width={32}
                            height={32}
                            unoptimized
                            className="w-8 h-8 rounded-full"
                          />
                        )}
                        <div>
                          <p className="text-sm font-semibold text-ink">{mentor?.name ?? 'Mentor'}</p>
                          <p className="text-xs text-ink-400">
                            Submitted on {new Date(rec.createdAt).toLocaleDateString()}
                          </p>
                        </div>
                      </div>

                      <div>
                        {isAccepted && (
                          <span className="badge bg-emerald-950 text-emerald-300 border border-emerald-800 text-xs">
                            Approved for Public Display
                          </span>
                        )}
                        {isDeclined && (
                          <span className="badge bg-ink-200 text-ink-400 text-xs">
                            Declined
                          </span>
                        )}
                        {rec.studentApprovalStatus === 'pending' && (
                          <span className="badge bg-amber-950 text-amber-300 border border-amber-800 text-xs">
                            Pending Your Approval
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-sm text-ink-400 italic">&quot;{rec.recommendation}&quot;</p>

                    {rec.strengths.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        <span className="text-xs text-ink-400 mr-1">Strengths:</span>
                        {rec.strengths.map((s: string) => (
                          <span key={s} className="badge bg-ink-200 text-ink-400 text-xs">
                            {s}
                          </span>
                        ))}
                      </div>
                    )}
                    {rec.careerAreas.length > 0 && (
                      <p className="text-xs text-ink-400">Career areas · {rec.careerAreas.join(', ')}</p>
                    )}
                    {rec.technicalSkills.length > 0 && (
                      <p className="text-xs text-ink-400">Technical skills · {rec.technicalSkills.join(', ')}</p>
                    )}
                    {rec.communicationAssessment && (
                      <p className="text-sm text-ink-400"><strong>Communication</strong> {rec.communicationAssessment}</p>
                    )}
                    {rec.problemSolvingAssessment && (
                      <p className="text-sm text-ink-400"><strong>Problem solving</strong> {rec.problemSolvingAssessment}</p>
                    )}
                    {rec.achievements.length > 0 && (
                      <p className="text-xs text-ink-400">Achievements · {rec.achievements.join(', ')}</p>
                    )}

                    <div className="flex flex-wrap gap-2 pt-2 border-t border-ink-200">
                      {!employerVisibility && (
                        <Button
                          size="sm"
                          disabled={savingRecommendationDecision || savingVisibility}
                          onClick={() => handleRecommendationDecision(rec.id, 'accepted', true)}
                        >
                          {isAccepted ? 'Allow Employer Discovery' : 'Accept and Allow Employer Discovery'}
                        </Button>
                      )}
                      {!isAccepted ? (
                        <Button
                          size="sm"
                          variant={employerVisibility ? undefined : 'secondary'}
                          disabled={savingRecommendationDecision}
                          onClick={() => handleRecommendationDecision(rec.id, 'accepted')}
                        >
                          {employerVisibility ? 'Accept for Public Display' : 'Accept Recommendation Only'}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={savingRecommendationDecision}
                          onClick={() => handleRecommendationDecision(rec.id, 'declined')}
                        >
                          Withdraw Public Permission
                        </Button>
                      )}
                      {!isDeclined && !isAccepted && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={savingRecommendationDecision}
                          onClick={() => handleRecommendationDecision(rec.id, 'declined')}
                        >
                          Decline
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Employer Inquiries / Contact Requests */}
        {contactRequests.length > 0 && (
          <div id="inquiries" className="card p-6 space-y-4 border border-ink-200">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold text-ink">Employer Inquiries</h3>
                <p className="text-sm text-ink-400 mt-0.5">
                  Messages received from employers who discovered your recommended talent profile.
                </p>
              </div>
              <span className="badge bg-brand-900 text-brand-200">
                {contactRequests.length} Received
              </span>
            </div>

            <div className="space-y-3">
              {contactRequests.map((req) => (
                <div key={req.id} className="p-4 rounded-xl bg-ink-100 border border-ink-200 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink flex items-center gap-1.5">
                        <Building className="w-3.5 h-3.5 text-brand" /> {req.companyName}
                        {req.employerRole ? <span className="text-xs font-normal text-ink-400">• {req.employerRole}</span> : null}
                      </p>
                      <p className="text-xs text-ink-400 mt-0.5">
                        From: {req.employerName} ({req.employerEmail}) • {new Date(req.createdAt).toLocaleString()}
                      </p>
                      {req.reason && (
                        <p className="text-xs text-brand mt-0.5">Reason: {req.reason}</p>
                      )}
                    </div>
                    <span className="badge bg-ink-200 text-ink-400 text-xs uppercase">{req.status}</span>
                  </div>

                  <p className="text-sm text-ink-400 bg-ink-50/50 p-2.5 rounded-lg border border-ink-200">
                    &quot;{req.message}&quot;
                  </p>

                  {req.learnerReply && (
                    <div className="p-2.5 rounded-lg bg-brand-50/20 border border-brand/30 text-xs text-ink-400">
                      <span className="font-semibold text-ink">Your reply:</span> {req.learnerReply}
                    </div>
                  )}

                  {replyingToId === req.id ? (
                    <div className="space-y-2 pt-1">
                      <textarea
                        className="input min-h-20 text-sm"
                        placeholder={`Write a reply to ${req.employerName}...`}
                        value={replyDraft}
                        onChange={(e) => setReplyDraft(e.target.value)}
                        disabled={sendingReply}
                        maxLength={5000}
                      />
                      {!req.senderUserId && <p className="text-xs text-ink-400">Use the sender’s email address to contact a guest.</p>}
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          disabled={sendingReply || !replyDraft.trim()}
                          onClick={async () => {
                            const text = replyDraft.trim();
                            const previousAttempt = replyAttempts.current.get(req.id);
                            const attempt = previousAttempt?.text === text
                              ? previousAttempt
                              : { text, operationId: crypto.randomUUID() };
                            replyAttempts.current.set(req.id, attempt);
                            setSendingReply(true);
                            try {
                              const updated = await replyToContactRequest(req.id, text, attempt.operationId);
                              replyAttempts.current.delete(req.id);
                              setContactRequests((prev) => prev.map((item) => (item.id === req.id ? updated : item)));
                              setReplyingToId(null);
                              setReplyDraft('');
                              show(updated.conversationId ? 'Reply sent.' : 'Reply saved.', 'success');
                            } catch (err) {
                              show(err instanceof Error ? err.message : 'Failed to send reply.', 'error');
                            } finally {
                              setSendingReply(false);
                            }
                          }}
                        >
                          {sendingReply ? 'Saving…' : req.senderUserId ? 'Send Reply' : 'Save Reply'}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={sendingReply}
                          onClick={() => {
                            setReplyingToId(null);
                            setReplyDraft('');
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {req.status !== 'closed' && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setReplyingToId(req.id);
                            setReplyDraft('');
                          }}
                        >
                          Reply / Contact Back
                        </Button>
                      )}
                      <a
                        href={`mailto:${encodeURIComponent(req.employerEmail)}?subject=${encodeURIComponent(`Re: ${req.companyName} Opportunity via SkillSphere`)}`}
                        className="inline-flex items-center px-3 py-1.5 rounded-lg border border-ink-200 text-xs font-medium text-ink-500 hover:text-ink hover:border-ink-300"
                      >
                        Email {req.employerName.split(' ')[0]}
                      </a>
                      {req.status !== 'closed' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            try {
                              const updated = await closeContactRequest(req.id);
                              setContactRequests((prev) => prev.map((item) => (item.id === req.id ? updated : item)));
                              show('Inquiry marked closed.', 'info');
                            } catch (err) {
                              show(err instanceof Error ? err.message : 'Could not update status.', 'error');
                            }
                          }}
                        >
                          Close
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Danger Zone */}
        <div className="card p-6 border border-red-800 bg-red-950/10 space-y-4">
          <div>
            <h3 className="text-lg font-semibold text-red-400">Danger Zone</h3>
            <p className="text-sm text-ink-400 mt-1">
              If you no longer wish to use SkillSphere, you can delete your account and associated
              personal information. This action cannot be undone.
            </p>
          </div>

          <Button
            className="!bg-red-600 hover:!bg-red-700 !text-white !border-0"
            size="sm"
            onClick={() => setShowDeleteModal(true)}
          >
            <Trash2 className="w-4 h-4" /> Delete Your Account
          </Button>
        </div>
      </div>

      {/* Confirmation Dialog */}
      <DeleteAccountDialog
        open={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        onConfirm={handleDeleteAccount}
        userName={user.name}
      />
    </DashboardLayout>
  );
}
