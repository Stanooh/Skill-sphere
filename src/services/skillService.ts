import { createClient } from '@/lib/supabase/client';
import type { Skill } from '@/types';

export interface SkillWithMentorCount extends Skill { mentorCount: number }

export async function fetchSkillCatalogue(): Promise<Skill[]> {
  const { data, error } = await createClient().from('skills').select('id,name,category,related_skill_ids').order('name');
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({ id: row.id, name: row.name, category: row.category, relatedSkillIds: row.related_skill_ids ?? [] }));
}

export async function getDynamicSkillsWithMentorCounts(): Promise<SkillWithMentorCount[]> {
  const { data, error } = await createClient().rpc('get_skills_with_mentor_counts');
  if (error) throw new Error(error.message);
  return (data ?? []).map((row: { skill_id: string; skill_name: string; category: string; mentor_count: number }) => ({
    id: row.skill_id, name: row.skill_name, category: row.category, mentorCount: Number(row.mentor_count),
  }));
}
