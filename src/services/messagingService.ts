import { createClient } from '@/lib/supabase/client';
import { handleRealtimeStatus, reportNetworkError } from '@/lib/network';
import type { Conversation, DirectMessage } from '@/types';

interface DbProfile {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  avatar_url?: string | null;
}

interface DbConversationWithParticipants {
  id: string;
  learner_id: string;
  mentor_id: string;
  last_message_at: string;
  created_at: string;
  updated_at: string;
  learner?: DbProfile | null;
  mentor?: DbProfile | null;
}

interface DbMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  read_at: string | null;
  created_at: string;
}

interface DbConversationCourseEnquiry {
  id: string;
  conversation_id: string | null;
  course_title_snapshot: string;
  created_at: string;
}

function mapMessage(row: DbMessage): DirectMessage {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    content: row.content,
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

function mapConversationRow(
  row: DbConversationWithParticipants,
  currentUserId: string,
): Conversation {
  const isLearner = row.learner_id === currentUserId;
  const otherProfile = isLearner ? row.mentor : row.learner;
  const otherId = isLearner ? row.mentor_id : row.learner_id;

  return {
    id: row.id,
    learnerId: row.learner_id,
    mentorId: row.mentor_id,
    lastMessageAt: row.last_message_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    otherUser: {
      id: otherId,
      name: otherProfile?.full_name || otherProfile?.email?.split('@')[0] || 'User',
      email: otherProfile?.email || '',
      avatar: otherProfile?.avatar_url ?? undefined,
      role: (otherProfile?.role as 'learner' | 'mentor' | 'admin') || (isLearner ? 'mentor' : 'learner'),
    },
  };
}

const CONVERSATION_FIELDS = `
  id,
  learner_id,
  mentor_id,
  last_message_at,
  created_at,
  updated_at,
  learner:profiles!conversations_learner_id_fkey(id, full_name, email, role, avatar_url),
  mentor:profiles!conversations_mentor_id_fkey(id, full_name, email, role, avatar_url)
`;

/**
 * Gets or creates a conversation between a learner and a mentor.
 */
export async function getOrCreateConversation(
  learnerId: string,
  mentorId: string,
  currentUserId = learnerId,
): Promise<Conversation | null> {
  const supabase = createClient();

  // Try finding existing conversation
  const { data: existing, error: findError } = await supabase
    .from('conversations')
    .select(CONVERSATION_FIELDS)
    .eq('learner_id', learnerId)
    .eq('mentor_id', mentorId)
    .maybeSingle();

  if (findError) {
    console.error('[messaging] Conversation lookup failed:', {
      message: findError.message,
      code: findError.code,
      details: findError.details,
      hint: findError.hint,
      learnerId,
      mentorId,
    });
    throw findError;
  }

  if (existing) {
    return mapConversationRow(existing as unknown as DbConversationWithParticipants, currentUserId);
  }

  // Create new conversation
  const { data: created, error: createError } = await supabase
    .from('conversations')
    .insert({
      learner_id: learnerId,
      mentor_id: mentorId,
      last_message_at: new Date().toISOString(),
    })
    .select(CONVERSATION_FIELDS)
    .single();

  if (createError) {
    if (createError.code === '23505') {
      const { data: concurrent, error: concurrentError } = await supabase
        .from('conversations')
        .select(CONVERSATION_FIELDS)
        .eq('learner_id', learnerId)
        .eq('mentor_id', mentorId)
        .maybeSingle();

      if (concurrentError) throw concurrentError;
      if (concurrent) {
        return mapConversationRow(
          concurrent as unknown as DbConversationWithParticipants,
          currentUserId,
        );
      }
    }

    console.error('[messaging] Conversation creation failed:', {
      message: createError.message,
      code: createError.code,
      details: createError.details,
      hint: createError.hint,
      learnerId,
      mentorId,
    });
    throw createError;
  }

  return mapConversationRow(
    created as unknown as DbConversationWithParticipants,
    currentUserId,
  );
}

/**
 * Loads all conversations for the authenticated user with other participant profile details and last message preview.
 */
export async function getUserConversations(userId: string): Promise<Conversation[]> {
  const supabase = createClient();

  // Fetch conversations where user is learner or mentor with embedded participant profiles
  const { data: convData, error: convError } = await supabase
    .from('conversations')
    .select(CONVERSATION_FIELDS)
    .or(`learner_id.eq.${userId},mentor_id.eq.${userId}`)
    .order('last_message_at', { ascending: false });

  if (convError) {
    console.error('[messaging] Conversation query failed:', {
      message: convError.message,
      code: convError.code,
      details: convError.details,
      hint: convError.hint,
      userId,
    });
    throw convError;
  }

  if (!convData) return [];

  const rows = convData as unknown as DbConversationWithParticipants[];
  if (rows.length === 0) return [];

  const { data: enquiryData, error: enquiryError } = await supabase
    .from('course_enquiries')
    .select('id, conversation_id, course_title_snapshot, created_at')
    .in('conversation_id', rows.map((row) => row.id))
    .order('created_at', { ascending: false });

  if (enquiryError) {
    console.error('[messaging] Course context query failed:', enquiryError);
    throw enquiryError;
  }

  const latestEnquiryByConversation = new Map<string, DbConversationCourseEnquiry>();
  for (const enquiry of (enquiryData ?? []) as DbConversationCourseEnquiry[]) {
    if (enquiry.conversation_id && !latestEnquiryByConversation.has(enquiry.conversation_id)) {
      latestEnquiryByConversation.set(enquiry.conversation_id, enquiry);
    }
  }

  // Fetch latest message and unread count for each conversation
  const conversations: Conversation[] = await Promise.all(
    rows.map(async (row) => {
      const conversation = mapConversationRow(row, userId);

      // Get last message
      const { data: lastMsg, error: lastMessageError } = await supabase
        .from('messages')
        .select('content, created_at')
        .eq('conversation_id', row.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (lastMessageError) throw lastMessageError;

      // Get unread count (messages sent by other user where read_at is null)
      const { count: unreadCount, error: unreadError } = await supabase
        .from('messages')
        .select('*', { count: 'exact', head: true })
        .eq('conversation_id', row.id)
        .neq('sender_id', userId)
        .is('read_at', null);

      if (unreadError) throw unreadError;

      const courseEnquiry = latestEnquiryByConversation.get(row.id);
      return {
        id: row.id,
        learnerId: row.learner_id,
        mentorId: row.mentor_id,
        lastMessageAt: row.last_message_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        otherUser: conversation.otherUser,
        courseEnquiryId: courseEnquiry?.id,
        courseTitle: courseEnquiry?.course_title_snapshot,
        lastMessage: lastMsg?.content,
        unreadCount: unreadCount ?? 0,
      };
    })
  );

  return conversations;
}

/**
 * Fetches all messages for a conversation ordered chronologically.
 */
export async function getConversationMessages(conversationId: string): Promise<DirectMessage[]> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });

  if (error) {
    console.error('[messaging] Messages query failed:', {
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
      conversationId,
    });
    throw error;
  }

  if (!data) return [];
  return (data as DbMessage[]).map(mapMessage);
}

/**
 * Sends a message within a conversation.
 */
export async function sendMessage(
  conversationId: string,
  senderId: string,
  content: string
): Promise<DirectMessage | null> {
  const trimmed = content.trim();
  if (!trimmed || trimmed.length > 5000) return null;

  const supabase = createClient();

  const { data, error } = await supabase
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      content: trimmed,
    })
    .select('*')
    .single();

  if (error) {
    console.error('[messaging] Send message failed:', {
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
      conversationId,
      senderId,
    });
    throw error;
  }

  return mapMessage(data as DbMessage);
}

/**
 * Marks unread messages in a conversation as read.
 */
export async function markConversationRead(
  conversationId: string,
  currentUserId: string
): Promise<void> {
  const supabase = createClient();

  const { error } = await supabase
    .from('messages')
    .update({ read_at: new Date().toISOString() })
    .eq('conversation_id', conversationId)
    .neq('sender_id', currentUserId)
    .is('read_at', null);

  if (error) {
    reportNetworkError(error);
    console.error('[messaging] Error marking messages read:', {
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
    });
    throw error;
  }
}

/**
 * Subscribes to real-time incoming messages in a specific conversation.
 */
export function subscribeToConversation(
  conversationId: string,
  onMessageChange: (msg: DirectMessage, eventType: 'INSERT' | 'UPDATE') => void
): () => void {
  const supabase = createClient();

  const channel = supabase
    .channel(`chat_${conversationId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      },
      (payload) => {
        if (payload.new) {
          onMessageChange(mapMessage(payload.new as DbMessage), 'INSERT');
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      },
      (payload) => {
        if (payload.new) {
          onMessageChange(mapMessage(payload.new as DbMessage), 'UPDATE');
        }
      }
    )
    .subscribe(handleRealtimeStatus);

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Subscribes to conversation updates (new conversations or updated last_message_at).
 */
export function subscribeToUserConversations(
  userId: string,
  onConversationChange: () => void
): () => void {
  const supabase = createClient();

  const channel = supabase
    .channel(`user_conversations_${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'conversations',
      },
      () => {
        onConversationChange();
      }
    )
    .subscribe(handleRealtimeStatus);

  return () => {
    void supabase.removeChannel(channel);
  };
}
