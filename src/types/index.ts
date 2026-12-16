export type UserRole = 'learner' | 'mentor' | 'admin';
export type PublicSignupRole = Exclude<UserRole, 'admin'>;

export type SkillLevel = 'beginner' | 'intermediate' | 'advanced' | 'expert';

export type SessionStatus = 'pending' | 'accepted' | 'declined' | 'completed' | 'cancelled';

export type WorkshopStatus = 'draft' | 'published' | 'completed' | 'cancelled';
export type WorkshopFormat = 'online' | 'in_person';

export type CoursePricingType = 'fixed' | 'hourly';
export type CourseDeliveryMethod = 'online' | 'in_person' | 'hybrid';
export type CourseEnquiryStatus = 'new' | 'responded' | 'closed' | 'accepted';
export type CourseEnrollmentStatus = 'active' | 'completed' | 'cancelled';
export type CourseMilestoneStatus = 'not_started' | 'in_progress' | 'submitted' | 'changes_requested' | 'approved';

export type Availability = 'available' | 'limited' | 'unavailable';

export interface User {
  id: string;
  role: UserRole;
  name: string;
  email: string;
  avatar?: string;
  createdAt: string;
  emailConfirmedAt?: string | null;
}

export interface Skill {
  id: string;
  name: string;
  category: string;
  relatedSkillIds?: string[];
}

export interface LearnerSkill {
  id: string;
  learnerId: string;
  skillId: string;
  level: SkillLevel;
}

export interface MentorSkill {
  id: string;
  mentorId: string;
  skillId: string;
  level: SkillLevel;
}

export interface LearnerProfile {
  id: string;
  userId: string;
  bio: string;
  location: string;
  education: string;
  learningGoal: string;
  targetTimeframe: string;
  availableHoursPerWeek: number;
  skillIds: string[];
  skillLevels: Record<string, SkillLevel>;
  profileComplete: boolean;
  employerVisibility?: boolean;
  approvedMentorIds?: string[];
}

export interface WorkExperienceEntry {
  id?: string;
  title: string;
  company: string;
  duration?: string;
  description?: string;
}

export interface EducationEntry {
  id?: string;
  degree: string;
  institution: string;
  year?: string;
}

export interface MentorProfile {
  id: string;
  userId: string;
  professionalTitle: string;
  bio: string;
  location: string;
  experienceYears: number;
  education: string;
  certifications: string[];
  availability: Availability;
  mentorshipAreas: string[];
  skillIds: string[];
  rating: number;
  reviewCount: number;
  profileComplete: boolean;
  activated: boolean;
  avatarUrl?: string;
  company?: string;
  workExperience?: WorkExperienceEntry[];
  educationHistory?: EducationEntry[];
  learnerLevels?: string[];
  mentorshipApproach?: string;
  preferredFormats?: string[];
  languages?: string[];
  availableDays?: string[];
  preferredTimeSlots?: string[];
  timezone?: string;
  acceptingLearners?: boolean;
  linkedinUrl?: string;
  githubUrl?: string;
  portfolioUrl?: string;
  websiteUrl?: string;
  published?: boolean;
}

export interface AdminProfile {
  id: string;
  userId: string;
  bio: string;
  role: string;
  contactEmail: string;
  contactPhone: string;
}

export interface Mentor {
  user: User;
  profile: MentorProfile;
  skills: Skill[];
}

export interface Session {
  id: string;
  learnerId: string;
  mentorId: string;
  title: string;
  description: string;
  scheduledDate: string;
  durationMinutes: number;
  status: SessionStatus;
  createdAt: string;
  learnerName?: string;
  learnerAvatar?: string;
  mentorName?: string;
  mentorAvatar?: string;
}

export interface Workshop {
  id: string;
  mentorId: string;
  mentorName?: string;
  mentorAvatar?: string;
  mentorTitle?: string;
  title: string;
  description: string;
  skillId: string;
  date: string;
  startTime?: string;
  endTime?: string;
  durationMinutes: number;
  capacity: number;
  registeredLearnerIds: string[];
  registeredCount: number;
  registeredAt?: string;
  registrationCompletedAt?: string;
  skillName?: string;
  status: WorkshopStatus;
  coverImage?: string;
  format?: WorkshopFormat;
  meetingLink?: string;
  location?: string;
  learningObjectives?: string[];
  prerequisites?: string;
}

export interface MentorCourse {
  id: string;
  mentorId: string;
  title: string;
  description: string;
  category: string;
  skills: string[];
  priceAmount: number;
  currency: 'KES';
  pricingType: CoursePricingType;
  duration: string;
  deliveryMethod: CourseDeliveryMethod;
  coverImage?: string;
  isPublished: boolean;
  isAvailable: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CourseEnquiry {
  id: string;
  learnerId: string;
  mentorId: string;
  conversationId?: string;
  courseId: string | null;
  courseTitle: string;
  message?: string;
  mentorResponse?: string;
  status: CourseEnquiryStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CourseEnrollment {
  id: string;
  learnerId: string | null;
  mentorId: string | null;
  courseId: string | null;
  sourceEnquiryId: string | null;
  conversationId: string | null;
  learnerName: string;
  mentorName: string;
  courseTitle: string;
  courseDescription: string;
  courseCategory: string;
  courseSkills: string[];
  courseDuration: string;
  courseDeliveryMethod: CourseDeliveryMethod;
  coursePriceAmount: number;
  coursePricingType: CoursePricingType;
  courseCurrency: 'KES';
  status: CourseEnrollmentStatus;
  enrolledAt: string;
  endedAt: string | null;
}

export interface CourseMilestoneTemplate {
  id: string;
  title: string;
  description: string;
  expectedDeliverable: string;
  position: number;
  isRequired: boolean;
  requiresEvidence: boolean;
}

export interface CourseMilestoneSubmission {
  id: string;
  attemptNumber: number;
  description: string;
  evidenceCount: number;
  status: Extract<CourseMilestoneStatus, 'submitted' | 'changes_requested' | 'approved'>;
  submittedAt: string;
  reviewerId: string | null;
  reviewedAt: string | null;
  mentorFeedback: string | null;
}

export interface EnrollmentMilestone extends CourseMilestoneTemplate {
  enrollmentId: string;
  status: CourseMilestoneStatus;
  startedAt: string | null;
  completedAt: string | null;
  requiresEvidence: boolean;
  submissions: CourseMilestoneSubmission[];
}

export interface EnrollmentMilestoneOption {
  id: string;
  title: string;
  position: number;
  isRequired: boolean;
  status: CourseMilestoneStatus;
}

export interface CourseCompletionMilestoneRevision {
  id: string;
  completionRequestId: string;
  enrollmentMilestoneId: string;
  assignedBy: string | null;
  assignedAt: string;
  revisionInstructions: string | null;
}

export type CourseCompletionRequestStatus = 'pending_review' | 'approved' | 'rejected';

export interface CourseCompletionEligibility {
  enrollmentId: string;
  enrollmentStatus: CourseEnrollmentStatus;
  requiredMilestoneCount: number;
  approvedRequiredMilestoneCount: number;
  optionalMilestoneCount: number;
  eligible: boolean;
  hasPendingRequest: boolean;
  pendingRequestId: string | null;
  pendingRequestedAt: string | null;
  completionApproved: boolean;
  approvedAt: string | null;
  latestRequestStatus: CourseCompletionRequestStatus | null;
  latestRequestId: string | null;
  latestRequestedAt: string | null;
  latestReviewedAt: string | null;
  latestReviewFeedback: string | null;
}

export interface CourseCompletionRequest {
  id: string;
  enrollmentId: string;
  learnerId: string | null;
  courseId: string | null;
  mentorId: string | null;
  status: CourseCompletionRequestStatus;
  requestedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  mentorFeedback: string | null;
  learnerResponse: string | null;
  resubmitsRequestId: string | null;
  createdAt: string;
}

export interface RoadmapMilestone {
  id: string;
  title: string;
  description: string;
  order: number;
  completed: boolean;
  completedAt?: string;
}

export interface Roadmap {
  id: string;
  learnerId: string;
  goal: string;
  currentLevel: SkillLevel;
  existingSkills: string[];
  targetSkills: string[];
  timeframe: string;
  milestones: RoadmapMilestone[];
  createdAt: string;
}

export interface SavedMentor {
  id: string;
  learnerId: string;
  mentorId: string;
  savedAt: string;
}

export interface Notification {
  id: string;
  userId: string;
  type?: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
  relatedApplicationId?: string;
  relatedEntityId?: string;
}

export interface MentorRecommendation {
  mentor: Mentor;
  matchScore: number;
  matchingSkills: Skill[];
  relatedMatchingSkills: Skill[];
  matchPercentage: number;
}

export interface TalentProfile {
  user: Pick<User, 'id' | 'name' | 'avatar'>;
  profile: Pick<LearnerProfile, 'bio' | 'location' | 'education' | 'learningGoal' | 'skillLevels'>;
  skills: Skill[];
  publishedAt: string;
  endorsements: Array<Pick<StudentRecommendation, 'id' | 'mentorId' | 'recommendation' | 'strengths' | 'careerAreas' | 'createdAt'> & {
    mentorName: string | null;
    mentorAvatar: string | null;
    professionalTitle: string;
  }>;
}

export interface EmployerContactRequest {
  id: string;
  learnerId: string;
  employerName: string;
  employerEmail: string;
  employerRole?: string;
  companyName: string;
  reason?: string;
  message: string;
  senderUserId?: string;
  conversationId?: string;
  learnerReply?: string;
  respondedAt?: string;
  status: 'pending' | 'responded' | 'closed' | 'accepted' | 'declined';
  createdAt: string;
}

export interface Progress {
  learnerId: string;
  milestonesCompleted: number;
  totalMilestones: number;
  sessionsCompleted: number;
  workshopsCompleted: number;
  percentage: number;
}

// --- AI Feature Types ---

export interface CareerAdvisorMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  includeRoadmapLink?: boolean;
}

export interface LearnerContext {
  name: string;
  skills: { name: string; level: SkillLevel }[];
  learningGoal: string;
  targetTimeframe: string;
  availableHoursPerWeek: number;
  roadmapGoal?: string;
  roadmapProgress?: number;
}

export type MilestoneStatus = 'locked' | 'available' | 'in-progress' | 'completed';

export interface AIRoadmapMilestone {
  id: string;
  title: string;
  skill: string;
  description: string;
  status: MilestoneStatus;
  topics: string[];
  project: string;
}

export interface RoadmapPhase {
  id: string;
  title: string;
  description: string;
  milestones: AIRoadmapMilestone[];
}

export interface LearningRoadmap {
  id: string;
  learnerId: string;
  careerPath: string;
  currentLevel: SkillLevel;
  targetTimeline: string;
  hoursPerWeek?: number;
  phases: RoadmapPhase[];
  progress: number;
  createdAt: string;
}

export interface RoadmapGenerationInput {
  learnerId: string;
  careerPath: string;
  currentSkills: string[];
  skillLevels: Record<string, SkillLevel>;
  interests: string[];
  hoursPerWeek: number;
  targetTimeline: string;
}

export type VerificationStatus = 'not-submitted' | 'pending' | 'needs-evidence' | 'verified' | 'rejected' | 'suspended';
export type EvidenceType = 'certificate' | 'github' | 'portfolio' | 'experience' | 'work-sample' | 'reference' | 'assessment' | 'sample-lesson';
export type ReviewDecision = 'approve' | 'reject' | 'request-evidence';

export interface VerificationEvidence {
  id: string;
  type: EvidenceType;
  title: string;
  fileName?: string;
  url?: string;
  description: string;
  submittedAt: string;
}

export interface SkillVerification {
  id: string;
  skillId: string;
  status: VerificationStatus;
  evidence: VerificationEvidence[];
  feedback?: string;
  reviewedAt?: string;
  reviewerNotes?: string;
}

export interface IdentityVerification {
  status: VerificationStatus;
  legalName: string;
  evidenceType?: 'passport' | 'national-id' | 'drivers-license';
  evidence?: VerificationEvidence;
  feedback?: string;
  submittedAt?: string;
  reviewedAt?: string;
  reviewerNotes?: string;
}

export interface MentorVerificationApplication {
  id: string;
  mentorId: string;
  professionalHeadline: string;
  biography: string;
  location: string;
  linkedIn?: string;
  github?: string;
  portfolio?: string;
  profilePhoto?: string;
  identity: IdentityVerification;
  skills: SkillVerification[];
  selectedSkillIds: string[];
  overallStatus: VerificationStatus;
  submittedAt?: string;
  updatedAt: string;
  reviewerNotes?: string;
  history: VerificationHistoryEntry[];
}

export interface VerificationHistoryEntry {
  id: string;
  action: string;
  actor: string;
  timestamp: string;
  note?: string;
}

export interface MentorVerificationHistoryDB {
  id: string;
  application_id: string;
  action: string;
  actor_id: string | null;
  note: string | null;
  created_at: string;
}

// --- Mentor verification workflow types ---

export type MentorApplicationStatus =
  | 'not_applied'
  | 'pending_verification'
  | 'verification_failed'
  | 'pending_admin_approval'
  | 'approved'
  | 'rejected'
  | 'suspended';

export interface MentorApplicationEvidence {
  type: EvidenceType;
  title: string;
  fileName?: string;
  url?: string;
  description: string;
}

export interface MentorApplicationSkill {
  id: string;
  applicationId: string;
  skillId: string;
  skillName: string;
  evidenceData: MentorApplicationEvidence[];
  status: 'not-submitted' | 'pending' | 'verified' | 'rejected' | 'needs-evidence';
  feedback?: string;
  reviewedAt?: string;
}

export type MentorCertificationDecision = 'approved' | 'rejected' | 'needs_clarification';
export type MentorCertificationMimeType = 'application/pdf' | 'image/jpeg' | 'image/png';

export interface MentorCertification {
  id: string;
  name: string;
  institution: string;
  filePath: string;
  fileName: string;
  mimeType: MentorCertificationMimeType;
  verificationUrl?: string;
  credentialId?: string;
  status: 'pending' | MentorCertificationDecision;
  feedback?: string;
  reviewedAt?: string;
  reviewedBy?: string;
}

export interface MentorApplication {
  id: string;
  userId: string;
  status: MentorApplicationStatus;
  professionalHeadline: string;
  biography: string;
  location: string;
  linkedinUrl?: string;
  githubUrl?: string;
  portfolioUrl?: string;
  certifications: MentorCertification[];
  identityVerified: boolean;
  competencyVerified: boolean;
  adminApproved: boolean;
  rejectionReason?: string;
  submittedAt?: string;
  approvedAt?: string;
  reviewedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MentorApplicationWithDetails extends MentorApplication {
  skills: MentorApplicationSkill[];
  history: MentorVerificationHistoryDB[];
  applicantName?: string;
  applicantEmail?: string;
}

export type MentorInterviewStatus = 'scheduled' | 'completed' | 'cancelled';
export type MentorInterviewDecision = 'pass' | 'fail';

export interface MentorInterview {
  id: string;
  applicationId: string;
  userId?: string;
  scheduledAt: string;
  durationMinutes: number;
  timezone: string;
  meetingUrl: string;
  status: MentorInterviewStatus;
  createdAt: string;
  updatedAt: string;
}

export interface MentorInterviewAdminRecord extends MentorInterview {
  userId: string;
  applicantName: string;
  applicantEmail: string;
  assessmentDecision: MentorInterviewDecision | null;
  competencyScore: number | null;
  communicationScore: number | null;
  internalNotes: string | null;
  applicantFeedback: string | null;
  assessedAt: string | null;
}

export interface MentorAccessState {
  hasAccess: boolean;
  applicationStatus: MentorApplicationStatus;
  application?: MentorApplication;
  reason?: string;
  redirectTo: string;
}

// --- Student Recommendation types ---

export type RecommendationApprovalStatus = 'pending' | 'accepted' | 'declined';

export interface StudentRecommendation {
  id: string;
  mentorId: string;
  studentId: string;
  strengths: string[];
  technicalSkills: string[];
  communicationAssessment: string;
  problemSolvingAssessment: string;
  achievements: string[];
  careerAreas: string[];
  recommendation: string;
  studentApprovalStatus: RecommendationApprovalStatus;
  adminAction?: 'none' | 'endorsed' | 'hidden' | 'flagged';
  createdAt: string;
  updatedAt: string;
}

// --- Admin action log ---

export interface AdminActionLog {
  id: string;
  adminId: string;
  action: string;
  targetId: string;
  targetType: 'recommendation' | 'profile' | 'contactRequest' | 'session' | 'user';
  note?: string;
  createdAt: string;
}

// --- Direct Messaging Types ---

export interface DirectMessage {
  id: string;
  conversationId: string;
  senderId: string;
  content: string;
  readAt: string | null;
  createdAt: string;
}

export interface ConversationParticipant {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  role: 'learner' | 'mentor' | 'admin';
}

export interface Conversation {
  id: string;
  learnerId: string;
  mentorId: string;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
  otherUser?: ConversationParticipant;
  courseEnquiryId?: string;
  courseTitle?: string;
  lastMessage?: string;
  unreadCount?: number;
}

// --- Mentor Reviews & Ratings ---

export interface MentorReview {
  id: string;
  mentorId: string;
  learnerId: string;
  learnerName?: string;
  learnerAvatar?: string;
  sessionId?: string;
  workshopId?: string;
  rating: number; // 1 to 5
  review: string;
  createdAt: string;
  updatedAt: string;
}

export interface MentorRatingSummary {
  mentorId: string;
  averageRating: number;
  totalReviews: number;
  distribution: {
    '1': number;
    '2': number;
    '3': number;
    '4': number;
    '5': number;
  };
}

export interface RatingEligibility {
  canRate: boolean;
  reason?: string;
  existingReview?: MentorReview | null;
}


