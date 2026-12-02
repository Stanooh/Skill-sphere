export function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  let endpoint: URL | undefined;
  try {
    if (url) endpoint = new URL(url);
  } catch {
    // Invalid URLs are reported with the same configuration message as missing values.
  }
  if (!url || !endpoint || !['http:', 'https:'].includes(endpoint.protocol)
    || endpoint.username || endpoint.password || !key || key.startsWith('sb_secret_')) {
    throw new Error('SkillSphere is unable to connect to its account service. Please contact support.');
  }
  return { url, key };
}
