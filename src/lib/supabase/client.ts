import { createBrowserClient } from '@supabase/ssr';
import { fetchWithNetworkHandling } from '@/lib/network';
import { getSupabaseConfig } from './config';

export function createClient() {
  const { url, key } = getSupabaseConfig();
  return createBrowserClient(url, key, { global: { fetch: fetchWithNetworkHandling } });
}
