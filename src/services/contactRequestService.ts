import { createClient } from '@/lib/supabase/client';
import { getErrorMessage, isNetworkError, NetworkError } from '@/lib/network';
import type { EmployerContactRequest } from '@/types';

interface DbContactRequest {
  id: string;
  learner_id: string;
  employer_name: string;
  employer_email: string;
  employer_role: string | null;
  company_name: string;
  reason: string | null;
  message: string;
  sender_user_id: string | null;
  conversation_id: string | null;
  learner_reply: string | null;
  responded_at: string | null;
  status: EmployerContactRequest['status'];
  created_at: string;
}

function mapContactRequest(row: DbContactRequest): EmployerContactRequest {
  return {
    id: row.id,
    learnerId: row.learner_id,
    employerName: row.employer_name,
    employerEmail: row.employer_email,
    employerRole: row.employer_role || undefined,
    companyName: row.company_name,
    reason: row.reason || undefined,
    message: row.message,
    senderUserId: row.sender_user_id || undefined,
    conversationId: row.conversation_id || undefined,
    learnerReply: row.learner_reply || undefined,
    respondedAt: row.responded_at || undefined,
    status: row.status,
    createdAt: row.created_at,
  };
}

export async function createEmployerContactRequest(input: {
  learnerId: string;
  employerName: string;
  employerEmail: string;
  employerRole?: string;
  companyName: string;
  reason?: string;
  message: string;
}): Promise<void> {
  const supabase = createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (isNetworkError(authError)) throw new NetworkError(authError);
  const senderUserId = authData.user?.id ?? null;

  const { error } = await supabase
    .from('employer_contact_requests')
    .insert({
      learner_id: input.learnerId,
      employer_name: input.employerName.trim(),
      employer_email: input.employerEmail.trim(),
      employer_role: (input.employerRole || '').trim(),
      company_name: input.companyName.trim(),
      reason: (input.reason || '').trim(),
      message: input.message.trim(),
      sender_user_id: senderUserId,
      status: 'pending',
    });

  if (error) {
    console.error('[contactRequestService] createEmployerContactRequest error:', error);
    throw new Error(getErrorMessage(error, 'Could not send the contact request. This learner may not be eligible.'));
  }

}

export async function getEmployerContactRequestsForLearner(learnerId: string): Promise<EmployerContactRequest[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('employer_contact_requests')
    .select('*')
    .eq('learner_id', learnerId)
    .order('created_at', { ascending: false });

  if (error || !data) {
    throw new Error(getErrorMessage(error, 'Could not load your contact requests.'));
  }

  return (data as DbContactRequest[]).map(mapContactRequest);
}

export async function getAllEmployerContactRequests(): Promise<EmployerContactRequest[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('employer_contact_requests')
    .select('*')
    .order('created_at', { ascending: false });

  if (error || !data) {
    throw new Error(getErrorMessage(error, 'Could not load employer contact requests.'));
  }

  return (data as DbContactRequest[]).map(mapContactRequest);
}

export async function closeContactRequest(requestId: string): Promise<EmployerContactRequest> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('employer_contact_requests')
    .update({ status: 'closed' })
    .eq('id', requestId)
    .select('*')
    .single();

  if (error || !data) {
    console.error('[contactRequestService] closeContactRequest error:', error);
    throw new Error(getErrorMessage(error, 'Could not close the inquiry.'));
  }

  return mapContactRequest(data as DbContactRequest);
}

export async function replyToContactRequest(requestId: string, replyMessage: string, operationId: string): Promise<EmployerContactRequest> {
  const { data, error } = await createClient().rpc('reply_to_employer_contact_request', {
    p_request_id: requestId,
    p_reply: replyMessage.trim(),
    p_operation_id: operationId,
  }).single<DbContactRequest>();

  if (error || !data) {
    console.error('[contactRequestService] replyToContactRequest error:', error);
    throw new Error(getErrorMessage(error, 'Could not send your reply.'));
  }

  return mapContactRequest(data);
}
