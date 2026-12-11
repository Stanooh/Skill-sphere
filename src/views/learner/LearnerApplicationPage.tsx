"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  FileText,
  Globe2,
  Linkedin,
  Github,
  Search,
  Send,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import {
  DashboardLayout,
  PageHeader,
} from "@/components/layout/DashboardLayout";
import { Button } from "@/components/ui/Button";
import { useSkillCatalogue } from "@/components/profile/useSkillCatalogue";
import { CertificationEvidence } from "@/components/verification/CertificationEvidence";
import { CertificationUploadForm } from "@/components/verification/CertificationUploadForm";
import { MentorInterviewApplicantCard } from "@/components/verification/MentorInterviewApplicantCard";
import {
  isMentorCertificationEvidence,
  isValidMentorEvidenceUrl,
  MENTOR_EVIDENCE_REQUIRED,
} from "@/lib/mentorEvidence";
import { getErrorMessage } from "@/lib/network";
import type { MentorApplication, MentorCertification } from "@/types";
import {
  addMentorCertification,
  getMyApplication,
  getMyApplicationSkills,
  getOrCreateMentorApplicationDraft,
  createOrUpdateApplication,
  removeMentorCertification,
  submitApplication,
} from "@/services/mentorVerificationService";

export function LearnerApplicationPage() {
  const { user } = useAuth();
  const userId = user?.id;
  const { show } = useToast();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const pending = useRef(false);
  const evidenceSectionRef = useRef<HTMLElement | null>(null);
  const skillsSectionRef = useRef<HTMLElement | null>(null);
  const [application, setApplication] = useState<MentorApplication | null>(
    null,
  );

  const [headline, setHeadline] = useState("");
  const [biography, setBiography] = useState("");
  const [location, setLocation] = useState("");
  const [linkedIn, setLinkedIn] = useState("");
  const [github, setGithub] = useState("");
  const [portfolio, setPortfolio] = useState("");
  const [skillSearch, setSkillSearch] = useState("");
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const [skillError, setSkillError] = useState<string | null>(null);

  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([]);

  const availableSkills = useSkillCatalogue();

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const load = async () => {
      const app = await getMyApplication();
      if (!active) return;
      if (app) {
        setApplication(app);
        setHeadline(app.professionalHeadline);
        setBiography(app.biography);
        setLocation(app.location);
        setLinkedIn(app.linkedinUrl ?? "");
        setGithub(app.githubUrl ?? "");
        setPortfolio(app.portfolioUrl ?? "");

        if (app.status === "approved") {
          router.replace("/mentor");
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
        setLoadError(
          getErrorMessage(
            error,
            "Could not load your application. Please refresh to try again.",
          ),
        );
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [userId, router]);

  if (!userId) return null;

  if (loadError) {
    return (
      <DashboardLayout restricted>
        <p role="alert" className="text-sm text-red-600">
          {loadError}
        </p>
      </DashboardLayout>
    );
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

  const isEditable =
    !application ||
    application.status === "not_applied" ||
    application.status === "verification_failed";
  const certificates = application?.certifications ?? [];
  const hasEvidence =
    isValidMentorEvidenceUrl(github, "github.com") ||
    isValidMentorEvidenceUrl(linkedIn, "linkedin.com") ||
    isValidMentorEvidenceUrl(portfolio) ||
    certificates.some(isMentorCertificationEvidence);
  const linkedInInvalid = Boolean(
    linkedIn.trim() && !isValidMentorEvidenceUrl(linkedIn, "linkedin.com"),
  );
  const githubInvalid = Boolean(
    github.trim() && !isValidMentorEvidenceUrl(github, "github.com"),
  );
  const portfolioInvalid = Boolean(
    portfolio.trim() && !isValidMentorEvidenceUrl(portfolio),
  );
  const selectedSkills = availableSkills.filter((skill) =>
    selectedSkillIds.includes(skill.id),
  );
  const filteredSkills = availableSkills.filter((skill) =>
    skill.name.toLowerCase().includes(skillSearch.trim().toLowerCase()),
  );

  const saveProfessionalDetails = async () => {
    const draft = await createOrUpdateApplication(application?.id ?? null, {
      professionalHeadline: headline,
      biography,
      location,
      linkedinUrl: linkedIn,
      githubUrl: github,
      portfolioUrl: portfolio,
    });
    if (!draft) throw new Error("Please sign in to edit your application.");
    setApplication(draft);
    return draft;
  };

  const saveProfile = async () => {
    if (!isEditable || pending.current) return;
    pending.current = true;
    setWorking(true);
    const fallback = "Could not save your application. Please try again.";
    try {
      await saveProfessionalDetails();
      show("Professional details saved.", "success");
    } catch (error) {
      show(getErrorMessage(error, fallback), "error");
    } finally {
      pending.current = false;
      setWorking(false);
    }
  };

  const changeCertifications = async (
    change: (draft: MentorApplication) => Promise<MentorCertification[]>,
  ) => {
    if (!isEditable || pending.current) {
      throw new Error(
        "This application is unavailable for changes right now. Please try again.",
      );
    }
    pending.current = true;
    setWorking(true);
    try {
      const draft = application ?? (await getOrCreateMentorApplicationDraft());
      if (!application) setApplication(draft);
      const certifications = await change(draft);
      setApplication((current) =>
        current?.id === draft.id ? { ...current, certifications } : current,
      );
    } finally {
      pending.current = false;
      setWorking(false);
    }
  };

  const removeCertificate = async (certification: MentorCertification) => {
    try {
      await changeCertifications(async (draft) => {
        const result = await removeMentorCertification(draft.id, certification);
        if (result.cleanupError) show(result.cleanupError, "error");
        return result.certifications;
      });
    } catch (error) {
      show(
        getErrorMessage(error, "Could not remove the certification."),
        "error",
      );
    }
  };

  const toggleSkill = (skillId: string) => {
    setSkillError(null);
    setSelectedSkillIds((prev) =>
      prev.includes(skillId)
        ? prev.filter((id) => id !== skillId)
        : [...prev, skillId],
    );
  };

  const submit = async () => {
    if (!isEditable || pending.current) return;
    console.debug("[mentor-application] Submit button clicked.");
    const invalidUrls = [
      linkedInInvalid ? "LinkedIn" : null,
      githubInvalid ? "GitHub" : null,
      portfolioInvalid ? "portfolio" : null,
    ].filter((field): field is string => field !== null);
    const evidenceIssues: string[] = [];
    if (invalidUrls.length > 0) {
      evidenceIssues.push(
        `Correct or clear the invalid ${invalidUrls.join(", ")} URL${invalidUrls.length > 1 ? "s" : ""}.`,
      );
    }
    if (!hasEvidence) evidenceIssues.push(MENTOR_EVIDENCE_REQUIRED);

    const validationMessages = [...evidenceIssues];
    setEvidenceError(evidenceIssues.length > 0 ? evidenceIssues.join(" ") : null);
    if (selectedSkills.length === 0) {
      const message = "Please select at least one skill you can teach.";
      setSkillError(message);
      validationMessages.push(message);
    } else {
      setSkillError(null);
    }

    if (validationMessages.length > 0) {
      console.debug("[mentor-application] Required information validation failed.");
      show(
        `Please complete the following before submitting: ${validationMessages.join(" ")}`,
        "warning",
      );
      const firstIncompleteSection =
        evidenceIssues.length > 0
          ? evidenceSectionRef.current
          : skillsSectionRef.current;
      firstIncompleteSection?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      return;
    }

    console.debug("[mentor-application] Required information validation passed.");
    pending.current = true;
    setWorking(true);
    setSubmitting(true);
    const fallback = "Could not submit the application. Please try again.";
    let submittedApplication: MentorApplication | null = null;
    try {
      const draft = await saveProfessionalDetails();
      console.debug("[mentor-application] Professional verification details saved.");
      const result = await submitApplication(
        draft.id,
        selectedSkills.map(({ id, name }) => ({
          skillId: id,
          skillName: name,
        })),
      );
      if (!result.success) throw new Error(result.error || fallback);
      submittedApplication = result.application;
    } catch (error) {
      if (!submittedApplication) {
        show(getErrorMessage(error, fallback), "error");
        return;
      }
    } finally {
      if (!submittedApplication) pending.current = false;
      setWorking(false);
      setSubmitting(false);
    }

    if (!submittedApplication) return;
    setApplication(submittedApplication);
    show("Application submitted for review.", "success");
    try {
      console.debug("[mentor-application] Navigating to the restricted status route.");
      router.replace("/mentor");
    } catch (navigationError) {
      console.error("[mentor-application] Status navigation failed.", {
        name:
          navigationError instanceof Error
            ? navigationError.name
            : "UnknownError",
      });
      show(
        "Your application was submitted, but we could not open its status page. Refresh to check its status.",
        "warning",
      );
    }
  };

  return (
    <DashboardLayout restricted>
      <PageHeader
        title="Become a SkillSphere Mentor"
        description="Share your expertise, help others grow and become part of a community of skilled professionals."
      />

      <div className="mx-auto max-w-4xl space-y-6">
        <p className="max-w-3xl text-sm leading-relaxed text-ink-500">
          Complete your professional profile and provide at least one source
          that helps us verify your experience. You can include additional links
          and certifications to strengthen your application.
        </p>
        <div className="flex items-start gap-3 rounded-lg border border-brand-200 bg-brand-50/60 p-4 text-sm text-ink-600">
          <FileText
            className="mt-0.5 h-4 w-4 shrink-0 text-brand-800"
            aria-hidden="true"
          />
          <p>
            At least one verification source is required. You may provide your
            LinkedIn, GitHub, portfolio or a professional certificate. Adding
            multiple sources is encouraged but not mandatory.
          </p>
        </div>

        {/* Status banner */}
        {application && application.status !== "not_applied" && (
          <div
            className={`rounded-xl border p-4 ${
              application.status === "pending_verification"
                ? "border-amber-800 bg-amber-950/30"
                : application.status === "pending_admin_approval"
                  ? "border-brand-200 bg-brand-900/30"
                  : application.status === "verification_failed"
                    ? "border-red-800 bg-red-950/30"
                    : "border-ink-200 bg-ink-100"
            }`}
          >
            <p className="text-sm text-ink-400">
              <strong className="text-ink">Current status:</strong>{" "}
              {application.status
                .replace(/_/g, " ")
                .replace(/\b\w/g, (c) => c.toUpperCase())}
            </p>
            {application.rejectionReason && (
              <p className="text-sm text-red-300 mt-2">
                Reviewer feedback: {application.rejectionReason}
              </p>
            )}
          </div>
        )}

        {application && application.status !== "not_applied" && (
          <MentorInterviewApplicantCard applicationId={application.id} />
        )}

        <section className="card p-5 sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-800">
                Section 1
              </p>
              <h2 className="text-lg font-semibold text-ink">
                Professional Profile
              </h2>
              <p className="mt-1 text-sm text-ink-400">
                Tell us about your professional background.
              </p>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-500">
                Introduce yourself, highlight your experience and show potential
                learners what makes you qualified to teach.
              </p>
            </div>
            <FileText
              className="hidden h-6 w-6 shrink-0 text-brand-800 sm:block"
              aria-hidden="true"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="label sm:col-span-2">
              Professional Headline
              <input
                className="input mt-1.5"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                disabled={!isEditable}
                placeholder="e.g. Full-Stack Developer | React and Next.js Specialist"
              />
            </label>
            <label className="label sm:col-span-2">
              Professional Biography
              <textarea
                className="input mt-1.5 min-h-32"
                value={biography}
                onChange={(e) => setBiography(e.target.value)}
                disabled={!isEditable}
                placeholder="Describe your professional background, experience, areas of expertise and approach to mentoring."
              />
            </label>
            <label className="label">
              Location
              <input
                className="input mt-1.5"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                disabled={!isEditable}
                placeholder="e.g. Nairobi, Kenya"
              />
            </label>
          </div>
        </section>

        <section
          ref={evidenceSectionRef}
          className="card p-5 sm:p-6"
        >
          <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-800">
                Section 2
              </p>
              <h2 className="text-lg font-semibold text-ink">
                Professional Verification
              </h2>
              <p className="mt-1 text-sm text-ink-400">
                Showcase your professional experience.
              </p>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-500">
                Provide at least one verification source. Add multiple links or
                certifications if you want to give reviewers a fuller picture.
              </p>
            </div>
            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${hasEvidence ? "bg-emerald-50 text-emerald-800" : "bg-ink-100 text-ink-500"}`}
            >
              {hasEvidence && (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              )}
              {hasEvidence ? "Verification added" : "One source required"}
            </div>
          </div>

          <div className="space-y-5">
            <label className="label block">
              <span className="flex items-center gap-2">
                <Linkedin
                  className="h-4 w-4 text-brand-800"
                  aria-hidden="true"
                />{" "}
                LinkedIn Profile{" "}
                <span className="font-normal text-ink-400">Optional</span>
              </span>
              <input
                type="url"
                className={`input mt-1.5 ${linkedInInvalid ? "border-red-500" : ""}`}
                value={linkedIn}
                onChange={(e) => {
                  setLinkedIn(e.target.value);
                  setEvidenceError(null);
                }}
                disabled={!isEditable}
                placeholder="https://www.linkedin.com/in/your-profile"
                aria-invalid={linkedInInvalid}
              />
              <span className="mt-1 block text-xs font-normal text-ink-400">
                Share your professional experience, qualifications and career
                history.
              </span>
              {linkedInInvalid && (
                <span className="mt-1 block text-xs font-medium text-red-600">
                  Enter a valid LinkedIn profile URL.
                </span>
              )}
            </label>
            <label className="label block">
              <span className="flex items-center gap-2">
                <Github className="h-4 w-4 text-ink-600" aria-hidden="true" />{" "}
                GitHub Profile{" "}
                <span className="font-normal text-ink-400">Optional</span>
              </span>
              <input
                type="url"
                className={`input mt-1.5 ${githubInvalid ? "border-red-500" : ""}`}
                value={github}
                onChange={(e) => {
                  setGithub(e.target.value);
                  setEvidenceError(null);
                }}
                disabled={!isEditable}
                placeholder="https://github.com/your-username"
                aria-invalid={githubInvalid}
              />
              <span className="mt-1 block text-xs font-normal text-ink-400">
                Showcase your repositories, contributions and technical
                projects.
              </span>
              {githubInvalid && (
                <span className="mt-1 block text-xs font-medium text-red-600">
                  Enter a valid GitHub profile URL.
                </span>
              )}
            </label>
            <label className="label block">
              <span className="flex items-center gap-2">
                <Globe2 className="h-4 w-4 text-brand-800" aria-hidden="true" />{" "}
                Portfolio or Personal Website{" "}
                <span className="font-normal text-ink-400">Optional</span>
              </span>
              <input
                type="url"
                className={`input mt-1.5 ${portfolioInvalid ? "border-red-500" : ""}`}
                value={portfolio}
                onChange={(e) => {
                  setPortfolio(e.target.value);
                  setEvidenceError(null);
                }}
                disabled={!isEditable}
                placeholder="https://yourportfolio.com"
                aria-invalid={portfolioInvalid}
              />
              <span className="mt-1 block text-xs font-normal text-ink-400">
                Share projects, case studies, professional work or other
                relevant achievements.
              </span>
              {portfolioInvalid && (
                <span className="mt-1 block text-xs font-medium text-red-600">
                  Enter a valid website URL beginning with https:// or http://.
                </span>
              )}
            </label>

            <div
              className="space-y-4 sm:col-span-2"
              role="group"
              aria-labelledby="mentor-certification-heading"
              hidden={!isEditable && certificates.length === 0}
            >
              <h3
                id="mentor-certification-heading"
                className="font-semibold text-ink"
              >
                Professional Certification{" "}
                <span className="text-sm font-normal text-ink-400">
                  Optional
                </span>
              </h3>
              <p className="text-sm text-ink-400">
                Upload a certificate with its name and issuing institution.
                Verification URL and Credential ID are optional.
              </p>
              {isEditable && (
                <CertificationUploadForm
                  disabled={working}
                  onUpload={(id, fields, file, onStage) =>
                    changeCertifications((draft) =>
                      addMentorCertification(draft, id, fields, file, onStage),
                    )
                  }
                />
              )}
              {certificates.map((certification) => (
                <CertificationEvidence
                  key={certification.id}
                  certification={certification}
                >
                  {isEditable && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={working}
                      onClick={() => void removeCertificate(certification)}
                    >
                      Remove certification
                    </Button>
                  )}
                </CertificationEvidence>
              ))}
            </div>
          </div>
          {evidenceError && (
            <p role="alert" className="mt-4 text-sm font-medium text-red-600">
              {evidenceError}
            </p>
          )}
        </section>

        {isEditable && (
          <section
            ref={skillsSectionRef}
            className="card p-5 sm:p-6"
          >
            <div className="mb-5">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-800">
                Section 3
              </p>
              <h2 className="text-lg font-semibold text-ink">
                Skills You Can Teach
              </h2>
              <p className="mt-1 text-sm text-ink-400">
                What can you help others learn?
              </p>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-500">
                Select the skills you have sufficient knowledge and experience
                to teach. These help us understand your expertise and connect
                you with relevant learners.
              </p>
            </div>

            <label className="relative block max-w-md">
              <span className="sr-only">Search skills</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400"
                aria-hidden="true"
              />
              <input
                className="input pl-9"
                value={skillSearch}
                onChange={(event) => setSkillSearch(event.target.value)}
                placeholder="Search skills"
              />
            </label>
            <p className="mt-3 text-sm font-medium text-ink-500">
              {selectedSkills.length} selected
            </p>
            {selectedSkills.length > 0 && (
              <ul
                className="mt-2 flex flex-wrap gap-2"
                aria-label="Selected skills"
              >
                {selectedSkills.map((skill) => (
                  <li key={skill.id}>
                    <button
                      type="button"
                      onClick={() => toggleSkill(skill.id)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-3 text-sm text-brand-900 hover:bg-brand-100"
                    >
                      {skill.name}
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="sr-only">Remove {skill.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
              {filteredSkills.map((skill) => {
                const selected = selectedSkillIds.includes(skill.id);
                return (
                  <label
                    key={skill.id}
                    className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm transition-colors ${selected ? "border-brand-300 bg-brand-50 text-brand-900" : "border-ink-200 bg-ink-50 text-ink-600 hover:border-brand-300"}`}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleSkill(skill.id)}
                      className="h-4 w-4 accent-brand"
                    />
                    {skill.name}
                  </label>
                );
              })}
            </div>
            {filteredSkills.length === 0 && (
              <p className="mt-3 text-sm text-ink-400">
                No skills match that search.
              </p>
            )}
            {skillError && (
              <p role="alert" className="mt-3 text-sm font-medium text-red-600">
                {skillError}
              </p>
            )}
          </section>
        )}

        {isEditable && (
          <section className="card p-5 sm:p-6">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-brand-800">
              Section 4
            </div>
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-ink">
                  Ready to become a SkillSphere Mentor?
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-500">
                  Your application will be reviewed by our administration team.
                  We will assess your professional background, verification
                  sources and selected teaching skills. Submitting an
                  application does not automatically grant mentor dashboard
                  access.
                </p>
              </div>
              <div className="flex flex-col-reverse gap-2 sm:min-w-64">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={saveProfile}
                  disabled={working}
                >
                  Save Professional Details
                </Button>
                <Button
                  type="button"
                  size="lg"
                  onClick={submit}
                  disabled={working}
                  loading={submitting}
                >
                  {!submitting && <Send className="h-4 w-4" />}
                  {submitting
                    ? "Submitting Application..."
                    : "Submit Application for Review"}
                </Button>
              </div>
            </div>
          </section>
        )}
      </div>
    </DashboardLayout>
  );
}
