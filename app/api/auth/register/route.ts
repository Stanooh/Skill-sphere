import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getErrorMessage, isNetworkError } from '@/lib/network';
import { getAuthErrorMessage } from '@/lib/supabase/authErrors';
import { getProfileBackedUser } from '@/lib/supabase/profileUser';
import { createClient } from '@/lib/supabase/server';
import { validateEmailFormat, validatePasswordStrength } from '@/utils/passwordValidation';

const registrationSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string(),
  password: z.string().min(1),
  role: z.enum(['learner', 'mentor']),
  next: z.string().nullish(),
});

const fallback = 'Could not create your account. Please try again.';
const noStore = { headers: { 'Cache-Control': 'no-store' } };

export async function POST(request: NextRequest) {
  if (request.headers.get('origin') !== request.nextUrl.origin) {
    return NextResponse.json({ error: 'Please submit registration from the SkillSphere signup page.' }, { status: 403 });
  }

  const parsed = registrationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    const validationMessage = field === 'name'
      ? 'Please enter your full name.'
      : field === 'email'
        ? 'Please enter a valid email address.'
        : field === 'password'
          ? 'Please enter a password.'
          : field === 'role'
            ? 'Choose Learner or Mentor to create an account.'
            : 'Your signup request was invalid. Please check the form and try again.';
    return NextResponse.json({ error: validationMessage }, { status: 400 });
  }
  const { name, password, role } = parsed.data;
  const requestedNext = parsed.data.next;
  const destination = requestedNext
    && requestedNext.startsWith('/')
    && !requestedNext.startsWith('//')
    && URL.canParse(requestedNext, request.nextUrl.origin)
    ? new URL(requestedNext, request.nextUrl.origin)
    : null;
  const safeNext = destination?.origin === request.nextUrl.origin
    ? `${destination.pathname}${destination.search}${destination.hash}`
    : null;
  const email = validateEmailFormat(parsed.data.email);
  if (!email.isValid) return NextResponse.json({ error: email.error }, { status: 400 });
  const strength = validatePasswordStrength(password, { name, email: email.normalized });
  if (!strength.isValid) return NextResponse.json({ error: strength.recommendations[0] }, { status: 400 });

  try {
    const supabase = await createClient();
    const emailRedirectUrl = new URL('/auth/callback', request.nextUrl.origin);
    if (safeNext) emailRedirectUrl.searchParams.set('next', safeNext);
    const { data, error } = await supabase.auth.signUp({
      email: email.normalized,
      password,
      options: {
        data: { name, role },
        emailRedirectTo: emailRedirectUrl.href,
      },
    });
    if (error) {
      const status = error.status && error.status >= 400 && error.status < 500 ? error.status : 502;
      return NextResponse.json({ error: getAuthErrorMessage(error, fallback) }, {
        status: isNetworkError(error) ? 503 : status,
      });
    }
    if (!data.user?.id) return NextResponse.json({ error: fallback }, { status: 502 });

    // Email confirmation signups have no session with which to read the profile.
    if (!data.user.email_confirmed_at || !data.session) {
      return NextResponse.json({ user: null, needsEmailVerification: true, email: email.normalized }, noStore);
    }

    try {
      const user = await getProfileBackedUser(supabase, data.user);
      if (!user) {
        return NextResponse.json({ error: 'Your account profile could not be verified. Please contact support.' }, { status: 500 });
      }
      return NextResponse.json({ user }, noStore);
    } catch (error) {
      const networkError = isNetworkError(error);
      return NextResponse.json({
        error: networkError
          ? getErrorMessage(error, 'Could not verify your account profile. Please try again.')
          : 'Your account was created, but its profile could not be verified. Please contact support.',
      }, { status: networkError ? 503 : 500 });
    }
  } catch (error) {
    if (isNetworkError(error)) {
      return NextResponse.json({ error: getErrorMessage(error, fallback) }, { status: 503 });
    }
    console.error('[registration] Could not complete signup:', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ error: fallback }, { status: 500 });
  }
}
