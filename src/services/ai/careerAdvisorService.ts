import type { CareerAdvisorMessage } from '@/types';

export function getWelcomeMessage(name: string): CareerAdvisorMessage {
  const firstName = name.split(' ')[0];
  return {
    id: `msg-welcome-${Date.now()}`,
    role: 'assistant',
    content: `Hi ${firstName}. I'm your AI Career Advisor. Based on your SkillSphere profile, I can give you personalized guidance on career paths, skills to learn next, and projects to build. Ask me anything about your career or learning direction.`,
    createdAt: new Date().toISOString(),
  };
}
