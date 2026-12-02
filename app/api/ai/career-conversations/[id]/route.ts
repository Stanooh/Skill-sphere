import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { apiError } from '@/lib/apiError';

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (!auth.user) return apiError('Authentication required.', 401, authError);

  const { error } = await supabase
    .from('career_conversations')
    .delete()
    .eq('id', id)
    .eq('user_id', auth.user.id);
  if (error) return apiError('Could not delete the conversation.', 500, error);
  return NextResponse.json({ success: true });
}
