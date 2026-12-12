"use client";

/**
 * AuthContext.tsx
 *
 * Provides authentication state backed strictly by Supabase Auth.
 * Enforces email verification status before granting active user state.
 */

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import type { PublicSignupRole, User } from "@/types";
import { createClient } from "@/lib/supabase/client";
import { isNetworkError, reportNetworkError } from "@/lib/network";
import { toast } from "@/lib/toast";
import * as authService from "@/services/authService";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (
    email: string,
    password: string,
  ) => Promise<authService.SupabaseAuthResult>;
  register: (
    name: string,
    email: string,
    role: PublicSignupRole,
    password: string,
    avatarFile?: File | null,
    nextPath?: string | null,
  ) => Promise<authService.SupabaseAuthResult>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  resendVerification: (
    email: string,
    nextPath?: string | null,
  ) => Promise<{ success: boolean; error?: string }>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Subscribe to Supabase Auth state changes
  useEffect(() => {
    let active = true;
    let check = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function refreshSession() {
      const request = ++check;
      try {
        const current = await authService.getCurrentUser();
        if (active && request === check) setUser(current);
      } catch (error) {
        if (active && request === check) {
          if (isNetworkError(error)) {
            reportNetworkError(error);
          } else {
            console.error("[auth] Could not restore the current session:", error);
            toast.error("We could not verify your session. Please sign in again.");
          }
        }
      } finally {
        if (active && request === check) setLoading(false);
      }
    }

    const supabase = createClient();
    void refreshSession();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      clearTimeout(timer);
      check += 1;
      if (session?.user && session.user.email_confirmed_at) {
        // Wait for Supabase to finish its auth callback before making another auth call.
        timer = setTimeout(() => void refreshSession(), 0);
      } else {
        setUser(null);
        setLoading(false);
      }
    });

    return () => {
      active = false;
      clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await authService.login(email, password);
    if (res.user) setUser(res.user);
    return res;
  }, []);

  const register = useCallback(
    async (
      name: string,
      email: string,
      role: PublicSignupRole,
      password: string,
      avatarFile?: File | null,
      nextPath?: string | null,
    ) => {
      const res = await authService.register(
        name,
        email,
        role,
        password,
        avatarFile,
        nextPath,
      );
      if (res.user) setUser(res.user);
      return res;
    },
    [],
  );

  const logout = useCallback(async () => {
    await authService.logout();
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      setUser(await authService.getCurrentUser());
    } catch (error) {
      console.error("[auth] Could not refresh the current user:", error);
      reportNetworkError(error);
      if (!isNetworkError(error)) {
        toast.error("We could not refresh your account. Please try again.");
      }
    }
  }, []);

  const resendVerification = useCallback(
    async (email: string, nextPath?: string | null) => {
      return authService.resendVerificationEmail(email, nextPath);
    },
    [],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        register,
        logout,
        refreshUser,
        resendVerification,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
