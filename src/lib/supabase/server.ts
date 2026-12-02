import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { fetchWithNetworkHandling } from '@/lib/network';
import { getSupabaseConfig } from './config';

export async function createClient() {
  const { url, key } = getSupabaseConfig();
  const cookieStore = await cookies();

  return createServerClient(url, key, {
    global: { fetch: fetchWithNetworkHandling },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch (error) {
          if (
            error instanceof Error &&
            error.message.includes('Cookies can only be modified in a Server Action or Route Handler')
          ) {
            return;
          }
          throw error;
        }
      },
    },
  });
}
