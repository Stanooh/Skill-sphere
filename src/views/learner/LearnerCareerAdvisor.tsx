'use client';

import { useState, useRef, useEffect, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Avatar } from '@/components/ui/Avatar';
import { EmptyState } from '@/components/ui';
import { Send, Sparkles, Trash2, ArrowRight, UserCircle, Target, Clock } from 'lucide-react';
import type { CareerAdvisorMessage, LearnerContext } from '@/types';
import {
  getWelcomeMessage,
} from '@/services/ai/careerAdvisorService';
import { askCareerAdvisor, getAiRoadmaps } from '@/services/ai/aiFeatureClient';
import { useSkillCatalogue } from '@/components/profile/useSkillCatalogue';
import { createClient } from '@/lib/supabase/client';
import { getErrorMessage, requestJson } from '@/lib/network';
import type { SkillLevel } from '@/types';

const suggestedQuestions = [
  'What should I learn next?',
  'What career paths fit my skills?',
  'How can I become a frontend developer?',
  'What projects should I build?',
  'Should I learn TypeScript?',
  'How do I prepare for a software engineering career?',
];

type SavedConversations = {
  conversations: Array<{
    id: string;
    career_messages: Array<{ role: 'user' | 'assistant'; content: string; created_at: string }>;
  }>;
};

export function LearnerCareerAdvisorPage() {
  const catalogue = useSkillCatalogue();
  const { user } = useAuth();
  const { show } = useToast();
  const router = useRouter();
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const requestPending = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string>();
  const [messages, setMessages] = useState<CareerAdvisorMessage[]>(() =>
    user ? [getWelcomeMessage(user.name)] : []
  );
  const [profileLoading, setProfileLoading] = useState(true);
  const [supabaseProfile, setSupabaseProfile] = useState<{
    profileComplete: boolean;
    skillIds: string[];
    skillLevels: Record<string, SkillLevel>;
    learningGoal: string;
    targetTimeframe: string;
    availableHoursPerWeek: number;
  } | null>(null);
  const [latestRoadmapGoal, setLatestRoadmapGoal] = useState<string | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const supabase = createClient();

    void Promise.all([
      supabase
        .from('learner_profiles')
        .select('profile_complete, skill_ids, skill_levels, learning_goal, target_timeframe, available_hours_per_week')
        .eq('user_id', user.id)
        .maybeSingle(),
      getAiRoadmaps(),
      requestJson<SavedConversations>('/api/ai/career-conversations', {}, 'Could not load your conversations.'),
    ]).then(([lpRes, roadmaps, convResult]) => {
      if (!active) return;
      if (lpRes.error) throw new Error(getErrorMessage(lpRes.error, 'Could not load your saved advisor context.'));

      const lp = lpRes.data;
      if (lp) {
        const skillIds = Array.isArray(lp.skill_ids) ? (lp.skill_ids as string[]) : [];
        setSupabaseProfile({
          profileComplete: Boolean(lp.profile_complete) || skillIds.length > 0 || Boolean(lp.learning_goal),
          skillIds,
          skillLevels: (lp.skill_levels as Record<string, SkillLevel>) ?? {},
          learningGoal: (lp.learning_goal as string) || 'Not set yet',
          targetTimeframe: (lp.target_timeframe as string) || 'Not set',
          availableHoursPerWeek: Number(lp.available_hours_per_week) || 0,
        });
      }
      setProfileLoading(false);

      if (roadmaps.length > 0) {
        setLatestRoadmapGoal(roadmaps[0].careerPath);
      }

      const latest = convResult.conversations?.[0];
      if (latest) {
        setConversationId(latest.id);
        setMessages(
          latest.career_messages.map((message, index) => ({
            id: `${latest.id}-${index}`,
            role: message.role,
            content: message.content,
            createdAt: message.created_at,
          }))
        );
      }
    }).catch((error: unknown) => {
      if (active) {
        setProfileLoading(false);
        setErrorMsg(getErrorMessage(error, 'Could not load your saved advisor context.'));
      }
    });

    return () => {
      active = false;
    };
  }, [user]);

  if (!user) return null;

  const skills = supabaseProfile ? catalogue.filter((skill) => supabaseProfile.skillIds.includes(skill.id)) : [];

  const context: LearnerContext = {
    name: user.name,
    skills: skills.map((s) => ({ name: s.name, level: supabaseProfile?.skillLevels[s.id] ?? 'beginner' })),
    learningGoal: supabaseProfile?.learningGoal ?? 'Not set yet',
    targetTimeframe: supabaseProfile?.targetTimeframe ?? 'Not set',
    availableHoursPerWeek: supabaseProfile?.availableHoursPerWeek ?? 0,
    roadmapGoal: latestRoadmapGoal,
    roadmapProgress: undefined,
  };

  const profileComplete = supabaseProfile?.profileComplete ?? false;

  const sendQuestion = async (question: string, appendUserBubble: boolean) => {
    const trimmed = question.trim();
    if (!trimmed || requestPending.current) return;
    requestPending.current = true;
    setLoading(true);
    setErrorMsg(null);
    setLastFailedQuestion(null);
    if (appendUserBubble) {
      setMessages((current) => [
        ...current,
        { id: `user-${Date.now()}`, role: 'user', content: trimmed, createdAt: new Date().toISOString() },
      ]);
    }
    try {
      const result = await askCareerAdvisor(trimmed, conversationId);
      setConversationId(result.conversationId);
      setMessages((current) => [...current, result.message]);
    } catch (error) {
      const msg = getErrorMessage(error, 'Could not get a career response.');
      setErrorMsg(msg);
      setLastFailedQuestion(trimmed);
      show(msg, 'error');
    } finally {
      requestPending.current = false;
      setLoading(false);
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || requestPending.current) return;
    setInput('');
    await sendQuestion(trimmed, true);
  };

  const handleSuggested = (q: string) => {
    setInput(q);
  };

  const handleClear = async () => {
    if (requestPending.current) return;
    requestPending.current = true;
    setClearing(true);
    const fallback = 'Could not delete the conversation. Please try again.';
    try {
      if (conversationId) {
        const result = await requestJson<{ success?: boolean }>(
          `/api/ai/career-conversations/${conversationId}`, { method: 'DELETE' }, fallback
        );
        if (result.success !== true) throw new Error(fallback);
      }
      setConversationId(undefined);
      setMessages([getWelcomeMessage(user.name)]);
      setErrorMsg(null);
      setLastFailedQuestion(null);
    } catch (error) {
      show(getErrorMessage(error, fallback), 'error');
    } finally {
      requestPending.current = false;
      setClearing(false);
    }
  };

  return (
    <DashboardLayout>
      <PageHeader
        title="AI Career Advisor"
        description="Get personalized career guidance based on your skills, goals, and progress."
        action={
          <Button variant="secondary" size="sm" disabled={loading || clearing} onClick={handleClear}>
            <Trash2 className="w-4 h-4" /> New Conversation
          </Button>
        }
      />

      {profileLoading ? (
        <div className="card p-12 text-center text-sm text-ink-300">Loading your career profile...</div>
      ) : !profileComplete ? (
        <div className="card">
          <EmptyState
            icon={<UserCircle className="w-6 h-6" />}
            title="Complete your profile first"
            description="Your Career Advisor can provide more personalized guidance once you add your skills and career goals."
            action={<Link href="/learner/profile"><Button>Complete Profile</Button></Link>}
          />
        </div>
      ) : (
        <div className="grid lg:grid-cols-3 gap-6">
          {/* Chat */}
          <div className="lg:col-span-2 min-w-0">
            <div className="card flex flex-col h-[calc(100dvh-15rem)] min-h-[420px] lg:h-[600px]">
              {/* Messages */}
              <div ref={scrollRef} className="flex-1 overflow-y-auto scrollbar-thin px-5 py-4 space-y-4">
                {messages.map((msg) => (
                  <div key={msg.id} className={`flex gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                    {msg.role === 'assistant' ? (
                      <div className="w-8 h-8 rounded-full bg-brand flex items-center justify-center shrink-0">
                        <Sparkles className="w-4 h-4 text-white" />
              </div>
                    ) : (
                      <Avatar src={user.avatar} name={user.name} size="sm" />
                    )}
                    <div className={`max-w-[80%] ${msg.role === 'user' ? 'text-right' : ''}`}>
                      <div className={`inline-block text-left rounded-2xl px-4 py-3 ${
                        msg.role === 'user'
                          ? 'bg-brand text-white rounded-tr-sm'
                          : 'bg-ink-50 text-ink rounded-tl-sm'
                      }`}>
                        <p className="text-sm whitespace-pre-line">{msg.content}</p>
              </div>
                      {msg.includeRoadmapLink && (
                        <div className="mt-2">
                          <Button size="sm" variant="secondary" onClick={() => router.push('/learner/roadmap/create')}>
                            <Sparkles className="w-3.5 h-3.5" /> Generate My Roadmap
                          </Button>
                </div>
                      )}
                      {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
                    {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
                ))}

                {loading && (
                  <div className="flex gap-3">
                    <div className="w-8 h-8 rounded-full bg-brand flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4 text-white" />
                      {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
                    <div className="bg-ink-50 rounded-2xl rounded-tl-sm px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-ink-300 animate-pulse" />
                        <span className="w-2 h-2 rounded-full bg-ink-300 animate-pulse" style={{ animationDelay: '150ms' }} />
                        <span className="w-2 h-2 rounded-full bg-ink-300 animate-pulse" style={{ animationDelay: '300ms' }} />
                        <span className="text-sm text-ink-400 ml-1.5">Thinking...</span>
              </div>
                      {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}

                {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
                    {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
                )}
                {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {/* Suggested questions */}
              {messages.length <= 1 && !loading && (
                <div className="px-5 pb-3 flex flex-wrap gap-2">
                  {suggestedQuestions.map((q) => (
                    <button
                      key={q}
                      onClick={() => handleSuggested(q)}
                      className="text-sm px-3 py-1.5 rounded-full border border-ink-200 text-ink-500 hover:border-brand hover:text-brand-700 hover:bg-brand-50 transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                  {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
              )}

              {/* Input */}
              <div className="border-t border-ink-100 p-4">
                <form onSubmit={handleSend} className="flex gap-2">
                  <input
                    className="input flex-1"
                    placeholder="Ask a question about your career..."
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={loading}
                  />
                  <Button type="submit" disabled={!input.trim() || loading}>
                    <Send className="w-4 h-4" />
                  </Button>
                </form>
                {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Context panel */}
          <div>
            <div className="card p-5">
              <h3 className="font-semibold text-ink mb-4 flex items-center gap-2">
                <Target className="w-4 h-4 text-brand" /> Your Career Context
              </h3>
              <div className="space-y-4">
                <div>
                  <p className="text-xs font-medium text-ink-400 uppercase tracking-wider mb-1.5">Career Goal</p>
                  <p className="text-sm font-medium text-ink">{context.learningGoal}</p>
                  {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
                <div>
                  <p className="text-xs font-medium text-ink-400 uppercase tracking-wider mb-1.5">Current Skills</p>
                  <div className="flex flex-wrap gap-1.5">
                    {skills.length > 0 ? skills.map((s) => (
                      <Badge key={s.id} variant="gray">{s.name}</Badge>
                    )) : <span className="text-sm text-ink-400">No skills selected</span>}
                    {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
                  {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
                <div>
                  <p className="text-xs font-medium text-ink-400 uppercase tracking-wider mb-1.5">Skill Levels</p>
                  <div className="space-y-1">
                    {skills.map((s) => (
                      <div key={s.id} className="flex items-center justify-between text-sm">
                        <span className="text-ink-600">{s.name}</span>
                        <Badge variant="outline">{supabaseProfile?.skillLevels[s.id] ?? 'beginner'}</Badge>
              </div>
                    ))}
                    {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
                  {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
                <div className="flex items-center justify-between pt-3 border-t border-ink-50">
                  <span className="text-sm text-ink-400 flex items-center gap-1.5"><Clock className="w-4 h-4" /> Hours/week</span>
                  <span className="text-sm font-medium text-ink">{context.availableHoursPerWeek}h</span>
                  {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
                {latestRoadmapGoal && (
                  <div className="pt-3 border-t border-ink-50">
                    <p className="text-xs font-medium text-ink-400 uppercase tracking-wider mb-1.5">Active Roadmap</p>
                    <span className="text-sm text-ink-600">{latestRoadmapGoal}</span>
                    {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
                )}
                {errorMsg && !loading && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{errorMsg}</p>
                    {lastFailedQuestion && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void sendQuestion(lastFailedQuestion, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="card p-5 mt-4">
              <h3 className="font-semibold text-ink mb-3">Related Actions</h3>
              <Link href="/learner/roadmap/create" className="flex items-center justify-between p-3 rounded-lg hover:bg-ink-50 transition-colors group">
                <span className="text-sm text-ink-600">Generate Learning Roadmap</span>
                <ArrowRight className="w-4 h-4 text-ink-300 group-hover:text-brand" />
              </Link>
              <Link href="/learner/mentors" className="flex items-center justify-between p-3 rounded-lg hover:bg-ink-50 transition-colors group">
                <span className="text-sm text-ink-600">Find Mentors</span>
                <ArrowRight className="w-4 h-4 text-ink-300 group-hover:text-brand" />
              </Link>
              <Link href="/learner/progress" className="flex items-center justify-between p-3 rounded-lg hover:bg-ink-50 transition-colors group">
                <span className="text-sm text-ink-600">View My Progress</span>
                <ArrowRight className="w-4 h-4 text-ink-300 group-hover:text-brand" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
