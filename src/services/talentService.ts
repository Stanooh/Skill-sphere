import { createClient } from '@/lib/supabase/client';
import type { TalentProfile, Skill, SkillLevel } from '@/types';

export { createEmployerContactRequest } from './contactRequestService';

type PublicTalentRow = {
  student_id: string; full_name: string | null; avatar_url: string | null;
  bio: string; location: string; education: string; learning_goal: string;
  skill_levels: Record<string, SkillLevel>; skills: Skill[];
  endorsements: TalentProfile['endorsements']; published_at: string;
};

export async function fetchTalentProfiles(studentId?: string, signal?: AbortSignal): Promise<TalentProfile[]> {
  const request = createClient().rpc('list_public_talent', { p_student_id: studentId ?? null })
    .select('student_id,full_name,avatar_url,bio,location,education,learning_goal,skill_levels,skills,endorsements,published_at');
  if (signal) request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw new Error('Could not load the talent directory. Please try again.');
  if (!Array.isArray(data)) throw new Error('The directory returned an unexpected response.');
  return data.map((row: PublicTalentRow) => ({
    user: { id: row.student_id, name: row.full_name || 'Learner', avatar: row.avatar_url ?? undefined },
    profile: { bio: row.bio, location: row.location, education: row.education, learningGoal: row.learning_goal, skillLevels: row.skill_levels },
    skills: row.skills, endorsements: row.endorsements, publishedAt: row.published_at,
  }));
}

export interface TalentFilterOptions {
  query?: string;
  skillId?: string;
  careerArea?: string;
  sortBy?: 'recent' | 'skills' | 'recommended';
}

export function searchTalentWithOptions(talent: TalentProfile[], options: TalentFilterOptions): TalentProfile[] {
  let profiles = [...talent];

  if (options.query) {
    const q = options.query.toLowerCase().trim();
    profiles = profiles.filter((t) => {
      const nameMatch = (t.user.name || '').toLowerCase().includes(q);
      const bioMatch = (t.profile.bio || '').toLowerCase().includes(q);
      const locMatch = (t.profile.location || '').toLowerCase().includes(q);
      const goalMatch = (t.profile.learningGoal || '').toLowerCase().includes(q);
      const skillMatch = t.skills.some((s) => (s.name || '').toLowerCase().includes(q));
      return nameMatch || bioMatch || locMatch || goalMatch || skillMatch;
    });
  }

  if (options.skillId) {
    profiles = profiles.filter((t) => t.skills.some((skill) => skill.id === options.skillId));
  }

  if (options.careerArea) {
    const areaLower = options.careerArea.toLowerCase();
    profiles = profiles.filter(
      (t) =>
        t.endorsements.some((endorsement) => endorsement.careerAreas.some((area) => area.toLowerCase().includes(areaLower))) ||
        (t.profile.learningGoal || '').toLowerCase().includes(areaLower) ||
        (t.profile.bio || '').toLowerCase().includes(areaLower)
    );
  }

  if (options.sortBy === 'skills') {
    profiles.sort((a, b) => b.skills.length - a.skills.length);
  } else if (options.sortBy === 'recommended') {
    profiles.sort((a, b) => b.endorsements.length - a.endorsements.length);
  } else {
    profiles.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
  }

  return profiles;
}
