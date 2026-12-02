import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { apiError } from '@/lib/apiError';

export async function GET() {
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (!auth.user) return apiError('Authentication required.', 401, authError);

  const { data, error } = await supabase
    .from('career_conversations')
    .select('id,title,created_at,updated_at,career_messages(role,content,created_at)')
    .eq('user_id', auth.user.id)
    .order('updated_at', { ascending: false })
    .order('created_at', { referencedTable: 'career_messages', ascending: true })
    .order('role', { referencedTable: 'career_messages', ascending: false });
  if (error) return apiError('Could not load conversations.', 500, error);
  return NextResponse.json({ conversations: data ?? [] });
}
