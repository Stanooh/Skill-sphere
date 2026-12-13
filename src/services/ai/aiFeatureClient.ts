import type { CareerAdvisorMessage, LearningRoadmap } from '@/types';
import { requestJson } from '@/lib/network';

const CLIENT_TIMEOUT_MS = 55_000;

type DbRoadmapRow = {
  id: string;
  user_id?: string;
  created_at?: string;
  roadmap_data: {
    title: string;
    targetCareerOrSkill: string;
    startingLevel: string;
    targetLevel: string;
    overallEstimatedDuration: string;
    availableHoursPerWeek?: number;
    stages: Array<{
      id: string;
      title: string;
      description: string;
      estimatedDuration: string;
      topics: Array<{ id: string; title: string }>;
      exercises: Array<{ id: string; title: string }>;
      projects: Array<{ id: string; title: string }>;
      resources: Array<{ title: string; url?: string; suggestedSearch?: string }>;
      milestones: Array<{ id: string; title: string; completionCriteria: string }>;
    }>;
  };
};

type DbProgressRow = {
  roadmap_id: string;
  stage_id: string;
  item_id: string;
  item_type: string;
  completed: boolean;
};

function mapDbRoadmap(
  saved: DbRoadmapRow,
  completedSet?: Set<string>
): LearningRoadmap {
  const data = saved.roadmap_data;
  const phases = data.stages.map((stage) => ({
    id: stage.id,
    title: stage.title,
    description: `${stage.description}\n\nEstimated duration: ${stage.estimatedDuration}`,
    milestones: stage.milestones.map((milestone) => {
      const done = completedSet?.has(`${saved.id}:${stage.id}:milestone:${milestone.id}`) ?? false;
      return {
        id: milestone.id,
        title: milestone.title,
        skill: milestone.completionCriteria,
        description: milestone.completionCriteria,
        status: (done ? 'completed' : 'available') as 'completed' | 'available',
        topics: stage.topics.map((topic) => topic.title),
        project: stage.projects.map((project) => project.title).join('; ') || 'Complete the stage exercises',
      };
    }),
  }));

  const allMilestones = phases.flatMap((p) => p.milestones);
  const completedCount = allMilestones.filter((m) => m.status === 'completed').length;
  const progress = allMilestones.length > 0 ? Math.round((completedCount / allMilestones.length) * 100) : 0;

  return {
    id: saved.id,
    learnerId: saved.user_id ?? '',
    careerPath: data.targetCareerOrSkill,
    currentLevel: data.startingLevel as LearningRoadmap['currentLevel'],
    targetTimeline: data.overallEstimatedDuration,
    hoursPerWeek: data.availableHoursPerWeek,
    progress,
    createdAt: saved.created_at ?? new Date().toISOString(),
    phases,
  };
}

export async function askCareerAdvisor(
  message: string,
  conversationId: string | undefined,
  requestId: string,
  signal?: AbortSignal
): Promise<{ conversationId: string; message: CareerAdvisorMessage }> {
  const fallback = 'Could not get a career response.';
  const data = await requestJson<Record<string, unknown>>('/api/ai/career-advisor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, conversationId, requestId }),
    signal,
  }, fallback, CLIENT_TIMEOUT_MS);

  if (typeof data.content !== 'string' || typeof data.conversationId !== 'string') {
    throw new Error(fallback);
  }

  return {
    conversationId: data.conversationId,
    message: {
      id: `assistant-${Date.now()}`,
      role: 'assistant',
      content: data.content,
      createdAt: new Date().toISOString(),
      includeRoadmapLink: Boolean(data.includeRoadmapLink),
    },
  };
}

export async function getAiRoadmaps(): Promise<LearningRoadmap[]> {
  const fallback = 'Could not load your saved roadmaps and progress.';
  const data = await requestJson<{ roadmaps: DbRoadmapRow[]; progress: DbProgressRow[] }>(
    '/api/ai/roadmaps', { method: 'GET' }, fallback, 15_000
  );
  if (!Array.isArray(data.roadmaps) || !Array.isArray(data.progress)) {
    throw new Error(fallback);
  }
  const rows: DbRoadmapRow[] = data.roadmaps;
  const progressRows: DbProgressRow[] = data.progress;
  const completedSet = new Set(progressRows.filter((p) => p.completed)
    .map((p) => `${p.roadmap_id}:${p.stage_id}:${p.item_type}:${p.item_id}`));
  return rows.map((row) => mapDbRoadmap(row, completedSet));
}

export async function generateAiRoadmap(input: {
  careerGoal: string;
  startingLevel: 'beginner' | 'intermediate' | 'advanced' | 'expert';
  targetLevel: 'beginner' | 'intermediate' | 'advanced' | 'expert';
  availableHoursPerWeek: number;
  targetTimeframe: string;
  existingSkills: string[];
  interests: string[];
}): Promise<LearningRoadmap> {
  const fallback = 'Could not generate a roadmap.';
  const data = await requestJson<{ roadmap?: DbRoadmapRow }>('/api/ai/roadmaps', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }, fallback, CLIENT_TIMEOUT_MS);

  if (!data.roadmap?.id || !Array.isArray(data.roadmap.roadmap_data?.stages)) throw new Error(fallback);
  return mapDbRoadmap(data.roadmap);
}
