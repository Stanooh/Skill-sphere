'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  FileText,
  Globe2,
  Linkedin,
  Github,
  Send,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/Button';
import { useSkillCatalogue } from '@/components/profile/useSkillCatalogue';
import { CertificationEvidence } from '@/components/verification/CertificationEvidence';
import { CertificationUploadForm } from '@/components/verification/CertificationUploadForm';
import { isMentorCertificationEvidence, isValidMentorEvidenceUrl, MENTOR_EVIDENCE_REQUIRED } from '@/lib/mentorEvidence';
import { getErrorMessage } from '@/lib/network';
import type { MentorApplication, MentorCertification } from '@/types';
import {
  addMentorCertification,
  getMyApplication,
  getMyApplicationSkills,
  createOrUpdateApplication,
  removeMentorCertification,
  submitApplication,
} from '@/services/mentorVerificationService';

export function LearnerApplicationPage() {
  const { user } = useAuth();
  const { show } = useToast();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const pending = useRef(false);
  const [application, setApplication] = useState<MentorApplication | null>(null);

  const [headline, setHeadline] = useState('');
  const [biography, setBiography] = useState('');
  const [location, setLocation] = useState('');
  const [linkedIn, setLinkedIn] = useState('');
  const [github, setGithub] = useState('');
  const [portfolio, setPortfolio] = useState('');

  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([]);

  const availableSkills = useSkillCatalogue();

  useEffect(() => {
    if (!user) return;
    let active = true;
    const load = async () => {
      const app = await getMyApplication();
      if (!active) return;
      if (app) {
        setApplication(app);
        setHeadline(app.professionalHeadline);
        setBiography(app.biography);
        setLocation(app.location);
        setLinkedIn(app.linkedinUrl ?? '');
        setGithub(app.githubUrl ?? '');
        setPortfolio(app.portfolioUrl ?? '');

        if (app.status === 'approved') {
          router.replace('/mentor');
          return;
        }

        const skillData = await getMyApplicationSkills(app.id);
        if (!active) return;
        setSelectedSkillIds(skillData.map((s) => s.skillId));
      }
      setLoadError(null);
      setLoading(false);
    };
    void load().catch((error: unknown) => {
      if (active) {
        setLoadError(getErrorMessage(error, 'Could not load your application. Please refresh to try again.'));
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [user, router]);

  if (!user) return null;

  if (loadError) {
    return <DashboardLayout restricted><p role="alert" className="text-sm text-red-600">{loadError}</p></DashboardLayout>;
  }

  if (loading) {
    return (
      <DashboardLayout restricted>
        <div className="flex items-center justify-center py-20">
          <div className="w-8 h-8 border-2 border-brand border-t-transparent rounded-full animate-spin" />
        </div>
      </DashboardLayout>
    );
  }

  const isEditable = !application || application.status === 'not_applied' || application.status === 'verification_failed';
  const savedLinks = [
    [linkedIn, application?.linkedinUrl],
    [github, application?.githubUrl],
    [portfolio, application?.portfolioUrl],
  ];
  const hasSavedLink = savedLinks.some(([entered, saved]) =>
    entered?.trim() === saved?.trim() && isValidMentorEvidenceUrl(saved)
  );
  const certificates = application?.certifications ?? [];
  const hasEvidence = hasSavedLink || certificates.some(isMentorCertificationEvidence);
  const evidenceExplanation = [linkedIn, github, portfolio].some(isValidMentorEvidenceUrl)
    ? 'Save your professional details to include your link before submitting.'
    : MENTOR_EVIDENCE_REQUIRED;

  const saveProfile = async () => {
    if (pending.current) return;
    pending.current = true;
    setWorking(true);
    const fallback = 'Could not save your application. Please try again.';
    try {
      // A previous request may have saved the application before its response was lost.
      const existing = application ?? await getMyApplication();
      const app = await createOrUpdateApplication(existing?.id ?? null, {
        professionalHeadline: headline,
        biography,
        location,
        linkedinUrl: linkedIn,
        githubUrl: github,
        portfolioUrl: portfolio,
      });
      if (!app) throw new Error(fallback);
      setApplication(app);
      show(existing ? 'Profile details saved.' : 'Application created. Add the skills you want to teach below.', 'success');
    } catch (error) {
      show(getErrorMessage(error, fallback), 'error');
    } finally {
      pending.current = false;
      setWorking(false);
    }
  };

  const changeCertifications = async (change: (draft: MentorApplication) => Promise<MentorCertification[]>) => {
    if (!application || !isEditable || pending.current) {
      throw new Error('Save your professional details and wait for any current changes before updating certifications.');
    }
    pending.current = true;
    setWorking(true);
    try {
      const certifications = await change(application);
      setApplication((current) => current?.id === application.id ? { ...current, certifications } : current);
    } finally {
      pending.current = false;
      setWorking(false);
    }
  };

  const removeCertificate = async (certification: MentorCertification) => {
    try {
      await changeCertifications(async (draft) => {
        const result = await removeMentorCertification(draft.id, certification);
        if (result.cleanupError) show(result.cleanupError, 'error');
        return result.certifications;
      });
    } catch (error) {
      show(getErrorMessage(error, 'Could not remove the certification.'), 'error');
    }
  };

  const toggleSkill = (skillId: string) => {
    setSelectedSkillIds((prev) =>
      prev.includes(skillId) ? prev.filter((id) => id !== skillId) : [...prev, skillId]
    );
  };

  const submit = async () => {
    if (pending.current) return;
    if (!application) {
      show('Save your profile details first.', 'error');
      return;
    }
    if (!hasEvidence) {
      show(evidenceExplanation, 'error');
      return;
    }
    if (selectedSkillIds.length === 0) {
      show('Select at least one skill to teach.', 'error');
      return;
    }
    const selectedSkills = availableSkills
      .filter((skill) => selectedSkillIds.includes(skill.id))
      .map((skill) => ({ skillId: skill.id, skillName: skill.name }));
    pending.current = true;
    setWorking(true);
    const fallback = 'Could not submit the application. Please try again.';
    try {
      const result = await submitApplication(application.id, selectedSkills);
      if (!result.success) throw new Error(result.error || fallback);
      setApplication({ ...application, status: 'pending_verification' });
      show('Application submitted for review.', 'success');
    } catch (error) {
      show(getErrorMessage(error, fallback), 'error');
    } finally {
      pending.current = false;
      setWorking(false);
    }
  };

  return (
    <DashboardLayout restricted>
      <PageHeader
        title="Become a mentor"
        description="Submit your application for competency verification and admin approval."
      />

      <div className="max-w-4xl mx-auto space-y-6">
        {/* Status banner */}
        {application && application.status !== 'not_applied' && (
          <div className={`rounded-xl border p-4 ${
            application.status === 'pending_verification' ? 'border-amber-800 bg-amber-950/30' :
            application.status === 'pending_admin_approval' ? 'border-brand-200 bg-brand-900/30' :
            application.status === 'verification_failed' ? 'border-red-800 bg-red-950/30' :
            'border-ink-200 bg-ink-100'
          }`}>
            <p className="text-sm text-ink-400">
              <strong className="text-ink">Current status:</strong>{' '}
              {application.status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
            </p>
            {application.rejectionReason && (
              <p className="text-sm text-red-300 mt-2">Reviewer feedback: {application.rejectionReason}</p>
            )}
          </div>
        )}

        {/* Professional information */}
        <section className="card p-6">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-ink">Professional information</h2>
              <p className="mt-1 text-sm text-ink-400">Tell us about your professional background.</p>
            </div>
            <FileText className="h-6 w-6 text-brand-800" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="label sm:col-span-2">Professional headline
              <input className="input mt-1.5" value={headline} onChange={(e) => setHeadline(e.target.value)} disabled={!isEditable} placeholder="Senior Frontend Engineer" />
            </label>
            <label className="label sm:col-span-2">Biography and relevant experience
              <textarea className="input mt-1.5 min-h-28" value={biography} onChange={(e) => setBiography(e.target.value)} disabled={!isEditable} placeholder="Describe your experience and what makes you a great mentor..." />
            </label>
            <label className="label">Location
              <input className="input mt-1.5" value={location} onChange={(e) => setLocation(e.target.value)} disabled={!isEditable} placeholder="Nairobi, Kenya" />
            </label>
            <label className="label"><span className="flex items-center gap-1.5"><Linkedin className="h-3.5 w-3.5" /> LinkedIn</span>
              <input className="input mt-1.5" value={linkedIn} onChange={(e) => setLinkedIn(e.target.value)} disabled={!isEditable} placeholder="https://linkedin.com/in/..." />
            </label>
            <label className="label"><span className="flex items-center gap-1.5"><Github className="h-3.5 w-3.5" /> GitHub</span>
              <input className="input mt-1.5" value={github} onChange={(e) => setGithub(e.target.value)} disabled={!isEditable} placeholder="https://github.com/..." />
            </label>
            <label className="label sm:col-span-2"><span className="flex items-center gap-1.5"><Globe2 className="h-3.5 w-3.5" /> Portfolio or website</span>
              <input className="input mt-1.5" value={portfolio} onChange={(e) => setPortfolio(e.target.value)} disabled={!isEditable} placeholder="https://..." />
            </label>
          </div>
          {isEditable && (
            <Button className="mt-5" onClick={saveProfile} disabled={working}>Save professional details</Button>
          )}
        </section>

        <section className="card p-6 space-y-4">
          <h2 className="text-lg font-semibold text-ink">Certifications</h2>
          {certificates.map((certification) => (
            <CertificationEvidence key={certification.id} certification={certification}>
              {isEditable && (
                <Button type="button" variant="ghost" size="sm" disabled={working}
                  onClick={() => void removeCertificate(certification)}>
                  Remove certification
                </Button>
              )}
            </CertificationEvidence>
          ))}
          {isEditable && (application ? (
            <CertificationUploadForm disabled={working} onUpload={(id, fields, file) =>
              changeCertifications((draft) => addMentorCertification(draft, id, fields, file))
            } />
          ) : (
            <p className="text-sm text-ink-400">Save your professional details before uploading a certificate.</p>
          ))}
        </section>

        {/* Skill selection */}
        {isEditable && (
          <section className="card p-6">
            <div className="mb-5">
              <h2 className="text-lg font-semibold text-ink">Skills you can teach</h2>
              <p className="mt-1 text-sm text-ink-400">Select the languages, technologies, frameworks, and other skills you are qualified to teach.</p>
            </div>

            <div className="mb-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {availableSkills.map((skill) => (
                <label key={skill.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-ink-200 bg-ink-50 p-3 text-sm text-ink-600 hover:border-brand-300">
                  <input type="checkbox" checked={selectedSkillIds.includes(skill.id)} onChange={() => toggleSkill(skill.id)} className="h-4 w-4 accent-brand" />
                  {skill.name}
                </label>
              ))}
            </div>

          </section>
        )}

        {/* Submit */}
        {isEditable && (
          <section className="card p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-ink">Submit for review</h2>
                <p className="mt-1 text-sm text-ink-400">An administrator will review your professional information and selected skills.</p>
                {!hasEvidence && <p id="mentor-evidence-requirement" className="mt-2 text-sm text-ink-500">{evidenceExplanation}</p>}
              </div>
              <Button size="lg" onClick={submit} disabled={working || !application || !hasEvidence}
                aria-describedby={!hasEvidence ? 'mentor-evidence-requirement' : undefined}>
                <Send className="h-4 w-4" /> Submit application
              </Button>
            </div>
          </section>
        )}
      </div>
    </DashboardLayout>
  );
}
