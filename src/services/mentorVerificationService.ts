import { createClient } from '@/lib/supabase/client';
import { getErrorMessage, isNetworkError, NetworkError, reportNetworkError } from '@/lib/network';
import {
  isCertificateDocument,
  isValidMentorEvidenceUrl,
  MENTOR_EVIDENCE_REQUIRED,
} from '@/lib/mentorEvidence';
import type {
  MentorApplication,
  MentorApplicationEvidence,
  MentorApplicationSkill,
  MentorApplicationStatus,
  MentorApplicationWithDetails,
  MentorCertification,
  MentorCertificationDecision,
  MentorCertificationMimeType,
  MentorVerificationHistoryDB,
} from '@/types';
type DbApplication = {
  id: string;
  user_id: string;
  status: MentorApplicationStatus;
  professional_headline: string;
  biography: string;
  location: string;
  linkedin_url: string | null;
  github_url: string | null;
  portfolio_url: string | null;
  certifications?: MentorCertification[] | null;
  identity_verified: boolean;
  competency_verified: boolean;
  admin_approved: boolean;
  rejection_reason: string | null;
  submitted_at: string | null;
  approved_at: string | null;
  reviewed_by: string | null;
  created_at: string;
  updated_at: string;
};

type DbSkill = {
  id: string;
  application_id: string;
  skill_id: string;
  skill_name: string;
  evidence_data: MentorApplicationEvidence[];
  status: MentorApplicationSkill['status'];
  feedback: string | null;
  reviewed_at: string | null;
};

function reportError(operation: string, error: unknown): void {
  reportNetworkError(error);
  const diagnostic = (error ?? {}) as {
    name?: unknown;
    code?: unknown;
    status?: unknown;
  };
  console.error(`[mentor-verification] ${operation} failed`, {
    operation,
    errorName:
      typeof diagnostic.name === 'string' ? diagnostic.name : undefined,
    code: typeof diagnostic.code === 'string' ? diagnostic.code : undefined,
    status: typeof diagnostic.status === 'number' ? diagnostic.status : undefined,
  });
}

function getSubmissionErrorMessage(error: unknown, fallback: string): string {
  const message =
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
      ? error.message
      : '';

  if (message.includes('Add at least one valid GitHub, LinkedIn or portfolio URL')) {
    return MENTOR_EVIDENCE_REQUIRED;
  }
  if (message === 'Authentication required') {
    return 'Your session has expired. Please sign in again.';
  }
  if (message === 'Only mentor accounts can submit mentor applications') {
    return 'This account is not configured for mentor applications. Please contact support.';
  }
  if (message === 'At least one skill must be selected') {
    return 'Please select at least one skill you can teach.';
  }
  if (
    message === 'Selected skills contain invalid skill data' ||
    message === 'Selected skills contain duplicate skill IDs'
  ) {
    return 'Your selected skills could not be validated. Please review them and try again.';
  }
  if (message === 'Application not found or cannot be submitted') {
    return 'Your application is no longer editable. Refresh to see its current status.';
  }
  return getErrorMessage(error, fallback);
}

function mapApplication(row: DbApplication): MentorApplication {
  return {
    id: row.id,
    userId: row.user_id,
    status: row.status,
    professionalHeadline: row.professional_headline,
    biography: row.biography,
    location: row.location,
    linkedinUrl: row.linkedin_url ?? undefined,
    githubUrl: row.github_url ?? undefined,
    portfolioUrl: row.portfolio_url ?? undefined,
    certifications: row.certifications ?? [],
    identityVerified: row.identity_verified,
    competencyVerified: row.competency_verified,
    adminApproved: row.admin_approved,
    rejectionReason: row.rejection_reason ?? undefined,
    submittedAt: row.submitted_at ?? undefined,
    approvedAt: row.approved_at ?? undefined,
    reviewedBy: row.reviewed_by ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSkill(row: DbSkill): MentorApplicationSkill {
  return {
    id: row.id,
    applicationId: row.application_id,
    skillId: row.skill_id,
    skillName: row.skill_name,
    evidenceData: row.evidence_data ?? [],
    status: row.status,
    feedback: row.feedback ?? undefined,
    reviewedAt: row.reviewed_at ?? undefined,
  };
}

async function getAuthenticatedUserId(): Promise<string | null> {
  const supabase = createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    if (error) reportError('get authenticated user', error);
    return null;
  }
  return data.user.id;
}

async function getAdminActorId(): Promise<string | null> {
  return getAuthenticatedUserId();
}

async function getApplicationForOwner(
  supabase: ReturnType<typeof createClient>,
  userId: string
): Promise<MentorApplication | null> {
  const { data, error } = await supabase
    .from('mentor_applications')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    reportError('load application', error);
    throw new Error(getErrorMessage(error, 'Could not load your application. Please try again.'));
  }
  return data ? mapApplication(data as DbApplication) : null;
}

export async function getMyApplication(): Promise<MentorApplication | null> {
  const supabase = createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) {
    reportError('resolve applicant for application lookup', authError);
    if (isNetworkError(authError)) throw new NetworkError(authError);
    throw new Error(getErrorMessage(authError, 'Your session could not be verified. Please sign in again.'));
  }
  return user ? getApplicationForOwner(supabase, user.id) : null;
}

async function ensureApplicationDraft(
  supabase: ReturnType<typeof createClient>,
  userId: string
): Promise<MentorApplication> {
  // Reuse the unique row on retries and concurrent uploads without changing its details.
  const { data, error } = await supabase.from('mentor_applications')
    .upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true })
    .select('*')
    .maybeSingle();
  const fallback = 'Could not open your application draft. Please try again.';
  if (error) throw new Error(getErrorMessage(error, fallback));

  const draft = data ? mapApplication(data as DbApplication) : await getApplicationForOwner(supabase, userId);
  if (!draft) throw new Error(fallback);
  if (draft.status !== 'not_applied' && draft.status !== 'verification_failed') {
    throw new Error('This application is no longer available for editing. Refresh to see its status.');
  }
  return draft;
}

export async function getOrCreateMentorApplicationDraft(): Promise<MentorApplication> {
  const supabase = createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error(getErrorMessage(error, 'Please sign in to edit your application.'));
  return ensureApplicationDraft(supabase, user.id);
}

export async function getMyApplicationSkills(applicationId: string): Promise<MentorApplicationSkill[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('mentor_application_skills')
    .select('*')
    .eq('application_id', applicationId)
    .order('created_at', { ascending: true });

  if (error) {
    reportError('load application skills', error);
    throw new Error(getErrorMessage(error, 'Could not load your application skills. Please try again.'));
  }
  return (data as DbSkill[]).map(mapSkill);
}

const CERTIFICATE_BUCKET = 'mentor-certifications';

export type MentorCertificationInput = Pick<MentorCertification, 'name' | 'institution' | 'verificationUrl' | 'credentialId'>;
export type MentorCertificationUploadStage = 'uploading' | 'saving';

export async function addMentorCertification(
  application: Pick<MentorApplication, 'id' | 'userId'>,
  certificationId: string,
  fields: MentorCertificationInput,
  file: File,
  onStage: (stage: MentorCertificationUploadStage) => void
): Promise<MentorCertification[]> {
  const name = fields.name.trim();
  const institution = fields.institution.trim();
  const verificationUrl = fields.verificationUrl?.trim();
  if (!name || !institution) throw new Error('Enter the certification name and issuing institution.');
  if (verificationUrl && !isValidMentorEvidenceUrl(verificationUrl)) {
    throw new Error('Enter a valid verification URL or leave it blank.');
  }

  const extension = file.name.toLowerCase().match(/\.(pdf|jpe?g|png)$/)?.[1];
  if (!extension) throw new Error('Choose a PDF, JPG, JPEG or PNG certificate.');
  const mimeType: MentorCertificationMimeType = extension === 'pdf'
    ? 'application/pdf'
    : extension === 'png' ? 'image/png' : 'image/jpeg';
  if (!await isCertificateDocument(file, mimeType)) {
    throw new Error('Choose a valid PDF, JPG, JPEG or PNG certificate of up to 10 MB.');
  }

  const supabase = createClient();
  const bucket = supabase.storage.from(CERTIFICATE_BUCKET);
  const path = [application.userId, application.id, certificationId + '.' + extension].join('/');
  onStage('uploading');
  const { error: uploadError } = await bucket.upload(path, file, {
    cacheControl: '0',
    contentType: mimeType,
    upsert: false,
  });
  // The same form attempt can retry an upload whose response was interrupted.
  const duplicate = uploadError && (uploadError.status === 409
    || ['409', 'Duplicate', 'ResourceAlreadyExists'].includes(uploadError.statusCode ?? '')
    || /^the (?:resource|asset) already exists\.?$|^asset already exists\.?$/i.test(uploadError.message));
  if (uploadError && !duplicate) {
    throw new Error(getErrorMessage(uploadError, 'Could not upload the certificate. Please try again.'));
  }

  onStage('saving');
  const { data, error } = await supabase.rpc('add_mentor_application_certification', {
    p_application_id: application.id,
    p_certification_id: certificationId,
    p_name: name,
    p_institution: institution,
    p_file_name: file.name,
    p_verification_url: verificationUrl || null,
    p_credential_id: fields.credentialId?.trim() || null,
  });
  if (error || !Array.isArray(data) || !data.some((certificate) => certificate?.id === certificationId)) {
    if (error?.code && !isNetworkError(error)) {
      // The policy also checks that a concurrent retry did not attach the file.
      const { error: cleanupError } = await bucket.remove([path]);
      reportNetworkError(cleanupError);
    }
    throw new Error(getErrorMessage(error, 'Could not save the certification details. Please try again.'));
  }
  return data as MentorCertification[];
}

export async function removeMentorCertification(
  applicationId: string,
  certification: MentorCertification
): Promise<{ certifications: MentorCertification[]; cleanupError?: string }> {
  const supabase = createClient();
  const { data, error } = await supabase.rpc('remove_mentor_application_certification', {
    p_application_id: applicationId,
    p_certification_id: certification.id,
  });
  if (error || !Array.isArray(data)) {
    throw new Error(getErrorMessage(error, 'Could not remove the certification. Please try again.'));
  }

  let cleanupError: unknown;
  try {
    const result = await supabase.storage.from(CERTIFICATE_BUCKET).remove([certification.filePath]);
    cleanupError = result.error;
  } catch (error) {
    cleanupError = error;
  }
  return {
    certifications: data as MentorCertification[],
    cleanupError: cleanupError
      ? getErrorMessage(cleanupError, 'The certification was removed from the application. Its file could not be deleted.')
      : undefined,
  };
}

export async function getMentorCertificateDocument(certification: MentorCertification): Promise<Blob> {
  const { data, error } = await createClient().storage.from(CERTIFICATE_BUCKET)
    .download(certification.filePath, {}, { cache: 'no-store' });
  if (error || !data) {
    throw new Error(getErrorMessage(error, 'Could not open the certificate. Please try again.'));
  }
  if (!await isCertificateDocument(data, certification.mimeType)) {
    throw new Error('This file does not match its certificate format and cannot be opened.');
  }
  // Use the verified format for inline previews and keep the original bytes.
  return new Blob([data], { type: certification.mimeType });
}

export async function adminReviewMentorCertification(
  applicationId: string,
  certificationId: string,
  decision: MentorCertificationDecision,
  feedback?: string
): Promise<MentorCertification[]> {
  const { data, error } = await createClient().rpc('review_mentor_application_certification', {
    p_application_id: applicationId,
    p_certification_id: certificationId,
    p_decision: decision,
    p_feedback: feedback?.trim() || null,
  });
  if (error || !Array.isArray(data)) {
    throw new Error(getErrorMessage(error, 'Could not save the certification decision. Please try again.'));
  }
  return data as MentorCertification[];
}

export async function createOrUpdateApplication(
  applicationId: string | null,
  fields: {
    professionalHeadline: string;
    biography: string;
    location: string;
    linkedinUrl?: string;
    githubUrl?: string;
    portfolioUrl?: string;
  }
): Promise<MentorApplication | null> {
  const supabase = createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) {
    reportError('get authenticated user', authError);
    if (isNetworkError(authError)) throw new NetworkError(authError);
    throw new Error('Your session could not be verified. Please sign in again.');
  }
  const userId = user?.id ?? null;
  if (!userId) return null;

  const values = {
    professional_headline: fields.professionalHeadline.trim(),
    biography: fields.biography.trim(),
    location: fields.location.trim(),
    linkedin_url: fields.linkedinUrl?.trim() || null,
    github_url: fields.githubUrl?.trim() || null,
    portfolio_url: fields.portfolioUrl?.trim() || null,
    updated_at: new Date().toISOString(),
  };

  const draftId = applicationId ?? (await ensureApplicationDraft(supabase, userId)).id;
  const { data, error } = await supabase
    .from('mentor_applications')
    .update(values)
    .eq('id', draftId)
    .eq('user_id', userId)
    .select('*')
    .single();
  if (error || !data) {
    if (error) reportError('save application', error);
    throw new Error(getErrorMessage(error, 'Could not save the application. Please try again.'));
  }
  return mapApplication(data as DbApplication);
}

export async function submitApplication(
  applicationId: string,
  selectedSkills: { skillId: string; skillName: string }[]
): Promise<
  | { success: true; application: MentorApplication }
  | { success: false; error: string }
> {
  const skills = selectedSkills.map(({ skillId, skillName }) => ({
    skillId: skillId.trim(),
    skillName: skillName.trim(),
  }));
  const skillIds = new Set(skills.map(({ skillId }) => skillId));
  if (
    skills.length === 0 ||
    skills.some(({ skillId, skillName }) => !skillId || !skillName) ||
    skillIds.size !== skills.length
  ) {
    return {
      success: false,
      error: 'Select at least one valid, unique skill you can teach.',
    };
  }
  console.debug('[mentor-application] Selected skills validated.');

  const supabase = createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) {
    reportError('resolve applicant before submission', authError);
    return {
      success: false,
      error: getErrorMessage(authError, 'Your session could not be verified. Please sign in again.'),
    };
  }
  if (!user) {
    return {
      success: false,
      error: 'Your session has expired. Please sign in again.',
    };
  }
  console.debug('[mentor-application] Authenticated applicant resolved.');

  console.debug('[mentor-application] Secured submission RPC invoked.');
  let submissionError: unknown = null;
  try {
    const { error } = await supabase.rpc('submit_mentor_application_with_skills', {
      application_id: applicationId,
      selected_skills: skills,
    });
    submissionError = error;
    if (error) reportError('submit application with skills RPC', error);
  } catch (error) {
    submissionError = error;
    reportError('submit application with skills RPC', error);
  }

  let application: MentorApplication | null;
  let persistedSkills: MentorApplicationSkill[];
  try {
    application = await getApplicationForOwner(supabase, user.id);
    if (application?.id !== applicationId) {
      throw new Error('The saved application could not be confirmed for this account.');
    }
    persistedSkills = await getMyApplicationSkills(applicationId);
  } catch (error) {
    reportError('confirm submitted application persistence', error);
    return {
      success: false,
      error: submissionError
        ? getSubmissionErrorMessage(submissionError, 'The application could not be submitted. Please try again.')
        : getErrorMessage(error, 'The application was submitted but its saved status could not be confirmed. Refresh and retry.'),
    };
  }

  const missingSkills = skills.filter((skill) =>
    !persistedSkills.some(
      (saved) =>
        saved.skillId === skill.skillId &&
        (saved.status === 'verified' || saved.skillName === skill.skillName),
    ),
  );
  if (
    application.status !== 'pending_verification' ||
    !application.submittedAt ||
    missingSkills.length > 0
  ) {
    console.error('[mentor-application] Persistence confirmation did not match the submission.', {
      status: application.status,
      submittedAtPresent: Boolean(application.submittedAt),
      missingSkillCount: missingSkills.length,
    });
    return {
      success: false,
      error: submissionError
        ? getSubmissionErrorMessage(submissionError, 'The application could not be submitted. Please try again.')
        : 'The application was not fully saved. Please try again.',
    };
  }

  console.debug('[mentor-application] Application and selected skills persistence confirmed.');
  console.debug('[mentor-application] Pending application status confirmed.');
  return { success: true, application };
}

export async function upsertSkillVerification(
  applicationId: string,
  skillId: string,
  skillName: string,
  evidence: MentorApplicationEvidence[] = []
): Promise<MentorApplicationSkill | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('mentor_application_skills')
    .upsert(
      {
        application_id: applicationId,
        skill_id: skillId,
        skill_name: skillName,
        evidence_data: evidence,
        status: 'pending',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'application_id,skill_id' }
    )
    .select('*')
    .single();

  if (error || !data) {
    if (error) reportError('save skill evidence', error);
    return null;
  }
  return mapSkill(data as DbSkill);
}

export async function saveSelectedApplicationSkills(
  applicationId: string,
  selectedSkills: { skillId: string; skillName: string }[],
  existingSkills: MentorApplicationSkill[]
): Promise<boolean> {
  const results = await Promise.all(
    selectedSkills.map((skill) => {
      const existing = existingSkills.find((item) => item.skillId === skill.skillId);
      return upsertSkillVerification(applicationId, skill.skillId, skill.skillName, existing?.evidenceData ?? []);
    })
  );
  return results.every(Boolean);
}

export async function adminListApplications(): Promise<MentorApplicationWithDetails[]> {
  const supabase = createClient();
  const { data: applications, error: applicationError } = await supabase
    .from('mentor_applications')
    .select('*')
    .order('created_at', { ascending: false });

  if (applicationError) {
    reportError('list applications', applicationError);
    throw new Error('Could not load mentor applications. Please refresh and try again.');
  }

  const rows = applications as DbApplication[];
  if (rows.length === 0) return [];

  const applicationIds = rows.map((row) => row.id);
  const userIds = rows.map((row) => row.user_id);
  const [{ data: skills, error: skillsError }, { data: history, error: historyError }, { data: profiles, error: profilesError }] =
    await Promise.all([
      supabase.from('mentor_application_skills').select('*').in('application_id', applicationIds),
      supabase.from('mentor_verification_history').select('*').in('application_id', applicationIds).order('created_at', { ascending: true }),
      supabase.from('profiles').select('id, full_name, email').in('id', userIds),
    ]);

  if (skillsError) reportError('list application skills', skillsError);
  if (historyError) reportError('list verification history', historyError);
  if (profilesError) reportError('load applicant profiles', profilesError);

  const profileById = new Map(
    (profiles ?? []).map((profile) => [
      profile.id as string,
      profile as { id: string; full_name: string | null; email: string | null },
    ])
  );
  const skillsByApplication = new Map<string, MentorApplicationSkill[]>();
  for (const skill of (skills ?? []) as DbSkill[]) {
    const mapped = mapSkill(skill);
    const existing = skillsByApplication.get(skill.application_id) ?? [];
    existing.push(mapped);
    skillsByApplication.set(skill.application_id, existing);
  }
  const historyByApplication = new Map<string, MentorVerificationHistoryDB[]>();
  for (const entry of (history ?? []) as MentorVerificationHistoryDB[]) {
    const existing = historyByApplication.get(entry.application_id) ?? [];
    existing.push(entry);
    historyByApplication.set(entry.application_id, existing);
  }

  return rows.map((row) => {
    const profile = profileById.get(row.user_id);
    return {
      ...mapApplication(row),
      skills: skillsByApplication.get(row.id) ?? [],
      history: historyByApplication.get(row.id) ?? [],
      applicantName: profile?.full_name ?? 'Unknown',
      applicantEmail: profile?.email ?? '',
    };
  });
}

async function updateApplication(
  applicationId: string,
  updates: Record<string, unknown>,
  operation: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = createClient();
  const actorId = await getAdminActorId();
  if (!actorId) return { success: false, error: 'Authentication required.' };

  const { error } = await supabase
    .from('mentor_applications')
    .update({ ...updates, reviewed_by: actorId, updated_at: new Date().toISOString() })
    .eq('id', applicationId)
    .select('id').single();

  if (error) {
    reportError(operation, error);
    return { success: false, error: 'This administrative action could not be completed.' };
  }
  return { success: true };
}

export async function adminApproveMentor(applicationId: string): Promise<{ success: boolean; error?: string }> {
  const supabase = createClient();
  const { error } = await supabase.rpc('admin_approve_mentor_application', {
    application_id: applicationId,
  });
  if (error) {
    reportError('approve mentor', error);
    return { success: false, error: 'This mentor could not be approved.' };
  }

  return { success: true };
}

export async function adminSetCompetency(
  applicationId: string,
  verified: boolean,
  reason?: string
): Promise<{ success: boolean; error?: string }> {
  const result = await updateApplication(
    applicationId,
    {
      competency_verified: verified,
      status: verified ? 'pending_admin_approval' : 'verification_failed',
      rejection_reason: verified ? null : reason ?? null,
    },
    'update competency verification'
  );
  return result;
}

export async function adminSetIdentity(
  applicationId: string,
  verified: boolean,
  reason?: string
): Promise<{ success: boolean; error?: string }> {
  return updateApplication(
    applicationId,
    {
      identity_verified: verified,
      rejection_reason: verified ? null : reason ?? null,
    },
    'update identity verification'
  );
}

export async function adminRejectApplication(
  applicationId: string,
  reason: string
): Promise<{ success: boolean; error?: string }> {
  return updateApplication(
    applicationId,
    { status: 'rejected', rejection_reason: reason },
    'reject mentor application'
  );
}

export async function adminSuspendMentor(
  applicationId: string,
  reason: string
): Promise<{ success: boolean; error?: string }> {
  const result = await updateApplication(
    applicationId,
    { status: 'suspended', rejection_reason: reason },
    'suspend mentor'
  );
  return result;
}

export async function adminReviewSkill(
  skillVerificationId: string,
  decision: 'verified' | 'rejected' | 'needs-evidence',
  feedback?: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = createClient();
  const actorId = await getAdminActorId();
  if (!actorId) return { success: false, error: 'Authentication required.' };

  const { error } = await supabase
    .from('mentor_application_skills')
    .update({
      status: decision,
      feedback: feedback ?? null,
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', skillVerificationId)
    .select('id').single();

  if (error) {
    reportError('review mentor skill', error);
    return { success: false, error: 'This skill review could not be saved.' };
  }
  return { success: true };
}

export async function checkMentorAccess(): Promise<{
  hasAccess: boolean;
  status: MentorApplicationStatus;
  application: MentorApplication | null;
}> {
  const application = await getMyApplication();
  if (!application) return { hasAccess: false, status: 'not_applied', application: null };
  if (application.status === 'suspended') return { hasAccess: false, status: 'suspended', application };
  if (application.status === 'approved' && application.identityVerified && application.competencyVerified && application.adminApproved) {
    return { hasAccess: true, status: 'approved', application };
  }
  return { hasAccess: false, status: application.status, application };
}
