import { createClient } from '@/lib/supabase/client';

export async function deleteOwnAccount(): Promise<void> {
  const { error } = await createClient().rpc('delete_user_account');
  if (error) throw new Error('Could not delete your account.');
}
