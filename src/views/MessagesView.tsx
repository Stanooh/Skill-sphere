'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { getErrorMessage } from '@/lib/network';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { ConversationList } from '@/components/messaging/ConversationList';
import { ChatView } from '@/components/messaging/ChatView';
import { MessageSquare, AlertCircle } from 'lucide-react';
import type { Conversation } from '@/types';
import {
  getUserConversations,
  getOrCreateConversation,
  subscribeToUserConversations,
} from '@/services/messagingService';

export function MessagesView() {
  const { user, loading: authLoading } = useAuth();
  const { show } = useToast();
  const searchParams = useSearchParams();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileChatUserId, setMobileChatUserId] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);
  const [conversationsUserId, setConversationsUserId] = useState<string | null>(null);
  const showMobileChat = mobileChatUserId === user?.id;

  const mentorIdParam = searchParams.get('mentorId');
  const convIdParam = searchParams.get('conversationId');

  const loadFailureReported = useRef(false);
  const loadSequence = useRef(0);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const updateViewport = () => setIsDesktop(media.matches);
    updateViewport();
    media.addEventListener('change', updateViewport);
    return () => media.removeEventListener('change', updateViewport);
  }, []);

  useEffect(() => {
    loadSequence.current += 1;
  }, [user?.id]);

  const loadConversations = useCallback(async (showLoading = true) => {
    if (!user) return null;
    const request = ++loadSequence.current;
    const requestedUserId = user.id;
    setError(null);
    if (showLoading) setLoading(true);
    try {
      const list = await getUserConversations(user.id);
      if (request !== loadSequence.current) return null;
      setConversations(list);
      setConversationsUserId(requestedUserId);
      setSelectedConv((current) =>
        current ? list.find((conversation) => conversation.id === current.id) ?? null : current,
      );
      loadFailureReported.current = false;
      return list;
    } catch (err: unknown) {
      if (request !== loadSequence.current) return null;
      console.error('[messaging] Could not load conversations:', err);
      const message = getErrorMessage(err, 'Could not load conversations. Please try again.');
      setConversations([]);
      setSelectedConv(null);
      setConversationsUserId(requestedUserId);
      setError(message);
      if (!loadFailureReported.current) {
        show(message, 'error');
        loadFailureReported.current = true;
      }
      return null;
    } finally {
      if (request === loadSequence.current && showLoading) setLoading(false);
    }
  }, [show, user]);

  // Initial load and real-time subscription
  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;

    void (async () => {
      const list = await loadConversations();
      if (!active || !list) return;

      // Handle mentorId parameter: open or create conversation with this mentor
      if (mentorIdParam && user.id !== mentorIdParam) {
        const existing = list.find(
          (c) =>
            (c.learnerId === user.id && c.mentorId === mentorIdParam) ||
            (c.mentorId === user.id && c.learnerId === mentorIdParam)
        );

        if (existing) {
          setSelectedConv(existing);
          setMobileChatUserId(user.id);
        } else {
          try {
            const created = await getOrCreateConversation(
              user.role === 'mentor' ? mentorIdParam : user.id,
              user.role === 'mentor' ? user.id : mentorIdParam,
              user.id,
            );
            if (created && active) {
              const reloaded = await loadConversations();
              const found = reloaded?.find((c) => c.id === created.id) ?? created;
              setSelectedConv(found);
              setMobileChatUserId(user.id);
            }
          } catch (createErr) {
            console.error('[messaging] Error auto-initiating conversation with mentor', createErr);
            show('Could not start this conversation. Please try again.', 'error');
          }
        }
      } else if (convIdParam) {
        const found = list.find((c) => c.id === convIdParam);
        if (found && active) {
          setSelectedConv(found);
          setMobileChatUserId(user.id);
        }
      }
    })();

    const unsubscribe = subscribeToUserConversations(user.id, () => {
      void loadConversations(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [user, authLoading, mentorIdParam, convIdParam, loadConversations, show]);

  if (authLoading) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center h-96">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-brand mb-2" />
          <span className="ml-3 text-sm text-ink-400">Verifying session...</span>
        </div>
      </DashboardLayout>
    );
  }

  if (!user) {
    return (
      <DashboardLayout>
        <div className="p-8 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-amber-400 mx-auto" />
          <h2 className="text-lg font-bold text-ink">Authentication Required</h2>
          <p className="text-sm text-ink-400">Please sign in to access your messages.</p>
        </div>
      </DashboardLayout>
    );
  }

  const handleSelect = (conv: Conversation) => {
    setSelectedConv(conv);
    setMobileChatUserId(user.id);
  };

  const handleBackToList = () => {
    setMobileChatUserId(null);
  };

  const visibleConversations =
    conversationsUserId === user.id ? conversations : [];
  const activeConversation =
    conversationsUserId === user.id && selectedConv
      ? visibleConversations.find((conversation) => conversation.id === selectedConv.id) ?? null
      : null;
  const showChat = Boolean(activeConversation && (showMobileChat || isDesktop));

  return (
    <DashboardLayout>
      <div className="flex h-[calc(100dvh-8rem)] min-h-[420px] overflow-hidden rounded-xl border border-ink-200 bg-ink-800 p-0 md:min-h-[500px]">
        {/* Left column: Conversation list */}
        <div
          className={`w-full md:w-80 lg:w-96 shrink-0 h-full ${
            showMobileChat ? 'hidden md:block' : 'block'
          }`}
        >
          <ConversationList
            conversations={visibleConversations}
            selectedId={activeConversation?.id ?? null}
            onSelect={handleSelect}
            loading={loading}
            error={error}
            onRetry={() => {
              void loadConversations();
            }}
          />
        </div>

        {/* Right column: Chat view or placeholder */}
        <div
          className={`flex-1 h-full min-w-0 ${
            showMobileChat ? 'block' : 'hidden md:block'
          }`}
        >
          {showChat && activeConversation ? (
            <ChatView
              key={activeConversation.id}
              conversation={activeConversation}
              currentUserId={user.id}
              onBack={handleBackToList}
              onMessageSent={() => {
                void loadConversations(false);
              }}
              onMessagesRead={() => {
                void loadConversations(false);
              }}
            />
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center p-8 text-ink-400 space-y-3">
              <div className="w-16 h-16 rounded-2xl bg-ink-700/40 flex items-center justify-center text-ink-300">
                <MessageSquare className="w-8 h-8 opacity-60" />
              </div>
              <h3 className="text-lg font-bold text-ink">Select a conversation</h3>
              <p className="text-sm max-w-sm">
                Choose a conversation from the left to read messages or reach out to your mentors and learners.
              </p>
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}
