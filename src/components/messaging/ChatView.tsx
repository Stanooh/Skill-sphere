




'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, BookOpen, Check, CheckCheck, ExternalLink, MessageSquare, Send } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { getErrorMessage } from '@/lib/network';
import { toast } from '@/lib/toast';
import type { Conversation, DirectMessage } from '@/types';
import {
  getConversationMessages,
  sendMessage,
  markConversationRead,
  subscribeToConversation,
} from '@/services/messagingService';

interface ChatViewProps {
  conversation: Conversation;
  currentUserId: string;
  onBack?: () => void;
  onMessageSent?: () => void;
  onMessagesRead?: () => void;
}

function formatMessageTime(dateString: string): string {
  const date = new Date(dateString);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function localDateKey(dateString: string): string {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '';
  return dateKey(date);
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatDateSeparator(dateString: string): string {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '';

  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (localDateKey(dateString) === dateKey(today)) return 'Today';
  if (localDateKey(dateString) === dateKey(yesterday)) return 'Yesterday';
  return date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function mergeMessages(...lists: DirectMessage[][]): DirectMessage[] {
  const messagesById = new Map<string, DirectMessage>();
  for (const list of lists) {
    for (const message of list) messagesById.set(message.id, message);
  }
  return [...messagesById.values()].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
}

export function ChatView({
  conversation,
  currentUserId,
  onBack,
  onMessageSent,
  onMessagesRead,
}: ChatViewProps) {
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const sendingMessage = useRef(false);
  const [prevConvId, setPrevConvId] = useState(conversation.id);
  const messageListRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const onMessagesReadRef = useRef(onMessagesRead);
  const initialScrollPending = useRef(true);
  const shouldAutoScroll = useRef(true);

  useEffect(() => {
    onMessagesReadRef.current = onMessagesRead;
  }, [onMessagesRead]);

  if (prevConvId !== conversation.id) {
    setPrevConvId(conversation.id);
    setLoading(true);
    setLoadError(null);
    setSendError(null);
  }

  const otherUser = conversation.otherUser;
  const maxMessageLength =
    conversation.courseEnquiryId && currentUserId === conversation.mentorId ? 2000 : 5000;

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  }, []);

  useLayoutEffect(() => {
    if (loading || loadError) return;
    if (initialScrollPending.current) {
      scrollToBottom('auto');
      initialScrollPending.current = false;
      shouldAutoScroll.current = true;
    } else if (shouldAutoScroll.current) {
      scrollToBottom('smooth');
    }
  }, [loadError, loading, messages, scrollToBottom]);

  const markRead = useCallback(async () => {
    try {
      await markConversationRead(conversation.id, currentUserId);
      onMessagesReadRef.current?.();
    } catch (error: unknown) {
      console.error('[messaging] Could not mark conversation as read:', error);
      toast.error(getErrorMessage(error, 'Could not update the conversation read status.'));
    }
  }, [conversation.id, currentUserId]);

  // Load messages and subscribe to real-time events
  useEffect(() => {
    let active = true;

    void getConversationMessages(conversation.id).then((data) => {
      if (!active) return;
      setMessages((current) => mergeMessages(data, current));
      setLoading(false);
      void markRead();
    }).catch((error: unknown) => {
      if (!active) return;
      const message = getErrorMessage(error, 'Could not load your messages. Please try again.');
      setLoadError(message);
      toast.error(message);
      setLoading(false);
    });

    // Subscribe to new real-time messages
    const unsubscribe = subscribeToConversation(conversation.id, (newMsg, eventType) => {
      if (!active) return;
      setMessages((prev) => {
        return mergeMessages(prev, [newMsg]);
      });
      // If message is from other user, mark as read
      if (eventType === 'INSERT' && newMsg.senderId !== currentUserId) {
        void markRead();
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [conversation.id, currentUserId, markRead]);

  const handleSend = async () => {
    const trimmed = inputText.trim();
    if (!trimmed || sendingMessage.current) return;
    if (trimmed.length > maxMessageLength) {
      const message = `Messages must be ${maxMessageLength.toLocaleString()} characters or fewer.`;
      setSendError(message);
      toast.error(message);
      return;
    }

    sendingMessage.current = true;
    setSending(true);
    setSendError(null);

    const fallback = 'Could not send your message. Please try again.';
    try {
      const sent = await sendMessage(conversation.id, currentUserId, trimmed);
      if (!sent) throw new Error(fallback);
      setInputText((current) => current === inputText ? '' : current);
      shouldAutoScroll.current = true;
      setMessages((prev) => {
        return mergeMessages(prev, [sent]);
      });
      onMessageSent?.();
    } catch (error) {
      const message = getErrorMessage(error, fallback);
      setSendError(message);
      toast.error(message);
    } finally {
      sendingMessage.current = false;
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <div className="flex h-full flex-col bg-ink-50">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-ink-200 bg-ink-800 px-3 py-3 sm:px-5">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="rounded-lg p-2 text-ink-400 transition-colors hover:bg-ink-100 hover:text-ink md:hidden"
              aria-label="Back to conversations"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}

          <Avatar src={otherUser?.avatar} name={otherUser?.name ?? 'User'} size="md" />

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-sm font-bold text-ink sm:text-base">
                {otherUser?.name ?? 'User'}
              </h3>
              <Badge variant={otherUser?.role === 'mentor' ? 'brand' : 'gray'}>
                {otherUser?.role === 'mentor' ? 'Mentor' : 'Learner'}
              </Badge>
            </div>
            {conversation.courseTitle ? (
              <p className="mt-0.5 flex min-w-0 items-center gap-1 truncate text-xs text-ink-400">
                <BookOpen className="h-3 w-3 shrink-0 text-brand" aria-hidden="true" />
                <span className="truncate">{conversation.courseTitle}</span>
              </p>
            ) : (
              <p className="truncate text-xs text-ink-400">{otherUser?.email}</p>
            )}
          </div>
        </div>

        {otherUser?.role === 'mentor' && (
          <Link href={`/mentors/${otherUser.id}`}>
            <Button variant="ghost" size="sm" className="hidden items-center gap-1.5 text-xs sm:flex">
              View Profile <ExternalLink className="w-3.5 h-3.5" />
            </Button>
          </Link>
        )}
      </div>

      {/* Message Feed */}
      <div
        ref={messageListRef}
        onScroll={(event) => {
          const element = event.currentTarget;
          shouldAutoScroll.current =
            element.scrollHeight - element.scrollTop - element.clientHeight < 120;
        }}
        role="log"
        aria-label="Conversation messages"
        aria-live="polite"
        className="flex-1 space-y-2 overflow-y-auto overscroll-contain bg-ink-50 px-3 py-4 sm:px-6 sm:py-6"
      >
        {loading ? (
          <div className="flex items-center justify-center h-full text-sm text-ink-400">
            Loading messages...
          </div>
        ) : loadError ? (
          <p role="alert" className="text-sm text-red-600">{loadError}</p>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-8 space-y-3">
            <div className="w-12 h-12 rounded-full bg-brand/10 flex items-center justify-center text-brand-800">
              <MessageSquare className="w-6 h-6" />
            </div>
            <p className="text-base font-semibold text-ink">No messages yet</p>
            <p className="text-xs text-ink-400 max-w-sm">
              {conversation.courseTitle
                ? `Your enquiry about ${conversation.courseTitle} is ready. Send a message to continue with ${otherUser?.name ?? 'your contact'}.`
                : `Send a message below to start your conversation with ${otherUser?.name ?? 'your contact'}.`}
            </p>
          </div>
        ) : (
          messages.map((msg, index) => {
            const isMe = msg.senderId === currentUserId;
            const previous = messages[index - 1];
            const showDate = !previous || localDateKey(previous.createdAt) !== localDateKey(msg.createdAt);
            const grouped = Boolean(
              previous
              && previous.senderId === msg.senderId
              && localDateKey(previous.createdAt) === localDateKey(msg.createdAt)
              && new Date(msg.createdAt).getTime() - new Date(previous.createdAt).getTime() < 5 * 60 * 1000,
            );

            return (
              <Fragment key={msg.id}>
                {showDate && (
                  <div className="flex justify-center py-3">
                    <span className="rounded-full border border-ink-200 bg-white px-3 py-1 text-[11px] font-medium text-ink-400 shadow-sm">
                      {formatDateSeparator(msg.createdAt)}
                    </span>
                  </div>
                )}

                <div className={`flex items-end gap-2 ${isMe ? 'justify-end' : 'justify-start'} ${grouped ? 'mt-0.5' : 'mt-2'}`}>
                  {!isMe && (grouped
                    ? <span className="w-7 shrink-0" aria-hidden="true" />
                    : <Avatar src={otherUser?.avatar} name={otherUser?.name ?? 'User'} size="sm" />
                  )}

                  <div
                    className={`max-w-[86%] break-words rounded-2xl px-3.5 py-2.5 text-sm shadow-sm sm:max-w-[75%] sm:px-4 ${isMe
                      ? `bg-brand-900 text-white ${grouped ? 'rounded-br-xl' : 'rounded-br-md'}`
                      : `border border-ink-200 bg-white text-ink ${grouped ? 'rounded-bl-xl' : 'rounded-bl-md'}`
                      }`}
                  >
                    <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.content}</p>
                    <div className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${isMe ? 'text-white/75' : 'text-ink-300'}`}>
                      <span>{formatMessageTime(msg.createdAt)}</span>
                      {isMe && (msg.readAt
                        ? <CheckCheck className="h-3.5 w-3.5 text-brand" aria-label="Read" />
                        : <Check className="h-3.5 w-3.5 text-white/60" aria-label="Sent" />
                      )}
                    </div>
                  </div>
                </div>
              </Fragment>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Message Composer */}
      <div className="shrink-0 border-t border-ink-200 bg-ink-800 px-3 py-3 sm:px-5">
        {sendError && <p role="alert" className="mb-2 text-sm text-red-400">{sendError}</p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="flex items-end gap-2"
        >
          <div className="relative min-w-0 flex-1">
            <textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Write a message…"
              rows={2}
              maxLength={maxMessageLength}
              aria-label="Message"
              className="max-h-32 w-full resize-y rounded-xl border border-ink-200 bg-white px-3.5 py-2.5 text-sm text-ink placeholder-ink-300 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
            />
            {inputText.length > maxMessageLength - 1000 && (
              <span className="absolute bottom-2 right-2 text-[10px] text-ink-400">
                {inputText.length} / {maxMessageLength.toLocaleString()}
              </span>
            )}
          </div>

          <Button
            type="submit"
            disabled={!inputText.trim() || sending}
            className="h-10 shrink-0 rounded-xl px-3 sm:px-4"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Send</span>
          </Button>
        </form>
      </div>
    </div>
  );
}
