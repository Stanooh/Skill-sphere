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

const requestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(2000),
});

const responseSchema = z.object({
  content: z.string().trim().min(1).max(12000),
  includeRoadmapLink: z.boolean(),
});

export async function POST(request: Request) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Please enter a valid question.' }, { status: 400 });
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

  const conversationId = parsed.data.conversationId;
  if (conversationId) {
    const { data: owned, error: lookupError } = await supabase
      .from('career_conversations')
      .select('id')
      .eq('id', conversationId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (lookupError) return apiError('Could not load the conversation.', 500, lookupError);
    if (!owned) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
  }

  const [{ data: learnerProfile, error: profileError }, { data: messages, error: messagesError }] = await Promise.all([
    supabase.from('learner_profiles').select('education,learning_goal,target_timeframe,available_hours_per_week,skill_ids,skill_levels').eq('user_id', user.id).maybeSingle(),
    conversationId ? supabase
      .from('career_messages')
      .select('role,content')
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false }).order('role', { ascending: true })
      .limit(16) : Promise.resolve({ data: [], error: null }),
  ]);
  if (profileError || messagesError) return apiError('Could not load your learner context.', 500, profileError, messagesError);
  const { data: reserved, error: quotaError } = await supabase.rpc('reserve_ai_request', { p_endpoint: 'career-advisor' });
  if (quotaError) return apiError('Could not check the generation limit.', 503, quotaError);
  if (!reserved) return NextResponse.json({ error: 'Hourly AI usage limit reached. Please try again later.' }, { status: 429 });

  const context = {
    name: user.user_metadata?.name ?? user.email,
    profile: learnerProfile
      ? {
          education: learnerProfile.education,
          learningGoal: learnerProfile.learning_goal,
          targetTimeframe: learnerProfile.target_timeframe,
          availableHoursPerWeek: learnerProfile.available_hours_per_week,
          skillIds: learnerProfile.skill_ids,
          skillLevels: learnerProfile.skill_levels,
        }
      : null,
  };

  const prompt = [
    'You are the SkillSphere Career Advisor. Give practical, personalized career guidance.',
    'Do not promise jobs or guaranteed employment. Do not invent qualifications or profile data.',
    'Adapt to the learner information supplied below. Distinguish estimates and suggestions.',
    'Return only JSON with keys content and includeRoadmapLink.',
    `Learner context: ${JSON.stringify(context)}`,
    `Recent conversation: ${JSON.stringify(messages?.reverse() ?? [])}`,
    `Learner question: ${parsed.data.message}`,
  ].join('\n');

  try {
    const ai = createGeminiClient();
    const { response: result, modelUsed } = await generateContentWithFallback(ai, {
      contents: prompt,
      config: { responseMimeType: 'application/json', maxOutputTokens: 4096 },
    });
    const text = result.text ?? '';
    if (!text.trim()) {
      console.error(`[career-advisor] empty response from model=${modelUsed}`);
      return NextResponse.json({ error: 'The AI returned an empty response. Please try again.' }, { status: 502 });
    }
    const response = responseSchema.parse(parseGeminiJson(text));

    const { data: savedId, error: saveError } = await supabase.rpc('save_career_exchange', {
      p_conversation_id: conversationId ?? null, p_question: parsed.data.message, p_answer: response.content,
    });
    if (saveError || !savedId) return apiError('Could not save the conversation.', 500, saveError);
    return NextResponse.json({ conversationId: savedId, ...response });
  } catch (error) {
    console.error('[career-advisor] generation failed:', error instanceof Error ? error.message : String(error));
    return apiError(geminiErrorMessage(error), 502, error);
  }
}
