import { createClient } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/network';
import type { StudentRecommendation, RecommendationApprovalStatus } from '@/types';

type DbRecommendation = {
  id: string;
  mentor_id: string;
  student_id: string;
  strengths: string[];
  technical_skills: string[];
  communication_assessment: string;
  problem_solving_assessment: string;
  achievements: string[];
  career_areas: string[];
  recommendation: string;
  student_approval_status: RecommendationApprovalStatus;
  admin_action: 'none' | 'endorsed' | 'hidden' | 'flagged';
  created_at: string;
  updated_at: string;
};

function mapRec(row: DbRecommendation): StudentRecommendation {
  return {
    id: row.id,
    mentorId: row.mentor_id,
    studentId: row.student_id,
    strengths: row.strengths ?? [],
    technicalSkills: row.technical_skills ?? [],
    communicationAssessment: row.communication_assessment,
    problemSolvingAssessment: row.problem_solving_assessment,
    achievements: row.achievements ?? [],
    careerAreas: row.career_areas ?? [],
    recommendation: row.recommendation,
    studentApprovalStatus: row.student_approval_status,
    adminAction: row.admin_action,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

type RecommendationContent = Pick<StudentRecommendation, 'strengths' | 'technicalSkills' | 'communicationAssessment' | 'problemSolvingAssessment' | 'achievements' | 'careerAreas' | 'recommendation'>;

function contentValues(data: RecommendationContent) {
  return {
    strengths: data.strengths, technical_skills: data.technicalSkills,
    communication_assessment: data.communicationAssessment, problem_solving_assessment: data.problemSolvingAssessment,
    achievements: data.achievements, career_areas: data.careerAreas, recommendation: data.recommendation,
  };
}

async function listRecommendations(column?: 'student_id' | 'mentor_id', id?: string) {
  let query = createClient().from('student_recommendations').select('*');
  if (column && id) query = query.eq(column, id);
  const { data, error } = await query.order('created_at', { ascending: false });
  if (error) throw new Error(getErrorMessage(error, 'Could not load recommendations.'));
  return (data ?? []).map(mapRec);
}

export const fetchRecommendationsForMentor = (id: string) => listRecommendations('mentor_id', id);
export const fetchRecommendationsForStudent = (id: string) => listRecommendations('student_id', id);
export const fetchAllRecommendations = () => listRecommendations();

export async function createRecommendation(data: RecommendationContent & { studentId: string }) {
  const { data: row, error } = await createClient().rpc('submit_student_recommendation', {
    p_student_id: data.studentId,
    p_strengths: data.strengths,
    p_technical_skills: data.technicalSkills,
    p_communication_assessment: data.communicationAssessment,
    p_problem_solving_assessment: data.problemSolvingAssessment,
    p_achievements: data.achievements,
    p_career_areas: data.careerAreas,
    p_recommendation: data.recommendation,
  }).maybeSingle<DbRecommendation>();
  if (error) throw new Error(getErrorMessage(error, 'Could not create the recommendation.'));
  if (!row) throw new Error('The recommendation was not saved. Please try again.');
  return mapRec(row);
}

export async function updateRecommendation(id: string, mentorId: string, data: RecommendationContent, expectedUpdate: string) {
  const { data: row, error } = await createClient().from('student_recommendations').update(contentValues(data))
    .eq('id', id).eq('mentor_id', mentorId).eq('updated_at', expectedUpdate).select('*').single();
  if (error) throw new Error(error.code === 'PGRST116'
    ? 'This recommendation changed. Refresh before editing it again.'
    : getErrorMessage(error, 'Could not update the recommendation.'));
  return mapRec(row);
}

export async function withdrawRecommendation(id: string, mentorId: string) {
  const { error } = await createClient().from('student_recommendations').delete()
    .eq('id', id).eq('mentor_id', mentorId).select('id').single();
  if (error) throw new Error(getErrorMessage(error, 'Could not withdraw the recommendation.'));
}

export async function adminDeleteRecommendation(id: string, note: string) {
  const { error } = await createClient().rpc('admin_remove_recommendation', { p_id: id, p_note: note });
  if (error) throw new Error(getErrorMessage(error, 'Could not remove the recommendation.'));
}

export async function updateStudentApproval(
  id: string,
  status: Exclude<RecommendationApprovalStatus, 'pending'>,
  expectedUpdate: string,
  allowEmployerDiscovery: boolean,
): Promise<StudentRecommendation | null> {
  const { data: row, error } = await createClient().rpc('respond_to_student_recommendation', {
    p_recommendation_id: id,
    p_decision: status,
    p_expected_updated_at: expectedUpdate,
    p_allow_employer_discovery: allowEmployerDiscovery,
  }).maybeSingle<DbRecommendation>();
  if (error) throw new Error(getErrorMessage(error, 'Could not record your recommendation decision.'));
  return row ? mapRec(row) : null;
}
