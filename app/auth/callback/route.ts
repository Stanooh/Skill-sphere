import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import { isUserRole } from "@/lib/supabase/authorization";
import { fetchWithNetworkHandling } from "@/lib/network";
import { getSupabaseConfig } from "@/lib/supabase/config";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const rawType = requestUrl.searchParams.get("type");
  const error = requestUrl.searchParams.get("error");

  const effectiveOrigin = requestUrl.origin;
  const response = NextResponse.redirect(new URL("/login", effectiveOrigin));
  const redirectTo = (destination: string | URL) => {
    const target =
      destination instanceof URL
        ? destination
        : new URL(destination, effectiveOrigin);
    response.headers.set("Location", target.href);
    return response;
  };
  const nextParam = requestUrl.searchParams.get("next");
  const nextUrl =
    nextParam?.startsWith("/") && URL.canParse(nextParam, effectiveOrigin)
      ? new URL(nextParam, effectiveOrigin)
      : null;
  const safeNext = nextUrl?.origin === effectiveOrigin ? nextUrl : null;

  if (error) {
    return redirectTo(
      new URL(
        `/login?error=${encodeURIComponent("This confirmation link is invalid or has expired. Please request a new one.")}`,
        effectiveOrigin,
      ),
    );
  }

  if (!code && !tokenHash) {
    return redirectTo("/login#sign-in");
  }

  const { url, key } = getSupabaseConfig();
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

  const otpType: EmailOtpType =
    rawType === "signup" ||
    rawType === "invite" ||
    rawType === "magiclink" ||
    rawType === "recovery" ||
    rawType === "email_change" ||
    rawType === "email"
      ? rawType
      : "email";

  try {
    const exchangeResult = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : await supabase.auth.verifyOtp({
          type: otpType,
          token_hash: tokenHash!,
        });
    const data = exchangeResult.data;

    if (exchangeResult.error || !data.user) {
      const message =
        "This confirmation link is invalid or has expired. Please request a new one.";
      return redirectTo(`/login?error=${encodeURIComponent(message)}`);
    }

    if (otpType === "recovery") {
      return redirectTo("/reset-password#type=recovery");
    }
    if (safeNext) return redirectTo(safeNext);

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", data.user.id)
      .maybeSingle();

    let targetPath = "/learner";
    if (profile?.role === "mentor") {
      targetPath = "/mentor/apply";
    } else if (profile?.role === "admin") {
      targetPath = "/admin/dashboard";
    } else if (!isUserRole(profile?.role)) {
      const message =
        "Your account profile could not be verified. Please contact support.";
      targetPath = `/login?error=${encodeURIComponent(message)}`;
    }

    return redirectTo(targetPath);
  } catch (exchangeError) {
    console.error(
      "[auth callback] code exchange failed:",
      exchangeError instanceof Error ? exchangeError.name : "UnknownError",
    );
    const message =
      "This confirmation link is invalid or has expired. Please request a new one.";
    return redirectTo(`/login?error=${encodeURIComponent(message)}`);
  }
}
