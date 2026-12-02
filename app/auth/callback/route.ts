import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import type { EmailOtpType } from '@supabase/supabase-js';
import { isUserRole } from '@/lib/supabase/authorization';
import { fetchWithNetworkHandling, getErrorMessage } from '@/lib/network';
import { getAuthErrorMessage } from '@/lib/supabase/authErrors';
import { getSupabaseConfig } from '@/lib/supabase/config';
import { getAuthBaseUrl } from '@/utils/authUrl';

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const tokenHash = requestUrl.searchParams.get('token_hash');
  const rawType = requestUrl.searchParams.get('type');
  const error = requestUrl.searchParams.get('error');
  const errorDescription = requestUrl.searchParams.get('error_description');

  const effectiveOrigin = process.env.NEXT_PUBLIC_SITE_URL ? new URL(getAuthBaseUrl()).origin : requestUrl.origin;
  const nextParam = requestUrl.searchParams.get('next');
  const nextUrl = nextParam?.startsWith('/') && URL.canParse(nextParam, effectiveOrigin)
    ? new URL(nextParam, effectiveOrigin) : null;
  const safeNext = nextUrl?.origin === effectiveOrigin ? nextUrl : null;

  if (error) {
    return NextResponse.redirect(
      new URL(
        `/login?error=${encodeURIComponent(getErrorMessage(errorDescription, 'Email verification failed or the link expired.'))}`,
        effectiveOrigin
      )
    );
  }

  if (code || tokenHash) {
    const { url, key } = getSupabaseConfig();

    const response = NextResponse.redirect(new URL('/login', effectiveOrigin));

    const supabase = createServerClient(url, key, {
      global: { fetch: fetchWithNetworkHandling },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    });

    // Map verification type to valid EmailOtpType
    const otpType: EmailOtpType =
      rawType === 'signup' ||
      rawType === 'invite' ||
      rawType === 'magiclink' ||
      rawType === 'recovery' ||
      rawType === 'email_change' ||
      rawType === 'email'
        ? (rawType as EmailOtpType)
        : 'email';

    const exchangeResult = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : await supabase.auth.verifyOtp({
          type: otpType,
          token_hash: tokenHash!,
        });

    const data = 'data' in exchangeResult ? exchangeResult.data : null;
    const exchangeError = exchangeResult.error;

    if (!exchangeError && data?.user) {
      // If a recovery link was used, direct immediately to reset-password
      if (otpType === 'recovery') {
        return NextResponse.redirect(new URL('/reset-password#type=recovery', effectiveOrigin), {
          headers: response.headers,
        });
      }

      // If user provided a specific safe destination (e.g. via ?next=/...)
      if (safeNext) {
        return NextResponse.redirect(new URL(safeNext, effectiveOrigin), {
          headers: response.headers,
        });
      }

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', data.user.id)
        .maybeSingle();

      // Redirect based on role:
      // Learner -> /learner
      // Mentor -> /mentor/apply
      // Admin -> /admin/dashboard
      let targetPath = '/learner';
      if (profile?.role === 'mentor') {
        targetPath = '/mentor/apply';
      } else if (profile?.role === 'admin') {
        targetPath = '/admin/dashboard';
      } else if (!isUserRole(profile?.role)) {
        const message = getErrorMessage(profileError, 'Your account profile is unavailable.');
        targetPath = '/login?error=' + encodeURIComponent(message);
      }

      return NextResponse.redirect(
        new URL(targetPath, effectiveOrigin),
        {
          headers: response.headers,
        }
      );
    }

    return NextResponse.redirect(
      new URL(
        `/login?error=${encodeURIComponent(getAuthErrorMessage(exchangeError, 'Email verification failed or the link has expired.'))}`,
        effectiveOrigin
      )
    );
  }

  // Resent confirmations can verify at Supabase and return only a browser fragment.
  // Use normal sign-in for that flow. An explicit fragment prevents the browser
  // from carrying the access and refresh tokens onto the login page.
  return NextResponse.redirect(new URL('/login#sign-in', effectiveOrigin));
}

