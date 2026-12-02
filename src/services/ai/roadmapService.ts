import type { LearningRoadmap } from '@/types';

export function getCareerPaths(): string[] {
  return [
    'Frontend Developer',
    'Backend Developer',
    'Full-Stack Developer',
    'UI/UX Designer',
    'Data Analyst',
    'Data Scientist',
    'Mobile Developer',
    'DevOps Engineer',
    'Cybersecurity Specialist',
  ];
}

export function getRoadmapProgress(roadmap: LearningRoadmap): number {
  const allMilestones = roadmap.phases.flatMap((p) => p.milestones);
  const completed = allMilestones.filter((m) => m.status === 'completed').length;
  return allMilestones.length > 0 ? Math.round((completed / allMilestones.length) * 100) : 0;
}
