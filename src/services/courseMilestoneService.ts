import { createClient } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/network';
import type {
  CourseMilestoneStatus,
  CourseMilestoneSubmission,
  CourseMilestoneTemplate,
  CourseCompletionMilestoneRevision,
  EnrollmentMilestoneOption,
  EnrollmentMilestone,
  CourseCompletionEligibility,
  CourseCompletionRequest,
  CourseCompletionRequestStatus,
} from '@/types';

const EVIDENCE_BUCKET = 'course-milestone-evidence';
const MAX_EVIDENCE_FILES = 5;
const MAX_EVIDENCE_SIZE = 10 * 1024 * 1024;
const ALLOWED_EVIDENCE_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

type DbMilestoneTemplate = {
  id: string;
  title: string;
  description: string;
  expected_deliverable: string;
  position: number;
  is_required: boolean;
  requires_evidence: boolean;
};

type DbEnrollmentMilestone = DbMilestoneTemplate & {
  enrollment_id: string;
  status: CourseMilestoneStatus;
  started_at: string | null;
  completed_at: string | null;
};

type DbSubmission = {
  id: string;
  enrollment_milestone_id: string;
  attempt_number: number;
  description: string;
  evidence_paths: string[];
  status: CourseMilestoneSubmission['status'];
  submitted_at: string;
  reviewer_id: string | null;
  reviewed_at: string | null;
  mentor_feedback: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isMissingResubmissionFieldError(error: unknown): boolean {
  if (!isRecord(error) || typeof error.message !== 'string') return false;
  const message = error.message.toLowerCase();
  const missingColumn = /(?:does not exist|could not find|not found|schema cache)/.test(message);
  return missingColumn
    && (message.includes('learner_response') || message.includes('resubmits_request_id'))
    && (error.code === '42703' || error.code === 'PGRST204' || /column|field/.test(message));
}

function isMissingResubmissionFunctionError(error: unknown): boolean {
  if (!isRecord(error) || typeof error.message !== 'string') return false;
  return (error.code === 'PGRST202' || error.code === '42883')
    && error.message.toLowerCase().includes('resubmit_course_completion');
}

function completionHistoryErrorMessage(error: unknown, identifier: 'enrolment' | 'request'): string {
  const code = isRecord(error) && typeof error.code === 'string' ? error.code : '';
  const message = isRecord(error) && typeof error.message === 'string' ? error.message.toLowerCase() : '';

  if (code === 'PGRST301' || code === 'session_not_found' || (isRecord(error) && error.name === 'AuthSessionMissingError')) {
    return 'Your session has expired. Please sign in again.';
  }
  if (code === '42501' || /permission denied|row-level security/.test(message)) {
    return 'You do not have permission to view this completion history.';
  }
  if (code === '22P02') {
    return `The ${identifier} identifier is invalid. Refresh the page and try again.`;
  }
  if (code === '42P01' || code === 'PGRST205' || code === '42703' || code === 'PGRST204') {
    return 'The completion history database structure is incomplete. Verify the course completion migrations before retrying.';
  }
  return getErrorMessage(error, 'Could not load course completion history. Please try again.');
}

function logCompletionHistoryError(operation: string, error: unknown): void {
  const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'unknown';
  console.error(`[course-completion-history] ${operation} failed`, { code });
}

function parseTemplate(value: unknown): DbMilestoneTemplate {
  if (
    !isRecord(value)
    || typeof value.id !== 'string'
    || typeof value.title !== 'string'
    || typeof value.description !== 'string'
    || typeof value.expected_deliverable !== 'string'
    || typeof value.position !== 'number'
    || typeof value.is_required !== 'boolean'
    || typeof value.requires_evidence !== 'boolean'
  ) {
    throw new Error('Could not read the course milestone plan. Refresh and try again.');
  }
  return value as DbMilestoneTemplate;
}

function parseEnrollmentMilestone(value: unknown): DbEnrollmentMilestone {
  const row = parseTemplate(value);
  if (
    !isRecord(value)
    || typeof value.enrollment_id !== 'string'
    || !isMilestoneStatus(value.status)
    || (typeof value.started_at !== 'string' && value.started_at !== null)
    || (typeof value.completed_at !== 'string' && value.completed_at !== null)
  ) {
    throw new Error('Could not read the learner milestone progress. Refresh and try again.');
  }
  return { ...row, enrollment_id: value.enrollment_id, status: value.status, started_at: value.started_at, completed_at: value.completed_at };
}

function isMilestoneStatus(value: unknown): value is CourseMilestoneStatus {
  return value === 'not_started'
    || value === 'in_progress'
    || value === 'submitted'
    || value === 'changes_requested'
    || value === 'approved';
}

function parseSubmission(value: unknown): DbSubmission {
  if (
    !isRecord(value)
    || typeof value.id !== 'string'
    || typeof value.enrollment_milestone_id !== 'string'
    || typeof value.attempt_number !== 'number'
    || typeof value.description !== 'string'
    || !Array.isArray(value.evidence_paths)
    || !value.evidence_paths.every((path: unknown) => typeof path === 'string')
    || (value.status !== 'submitted' && value.status !== 'changes_requested' && value.status !== 'approved')
    || typeof value.submitted_at !== 'string'
    || (typeof value.reviewer_id !== 'string' && value.reviewer_id !== null)
    || (typeof value.reviewed_at !== 'string' && value.reviewed_at !== null)
    || (typeof value.mentor_feedback !== 'string' && value.mentor_feedback !== null)
  ) {
    throw new Error('Could not read a milestone submission. Refresh and try again.');
  }
  return value as DbSubmission;
}

function mapTemplate(row: DbMilestoneTemplate): CourseMilestoneTemplate {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    expectedDeliverable: row.expected_deliverable,
    position: row.position,
    isRequired: row.is_required,
    requiresEvidence: row.requires_evidence,
  };
}

function mapSubmission(row: DbSubmission): CourseMilestoneSubmission {
  return {
    id: row.id,
    attemptNumber: row.attempt_number,
    description: row.description,
    evidenceCount: row.evidence_paths.length,
    status: row.status,
    submittedAt: row.submitted_at,
    reviewerId: row.reviewer_id,
    reviewedAt: row.reviewed_at,
    mentorFeedback: row.mentor_feedback,
  };
}

const TEMPLATE_FIELDS = 'id,title,description,expected_deliverable,position,is_required,requires_evidence';

export async function getCourseMilestoneTemplates(courseId: string): Promise<CourseMilestoneTemplate[]> {
  const { data, error } = await createClient()
    .from('course_milestones')
    .select(TEMPLATE_FIELDS)
    .eq('course_id', courseId)
    .order('position', { ascending: true });

  if (error) throw new Error(getErrorMessage(error, 'Could not load this course milestone plan.'));
  if (!Array.isArray(data)) throw new Error('Could not read this course milestone plan. Refresh and try again.');
  return data.map(parseTemplate).map(mapTemplate);
}

export async function saveCourseMilestones(
  courseId: string,
  milestones: Array<Omit<CourseMilestoneTemplate, 'id' | 'position'> & { id?: string }>,
): Promise<void> {
  const { error } = await createClient().rpc('save_course_milestones', {
    p_course_id: courseId,
    p_milestones: milestones.map((milestone) => ({
      ...(milestone.id ? { id: milestone.id } : {}),
      title: milestone.title.trim(),
      description: milestone.description.trim(),
      expected_deliverable: milestone.expectedDeliverable.trim(),
      is_required: milestone.isRequired,
      requires_evidence: milestone.requiresEvidence,
    })),
  });
  if (error) throw new Error(getErrorMessage(error, 'Could not save this course milestone plan.'));
}

export async function getEnrollmentMilestones(enrollmentId: string): Promise<EnrollmentMilestone[]> {
  const supabase = createClient();
  const { data: milestoneData, error: milestoneError } = await supabase
    .from('enrollment_milestones')
    .select('id,enrollment_id,course_milestone_id,title_snapshot,description_snapshot,expected_deliverable_snapshot,position,is_required,requires_evidence_snapshot,status,started_at,completed_at')
    .eq('enrollment_id', enrollmentId)
    .order('position', { ascending: true });

  if (milestoneError) throw new Error(getErrorMessage(milestoneError, 'Could not load milestone progress.'));
  if (!Array.isArray(milestoneData)) throw new Error('Could not read milestone progress. Refresh and try again.');

  const milestones = milestoneData.map((value) => {
    if (!isRecord(value)) throw new Error('Could not read milestone progress. Refresh and try again.');
    return parseEnrollmentMilestone({
      id: value.id,
      title: value.title_snapshot,
      description: value.description_snapshot,
      expected_deliverable: value.expected_deliverable_snapshot,
      position: value.position,
      is_required: value.is_required,
      requires_evidence: value.requires_evidence_snapshot,
      enrollment_id: value.enrollment_id,
      status: value.status,
      started_at: value.started_at,
      completed_at: value.completed_at,
    });
  });
  if (milestones.length === 0) return [];

  const milestoneIds = milestones.map((milestone) => milestone.id);
  const { data: submissionData, error: submissionError } = await supabase
    .from('course_milestone_submissions')
    .select('id,enrollment_milestone_id,attempt_number,description,evidence_paths,status,submitted_at,reviewer_id,reviewed_at,mentor_feedback')
    .in('enrollment_milestone_id', milestoneIds)
    .order('attempt_number', { ascending: true });

  if (submissionError) throw new Error(getErrorMessage(submissionError, 'Could not load milestone submissions.'));
  if (!Array.isArray(submissionData)) throw new Error('Could not read milestone submissions. Refresh and try again.');
  const submissions = submissionData.map(parseSubmission);
  const submissionsByMilestone = new Map<string, CourseMilestoneSubmission[]>();
  for (const submission of submissions) {
    const group = submissionsByMilestone.get(submission.enrollment_milestone_id) ?? [];
    group.push(mapSubmission(submission));
    submissionsByMilestone.set(submission.enrollment_milestone_id, group);
  }

  return milestones.map((milestone) => ({
    ...mapTemplate(milestone),
    enrollmentId: milestone.enrollment_id,
    status: milestone.status,
    startedAt: milestone.started_at,
    completedAt: milestone.completed_at,
    requiresEvidence: milestone.requires_evidence,
    submissions: submissionsByMilestone.get(milestone.id) ?? [],
  }));
}

export async function getEnrollmentMilestoneOptions(
  enrollmentId: string,
): Promise<EnrollmentMilestoneOption[]> {
  const { data, error } = await createClient()
    .from('enrollment_milestones')
    .select('id,title_snapshot,position,is_required,status')
    .eq('enrollment_id', enrollmentId)
    .order('position', { ascending: true });

  if (error) throw new Error(getErrorMessage(error, 'Could not load course milestones.'));
  if (!Array.isArray(data)) throw new Error('Could not read course milestones. Refresh and try again.');
  return data.map((row) => {
    if (
      !isRecord(row)
      || typeof row.id !== 'string'
      || typeof row.title_snapshot !== 'string'
      || typeof row.position !== 'number'
      || typeof row.is_required !== 'boolean'
      || !isMilestoneStatus(row.status)
    ) {
      throw new Error('Could not read course milestones. Refresh and try again.');
    }
    return {
      id: row.id,
      title: row.title_snapshot,
      position: row.position,
      isRequired: row.is_required,
      status: row.status,
    };
  });
}

export async function startCourseMilestone(milestoneId: string): Promise<void> {
  const { error } = await createClient().rpc('start_course_milestone', {
    p_enrollment_milestone_id: milestoneId,
  });
  if (error) throw new Error(getErrorMessage(error, 'Could not start this milestone.'));
}

function validateEvidenceFiles(files: File[]): void {
  if (files.length > MAX_EVIDENCE_FILES) throw new Error('Attach no more than five evidence files.');
  for (const file of files) {
    if (!ALLOWED_EVIDENCE_TYPES.has(file.type)) {
      throw new Error('Evidence files must be PDF, JPEG, PNG, or WebP.');
    }
    if (file.size < 1 || file.size > MAX_EVIDENCE_SIZE) {
      throw new Error('Each evidence file must be smaller than 10 MB.');
    }
  }
}

export async function submitCourseMilestone(
  learnerId: string,
  enrollmentId: string,
  milestone: EnrollmentMilestone,
  description: string,
  files: File[],
): Promise<void> {
  const trimmedDescription = description.trim();
  if (trimmedDescription.length < 20 || trimmedDescription.length > 4000) {
    throw new Error('Describe your progress in 20 to 4,000 characters.');
  }
  validateEvidenceFiles(files);
  if (milestone.requiresEvidence && files.length === 0) {
    throw new Error('Attach at least one evidence file for this milestone.');
  }

  const supabase = createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user || authData.user.id !== learnerId) {
    throw new Error(getErrorMessage(authError, 'Sign in as the enrolled learner to submit milestone work.'));
  }

  const submissionId = crypto.randomUUID();
  const uploadedPaths: string[] = [];
  try {
    for (const file of files) {
      const extension = file.type === 'application/pdf'
        ? 'pdf'
        : file.type === 'image/jpeg'
          ? 'jpg'
          : file.type === 'image/png'
            ? 'png'
            : 'webp';
      const path = `${learnerId}/${enrollmentId}/${milestone.id}/${submissionId}/${crypto.randomUUID()}.${extension}`;
      const { error } = await supabase.storage
        .from(EVIDENCE_BUCKET)
        .upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw new Error(getErrorMessage(error, 'Could not upload milestone evidence.'));
      uploadedPaths.push(path);
    }

    const { error } = await supabase.rpc('submit_course_milestone', {
      p_enrollment_milestone_id: milestone.id,
      p_submission_id: submissionId,
      p_description: trimmedDescription,
      p_evidence_paths: uploadedPaths,
    });
    if (error) throw new Error(getErrorMessage(error, 'Could not submit this milestone.'));
  } catch (error) {
    if (uploadedPaths.length > 0) {
      const { error: cleanupError } = await supabase.storage.from(EVIDENCE_BUCKET).remove(uploadedPaths);
      if (cleanupError) console.warn('Could not remove unreferenced milestone evidence uploads.', cleanupError);
    }
    throw error;
  }
}

export async function reviewCourseMilestoneSubmission(
  submissionId: string,
  decision: 'approved' | 'changes_requested',
  feedback?: string,
): Promise<void> {
  const { error } = await createClient().rpc('review_course_milestone_submission', {
    p_submission_id: submissionId,
    p_decision: decision,
    p_feedback: feedback?.trim() || null,
  });
  if (error) throw new Error(getErrorMessage(error, 'Could not review this milestone submission.'));
}

export async function getCourseMilestoneEvidenceUrls(submissionId: string): Promise<string[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('course_milestone_submissions')
    .select('evidence_paths')
    .eq('id', submissionId)
    .single();

  if (error || !data || !Array.isArray(data.evidence_paths)) {
    throw new Error(getErrorMessage(error, 'Could not load the evidence for this submission.'));
  }
  const urls = await Promise.all(data.evidence_paths.map(async (path: string) => {
    const { data: signed, error: signedError } = await supabase.storage
      .from(EVIDENCE_BUCKET)
      .createSignedUrl(path, 300, { download: true });
    if (signedError || !signed) {
      throw new Error(getErrorMessage(signedError, 'Could not create a secure evidence link.'));
    }
    return signed.signedUrl;
  }));
  return urls;
}

function isCompletionStatus(value: unknown): value is CourseCompletionRequestStatus {
  return value === 'pending_review' || value === 'approved' || value === 'rejected';
}

export async function getCourseCompletionEligibility(
  enrollmentId: string,
): Promise<CourseCompletionEligibility> {
  const { data, error } = await createClient().rpc('get_course_completion_eligibility', {
    p_enrollment_id: enrollmentId,
  });
  if (error || !isRecord(data)) {
    throw new Error(getErrorMessage(error, 'Could not load course completion status.'));
  }
  if (
    data.enrollment_id !== enrollmentId
    || (data.enrollment_status !== 'active'
      && data.enrollment_status !== 'completed'
      && data.enrollment_status !== 'cancelled')
    || typeof data.required_milestone_count !== 'number'
    || typeof data.approved_required_milestone_count !== 'number'
    || typeof data.optional_milestone_count !== 'number'
    || typeof data.eligible !== 'boolean'
    || typeof data.has_pending_request !== 'boolean'
    || typeof data.completion_approved !== 'boolean'
  ) {
    throw new Error('Could not read the course completion status. Refresh and try again.');
  }
  return {
    enrollmentId,
    enrollmentStatus: data.enrollment_status,
    requiredMilestoneCount: data.required_milestone_count,
    approvedRequiredMilestoneCount: data.approved_required_milestone_count,
    optionalMilestoneCount: data.optional_milestone_count,
    eligible: data.eligible,
    hasPendingRequest: data.has_pending_request,
    pendingRequestId: typeof data.pending_request_id === 'string' ? data.pending_request_id : null,
    pendingRequestedAt: typeof data.pending_requested_at === 'string' ? data.pending_requested_at : null,
    completionApproved: data.completion_approved,
    approvedAt: typeof data.approved_at === 'string' ? data.approved_at : null,
    latestRequestStatus: isCompletionStatus(data.latest_request_status) ? data.latest_request_status : null,
    latestRequestId: typeof data.latest_request_id === 'string' ? data.latest_request_id : null,
    latestRequestedAt: typeof data.latest_requested_at === 'string' ? data.latest_requested_at : null,
    latestReviewedAt: typeof data.latest_reviewed_at === 'string' ? data.latest_reviewed_at : null,
    latestReviewFeedback: typeof data.latest_review_feedback === 'string' ? data.latest_review_feedback : null,
  };
}

export async function requestCourseCompletion(enrollmentId: string): Promise<string> {
  const { data, error } = await createClient().rpc('request_course_completion', {
    p_enrollment_id: enrollmentId,
  });
  if (error) throw new Error(getErrorMessage(error, 'Could not request course completion review.'));
  if (typeof data !== 'string') {
    throw new Error('Could not confirm your completion request. Refresh and try again.');
  }
  return data;
}

export interface CourseCompletionResubmissionResult {
  requestId: string;
  requestedAt: string;
  notificationSent: boolean;
}

export async function resubmitCourseCompletion(
  previousRequestId: string,
  learnerResponse: string,
): Promise<CourseCompletionResubmissionResult> {
  const trimmedResponse = learnerResponse.trim();
  if (trimmedResponse.length < 20 || trimmedResponse.length > 4000) {
    throw new Error('Explain how you addressed the mentor feedback in 20 to 4,000 characters.');
  }

  const { data, error } = await createClient().rpc('resubmit_course_completion', {
    p_previous_request_id: previousRequestId,
    p_learner_response: trimmedResponse,
  });
  if (error) {
    if (isMissingResubmissionFunctionError(error)) {
      throw new Error('Completion resubmissions are not enabled in the database yet. Apply 20261216000500_course_completion_resubmissions.sql before retrying.');
    }
    throw new Error(getErrorMessage(error, 'Could not resubmit course completion for review.'));
  }
  if (
    !isRecord(data)
    || typeof data.request_id !== 'string'
    || data.status !== 'pending_review'
    || typeof data.requested_at !== 'string'
    || typeof data.notification_sent !== 'boolean'
  ) {
    throw new Error('Could not confirm your completion resubmission. Refresh the completion history before retrying.');
  }
  return {
    requestId: data.request_id,
    requestedAt: data.requested_at,
    notificationSent: data.notification_sent,
  };
}

export async function approveCourseCompletion(
  requestId: string,
  mentorNotes?: string,
): Promise<{ completionId: string; notificationSent: boolean }> {
  const { data, error } = await createClient().rpc('approve_course_completion', {
    p_request_id: requestId,
    p_mentor_notes: mentorNotes?.trim() || null,
  });
  if (error) throw new Error(getErrorMessage(error, 'Could not approve course completion.'));
  if (
    !isRecord(data)
    || typeof data.completion_id !== 'string'
    || typeof data.notification_sent !== 'boolean'
  ) {
    throw new Error('Could not confirm the approval result. Refresh the completion status before retrying.');
  }
  return {
    completionId: data.completion_id,
    notificationSent: data.notification_sent,
  };
}

export async function rejectCourseCompletion(
  requestId: string,
  feedback: string,
  revisions?: Array<{ milestoneId: string; instructions: string }> | null,
): Promise<{ notificationSent: boolean }> {
  const trimmedFeedback = feedback.trim();
  if (trimmedFeedback.length < 20 || trimmedFeedback.length > 4000) {
    throw new Error('Provide rejection feedback of 20 to 4,000 characters.');
  }
  const { data, error } = await createClient().rpc('reject_course_completion', {
    p_request_id: requestId,
    p_feedback: trimmedFeedback,
    p_revisions: revisions && revisions.length > 0
      ? revisions.map((revision) => ({
        milestone_id: revision.milestoneId,
        instructions: revision.instructions.trim(),
      }))
      : null,
  });
  if (error) throw new Error(getErrorMessage(error, 'Could not reject course completion.'));
  if (
    !isRecord(data)
    || data.request_id !== requestId
    || data.status !== 'rejected'
    || typeof data.notification_sent !== 'boolean'
  ) {
    throw new Error('Could not confirm the rejection result. Refresh the completion history before retrying.');
  }
  return { notificationSent: data.notification_sent };
}

export async function assignCourseCompletionMilestoneRevision(
  requestId: string,
  enrollmentMilestoneId: string,
): Promise<string> {
  const { data, error } = await createClient().rpc('assign_course_completion_milestone_revision', {
    p_request_id: requestId,
    p_enrollment_milestone_id: enrollmentMilestoneId,
  });
  if (error) {
    throw new Error(getErrorMessage(error, 'Could not assign completion feedback to this milestone.'));
  }
  if (typeof data !== 'string') {
    throw new Error('Could not confirm the milestone revision assignment. Refresh and try again.');
  }
  return data;
}

export async function getCourseCompletionMilestoneRevisions(
  requestIds: string[],
): Promise<CourseCompletionMilestoneRevision[]> {
  if (requestIds.length === 0) return [];
  const { data, error } = await createClient()
    .from('course_completion_milestone_revisions')
    .select('id,completion_request_id,enrollment_milestone_id,assigned_by,assigned_at,revision_instructions')
    .in('completion_request_id', requestIds)
    .order('assigned_at', { ascending: true });

  if (error) {
    throw new Error(getErrorMessage(error, 'Could not load completion feedback assignments.'));
  }
  if (!Array.isArray(data)) {
    throw new Error('Could not read completion feedback assignments. Refresh and try again.');
  }
  return data.map((row) => {
    if (
      !isRecord(row)
      || typeof row.id !== 'string'
      || typeof row.completion_request_id !== 'string'
      || typeof row.enrollment_milestone_id !== 'string'
      || (typeof row.assigned_by !== 'string' && row.assigned_by !== null)
      || typeof row.assigned_at !== 'string'
      || (typeof row.revision_instructions !== 'string' && row.revision_instructions !== null)
    ) {
      throw new Error('Could not read completion feedback assignments. Refresh and try again.');
    }
    return {
      id: row.id,
      completionRequestId: row.completion_request_id,
      enrollmentMilestoneId: row.enrollment_milestone_id,
      assignedBy: row.assigned_by,
      assignedAt: row.assigned_at,
      revisionInstructions: row.revision_instructions,
    };
  });
}

function parseCompletionRequest(row: unknown): CourseCompletionRequest {
  if (
    !isRecord(row)
    || typeof row.id !== 'string'
    || typeof row.enrollment_id !== 'string'
    || !isCompletionStatus(row.status)
    || typeof row.requested_at !== 'string'
    || typeof row.created_at !== 'string'
    || (row.learner_response !== undefined
      && typeof row.learner_response !== 'string'
      && row.learner_response !== null)
    || (row.resubmits_request_id !== undefined
      && typeof row.resubmits_request_id !== 'string'
      && row.resubmits_request_id !== null)
  ) {
    throw new Error('The completion history response is missing expected database fields. Verify the course completion migrations.');
  }
  return {
    id: row.id,
    enrollmentId: row.enrollment_id,
    learnerId: typeof row.learner_id === 'string' ? row.learner_id : null,
    courseId: typeof row.course_id === 'string' ? row.course_id : null,
    mentorId: typeof row.mentor_id === 'string' ? row.mentor_id : null,
    status: row.status,
    requestedAt: row.requested_at,
    reviewedBy: typeof row.reviewed_by === 'string' ? row.reviewed_by : null,
    reviewedAt: typeof row.reviewed_at === 'string' ? row.reviewed_at : null,
    mentorFeedback: typeof row.mentor_feedback === 'string' ? row.mentor_feedback : null,
    learnerResponse: typeof row.learner_response === 'string' ? row.learner_response : null,
    resubmitsRequestId: typeof row.resubmits_request_id === 'string' ? row.resubmits_request_id : null,
    createdAt: row.created_at,
  };
}

const LEGACY_COMPLETION_REQUEST_FIELDS = 'id,enrollment_id,learner_id,course_id,mentor_id,status,requested_at,reviewed_by,reviewed_at,mentor_feedback,created_at';
const COMPLETION_REQUEST_FIELDS = `${LEGACY_COMPLETION_REQUEST_FIELDS},learner_response,resubmits_request_id`;

export async function getCourseCompletionRequest(
  requestId: string,
): Promise<CourseCompletionRequest | null> {
  if (!UUID_PATTERN.test(requestId)) {
    throw new Error('The completion request identifier is invalid. Refresh the page and try again.');
  }

  const supabase = createClient();
  const loadRequest = (fields: string) => supabase
    .from('course_completion_requests')
    .select(fields)
    .eq('id', requestId)
    .maybeSingle();
  let result = await loadRequest(COMPLETION_REQUEST_FIELDS);
  if (result.error && isMissingResubmissionFieldError(result.error)) {
    console.warn('[course-completion-history] Resubmission columns unavailable; retrying with legacy fields.', {
      code: result.error.code,
    });
    result = await loadRequest(LEGACY_COMPLETION_REQUEST_FIELDS);
  }
  if (result.error) {
    logCompletionHistoryError('load request', result.error);
    throw new Error(completionHistoryErrorMessage(result.error, 'request'));
  }
  const { data } = result;
  return data ? parseCompletionRequest(data) : null;
}

export interface CourseCompletionHistoryResult {
  requests: CourseCompletionRequest[];
  resubmissionFieldsAvailable: boolean;
}

export async function getEnrollmentCompletionRequests(
  enrollmentId: string,
): Promise<CourseCompletionHistoryResult> {
  if (!UUID_PATTERN.test(enrollmentId)) {
    throw new Error('The enrolment identifier is invalid. Refresh the page and try again.');
  }

  const supabase = createClient();
  const loadHistory = (fields: string) => supabase
    .from('course_completion_requests')
    .select(fields)
    .eq('enrollment_id', enrollmentId)
    .order('requested_at', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  let result = await loadHistory(COMPLETION_REQUEST_FIELDS);
  let resubmissionFieldsAvailable = true;
  if (result.error && isMissingResubmissionFieldError(result.error)) {
    console.warn('[course-completion-history] Resubmission columns unavailable; retrying with legacy fields.', {
      code: result.error.code,
    });
    result = await loadHistory(LEGACY_COMPLETION_REQUEST_FIELDS);
    resubmissionFieldsAvailable = false;
  }
  if (result.error) {
    logCompletionHistoryError('load enrolment history', result.error);
    throw new Error(completionHistoryErrorMessage(result.error, 'enrolment'));
  }
  if (!Array.isArray(result.data)) {
    throw new Error('The completion history query returned an invalid response. Refresh and try again.');
  }
  return {
    requests: result.data.map(parseCompletionRequest),
    resubmissionFieldsAvailable,
  };
}
