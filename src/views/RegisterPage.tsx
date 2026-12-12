"use client";

import { useState, useMemo, useRef, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Compass,
  GraduationCap as LearnerIcon,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { Input } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { PasswordStrengthIndicator } from "@/components/ui/PasswordStrengthIndicator";
import { ProfilePictureUpload } from "@/components/profile/ProfilePictureUpload";
import { Button } from "@/components/ui/Button";
import {
  validatePasswordStrength,
  validateEmailFormat,
} from "@/utils/passwordValidation";
import type { PublicSignupRole } from "@/types";
import { AuthShell } from "@/components/auth/AuthShell";
import { getErrorMessage } from "@/lib/network";
import { getSafePostAuthPath } from "@/lib/authRedirect";

export function RegisterPage() {
  const { register } = useAuth();
  const { show } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<PublicSignupRole>("learner");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  const [error, setError] = useState("");
  const [accountExists, setAccountExists] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);

  // Real-time password evaluation
  const passwordStrength = useMemo(() => {
    return validatePasswordStrength(password, { email, name });
  }, [password, email, name]);
  const signInHref = searchParams.get("next")
    ? `/login?next=${encodeURIComponent(searchParams.get("next")!)}`
    : "/login";

  const handleEmailChange = (val: string) => {
    setEmail(val);
    setEmailError("");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting.current) return;
    setError("");
    setAccountExists(false);
    setEmailError("");

    // 1. Basic empty checks
    if (!name.trim()) {
      setError("Please enter your full name.");
      return;
    }

    // 2. Email format validation
    const emailValidation = validateEmailFormat(email);
    if (!emailValidation.isValid) {
      setEmailError(
        emailValidation.error || "Please enter a valid email address.",
      );
      return;
    }

    // 3. Strict password security validation
    if (!passwordStrength.isValid) {
      setError(
        "Your password does not satisfy the security requirements. Please check the recommendations below.",
      );
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);
    try {
      const res = await register(
        name.trim(),
        emailValidation.normalized,
        role,
        password,
        avatarFile,
        searchParams.get("next"),
      );

      if (res.accountExists) {
        setAccountExists(true);
        const message =
          res.error ??
          "An account with this email already exists. Please log in to continue.";
        setError(message);
        show(message, "error");
        return;
      }

      if (res.error) {
        setError(res.error);
        show(res.error, "error");
        return;
      }

      if (res.user) {
        if (res.avatarError) show(res.avatarError, "error");
        show(
          `Account created. Welcome, ${res.user.name.split(" ")[0]}!`,
          "success",
        );
        const nextPath = getSafePostAuthPath(searchParams.get("next"), res.user.role);
        router.push(nextPath ?? (res.user.role === "mentor" ? "/mentor/apply" : "/learner/profile"));
      } else {
        const message = "Could not create your account. Please try again.";
        setError(message);
        show(message, "error");
      }
    } catch (error) {
      const message = getErrorMessage(
        error,
        "Could not create your account. Please try again.",
      );
      setError(message);
      show(message, "error");
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  const roles: {
    value: PublicSignupRole;
    label: string;
    icon: typeof LearnerIcon;
    desc: string;
  }[] = [
    {
      value: "learner",
      label: "Learner",
      icon: LearnerIcon,
      desc: "Find mentors and learn skills",
    },
    {
      value: "mentor",
      label: "Mentor",
      icon: Compass,
      desc: "Apply and get verified to guide learners",
    },
  ];

  return (
    <AuthShell
      eyebrow="Start your journey"
      title="Create account"
      description="Choose your role and build the skills that move you forward."
      footer={
        <p className="mt-7 text-center text-sm text-ink-400">
          Already have an account?{" "}
          <Link
            href={signInHref}
            className="font-semibold text-brand hover:underline"
          >
            Sign in
          </Link>
        </p>
      }
    >
      {error && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
          <div className="min-w-0 text-sm text-red-700">
            <p>{error}</p>
            {accountExists && (
              <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-medium">
                <Link
                  href={signInHref}
                  className="underline underline-offset-2"
                >
                  Log in
                </Link>
                <Link
                  href="/forgot-password"
                  className="underline underline-offset-2"
                >
                  Forgot password?
                </Link>
              </p>
            )}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Role selector */}
        <div>
          <label className="mb-2 block text-sm font-medium text-ink-600">
            I want to join as a
          </label>
          <div className="grid grid-cols-2 gap-2">
            {roles.map((r) => (
              <button
                key={r.value}
                type="button"
                onClick={() => setRole(r.value)}
                className={`flex flex-col items-center gap-1.5 p-3 rounded-lg border transition-all ${
                  role === r.value
                    ? "border-brand-600 bg-brand-50 text-brand-900 font-semibold shadow-sm"
                    : "border-ink-200 text-ink-400 hover:border-brand-700"
                }`}
              >
                <r.icon className="w-5 h-5" />
                <span className="text-xs">{r.label}</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-400">
            {roles.find((r) => r.value === role)?.desc}
          </p>
        </div>

        {/* Profile picture upload (Optional) */}
        <div className="rounded-xl border border-ink-200 bg-ink-50 p-3">
          <label className="mb-2 block text-sm font-medium text-ink-600">
            Profile Picture (Optional)
          </label>
          <ProfilePictureUpload
            userName={name || "New User"}
            onFileSelect={(file) => setAvatarFile(file)}
          />
        </div>

        {/* Name */}
        <Input
          label="Full name"
          type="text"
          name="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Brian Mwangi"
          required
        />

        {/* Email */}
        <Input
          label="Email"
          type="email"
          name="email"
          value={email}
          onChange={(e) => handleEmailChange(e.target.value)}
          placeholder="you@example.com"
          error={emailError}
          required
        />

        {/* Password with Show/Hide and Real-Time Strength Meter */}
        <div>
          <PasswordInput
            label="Password"
            name="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 12 characters"
            required
          />
          {password.length > 0 && (
            <PasswordStrengthIndicator strength={passwordStrength} />
          )}
        </div>

        <Button
          type="submit"
          fullWidth
          size="lg"
          disabled={
            isSubmitting || (password.length > 0 && !passwordStrength.isValid)
          }
          className="mt-2 !rounded-xl !py-3.5"
        >
          {isSubmitting ? "Creating account..." : "Create Account"}
        </Button>
      </form>
    </AuthShell>
  );
}
