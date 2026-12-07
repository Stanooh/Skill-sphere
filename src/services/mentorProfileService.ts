import { createClient } from '@/lib/supabase/client';
import { getErrorMessage, reportNetworkError } from '@/lib/network';
import { fetchSkillCatalogue } from '@/services/skillService';
import type {
  Availability,
  Mentor,
  MentorProfile,
  MentorRecommendation,
  Skill,
  User,
  WorkExperienceEntry,
  EducationEntry,
} from '@/types';

export interface VerifiedCompetency {
  skillId: string;
  skillName: string;
  status: string;
  reviewedAt?: string;
}

type DbMentorProfile = {
  id: string;
  user_id: string;
  professional_title: string;
  bio: string;
  location: string;
  experience_years: number;
  education: string;
  certifications: string[];
  availability: Availability;
  mentorship_areas: string[];
  skill_ids: string[];
  rating: number;
  review_count: number;
  profile_complete: boolean;
  activated: boolean;
  avatar_url?: string | null;
  company?: string | null;
  work_experience?: WorkExperienceEntry[] | null;
  education_history?: EducationEntry[] | null;
  learner_levels?: string[] | null;
  mentorship_approach?: string | null;
  preferred_formats?: string[] | null;
  languages?: string[] | null;
  available_days?: string[] | null;
  preferred_time_slots?: string[] | null;
  timezone?: string | null;
  accepting_learners?: boolean | null;
  linkedin_url?: string | null;
  github_url?: string | null;
  portfolio_url?: string | null;
  website_url?: string | null;
  published?: boolean | null;
  created_at: string;
  updated_at: string;
  profiles?: { id: string; full_name: string | null; email: string | null; avatar_url?: string | null } | null;
};

type DbMentorRecommendation = Pick<DbMentorProfile,
  | 'id' | 'user_id' | 'professional_title' | 'bio' | 'location' | 'experience_years' | 'education' | 'certifications' | 'company'
  | 'availability' | 'accepting_learners' | 'mentorship_areas' | 'skill_ids' | 'rating' | 'review_count'
  | 'avatar_url' | 'profile_complete' | 'activated' | 'published' | 'created_at' | 'updated_at' | 'profiles'
> & {
  skills: Skill[];
  matching_skills: Skill[];
  related_matching_skills: Skill[];
  match_score: number;
  match_percentage: number;
};

type DbLearnerMentorRecommendations = {
  profile_complete: boolean;
  has_selected_skills: boolean;
  recommendations: DbMentorRecommendation[];
};

export interface LearnerMentorRecommendations {
  profileComplete: boolean;
  hasSelectedSkills: boolean;
  recommendations: MentorRecommendation[];
}

function reportError(operation: string, error: unknown): void {
  reportNetworkError(error);
  console.error(`[mentor-profile] ${operation} failed`, error);
}

function mapProfile(row: Pick<DbMentorProfile, 'id' | 'user_id'> & Partial<DbMentorProfile>): MentorProfile {
  return {
    id: row.id,
    userId: row.user_id,
    professionalTitle: row.professional_title ?? '',
    bio: row.bio ?? '',
    location: row.location ?? '',
    experienceYears: row.experience_years ?? 0,
    education: row.education ?? '',
    certifications: row.certifications ?? [],
    availability: row.availability ?? 'unavailable',
    mentorshipAreas: row.mentorship_areas ?? [],
    skillIds: row.skill_ids ?? [],
    rating: Number(row.rating) || 0,
    reviewCount: row.review_count ?? 0,
    profileComplete: row.profile_complete ?? false,
    activated: row.activated ?? false,
    avatarUrl: row.avatar_url ?? undefined,
    company: row.company ?? '',
    workExperience: row.work_experience ?? [],
    educationHistory: row.education_history ?? [],
    learnerLevels: row.learner_levels ?? [],
    mentorshipApproach: row.mentorship_approach ?? '',
    preferredFormats: row.preferred_formats ?? [],
    languages: row.languages ?? [],
    availableDays: row.available_days ?? [],
    preferredTimeSlots: row.preferred_time_slots ?? [],
    timezone: row.timezone ?? '',
    acceptingLearners: row.accepting_learners ?? true,
    linkedinUrl: row.linkedin_url ?? '',
    githubUrl: row.github_url ?? '',
    portfolioUrl: row.portfolio_url ?? '',
    websiteUrl: row.website_url ?? '',
    published: row.published ?? false,
  };
}

function formatSkillName(id: string): string {
  const clean = id.replace(/^skill-/, '').replace(/[-_]/g, ' ');
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function mapMentorUser(row: Pick<DbMentorProfile, 'user_id' | 'profiles' | 'avatar_url' | 'created_at'>): User {
  const dbUser = row.profiles;
  return {
    id: row.user_id,
    role: 'mentor',
    name: dbUser?.full_name || dbUser?.email || 'Mentor',
    email: dbUser?.email || '',
    avatar: row.avatar_url || dbUser?.avatar_url || undefined,
    createdAt: row.created_at,
  };
}

function mapMentor(row: DbMentorProfile, skillsCatalogue?: Skill[]): Mentor {
  const profile = mapProfile(row);
  const user = mapMentorUser(row);
  const catalogue = skillsCatalogue ?? [];
  const skills = profile.skillIds
    .map((skillId) => {
      const match = catalogue.find(
        (skill) => skill.id.toLowerCase() === skillId.toLowerCase() || skill.name.toLowerCase() === skillId.toLowerCase()
      );
      if (match) return match;
      return {
        id: skillId,
        name: formatSkillName(skillId),
        category: 'General',
      };
    })
    .filter((skill): skill is Skill => Boolean(skill));
  return { user, profile, skills };
}

export async function getMyMentorProfile(userId: string): Promise<MentorProfile | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('mentor_profiles')
    .select('*, profiles(id, full_name, avatar_url)')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    reportError('load profile', error);
    return null;
  }
  return data ? mapProfile(data as DbMentorProfile) : null;
}

/**
 * Loads previously verified competencies for this mentor from Supabase.
 */
export async function getMentorVerifiedCompetencies(userId: string): Promise<VerifiedCompetency[]> {
  const supabase = createClient();

  const { data: appData, error: appError } = await supabase
    .from('mentor_applications')
    .select('id, competency_verified, admin_approved')
    .eq('user_id', userId)
    .maybeSingle();

  if (appError || !appData) {
    return [];
  }

  const { data: skills, error: skillsError } = await supabase
    .from('mentor_application_skills')
    .select('skill_id, skill_name, status, reviewed_at')
    .eq('application_id', appData.id);

  if (skillsError || !skills) {
    return [];
  }

  return skills
    .filter((s) => s.status === 'verified' || s.status === 'approved' || appData.competency_verified)
    .map((s) => ({
      skillId: s.skill_id,
      skillName: s.skill_name,
      status: s.status,
      reviewedAt: s.reviewed_at ?? undefined,
    }));
}

export interface SaveMentorProfileInput {
  professionalTitle: string;
  bio: string;
  location?: string;
  experienceYears: number;
  education?: string;
  certifications?: string[];
  availability?: Availability;
  mentorshipAreas?: string[];
  skillIds: string[];
  avatarUrl?: string | null;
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
  publish?: boolean;
}

export async function saveMentorProfile(
  userId: string,
  fields: SaveMentorProfileInput
): Promise<{ profile: MentorProfile | null; error?: string }> {
  const supabase = createClient();

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return {
      profile: null,
      error: getErrorMessage(authError, 'Your session has expired. Please sign in again to save your profile.'),
    };
  }
  if (authData.user.id !== userId) {
    return {
      profile: null,
      error: 'You are not authorized to modify another user’s mentor profile.',
    };
  }

  const canonicalSkillIds = [...new Set(fields.skillIds)];
  if (canonicalSkillIds.length > 0) {
    const { data: catalogueSkills, error: skillError } = await supabase
      .from('skills')
      .select('id')
      .in('id', canonicalSkillIds);

    if (skillError) {
      return { profile: null, error: getErrorMessage(skillError, 'Could not validate your expertise skills.') };
    }

    const knownSkillIds = new Set((catalogueSkills ?? []).map((skill) => skill.id));
    if (knownSkillIds.size !== canonicalSkillIds.length) {
      return {
        profile: null,
        error: 'Choose expertise from the current skill catalogue before saving your profile.',
      };
    }
  }

  // Validate mandatory fields for completion: only the 6 required fields
  const hasTitle = fields.professionalTitle.trim().length > 0;
  const hasBio = fields.bio.trim().length > 0;
  const hasSkills = canonicalSkillIds.length > 0;
  const hasLearnerLevels = (fields.learnerLevels ?? []).length > 0;

  const isComplete = hasTitle && hasBio && hasSkills && hasLearnerLevels;
  const shouldPublish = fields.publish === true;

  if (shouldPublish) {
    // Verify mentor eligibility before publishing
    const { data: appData, error: applicationError } = await supabase
      .from('mentor_applications')
      .select('status, competency_verified, admin_approved')
      .eq('user_id', userId)
      .maybeSingle();

    if (applicationError) {
      return { profile: null, error: getErrorMessage(applicationError, 'Could not verify your approval status.') };
    }
    if (!appData || appData.status !== 'approved' || !appData.competency_verified || !appData.admin_approved) {
      return {
        profile: null,
        error: 'You cannot publish your profile until competency verification and administrator approval are satisfied.',
      };
    }

    if (!isComplete) {
      return {
        profile: null,
        error: 'Please fill in all required fields (professional title, biography, expertise, and learner level) before saving.',
      };
    }
  }

  // Derive availability & keep accepting_learners synchronized
  let availability: Availability = fields.availability ?? 'available';
  if (fields.acceptingLearners === false) {
    availability = 'unavailable';
  }
  const acceptingLearners = fields.acceptingLearners ?? availability !== 'unavailable';

  const updateFields: Record<string, unknown> = {
    professional_title: fields.professionalTitle.trim(),
    bio: fields.bio.trim(),
    location: (fields.location ?? '').trim(),
    experience_years: fields.experienceYears,
    education: (fields.education ?? '').trim(),
    certifications: fields.certifications ?? [],
    availability,
    mentorship_areas: fields.mentorshipAreas ?? [],
    skill_ids: canonicalSkillIds,
    company: (fields.company ?? '').trim(),
    work_experience: fields.workExperience ?? [],
    education_history: fields.educationHistory ?? [],
    learner_levels: fields.learnerLevels ?? [],
    mentorship_approach: (fields.mentorshipApproach ?? '').trim(),
    preferred_formats: fields.preferredFormats ?? [],
    languages: fields.languages ?? [],
    available_days: fields.availableDays ?? [],
    preferred_time_slots: fields.preferredTimeSlots ?? [],
    timezone: (fields.timezone ?? '').trim(),
    accepting_learners: acceptingLearners,
    linkedin_url: (fields.linkedinUrl ?? '').trim(),
    github_url: (fields.githubUrl ?? '').trim(),
    portfolio_url: (fields.portfolioUrl ?? '').trim(),
    website_url: (fields.websiteUrl ?? '').trim(),
    updated_at: new Date().toISOString(),
  };

  if (fields.avatarUrl !== undefined) {
    updateFields.avatar_url = fields.avatarUrl || null;
  }

  if (shouldPublish) {
    updateFields.profile_complete = true;
    updateFields.published = true;
  } else if (fields.publish === false) {
    // Save draft - do not mark published
    updateFields.published = false;
    updateFields.profile_complete = isComplete;
  }

  // Check whether the profile row already exists (created on admin approval)
  // so subsequent saves execute a pure UPDATE on editable columns only.
  const { data: existingProfile, error: existingError } = await supabase
    .from('mentor_profiles')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();

  if (existingError) {
    reportError('check existing profile', existingError);
    return { profile: null, error: getErrorMessage(existingError, 'Could not verify your mentor profile.') };
  }

  const { data, error } = existingProfile
    ? await supabase
        .from('mentor_profiles')
        .update(updateFields)
        .eq('user_id', userId)
        .select('*, profiles(id, full_name, avatar_url)')
        .single()
    : await supabase
        .from('mentor_profiles')
        .insert({ user_id: userId, ...updateFields })
        .select('*, profiles(id, full_name, avatar_url)')
        .single();

  if (error || !data) {
    if (error) reportError('save profile', error);
    return { profile: null, error: getErrorMessage(error, 'Could not save your mentor profile.') };
  }

  return { profile: mapProfile(data as DbMentorProfile) };
}

export async function syncMentorProfileAvatar(
  userId: string,
  avatarUrl: string | null
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from('mentor_profiles')
    .update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() })
    .eq('user_id', userId).select('user_id').single();

  if (error) {
    reportError('sync avatar', error);
    throw new Error(getErrorMessage(error, 'Could not save the picture to your mentor profile. Please try again.'));
  }
}

export async function getEligibleMentors(): Promise<Mentor[]> {
  const supabase = createClient();
  const [mentorsResult, skillsList] = await Promise.all([
    supabase
      .from('mentor_profiles')
      .select('*, profiles!inner(id, full_name, avatar_url)')
      .eq('activated', true)
      .eq('profile_complete', true)
      .eq('published', true)
      .order('rating', { ascending: false }),
    fetchSkillCatalogue(),
  ]);

  if (mentorsResult.error) {
    reportError('load eligible mentors', mentorsResult.error);
    return [];
  }

  const priority: Record<Availability, number> = { available: 0, limited: 1, unavailable: 2 };
  return (mentorsResult.data as DbMentorProfile[])
    .map((row) => mapMentor(row, skillsList))
    .sort((a, b) => {
      const diff = priority[a.profile.availability] - priority[b.profile.availability];
      return diff !== 0 ? diff : b.profile.rating - a.profile.rating;
    });
}

export async function getEligibleMentor(idOrUserId: string): Promise<Mentor | null> {
  const supabase = createClient();
  const [mentorResult, skillsList] = await Promise.all([
    (async () => {
      let { data } = await supabase
        .from('mentor_profiles')
        .select('*, profiles!inner(id, full_name, avatar_url)')
        .eq('user_id', idOrUserId)
        .maybeSingle();

      if (!data) {
        const res = await supabase
          .from('mentor_profiles')
          .select('*, profiles!inner(id, full_name, avatar_url)')
          .eq('id', idOrUserId)
          .maybeSingle();
        data = res.data;
      }
      return data;
    })(),
    fetchSkillCatalogue(),
  ]);

  if (!mentorResult) return null;
  return mapMentor(mentorResult as DbMentorProfile, skillsList);
}

export async function getLearnerMentorRecommendations(signal: AbortSignal): Promise<LearnerMentorRecommendations> {
  const { data, error } = await createClient()
    .rpc('get_learner_mentor_recommendations')
    .abortSignal(signal);

  if (error) {
    if (!signal.aborted) reportError('load learner mentor recommendations', error);
    throw error;
  }
  const result = data as DbLearnerMentorRecommendations | null;
  if (
    typeof result?.profile_complete !== 'boolean'
    || typeof result.has_selected_skills !== 'boolean'
    || !Array.isArray(result.recommendations)
  ) {
    throw new Error('Could not load mentor recommendations.');
  }

  return {
    profileComplete: result.profile_complete,
    hasSelectedSkills: result.has_selected_skills,
    recommendations: result.recommendations.map((row) => ({
      mentor: { user: mapMentorUser(row), profile: mapProfile(row), skills: row.skills },
      matchScore: row.match_score,
      matchingSkills: row.matching_skills,
      relatedMatchingSkills: row.related_matching_skills,
      matchPercentage: row.match_percentage,
    })),
  };
}
