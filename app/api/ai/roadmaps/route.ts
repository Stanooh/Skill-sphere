import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { apiError } from '@/lib/apiError';
import {
  createGeminiClient,
  generateContentWithFallback,
  geminiErrorMessage,
  parseGeminiJson,
} from '@/lib/gemini';

export const maxDuration = 60;

const resourceSchema = z.object({
  title: z.string(),
  url: z.string().optional(),
  suggestedSearch: z.string().optional(),
});

const stageSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  estimatedDuration: z.string(),
  topics: z.array(z.object({ id: z.string(), title: z.string(), completed: z.boolean().optional() })),
  exercises: z.array(z.object({ id: z.string(), title: z.string(), completed: z.boolean().optional() })),
  projects: z.array(z.object({ id: z.string(), title: z.string(), completed: z.boolean().optional() })),
  resources: z.array(resourceSchema),
  milestones: z.array(z.object({ id: z.string(), title: z.string(), completionCriteria: z.string(), completed: z.boolean().optional() })),
});

const roadmapSchema = z.object({
  title: z.string(),
  targetCareerOrSkill: z.string(),
  startingLevel: z.string(),
  targetLevel: z.string(),
  overallEstimatedDuration: z.string(),
  stages: z.array(stageSchema).min(1).max(12),
});

const requestSchema = z.object({
  careerGoal: z.string().trim().min(1).max(150),
  startingLevel: z.enum(['beginner', 'intermediate', 'advanced', 'expert']),
  targetLevel: z.enum(['beginner', 'intermediate', 'advanced', 'expert']),
  availableHoursPerWeek: z.number().int().min(1).max(168),
  targetTimeframe: z.string().trim().min(1).max(100),
  existingSkills: z.array(z.string().max(100)).max(50).default([]),
  interests: z.array(z.string().max(100)).max(30).default([]),
});

export async function GET() {
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (!auth.user) return apiError('Authentication required.', 401, authError);

  const [{ data, error }, { data: progressRows, error: progressError }] = await Promise.all([
    supabase
      .from('learning_roadmaps')
      .select('*')
      .eq('user_id', auth.user.id)
      .neq('status', 'archived')
      .order('created_at', { ascending: false }),
    supabase
      .from('roadmap_progress')
      .select('roadmap_id, stage_id, item_id, item_type, completed')
      .eq('user_id', auth.user.id)
      .eq('completed', true),
  ]);

  if (error || progressError) return apiError('Could not load roadmaps and progress.', 500, error, progressError);
  return NextResponse.json({ roadmaps: data ?? [], progress: progressRows ?? [] });
}

export async function POST(request: Request) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please provide valid roadmap inputs.' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) return apiError('Authentication required.', 401, authError);

  const { data: profile, error: roleError } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();
  if (roleError) return apiError('Could not verify learner access.', 500, roleError);
  if (profile?.role !== 'learner') {
    return NextResponse.json({ error: 'Learner access required.' }, { status: 403 });
  }

  const { data: reserved, error: quotaError } = await supabase.rpc('reserve_ai_request', { p_endpoint: 'roadmap' });
  if (quotaError) return apiError('Could not check the generation limit.', 503, quotaError);
  if (!reserved) {
    return NextResponse.json({ error: 'Hourly roadmap generation limit reached. Please try again later.' }, { status: 429 });
  }

  const prompt = [
    'Generate a practical, personalized learning roadmap as valid JSON only.',
    'Do not guarantee jobs or mastery. Do not fabricate resource URLs.',
    'Use official documentation URLs only when certain; otherwise use suggestedSearch instead.',
    `Learner inputs: ${JSON.stringify(parsed.data)}`,
    'Schema: {title,targetCareerOrSkill,startingLevel,targetLevel,overallEstimatedDuration,stages:[{id,title,description,estimatedDuration,topics:[{id,title}],exercises:[{id,title}],projects:[{id,title}],resources:[{title,url?,suggestedSearch?}],milestones:[{id,title,completionCriteria}]}]}',
  ].join('\n');

  try {
    const ai = createGeminiClient();
    const { response: result, modelUsed } = await generateContentWithFallback(ai, {
      contents: prompt,
      config: { responseMimeType: 'application/json', temperature: 0.7, maxOutputTokens: 8192 },
    });
    const text = result.text ?? '';
    if (!text.trim()) {
      console.error(`[roadmaps] empty response from model=${modelUsed}`);
      return NextResponse.json({ error: 'The AI returned an empty roadmap. Please try again.' }, { status: 502 });
    }
    const roadmap = roadmapSchema.parse(parseGeminiJson(text));

    const { data: saved, error } = await supabase
      .from('learning_roadmaps')
      .insert({
        user_id: user.id,
        title: roadmap.title,
        career_goal: roadmap.targetCareerOrSkill,
        starting_level: roadmap.startingLevel,
        target_level: roadmap.targetLevel,
        estimated_duration: roadmap.overallEstimatedDuration,
        roadmap_data: { ...roadmap, availableHoursPerWeek: parsed.data.availableHoursPerWeek },
      })
      .select('*')
      .single();
    if (error || !saved) {
      console.error('[roadmaps] supabase insert failed:', error?.message);
      return apiError('The roadmap was generated but could not be saved.', 500, error);
    }

    return NextResponse.json({ roadmap: saved });
  } catch (error) {
    console.error('[roadmaps] generation failed:', error instanceof Error ? error.message : String(error));
    return apiError(geminiErrorMessage(error), 502, error);
  }
}
