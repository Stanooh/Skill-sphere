import { createClient } from '@/lib/supabase/client';
import { getEmailCallbackUrl } from '@/utils/authUrl';
import { getAuthErrorMessage } from '@/lib/supabase/authErrors';

export async function requestPasswordReset(email: string): Promise<{ success: boolean; error?: string }> {
  const supabase = createClient();
  const redirectTo = getEmailCallbackUrl('/auth/callback?type=recovery');
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });

  if (error) {
    return { success: false, error: getAuthErrorMessage(error, 'Could not send reset instructions. Please try again.') };
  }

  return { success: true };
}

export async function establishRecoverySession(): Promise<{
  success: boolean;
  error?: string;
}> {
  const supabase = createClient();
  const url = new URL(window.location.href);
  const code = url.searchParams.get('code');
  const recoveryHash = new URLSearchParams(url.hash.slice(1)).get('type') === 'recovery';
  const invalidLink = 'This password reset link is invalid or has expired.';

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data.session) {
      return { success: false, error: getAuthErrorMessage(error, invalidLink) };
    }

    url.searchParams.delete('code');
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
    return { success: true };
  }

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session || !recoveryHash) {
    return { success: false, error: getAuthErrorMessage(error, invalidLink) };
  }

  return { success: true };
}

export async function updatePassword(password: string): Promise<{ success: boolean; error?: string; signOutError?: string }> {
  const supabase = createClient();
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (!session) {
    return { success: false, error: getAuthErrorMessage(sessionError, 'Your password reset session is no longer valid.') };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return { success: false, error: getAuthErrorMessage(error, 'Could not update your password. Please try again.') };
  }

  const { error: signOutError } = await supabase.auth.signOut();
  return signOutError
    ? { success: true, signOutError: getAuthErrorMessage(signOutError, 'Could not sign out. Please try again.') }
    : { success: true };
}
