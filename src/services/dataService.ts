import { createClient } from '@/lib/supabase/client';

export async function fetchProfileIdentities(ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map<string, { name: string; avatar?: string }>();
  const { data, error } = await createClient().from('profiles').select('id,full_name,avatar_url').in('id', unique);
  if (error) throw new Error(error.message);
  return new Map<string, { name: string; avatar?: string }>((data ?? []).map((row) =>
    [row.id, { name: row.full_name || 'User', avatar: row.avatar_url ?? undefined }]));
}
