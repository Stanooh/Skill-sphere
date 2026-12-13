'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Clock, Send, Sparkles, Target, Trash2, UserCircle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { DashboardLayout, PageHeader } from '@/components/layout/DashboardLayout';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui';
import { useSkillCatalogue } from '@/components/profile/useSkillCatalogue';
import { getErrorMessage, requestJson } from '@/lib/network';
import { createClient } from '@/lib/supabase/client';
import { askCareerAdvisor, getAiRoadmaps } from '@/services/ai/aiFeatureClient';
import { getWelcomeMessage } from '@/services/ai/careerAdvisorService';
import type { CareerAdvisorMessage, LearnerContext, SkillLevel } from '@/types';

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

type PendingRequest = {
  question: string;
  requestId: string;
};

type LearnerProfileState = {
  profileComplete: boolean;
  skillIds: string[];
  skillLevels: Record<string, SkillLevel>;
  learningGoal: string;
  targetTimeframe: string;
  availableHoursPerWeek: number;
};

export function LearnerCareerAdvisorPage() {
  const catalogue = useSkillCatalogue();
  const { user } = useAuth();
  const { show } = useToast();
  const router = useRouter();
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [conversationError, setConversationError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [loadedForUser, setLoadedForUser] = useState<string>();
  const [pendingRetry, setPendingRetry] = useState<PendingRequest | null>(null);
  const requestPending = useRef(false);
  const activeRequest = useRef<AbortController | null>(null);
  const [conversationId, setConversationId] = useState<string>();
  const [messages, setMessages] = useState<CareerAdvisorMessage[]>([]);
  const [supabaseProfile, setSupabaseProfile] = useState<LearnerProfileState | null>(null);
  const [latestRoadmapGoal, setLatestRoadmapGoal] = useState<string>();
  const scrollRef = useRef<HTMLDivElement>(null);
  const profileLoading = Boolean(user?.id && loadedForUser !== user.id);

  useEffect(() => {
    if (!user?.id || !user.name) return;
    const userId = user.id;
    const userName = user.name;
    let active = true;
    const supabase = createClient();

    const profileRequest = supabase
      .from('learner_profiles')
      .select('profile_complete, skill_ids, skill_levels, learning_goal, target_timeframe, available_hours_per_week')
      .eq('user_id', userId)
      .maybeSingle();

    void Promise.allSettled([
      profileRequest,
      getAiRoadmaps(),
      requestJson<SavedConversations>(
        '/api/ai/career-conversations',
        {},
        'Could not load your conversations.'
      ),
    ]).then(([profileResult, roadmapsResult, conversationsResult]) => {
      if (!active) return;

      if (profileResult.status === 'fulfilled' && !profileResult.value.error) {
        setProfileError(null);
        const profile = profileResult.value.data;
        if (profile) {
          const skillIds = Array.isArray(profile.skill_ids) ? profile.skill_ids as string[] : [];
          setSupabaseProfile({
            profileComplete: Boolean(profile.profile_complete) || skillIds.length > 0 || Boolean(profile.learning_goal),
            skillIds,
            skillLevels: (profile.skill_levels as Record<string, SkillLevel> | null) ?? {},
            learningGoal: profile.learning_goal || 'Not set yet',
            targetTimeframe: profile.target_timeframe || 'Not set',
            availableHoursPerWeek: Number(profile.available_hours_per_week) || 0,
          });
        } else {
          setSupabaseProfile(null);
        }
      } else {
        const error = profileResult.status === 'rejected' ? profileResult.reason : profileResult.value.error;
        setSupabaseProfile(null);
        setProfileError(getErrorMessage(error, 'Could not load your saved advisor context.'));
      }

      if (roadmapsResult.status === 'fulfilled') {
        setLatestRoadmapGoal(undefined);
        if (roadmapsResult.value.length > 0) setLatestRoadmapGoal(roadmapsResult.value[0].careerPath);
      } else {
        setLatestRoadmapGoal(undefined);
        setProfileError((current) => current ?? getErrorMessage(
          roadmapsResult.reason,
          'Could not load your saved roadmap context.'
        ));
      }

      if (conversationsResult.status === 'fulfilled') {
        setConversationError(null);
        const latest = conversationsResult.value.conversations?.[0];
        if (latest) {
          setConversationId(latest.id);
          setMessages(latest.career_messages.map((message, index) => ({
            id: `${latest.id}-${index}`,
            role: message.role,
            content: message.content,
            createdAt: message.created_at,
          })));
        } else {
          setConversationId(undefined);
          setMessages([getWelcomeMessage(userName)]);
        }
      } else {
        setConversationId(undefined);
        setMessages([getWelcomeMessage(userName)]);
        setConversationError(getErrorMessage(
          conversationsResult.reason,
          'Could not load your saved conversations.'
        ));
      }

      setLoadedForUser(userId);
    }).catch((error: unknown) => {
      if (!active) return;
      setProfileError(getErrorMessage(error, 'Could not load your saved advisor context.'));
      setLoadedForUser(userId);
    });

    return () => {
      active = false;
    };
  }, [user?.id, user?.name]);

  useEffect(() => () => activeRequest.current?.abort(), [user?.id]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading]);

  if (!user) return null;

  const currentProfile = loadedForUser === user.id ? supabaseProfile : null;
  const skills = currentProfile
    ? catalogue.filter((skill) => currentProfile.skillIds.includes(skill.id))
    : [];
  const context: LearnerContext = {
    name: user.name,
    skills: skills.map((skill) => ({
      name: skill.name,
      level: currentProfile?.skillLevels[skill.id] ?? 'beginner',
    })),
    learningGoal: currentProfile?.learningGoal ?? 'Not set yet',
    targetTimeframe: currentProfile?.targetTimeframe ?? 'Not set',
    availableHoursPerWeek: currentProfile?.availableHoursPerWeek ?? 0,
    roadmapGoal: latestRoadmapGoal,
  };
  const profileComplete = currentProfile?.profileComplete ?? false;

  const sendQuestion = async (question: string, requestId: string, appendUserBubble: boolean) => {
    const trimmed = question.trim();
    if (!trimmed || requestPending.current) return;

    requestPending.current = true;
    const controller = new AbortController();
    activeRequest.current = controller;
    setLoading(true);
    setChatError(null);
    setPendingRetry({ question: trimmed, requestId });
    if (appendUserBubble) {
      setMessages((current) => [
        ...current,
        { id: `user-${requestId}`, role: 'user', content: trimmed, createdAt: new Date().toISOString() },
      ]);
    }

    try {
      const result = await askCareerAdvisor(trimmed, conversationId, requestId, controller.signal);
      if (controller.signal.aborted) return;
      setConversationId(result.conversationId);
      setMessages((current) => [...current, result.message]);
      setPendingRetry(null);
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = getErrorMessage(error, 'Could not get a career response.');
      setChatError(message);
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
      requestPending.current = false;
      setLoading(false);
    }
  };

  const handleSend = async (event: FormEvent) => {
    event.preventDefault();
    const question = input.trim();
    if (!question || requestPending.current || pendingRetry) return;
    setInput('');
    await sendQuestion(question, crypto.randomUUID(), true);
  };

  const handleClear = async () => {
    if (requestPending.current || pendingRetry) return;
    requestPending.current = true;
    setClearing(true);
    const fallback = 'Could not delete the conversation. Please try again.';
    try {
      if (conversationId) {
        const result = await requestJson<{ success?: boolean }>(
          `/api/ai/career-conversations/${conversationId}`,
          { method: 'DELETE' },
          fallback
        );
        if (result.success !== true) throw new Error(fallback);
      }
      setConversationId(undefined);
      setMessages([getWelcomeMessage(user.name)]);
      setChatError(null);
      setPendingRetry(null);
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
          <Button
            variant="secondary"
            size="sm"
            disabled={loading || clearing || Boolean(pendingRetry)}
            onClick={handleClear}
          >
            <Trash2 className="w-4 h-4" /> New Conversation
          </Button>
        }
      />

      {profileLoading ? (
        <div className="card p-12 text-center text-sm text-ink-300">Loading your career profile...</div>
      ) : !profileComplete && !profileError ? (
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
          <div className="lg:col-span-2 min-w-0">
            {conversationError && (
              <div role="status" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                {conversationError} You can still start a new conversation.
              </div>
            )}
            <div className="card flex flex-col h-[calc(100dvh-15rem)] min-h-[420px] lg:h-[600px]">
              <div ref={scrollRef} className="flex-1 overflow-y-auto scrollbar-thin px-5 py-4 space-y-4">
                {messages.map((message) => (
                  <div key={message.id} className={`flex gap-3 ${message.role === 'user' ? 'flex-row-reverse' : ''}`}>
                    {message.role === 'assistant' ? (
                      <div className="w-8 h-8 rounded-full bg-brand flex items-center justify-center shrink-0">
                        <Sparkles className="w-4 h-4 text-white" />
                      </div>
                    ) : (
                      <Avatar src={user.avatar} name={user.name} size="sm" />
                    )}
                    <div className={`max-w-[80%] ${message.role === 'user' ? 'text-right' : ''}`}>
                      <div className={`inline-block text-left rounded-2xl px-4 py-3 ${
                        message.role === 'user'
                          ? 'bg-brand text-white rounded-tr-sm'
                          : 'bg-ink-50 text-ink rounded-tl-sm'
                      }`}>
                        <p className="text-sm whitespace-pre-line">{message.content}</p>
                      </div>
                      {message.includeRoadmapLink && (
                        <div className="mt-2">
                          <Button size="sm" variant="secondary" onClick={() => router.push('/learner/roadmap/create')}>
                            <Sparkles className="w-3.5 h-3.5" /> Generate My Roadmap
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {loading && (
                  <div className="flex gap-3">
                    <div className="w-8 h-8 rounded-full bg-brand flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4 text-white" />
                    </div>
                    <div className="bg-ink-50 rounded-2xl rounded-tl-sm px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-ink-300 animate-pulse" />
                        <span className="w-2 h-2 rounded-full bg-ink-300 animate-pulse" style={{ animationDelay: '150ms' }} />
                        <span className="w-2 h-2 rounded-full bg-ink-300 animate-pulse" style={{ animationDelay: '300ms' }} />
                        <span className="text-sm text-ink-400 ml-1.5">Thinking...</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {messages.length <= 1 && !loading && (
                <div className="px-5 pb-3 flex flex-wrap gap-2">
                  {suggestedQuestions.map((question) => (
                    <button
                      key={question}
                      type="button"
                      onClick={() => setInput(question)}
                      className="text-sm px-3 py-1.5 rounded-full border border-ink-200 text-ink-500 hover:border-brand hover:text-brand-700 hover:bg-brand-50 transition-colors"
                    >
                      {question}
                    </button>
                  ))}
                </div>
              )}

              <div className="border-t border-ink-100 p-4">
                {chatError && (
                  <div role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50/80 px-4 py-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-700">{chatError}</p>
                    {pendingRetry && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={loading}
                        onClick={() => void sendQuestion(pendingRetry.question, pendingRetry.requestId, false)}
                      >
                        Retry
                      </Button>
                    )}
                  </div>
                )}
                <form onSubmit={handleSend} className="flex gap-2">
                  <input
                    className="input flex-1"
                    placeholder="Ask a question about your career..."
                    value={input}
                    maxLength={2000}
                    onChange={(event) => setInput(event.target.value)}
                    disabled={loading || clearing || Boolean(pendingRetry)}
                  />
                  <Button type="submit" disabled={!input.trim() || loading || clearing || Boolean(pendingRetry)}>
                    <Send className="w-4 h-4" />
                  </Button>
                </form>
              </div>
            </div>
          </div>

          <div>
            <div className="card p-5">
              <h3 className="font-semibold text-ink mb-4 flex items-center gap-2">
                <Target className="w-4 h-4 text-brand" /> Your Career Context
              </h3>
              {profileError && (
                <p role="status" className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  {profileError} The advisor can still answer using your question.
                </p>
              )}
              <div className="space-y-4">
                <div>
                  <p className="text-xs font-medium text-ink-400 uppercase tracking-wider mb-1.5">Career Goal</p>
                  <p className="text-sm font-medium text-ink">{context.learningGoal}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-ink-400 uppercase tracking-wider mb-1.5">Current Skills</p>
                  <div className="flex flex-wrap gap-1.5">
                    {skills.length > 0
                      ? skills.map((skill) => <Badge key={skill.id} variant="gray">{skill.name}</Badge>)
                      : <span className="text-sm text-ink-400">No skills selected</span>}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-medium text-ink-400 uppercase tracking-wider mb-1.5">Skill Levels</p>
                  <div className="space-y-1">
                    {skills.map((skill) => (
                      <div key={skill.id} className="flex items-center justify-between text-sm">
                        <span className="text-ink-600">{skill.name}</span>
                        <Badge variant="outline">{currentProfile?.skillLevels[skill.id] ?? 'beginner'}</Badge>
                      </div>
                    ))}
                    {skills.length === 0 && <span className="text-sm text-ink-400">No skill levels available</span>}
                  </div>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-ink-50">
                  <span className="text-sm text-ink-400 flex items-center gap-1.5">
                    <Clock className="w-4 h-4" /> Hours/week
                  </span>
                  <span className="text-sm font-medium text-ink">{context.availableHoursPerWeek}h</span>
                </div>
                {latestRoadmapGoal && (
                  <div className="pt-3 border-t border-ink-50">
                    <p className="text-xs font-medium text-ink-400 uppercase tracking-wider mb-1.5">Active Roadmap</p>
                    <span className="text-sm text-ink-600">{latestRoadmapGoal}</span>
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
