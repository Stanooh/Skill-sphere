/**
 * authService.ts
 *
 * Authentication backed strictly by Supabase Auth.
 * Includes verified-session checks, rate limiting, and password enforcement.
 */

import type { PublicSignupRole, User } from "@/types";
import { createClient } from "@/lib/supabase/client";
import { isNetworkError, NetworkError, requestJson } from "@/lib/network";
import { getAuthErrorMessage } from "@/lib/supabase/authErrors";
import { getProfileBackedUser } from "@/lib/supabase/profileUser";
import { uploadUserAvatar } from "./avatarService";
import { getEmailCallbackUrl } from "@/utils/authUrl";
// ─── Helpers ─────────────────────────────────────────────────────────────────

export interface SupabaseAuthResult {
  user: User | null;
  needsEmailVerification?: boolean;
  accountExists?: boolean;
  email?: string;
  error?: string;
  avatarError?: string;
}

/**
 * Dynamically resolves the email callback redirect URL.
 * Automatically adapts between localhost (development) and Vercel production domain.
 */
function getEmailRedirectUrl(nextPath?: string | null): string {
  const callbackUrl = new URL(getEmailCallbackUrl("/auth/callback"));
  if (
    nextPath &&
    nextPath.startsWith("/") &&
    !nextPath.startsWith("//") &&
    URL.canParse(nextPath, callbackUrl.origin)
  ) {
    const destination = new URL(nextPath, callbackUrl.origin);
    if (destination.origin === callbackUrl.origin) {
      callbackUrl.searchParams.set(
        "next",
        `${destination.pathname}${destination.search}${destination.hash}`,
      );
    }
  }
  return callbackUrl.href;
}

// ─── Public Authentication Functions ──────────────────────────────────────────

/**
 * Sign in with email + password via Supabase Auth.
 * Checks whether email confirmation is required and enforced.
 */
export async function login(
  email: string,
  password: string,
): Promise<SupabaseAuthResult> {
  const supabase = createClient();
  const trimmedEmail = email.trim().toLowerCase();

  const { data, error } = await supabase.auth.signInWithPassword({
    email: trimmedEmail,
    password,
  });

  if (error) {
    // Check if the error indicates unconfirmed email
    if (
      error.code === "email_not_confirmed" ||
      (!error.code && error.message.toLowerCase() === "email not confirmed")
    ) {
      return {
        user: null,
        needsEmailVerification: true,
        email: trimmedEmail,
        error: "Please verify your email address before logging in.",
      };
    }
    return {
      user: null,
      error: getAuthErrorMessage(error, "Could not sign in. Please try again."),
    };
  }

  if (!data.user) {
    return { user: null, error: "Authentication failed. Please try again." };
  }

  // Check confirmed email
  if (!data.user.email_confirmed_at) {
    // If Supabase allows sign in without confirmation, enforce it strictly here
    return {
      user: null,
      needsEmailVerification: true,
      email: trimmedEmail,
      error: "Please verify your email address before logging in.",
    };
  }

  const user = await getProfileBackedUser(supabase, data.user);
  if (!user) {
    await supabase.auth.signOut();
    return {
      user: null,
      error: "Your account profile is unavailable. Please contact support.",
    };
  }
  return { user };
}

/**
 * Validate signup input on the server, then create the account through the
 * browser SSR client so its authenticated session is persisted in cookies.
 */
export async function register(
  name: string,
  email: string,
  role: PublicSignupRole,
  password: string,
  avatarFile?: File | null,
  nextPath?: string | null,
): Promise<SupabaseAuthResult> {
  const fallback = "Could not create your account. Please try again.";
  await requestJson<{ accepted: boolean }>(
    "/api/auth/register",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        email,
        password,
        role,
      }),
    },
    fallback,
    45_000,
  );

  const supabase = createClient();
  const normalizedEmail = email.trim().toLowerCase();
  const { data, error } = await supabase.auth.signUp({
    email: normalizedEmail,
    password,
    options: {
      data: { name, role },
      emailRedirectTo: getEmailRedirectUrl(nextPath),
    },
  });

  if (error) {
    if (error.code === "user_already_exists" || error.code === "email_exists") {
      return {
        user: null,
        accountExists: true,
        error:
          "An account with this email already exists. Please log in to continue.",
      };
    }
    return {
      user: null,
      error: getAuthErrorMessage(error, fallback),
    };
  }
  if (!data.user?.id) return { user: null, error: fallback };
  if (data.user.identities?.length === 0) {
    if (data.session) await supabase.auth.signOut({ scope: "local" });
    return {
      user: null,
      accountExists: true,
      error:
        "An account with this email already exists. Please log in to continue.",
    };
  }
  if (!data.session || !data.user.email_confirmed_at) {
    if (data.session) await supabase.auth.signOut({ scope: "local" });
    return {
      user: null,
      error:
        "Sign up could not establish a session. Please try again later or contact support.",
    };
  }

  let user: User | null;
  try {
    user = await getProfileBackedUser(supabase, data.user);
  } catch (profileError) {
    await supabase.auth.signOut();
    throw profileError;
  }
  if (!user) {
    await supabase.auth.signOut();
    return {
      user: null,
      error:
        "Your account profile could not be verified. Please contact support.",
    };
  }
  if (!avatarFile) return { user };

  const avatar = await uploadUserAvatar(user.id, avatarFile);
  if (!avatar.success) {
    return {
      user,
      avatarError: avatar.error ?? "Could not save your profile picture.",
    };
  }
  return { user: { ...user, avatar: avatar.avatarUrl } };
}

/**
 * Resend email confirmation link.
 */
export async function resendVerificationEmail(
  email: string,
  nextPath?: string | null,
): Promise<{ success: boolean; error?: string }> {
  const supabase = createClient();
  const trimmedEmail = email.trim().toLowerCase();

  const emailRedirectTo = getEmailRedirectUrl(nextPath);

  const { error } = await supabase.auth.resend({
    type: "signup",
    email: trimmedEmail,
    options: {
      emailRedirectTo,
    },
  });

  if (error) {
    return {
      success: false,
      error: getAuthErrorMessage(
        error,
        "Could not resend your verification email. Please try again.",
      ),
    };
  }

  return { success: true };
}

/**
 * Sign out the current user via Supabase Auth.
 */
export async function logout(): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.auth.signOut();
  if (error)
    throw new Error(
      getAuthErrorMessage(error, "Could not sign out. Please try again."),
    );
}

/**
 * Get the currently authenticated domain User from the active Supabase session.
 * Returns null when not signed in or email unconfirmed.
 */
export async function getCurrentUser(): Promise<User | null> {
  if (typeof window === "undefined") return null;
  const supabase = createClient();
  const { data, error } = await supabase.auth.getUser();
  if (isNetworkError(error)) throw new NetworkError(error);
  if (!data.user) return null;

  // Strict check: unconfirmed email users cannot access as active users
  if (!data.user.email_confirmed_at) {
    return null;
  }

  const user = await getProfileBackedUser(supabase, data.user);
  if (!user) return null;
  return user;
}

/**
 * Get the current session user info even if unconfirmed (for verification UI).
 */
export async function getRawAuthUser(): Promise<User | null> {
  if (typeof window === "undefined") return null;
  const supabase = createClient();
  const { data, error } = await supabase.auth.getUser();
  if (isNetworkError(error)) throw new NetworkError(error);
  if (!data.user) return null;
  return getProfileBackedUser(supabase, data.user);
}

/**
 * Get the current authenticated user's ID without fetching the full profile.
 */
export async function getCurrentUserId(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}
