import type { SupabaseClient, User as AuthUser } from '@supabase/supabase-js';
import type { User } from '@/types';
import { getErrorMessage } from '@/lib/network';

export async function getProfileBackedUser(supabase: SupabaseClient, authUser: AuthUser): Promise<User | null> {
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('id, role, full_name, avatar_url')
    .eq('id', authUser.id)
    .maybeSingle();

  if (error) throw new Error(getErrorMessage(error, 'Could not verify your account profile. Please try again.'));
  if (!profile) return null;
  const role = profile.role;
  if (role !== 'learner' && role !== 'mentor' && role !== 'admin') return null;
  const name = authUser.user_metadata?.name;

  return {
    id: authUser.id,
    role,
    name: profile.full_name || (typeof name === 'string' && name) || authUser.email || 'User',
    email: authUser.email || '',
    avatar: profile.avatar_url || (typeof authUser.user_metadata?.avatar_url === 'string'
      ? authUser.user_metadata.avatar_url
      : undefined),
    createdAt: authUser.created_at,
    emailConfirmedAt: authUser.email_confirmed_at ?? null,
  };
}
